"""Sign-in for the garage: one owner account, browser sessions, API tokens and OAuth for AI agents.

Configuration (environment variables; locally they can also live in data/auth.json via `./opengarage auth init`):

  OPENGARAGE_USERNAME        the owner's user name
  OPENGARAGE_PASSWORD_HASH   from `./opengarage auth hash` (PBKDF2-SHA256; the password itself is never stored)
  OPENGARAGE_SECRET          a long random string that signs sessions and tokens (`./opengarage auth init` makes one)

With none of these set the server stays in the old local mode: no login, 127.0.0.1 only.

Everything is a signed token (HMAC-SHA256 with OPENGARAGE_SECRET), so no session table is needed:

  session   browser cookie, 30 days
  api       personal tokens for the CLI and agents (`ogg_…`); listed in the registry, revocable
  access    OAuth access token, 1 hour, tied to a grant in the registry
  refresh   OAuth refresh token, 90 days, rotated on use
  code      OAuth authorization code, 5 minutes, single use
  client    OAuth client id: the dynamic registration itself, signed (no client table)

The registry (named API tokens and OAuth grants) is one JSON document in the key-value store.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import time

from . import store

ITERATIONS = 600_000
SESSION_TTL = 30 * 86400
ACCESS_TTL = 3600
REFRESH_TTL = 90 * 86400
CODE_TTL = 300
COOKIE = "garage_session"


class AuthError(Exception):
    """Bad credentials or token."""


# ---------------------------------------------------------------- config

def _local_config() -> dict:
    try:
        raw = store.KV().get("auth-config") if not store.KV().hosted else None
        return json.loads(raw) if raw else {}
    except Exception:
        return {}


def config() -> dict:
    local = _local_config()
    return {
        "username": os.environ.get("OPENGARAGE_USERNAME") or local.get("username"),
        "password_hash": os.environ.get("OPENGARAGE_PASSWORD_HASH") or local.get("password_hash"),
        "secret": os.environ.get("OPENGARAGE_SECRET") or local.get("secret"),
    }


def enabled() -> bool:
    c = config()
    return bool(c["username"] and c["password_hash"] and c["secret"])


def misconfigured() -> str | None:
    """A message when the server is hosted but sign-in is not set up (so it must refuse everything)."""
    if enabled():
        if len(config()["secret"]) < 32:
            return "OPENGARAGE_SECRET must be at least 32 characters."
        return None
    from . import backend
    if backend.hosted():
        return ("Sign-in is not set up: set OPENGARAGE_USERNAME, OPENGARAGE_PASSWORD_HASH and OPENGARAGE_SECRET "
                "(run `./opengarage auth init` to make them).")
    return None


# ---------------------------------------------------------------- passwords

def hash_password(password: str) -> str:
    if len(password) < 10:
        raise AuthError("Use a password of at least 10 characters.")
    salt = secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, ITERATIONS)
    return f"pbkdf2_sha256:{ITERATIONS}:{_b64(salt)}:{_b64(dk)}"      # no $, which .env files and Compose expand


def check_password(username: str, password: str) -> bool:
    c = config()
    if not c["username"] or not c["password_hash"]:
        return False
    try:
        algo, iters, salt, want = c["password_hash"].split(":")
        assert algo == "pbkdf2_sha256"
        dk = hashlib.pbkdf2_hmac("sha256", password.encode(), _unb64(salt), int(iters))
    except Exception:
        return False
    user_ok = hmac.compare_digest(username.strip().lower().encode(), c["username"].strip().lower().encode())
    return hmac.compare_digest(_b64(dk), want) and user_ok


MAX_FAILS = 8          # per 15 minutes, per IP address and per user name


def login(username: str, password: str, ip: str) -> str:
    """Check a user name and password; return the canonical user name."""
    if not enabled():
        raise AuthError("Sign-in is not set up on this server.")
    keys = [f"fail:ip:{ip}", f"fail:user:{(username or '').strip().lower()[:64]}"]
    kv = store.KV()
    if any(kv.count(k) >= MAX_FAILS for k in keys):
        raise AuthError("Too many failed sign-ins. Wait 15 minutes and try again.")
    if not check_password(username or "", password or ""):
        for k in keys:
            kv.incr(k, 900)
        raise AuthError("Wrong user name or password.")
    return config()["username"]


# ---------------------------------------------------------------- signed tokens

def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _key(kind: str) -> bytes:
    secret = config()["secret"] or ""
    return hmac.new(secret.encode(), f"garage/{kind}".encode(), hashlib.sha256).digest()


def sign(kind: str, payload: dict, ttl: int | None = None, prefix: str = "") -> str:
    body = dict(payload, k=kind, iat=int(time.time()))
    if ttl:
        body["exp"] = int(time.time()) + ttl
    data = _b64(json.dumps(body, separators=(",", ":")).encode())
    mac = _b64(hmac.new(_key(kind), data.encode(), hashlib.sha256).digest())
    return f"{prefix}{data}.{mac}"


def unsign(kind: str, token: str, prefix: str = "") -> dict:
    if not enabled() or not token or not token.startswith(prefix):
        raise AuthError("Invalid token.")
    try:
        data, mac = token[len(prefix):].split(".")
    except ValueError as exc:
        raise AuthError("Invalid token.") from exc
    want = _b64(hmac.new(_key(kind), data.encode(), hashlib.sha256).digest())
    if not hmac.compare_digest(want, mac):
        raise AuthError("Invalid token.")
    body = json.loads(_unb64(data))
    if body.get("k") != kind:
        raise AuthError("Invalid token.")
    if body.get("exp") and body["exp"] < time.time():
        raise AuthError("Token expired.")
    return body


# ---------------------------------------------------------------- registry (API tokens, OAuth grants)

def _registry() -> dict:
    raw = store.KV().get("auth")
    reg = json.loads(raw) if raw else {}
    reg.setdefault("tokens", {})
    reg.setdefault("grants", {})
    return reg


def _save_registry(reg: dict) -> None:
    store.KV().set("auth", json.dumps(reg, indent=2))


def create_api_token(name: str, user: str) -> tuple[str, dict]:
    with store.KV().lock("auth"):
        reg = _registry()
        tid = secrets.token_hex(6)
        meta = {"id": tid, "name": (name or "token").strip()[:80], "user": user,
                "created": store.now(), "last_used": None}
        reg["tokens"][tid] = meta
        _save_registry(reg)
    return sign("api", {"sub": user, "tid": tid}, prefix="ogg_"), meta


def list_access() -> dict:
    reg = _registry()
    return {"tokens": sorted(reg["tokens"].values(), key=lambda t: t["created"]),
            "grants": sorted(({k: v for k, v in g.items() if k != "refresh"} for g in reg["grants"].values()),
                             key=lambda g: g["created"])}


def revoke(item_id: str) -> dict:
    with store.KV().lock("auth"):
        reg = _registry()
        hit = reg["tokens"].pop(item_id, None) or reg["grants"].pop(item_id, None)
        if not hit:
            raise AuthError(f"No token or connected app with id {item_id}.")
        _save_registry(reg)
    return hit


def _touch(kind: str, item_id: str) -> None:
    """Record last use at most once an hour (keeps writes rare)."""
    try:
        reg = _registry()
        item = reg[kind].get(item_id)
        if item and (item.get("last_used") or "") < store.now()[:13]:
            with store.KV().lock("auth"):
                reg = _registry()
                if item_id in reg[kind]:
                    reg[kind][item_id]["last_used"] = store.now()[:16]
                    _save_registry(reg)
    except Exception:
        pass


# ---------------------------------------------------------------- verifying a request

def session_cookie(user: str) -> str:
    return sign("session", {"sub": user}, SESSION_TTL)


def user_from_session(cookie_value: str) -> str | None:
    try:
        return unsign("session", cookie_value)["sub"]
    except Exception:
        return None


def user_from_bearer(token: str) -> tuple[str, str]:
    """(user, how) for a personal API token or an OAuth access token."""
    if token.startswith("ogg_"):
        body = unsign("api", token, prefix="ogg_")
        if body["tid"] not in _registry()["tokens"]:
            raise AuthError("This token was revoked.")
        _touch("tokens", body["tid"])
        return body["sub"], "token"
    body = unsign("access", token, prefix="oga_")
    if body["gid"] not in _registry()["grants"]:
        raise AuthError("Access for this app was revoked.")
    return body["sub"], "oauth"


# ---------------------------------------------------------------- OAuth 2.1 (for MCP clients)

def register_client(meta: dict) -> dict:
    uris = meta.get("redirect_uris")
    if not isinstance(uris, list) or not uris or len(uris) > 10:
        raise AuthError("redirect_uris must be a list of 1-10 URLs.")
    for uri in uris:
        if not isinstance(uri, str) or not valid_redirect(uri):
            raise AuthError(f"Redirect URI not allowed: {uri}")
    name = str(meta.get("client_name") or "AI agent")[:80]
    client_id = sign("client", {"r": uris, "n": name}, prefix="ogc_")
    return {"client_id": client_id, "client_name": name, "redirect_uris": uris,
            "client_id_issued_at": int(time.time()), "token_endpoint_auth_method": "none",
            "grant_types": ["authorization_code", "refresh_token"], "response_types": ["code"]}


def valid_redirect(uri: str) -> bool:
    from urllib.parse import urlparse
    u = urlparse(uri)
    if u.fragment:
        return False
    if u.scheme == "https" and u.netloc:
        return True
    if u.scheme == "http" and u.hostname in ("localhost", "127.0.0.1", "::1"):
        return True
    # native apps register custom schemes (cursor://, vscode://, claude://)
    import re
    return bool(re.fullmatch(r"[a-z][a-z0-9+.-]{1,40}", u.scheme or "")) and u.scheme not in (
        "http", "https", "javascript", "data", "file", "blob", "about", "vbscript")


def client(client_id: str) -> dict:
    body = unsign("client", client_id, prefix="ogc_")
    return {"redirect_uris": body["r"], "name": body["n"]}


def issue_code(client_id: str, redirect_uri: str, challenge: str, user: str, resource: str) -> str:
    return sign("code", {"c": hashlib.sha256(client_id.encode()).hexdigest()[:24], "ru": redirect_uri,
                         "pk": challenge, "sub": user, "res": resource,
                         "j": secrets.token_hex(8)}, CODE_TTL, prefix="ogo_")


def exchange_code(code: str, client_id: str, redirect_uri: str, verifier: str) -> dict:
    body = unsign("code", code, prefix="ogo_")
    if body["c"] != hashlib.sha256(client_id.encode()).hexdigest()[:24] or body["ru"] != redirect_uri:
        raise AuthError("The code was issued to a different client or redirect URI.")
    want = _b64(hashlib.sha256((verifier or "").encode()).digest())
    if not verifier or not hmac.compare_digest(want, body["pk"]):
        raise AuthError("PKCE check failed.")
    if not store.KV().set_once(f"code:{body['j']}", CODE_TTL + 60):
        raise AuthError("That code was already used.")
    name = client(client_id)["name"]
    with store.KV().lock("auth"):
        reg = _registry()
        gid = secrets.token_hex(6)
        reg["grants"][gid] = {"id": gid, "name": name, "user": body["sub"], "created": store.now(),
                              "last_used": None, "refresh": None}
        tokens = _tokens(reg, gid, body["sub"])
        _save_registry(reg)
    return tokens


def refresh(refresh_token: str) -> dict:
    body = unsign("refresh", refresh_token, prefix="ogr_")
    with store.KV().lock("auth"):
        reg = _registry()
        grant = reg["grants"].get(body["gid"])
        if not grant:
            raise AuthError("Access for this app was revoked.")
        if grant.get("refresh") != body["j"]:
            # an old refresh token came back: treat as stolen and revoke the grant
            reg["grants"].pop(body["gid"], None)
            _save_registry(reg)
            raise AuthError("Refresh token reused; access revoked. Connect the app again.")
        tokens = _tokens(reg, body["gid"], body["sub"])
        grant["last_used"] = store.now()[:16]
        _save_registry(reg)
    return tokens


def _tokens(reg: dict, gid: str, user: str) -> dict:
    jti = secrets.token_hex(8)
    reg["grants"][gid]["refresh"] = jti
    return {"access_token": sign("access", {"sub": user, "gid": gid}, ACCESS_TTL, prefix="oga_"),
            "token_type": "Bearer", "expires_in": ACCESS_TTL,
            "refresh_token": sign("refresh", {"sub": user, "gid": gid, "j": jti}, REFRESH_TTL, prefix="ogr_"),
            "scope": "garage"}


# ---------------------------------------------------------------- local set-up helper

def init_local(username: str, password: str) -> dict:
    """Write a local sign-in config (data/auth-config.json). Returns the values for hosting too."""
    values = {"username": username.strip(), "password_hash": hash_password(password),
              "secret": secrets.token_urlsafe(48)}
    if not store.KV().hosted:
        store.KV().set("auth-config", json.dumps(values, indent=2))
        os.chmod(store.DATA / "auth-config.json", 0o600)
    return values
