"""Shared by the tests: an empty garage in a temporary folder, and a server on a free port."""
import http.client
import json
import os
import shutil
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path

# Before the app is imported: never look at a real garage, sign-in or registry.
for key in list(os.environ):
    if key.startswith(("OPENGARAGE_", "KV_REST_", "UPSTASH_", "BLOB_", "TELEGRAM_", "CRON_", "VERCEL")):
        del os.environ[key]
_HOME = tempfile.mkdtemp(prefix="opengarage-test-home-")
os.environ.update(HOME=_HOME, XDG_CONFIG_HOME=_HOME + "/config", XDG_CACHE_HOME=_HOME + "/cache",
                  OPENGARAGE_DATA=_HOME + "/data", OPENGARAGE_QUIET="1")

from garage import auth, backend, cli, packops, packs, registry, server, store  # noqa: E402

unittest.addModuleCleanup(shutil.rmtree, _HOME, True)
ROOT = Path(__file__).resolve().parent.parent
F30, LEAF, HONDA = "car/bmw/3-series-f30-318i-lci", "car/nissan/leaf-ze1-40kwh", "motorcycle/honda/cb500f-2019"
SIGN_IN = ("OPENGARAGE_USERNAME", "OPENGARAGE_PASSWORD_HASH", "OPENGARAGE_SECRET")


class GarageCase(unittest.TestCase):
    """Each test starts with an empty garage of its own."""

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="opengarage-test-"))
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.addCleanup(self._env, dict(os.environ))
        self.garage("one")

    @staticmethod
    def _env(saved):
        os.environ.clear()
        os.environ.update(saved)

    def garage(self, name):
        """Switch to the garage called `name`; a new name is an empty one."""
        store.DATA = self.tmp / name
        backend._kv = backend._blobs = None
        registry._cache.clear()
        store.forget_loaded()
        return store.DATA

    def cli(self, *argv, ok=True, via="cli"):
        """Run a command as the server would, and return what it printed."""
        code, out, err = cli.run_captured(argv, via=via)
        if ok:
            self.assertEqual(code, 0, f"{argv}: {err or out}")
            return out
        self.assertNotEqual(code, 0, f"{argv} should have failed: {out}")
        return err or out

    def cli_json(self, *argv):
        return json.loads(self.cli(*argv, "--json"))

    def serve(self, host="127.0.0.1"):
        httpd = ThreadingHTTPServer((host, 0), server.Handler)
        httpd.daemon_threads = True
        threading.Thread(target=httpd.serve_forever, args=(0.02,), daemon=True).start()
        self.addCleanup(httpd.server_close)
        self.addCleanup(httpd.shutdown)
        self.port = httpd.server_address[1]
        return self.port

    def http(self, method, path, body=None, headers=None, host=None):
        """(status, headers, body); JSON bodies are encoded and decoded."""
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=20)
        head = {"X-Garage": "1", **(headers or {})}
        if host:
            head["Host"] = host
        if isinstance(body, (dict, list)):
            body, head["Content-Type"] = json.dumps(body), "application/json"
        try:
            conn.request(method, path, body, {k: v for k, v in head.items() if v is not None})
            res = conn.getresponse()
            raw = res.read()
        finally:
            conn.close()
        if "json" in (res.getheader("Content-Type") or ""):
            raw = json.loads(raw)
        return res.status, res.headers, raw

    def turn_on_login(self):
        """A made-up sign-in for this test. Returns (user, password)."""
        import secrets
        user, password = "tester", secrets.token_urlsafe(12)
        fast, auth.ITERATIONS = auth.ITERATIONS, 1000
        self.addCleanup(setattr, auth, "ITERATIONS", fast)
        os.environ.update(zip(SIGN_IN, (user, auth.hash_password(password), secrets.token_urlsafe(48))))
        return user, password


def pack_files(pack_id=F30):
    return packs.read_folder(packs.BUNDLED / pack_id)


def change(files, **fields):
    """A copy of the pack with some top-level fields of vehicle.json changed (None removes one)."""
    data = {**json.loads(files["vehicle.json"]), **fields}
    return {**files, "vehicle.json": json.dumps({k: v for k, v in data.items() if v is not None}).encode()}


def add(pack_id=F30, vid=None, **about):
    """Another vehicle in the garage. Returns its id."""
    return packops.add_vehicle(pack_id, vid=vid, **about)["id"]


def create(**fields):
    """A vehicle with a pack of its own, made from a template. Returns the pack."""
    base = {"type": "car", "make": "Acme", "model": "Runner", "year_from": 2020, "fuel": "petrol"}
    return packops.add_vehicle(None, {**base, **fields})["pack"]
