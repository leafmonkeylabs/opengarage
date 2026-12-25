"""Where the garage keeps its data: on disk locally, or in Upstash Redis + Vercel Blob when hosted.

Two small interfaces, picked from the environment:

  kv     — named JSON documents and a few counters (the garage, each vehicle's record, auth registry, rate limits)
           local: files in data/            hosted: Upstash Redis over its REST API
  blobs  — uploaded files and manuals
           local: files in data/            hosted: a private Vercel Blob store

Hosted mode is on when the Upstash variables are set (KV_REST_API_URL / KV_REST_API_TOKEN, or
UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN) and, for files, BLOB_READ_WRITE_TOKEN.
Standard library only.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from contextlib import contextmanager
from pathlib import Path


class BackendError(Exception):
    """The storage service failed (network, credentials)."""


def _http(method: str, url: str, data: bytes | None = None, headers: dict | None = None,
          timeout: float = 30.0):
    req = urllib.request.Request(url, data=data, method=method, headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            return res.status, dict(res.headers), res.read()
    except urllib.error.HTTPError as exc:
        return exc.code, dict(exc.headers or {}), exc.read()
    except (urllib.error.URLError, TimeoutError) as exc:
        raise BackendError(f"Storage service not reachable: {exc}") from exc


# ======================================================================== key-value

class FileKV:
    """Documents as JSON files in a folder (data/garage.json, data/garage/leaf/record.json, data/auth.json …)."""

    hosted = False

    def __init__(self, root: Path):
        self.root = Path(root)
        self._mem: dict = {}            # counters and one-shot keys: per process is enough locally
        self._mem_lock = threading.Lock()

    def _path(self, name: str) -> Path:
        return self.root / f"{name}.json"

    def get(self, name: str):
        path = self._path(name)
        return path.read_text(encoding="utf-8") if path.exists() else None

    def get_many(self, names: list) -> list:
        return [self.get(n) for n in names]

    def delete(self, name: str) -> None:
        self._path(name).unlink(missing_ok=True)

    def set(self, name: str, value: str) -> None:
        path = self._path(name)
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".json.tmp")
        tmp.write_text(value, encoding="utf-8")
        os.replace(tmp, path)
        if name == "auth":
            os.chmod(path, 0o600)

    @contextmanager
    def lock(self, name: str):
        self.root.mkdir(parents=True, exist_ok=True)
        # one lock file per document, so work on one vehicle never waits for another
        with open(self.root / f".{name.replace('/', '.')}.lock", "w") as fh:
            try:
                import fcntl
            except ImportError:                     # Windows
                import msvcrt
                msvcrt.locking(fh.fileno(), msvcrt.LK_LOCK, 1)
            else:
                fcntl.flock(fh, fcntl.LOCK_EX)
            yield

    def serial(self, name: str) -> int:
        """The next number in a series that never goes back."""
        with self.lock("counters"):
            rows = json.loads(self.get("counters") or "{}")
            rows[name] = int(rows.get(name, 0)) + 1
            self.set("counters", json.dumps(rows, indent=2) + "\n")
            return rows[name]

    def serial_from(self, name: str, last: int) -> None:
        """Make sure the series goes on after `last`."""
        with self.lock("counters"):
            rows = json.loads(self.get("counters") or "{}")
            if int(rows.get(name, 0)) < last:
                rows[name] = last
                self.set("counters", json.dumps(rows, indent=2) + "\n")

    def incr(self, key: str, ttl: int) -> int:
        now = time.time()
        with self._mem_lock:
            count, until = self._mem.get(key, (0, 0))
            if until < now:
                count, until = 0, now + ttl
            count += 1
            self._mem[key] = (count, until)
            return count

    def count(self, key: str) -> int:
        with self._mem_lock:
            count, until = self._mem.get(key, (0, 0))
            return count if until >= time.time() else 0

    def set_once(self, key: str, ttl: int) -> bool:
        """True the first time a key is set within ttl seconds (one-shot codes, alerts already sent)."""
        now = time.time()
        if ttl > 86400:                 # has to outlive this process: `notify run` is a new one every time
            with self.lock("once"):
                rows = {k: t for k, t in json.loads(self.get("once") or "{}").items() if t > now}
                if key in rows:
                    return False
                rows[key] = int(now + ttl)
                self.set("once", json.dumps(rows, indent=1) + "\n")
                return True
        with self._mem_lock:
            hit = self._mem.get(key)
            if hit and hit[1] > now:
                return False
            self._mem[key] = (1, now + ttl)
            return True

    def forget(self, key: str) -> None:
        with self._mem_lock:
            self._mem.pop(key, None)
        with self.lock("once"):
            rows = json.loads(self.get("once") or "{}")
            if rows.pop(key, None):
                self.set("once", json.dumps(rows, indent=1) + "\n")


class UpstashKV:
    """Upstash Redis through its REST API. Keys are prefixed so one database can be shared."""

    hosted = True

    def __init__(self, url: str, token: str, prefix: str = ""):
        self.url = url.rstrip("/")
        self.token = token
        self.prefix = prefix or os.environ.get("OPENGARAGE_KV_PREFIX", "garage:")

    def cmd(self, *args):
        body = json.dumps([str(a) for a in args]).encode()
        status, _, raw = _http("POST", self.url, body, {
            "Authorization": f"Bearer {self.token}", "Content-Type": "application/json"})
        try:
            data = json.loads(raw or b"{}")
        except json.JSONDecodeError:
            data = {}
        if status != 200 or "error" in data:
            raise BackendError(f"Upstash error ({status}): {data.get('error') or raw[:200]!r}")
        return data.get("result")

    def get(self, name: str):
        return self.cmd("GET", self.prefix + name)

    def get_many(self, names: list) -> list:
        return self.cmd("MGET", *[self.prefix + n for n in names]) if names else []

    def set(self, name: str, value: str) -> None:
        self.cmd("SET", self.prefix + name, value)

    def delete(self, name: str) -> None:
        self.cmd("DEL", self.prefix + name)

    def serial(self, name: str) -> int:
        """The next number in a series that never goes back."""
        return int(self.cmd("INCR", self.prefix + "serial:" + name))

    def serial_from(self, name: str, last: int) -> None:
        """Make sure the series goes on after `last`."""
        self.cmd("EVAL", "if tonumber(redis.call('GET', KEYS[1]) or '0') < tonumber(ARGV[1]) then "
                 "redis.call('SET', KEYS[1], ARGV[1]) end return 0", "1", self.prefix + "serial:" + name, last)

    @contextmanager
    def lock(self, name: str):
        key, token = f"{self.prefix}lock:{name}", secrets.token_hex(8)
        deadline = time.time() + 15
        while not self.cmd("SET", key, token, "NX", "PX", "15000"):
            if time.time() > deadline:
                raise BackendError("The garage is busy (could not get the write lock); try again.")
            time.sleep(0.12)
        try:
            yield
        finally:
            self.cmd("EVAL", "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0",
                     "1", key, token)

    def incr(self, key: str, ttl: int) -> int:
        n = int(self.cmd("INCR", self.prefix + "n:" + key))
        if n == 1:
            self.cmd("EXPIRE", self.prefix + "n:" + key, ttl)
        return n

    def count(self, key: str) -> int:
        return int(self.cmd("GET", self.prefix + "n:" + key) or 0)

    def set_once(self, key: str, ttl: int) -> bool:
        return bool(self.cmd("SET", self.prefix + "once:" + key, "1", "NX", "EX", str(ttl)))

    def forget(self, key: str) -> None:
        self.cmd("DEL", self.prefix + "once:" + key)


# ======================================================================== blobs

class FileBlobs:
    """Files under data/ (garage/<vehicle>/files/…, vehicles/<pack>.zip …)."""

    hosted = False

    def __init__(self, root: Path):
        self.root = Path(root)

    def path(self, key: str) -> Path:
        target = (self.root / key).resolve()
        if self.root.resolve() not in target.parents:
            raise BackendError("Bad file key.")
        return target

    def put(self, key: str, data: bytes, content_type: str = "application/octet-stream") -> int:
        target = self.path(key)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        return len(data)

    def get(self, key: str) -> bytes | None:
        target = self.path(key)
        return target.read_bytes() if target.is_file() else None

    def exists(self, key: str) -> bool:
        return self.path(key).is_file()

    def move(self, src: str, dst: str) -> None:
        a, b = self.path(src), self.path(dst)
        if a.is_file():
            b.parent.mkdir(parents=True, exist_ok=True)
            os.replace(a, b)

    def delete(self, key: str) -> None:
        target = self.path(key)
        if target.is_file():
            target.unlink()

    def tidy(self, prefix: str) -> None:
        """Remove the empty folders left behind when files moved away."""
        folder = self.path(prefix)
        for sub in sorted((p for p in folder.rglob("*") if p.is_dir()), reverse=True) + [folder] if folder.is_dir() else []:
            if not any(sub.iterdir()):
                sub.rmdir()

    def list(self, prefix: str) -> list:
        folder = self.path(prefix.rstrip("/") or ".")
        if not folder.is_dir():
            return []
        return [{"key": f"{prefix.rstrip('/')}/{p.name}", "size": p.stat().st_size}
                for p in sorted(folder.iterdir()) if p.is_file() and not p.name.startswith(".")]

    def download_url(self, key: str, filename: str = ""):
        return None     # served by the app itself

    def upload_url(self, key: str, content_type: str, max_bytes: int, overwrite: bool = False):
        return None


class VercelBlobs:
    """A private Vercel Blob store, spoken to directly (the same HTTP API the @vercel/blob SDK uses)."""

    hosted = True
    API = os.environ.get("VERCEL_BLOB_API_URL", "https://vercel.com/api/blob")
    API_VERSION = "13"

    def __init__(self, token: str, prefix: str = "garage/"):
        self.token = token
        parts = token.split("_")
        self.store_id = parts[3] if len(parts) > 3 else ""
        self.prefix = prefix

    def _headers(self, extra=None):
        h = {"authorization": f"Bearer {self.token}", "x-api-version": self.API_VERSION,
             "x-vercel-blob-store-id": self.store_id}
        h.update(extra or {})
        return h

    def _api(self, method, path, data=None, extra=None):
        status, _, raw = _http(method, self.API + path, data, self._headers(extra), timeout=60)
        if status >= 300:
            raise BackendError(f"Vercel Blob error ({status}): {raw[:300]!r}")
        return json.loads(raw or b"{}")

    def _url(self, key: str) -> str:
        return f"https://{self.store_id}.private.blob.vercel-storage.com/{urllib.parse.quote(self.prefix + key)}"

    def put(self, key: str, data: bytes, content_type: str = "application/octet-stream") -> int:
        q = urllib.parse.urlencode({"pathname": self.prefix + key})
        self._api("PUT", f"/?{q}", data, {
            "x-vercel-blob-access": "private", "x-add-random-suffix": "0",
            "x-allow-overwrite": "1", "x-content-type": content_type,
            "x-content-length": str(len(data))})
        return len(data)

    def get(self, key: str) -> bytes | None:
        status, _, raw = _http("GET", self._url(key) + "?cache=0", None,
                               {"authorization": f"Bearer {self.token}"}, timeout=60)
        if status == 404:
            return None
        if status >= 300:
            raise BackendError(f"Vercel Blob read failed ({status}).")
        return raw

    def exists(self, key: str) -> bool:
        q = urllib.parse.urlencode({"url": self._url(key)})
        status, _, _ = _http("GET", f"{self.API}?{q}", None, self._headers())
        return status == 200

    def move(self, src: str, dst: str) -> None:
        data = self.get(src)
        if data is not None:
            self.put(dst, data)
            self.delete(src)

    def delete(self, key: str) -> None:
        self._api("POST", "/delete", json.dumps({"urls": [self._url(key)]}).encode(),
                  {"content-type": "application/json"})

    def tidy(self, prefix: str) -> None:
        pass            # there are no folders here

    def list(self, prefix: str) -> list:
        out, cursor = [], ""
        while True:
            q = urllib.parse.urlencode({"prefix": self.prefix + prefix.rstrip("/") + "/", "limit": "1000", **({"cursor": cursor} if cursor else {})})
            data = self._api("GET", f"?{q}")
            out += [{"key": b["pathname"][len(self.prefix):], "size": b.get("size", 0)} for b in data.get("blobs", [])]
            cursor = data.get("cursor") if data.get("hasMore") else ""
            if not cursor:
                return out

    # ---- signed links, so files bigger than a function's 4.5 MB limit skip the function
    def _signed(self, pathname: str, ops: list, ttl: int, max_bytes=None):
        body = {"pathname": pathname, "operations": ops, "validUntil": int((time.time() + ttl) * 1000)}
        if max_bytes:
            body["maximumSizeInBytes"] = int(max_bytes)
        tok = self._api("POST", "/signed-token", json.dumps(body).encode(), {"content-type": "application/json"})
        return tok["delegationToken"], tok["clientSigningToken"]

    @staticmethod
    def _sign(key: str, canonical: str) -> str:
        mac = hmac.new(key.encode(), canonical.encode(), hashlib.sha256).digest()
        return base64.urlsafe_b64encode(mac).decode().rstrip("=")

    def download_url(self, key: str, filename: str = ""):
        pathname = self.prefix + key
        delegation, signing = self._signed(pathname, ["get"], 600)
        sig = self._sign(signing, f"operation=get\npathname={pathname}")
        q = urllib.parse.urlencode({"vercel-blob-delegation": delegation, "vercel-blob-signature": sig})
        return f"{self._url(key)}?{q}"

    def upload_url(self, key: str, content_type: str, max_bytes: int, overwrite: bool = False):
        pathname = self.prefix + key
        delegation, signing = self._signed(pathname, ["put"], 900, max_bytes)
        # Options for a signed link travel as signed query parameters (sorted lines, as the SDK does).
        # Headers are only those Blob's CORS rules allow, so a browser can use the link too.
        extra = {"vercel-blob-allow-overwrite": "true"} if overwrite else {}
        lines = sorted([f"operation=put", f"pathname={pathname}"] + [f"{k}={v}" for k, v in extra.items()],
                       key=lambda x: x.encode())
        sig = self._sign(signing, "\n".join(lines))
        q = urllib.parse.urlencode({"pathname": pathname, **extra, "vercel-blob-delegation": delegation,
                                    "vercel-blob-signature": sig})
        headers = {"x-api-version": self.API_VERSION, "x-vercel-blob-access": "private",
                   "x-content-type": content_type}
        return {"url": f"{self.API}/?{q}", "method": "PUT", "headers": headers}


# ======================================================================== selection

def _env(*names):
    for n in names:
        if os.environ.get(n):
            return os.environ[n]
    return None


_kv = _blobs = None


def kv(data_dir: Path):
    global _kv
    if _kv is None:
        url = _env("KV_REST_API_URL", "UPSTASH_REDIS_REST_URL")
        token = _env("KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_TOKEN")
        _kv = UpstashKV(url, token) if url and token else FileKV(data_dir)
    return _kv


def blobs(data_dir: Path):
    global _blobs
    if _blobs is None:
        token = _env("BLOB_READ_WRITE_TOKEN")
        _blobs = VercelBlobs(token) if token else FileBlobs(data_dir)
    return _blobs


def hosted() -> bool:
    return bool(_env("KV_REST_API_URL", "UPSTASH_REDIS_REST_URL")) or bool(os.environ.get("VERCEL"))
