"""The online list of vehicle packs: a JSON index at a URL you choose (OPENGARAGE_REGISTRY_URL).

There is no default: with nothing set the garage simply works with the bundled packs. The index and
the packs it points to are untrusted. Only https is used, private and local addresses are refused,
the connection goes to the address that was checked, redirects and pack links may not leave the
index's own host, downloads are capped, and every pack must match the checksum in the index and then
pass full validation.
"""
from __future__ import annotations

import http.client
import ipaddress
import json
import os
import re
import socket
import ssl
import threading
import time
import urllib.parse

from . import brand, kinds, packs
from .packs import PackError

MAX_INDEX = 4 * packs.MB
TIMEOUT = 15
_cache: dict = {}
_lock = threading.Lock()


def url() -> str:
    return os.environ.get("OPENGARAGE_REGISTRY_URL", "").strip()


def _allow_private() -> bool:
    """For tests and a registry on your own network. Also allows plain http."""
    return os.environ.get("OPENGARAGE_REGISTRY_ALLOW_PRIVATE") == "1"


def _public_address(host: str, port: int) -> str:
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except (socket.gaierror, UnicodeError) as exc:
        raise PackError(f"Can't find the registry host {host}.") from exc
    addresses = [i[4][0].split("%")[0] for i in infos]
    if not addresses:
        raise PackError(f"Can't find the registry host {host}.")
    if not _allow_private():
        for a in addresses:
            ip = ipaddress.ip_address(a)
            mapped = getattr(ip, "ipv4_mapped", None)
            for one in (ip, mapped):
                if one is not None and (not one.is_global or one.is_multicast):
                    raise PackError(f"The registry address {host} points to a private or local network, which is not allowed.")
    return addresses[0]


class _Pinned(http.client.HTTPConnection):
    """Connects to the address that was checked, so a second DNS answer can't swap it."""

    def __init__(self, host, port, address, tls):
        super().__init__(host, port, timeout=TIMEOUT)
        self._address, self._tls = address, tls

    def connect(self):
        sock = socket.create_connection((self._address, self.port), self.timeout)
        self.sock = ssl.create_default_context().wrap_socket(sock, server_hostname=self.host) if self._tls else sock


def _split(link: str):
    u = urllib.parse.urlsplit(link)
    if u.scheme != "https" and not (_allow_private() and u.scheme == "http"):
        raise PackError("The registry must use an https:// address.")
    if not u.hostname or u.username or u.password:
        raise PackError("That is not a usable registry address.")
    try:
        port = u.port or (443 if u.scheme == "https" else 80)
    except ValueError as exc:
        raise PackError("That is not a usable registry address.") from exc
    return u, port


def _origin(link: str):
    u, port = _split(link)
    return u.scheme, u.hostname.lower(), port


def fetch(link: str, limit: int, origin=None) -> bytes:
    """GET a file, refusing private addresses, other hosts and anything over `limit` bytes."""
    origin = origin or _origin(link)
    for _ in range(4):
        u, port = _split(link)
        if _origin(link) != origin:
            raise PackError("The registry tried to send this download to another host, which is not allowed.")
        address = _public_address(u.hostname, port)
        conn = _Pinned(u.hostname, port, address, u.scheme == "https")
        try:
            path = urllib.parse.quote(u.path or "/", safe="/%:@!$&'()*+,;=~-._") + (f"?{u.query}" if u.query else "")
            conn.request("GET", path, headers={"User-Agent": f"{brand.SLUG}/{brand.VERSION}", "Accept": "*/*",
                                               "Accept-Encoding": "identity"})
            res = conn.getresponse()
            if res.status in (301, 302, 303, 307, 308):
                target = res.getheader("Location")
                if not target:
                    raise PackError("The registry sent a broken redirect.")
                link = urllib.parse.urljoin(link, target)
                continue
            if res.status != 200:
                raise PackError(f"The registry answered with error {res.status}.")
            size = res.getheader("Content-Length")
            if size and size.isdigit() and int(size) > limit:
                raise PackError(f"The download is too big ({int(size) // packs.KB} KB).")
            chunks, total, deadline = [], 0, time.monotonic() + 60
            while True:
                chunk = res.read(64 * packs.KB)
                if not chunk:
                    break
                total += len(chunk)
                if total > limit:
                    raise PackError(f"The download is bigger than {limit // packs.KB} KB, so it was stopped.")
                if time.monotonic() > deadline:
                    raise PackError("The registry is too slow; try again later.")
                chunks.append(chunk)
            return b"".join(chunks)
        except (OSError, http.client.HTTPException, ssl.SSLError) as exc:
            raise PackError(f"Can't reach the vehicle registry ({exc.__class__.__name__}). Bundled packs still work.") from exc
        finally:
            conn.close()
    raise PackError("The registry redirected too many times.")


def check_index(data) -> list:
    """Clean rows from an index; entries that don't make sense are left out."""
    if not isinstance(data, dict) or data.get("schema") != packs.SCHEMA or not isinstance(data.get("packs"), list):
        raise PackError("The registry's index is not in a format this version understands.")
    rows = []
    for row in data["packs"][:5000]:
        if not isinstance(row, dict):
            continue
        good = (packs.ID_RE.match(str(row.get("id"))) and packs.VERSION_RE.match(str(row.get("version")))
                and re.fullmatch(r"[0-9a-f]{64}", str(row.get("sha256"))) and isinstance(row.get("url"), str)
                and all(isinstance(row.get(k), str) and 0 < len(row[k]) <= 100 for k in ("name", "make", "model")))
        if not good or packs.is_template(row["id"]):
            continue
        years = row.get("years") if isinstance(row.get("years"), dict) else {}
        num = lambda v: v if isinstance(v, (int, float)) and not isinstance(v, bool) else None   # noqa: E731
        rows.append({**{k: str(row.get(k) or "")[:200] for k in ("id", "type", "meter", "version", "name", "make", "model", "generation",
                                                                "fuel", "body", "drive", "engine", "status", "url", "sha256")},
                     "years": {k: int(years[k]) for k in ("from", "to") if num(years.get(k))},
                     "power_kw": num(row.get("power_kw")), "battery_kwh": num(row.get("battery_kwh")),
                     "markets": [str(m)[:60] for m in row.get("markets", [])[:20]] if isinstance(row.get("markets"), list) else [],
                     "size": num(row.get("size")), "source": "registry",
                     "shape": kinds.kind(row.get("type"))["shape"]})
    return rows


def index(refresh: bool = False) -> list:
    base = url()
    if not base:
        return []
    with _lock:
        hit = _cache.get(base)
        if hit and not refresh and time.time() - hit[0] < 600:
            return hit[1]
    raw = fetch(base, MAX_INDEX)
    try:
        rows = check_index(json.loads(raw.decode("utf-8")))
    except (UnicodeDecodeError, ValueError, RecursionError) as exc:
        raise PackError("The registry's index is not valid JSON.") from exc
    with _lock:
        _cache[base] = (time.time(), rows)
    return rows


def find(pack_id: str) -> dict:
    if not url():
        raise PackError("No vehicle registry is set up. Set OPENGARAGE_REGISTRY_URL, or install a pack from a zip file.")
    rows = [r for r in index() if r["id"] == pack_id]
    if not rows:
        raise PackError(f"The registry has no pack '{pack_id}'.")
    return max(rows, key=lambda r: packs.version_key(r["version"]))


def download(row: dict) -> dict:
    """The files of a registry pack, after the checksum and full validation."""
    base = url()
    link = urllib.parse.urljoin(base, row["url"])
    data = fetch(link, packs.LIMITS["zip"], origin=_origin(base))
    if packs.checksum(data) != row["sha256"]:
        raise PackError(f"{row['id']} does not match its checksum in the index, so it was not installed.")
    files = packs.read_zip(data)
    packs.require_valid(files, row["id"])
    version = json.loads(files["vehicle.json"])["version"]
    if version != row["version"]:
        raise PackError(f"{row['id']}: the index says {row['version']} but the pack says {version}.")
    return files
