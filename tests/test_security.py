"""Packs and registries are untrusted. So is anyone who can reach the server."""
import io
import json
import os
import shutil
import stat
import subprocess
import threading
import unittest
import zipfile
from http.server import BaseHTTPRequestHandler, HTTPServer

from garage import packops, packs, registry, store
from garage.packs import PackError
from scripts import build_index
from tests.support import F30, HONDA, ROOT, GarageCase, change, pack_files, add


def zipped(entries):
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zf:
        for name, data in entries:
            zf.writestr(name, data)
    return out.getvalue()


class Zips(GarageCase):
    def setUp(self):
        super().setUp()
        self.good = list(pack_files(HONDA).items())

    def refused(self, entries, text=""):
        with self.assertRaises(PackError) as got:
            packops.install_files(packs.read_zip(entries if isinstance(entries, bytes) else zipped(entries)))
        self.assertIn(text, str(got.exception))
        self.assertEqual(store.library().local_ids(), [])

    def test_paths_that_leave_the_folder(self):
        for name in ("../evil.md", "knowledge/../../evil.md", "/etc/evil.md", "C:/evil.md", "knowledge\\..\\evil.md", "a/./b.md"):
            with self.subTest(name):
                self.refused(self.good + [(name, b"x")], "unsafe path")
        self.assertFalse(list(self.tmp.rglob("evil*")))

    def test_symlink(self):
        link = zipfile.ZipInfo("knowledge/link.md")
        link.create_system, link.external_attr = 3, (stat.S_IFLNK | 0o777) << 16
        self.refused(self.good + [(link, "/etc/passwd")], "symbolic link")

    def test_code_and_unknown_files(self):
        for name in ("setup.py", "vehicle.js", "knowledge/page.html", "knowledge/sub/a.md", "icon.svg"):
            with self.subTest(name):
                self.refused(self.good + [(name, b"x")])

    def test_too_big_and_bombs(self):
        self.refused(self.good + [("knowledge/big.md", b"a" * (packs.LIMITS["md"] + 1))])
        self.refused(self.good + [(f"knowledge/n{i}.md", b"# a\n") for i in range(packs.LIMITS["files"] + 5)])
        self.refused(b"\0" * (packs.LIMITS["zip"] + 1), "too big")
        bomb = zipped(self.good + [("knowledge/bomb.md", b"0" * (30 * packs.MB))])
        self.assertLess(len(bomb), packs.MB)
        self.refused(bomb)

    def test_a_lying_size_header(self):
        raw = bytearray(zipped(self.good + [("knowledge/bomb.md", b"0" * (5 * packs.MB))]))
        at = raw.rindex(b"PK\x01\x02")
        raw[at + 24:at + 28] = (10).to_bytes(4, "little")
        self.refused(bytes(raw))

    def test_garbage(self):
        self.refused(b"PK not really")
        self.refused([("readme.md", b"x")], "vehicle.json")

    def test_id_can_not_point_elsewhere(self):
        for bad in ("../../x", "car/../x", "car/bmw/../../../x", "car/template/x"):
            with self.subTest(bad), self.assertRaises(PackError):
                packops.install_files(change(pack_files(HONDA), id=bad))


class Folders(GarageCase):
    def test_symlinks_in_a_folder(self):
        folder = self.tmp / "pack"
        shutil.copytree(packs.BUNDLED / HONDA, folder)
        os.symlink("/etc/passwd", folder / "knowledge" / "link.md")
        with self.assertRaisesRegex(PackError, "symbolic link"):
            packs.read_folder(folder)
        (folder / "knowledge" / "link.md").unlink()
        os.symlink("/etc", folder / "extra")
        with self.assertRaisesRegex(PackError, "symbolic link"):
            packs.read_folder(folder)


class Text(GarageCase):
    """Script injection, first line of defence: the validator."""

    def test_html_and_unsafe_links_in_articles(self):
        for text in ("<script>alert(1)</script>", "<img src=x onerror=alert(1)>", "[a](javascript:alert(1))", "[a](JaVaScRiPt:alert(1))",
                     "[a](data:text/html;base64,xx)", "[a]: javascript:alert(1)", "<iframe src='https://example.com'>"):
            with self.subTest(text):
                rep = packs.validate({**pack_files(HONDA), "knowledge/bad.md": f"# Bad\n\n{text}\n".encode()})
                self.assertIn("knowledge/bad.md", "\n".join(rep.errors))

    def test_html_and_links_in_json(self):
        self.assertTrue(packs.validate(change(pack_files(HONDA), name="<b onclick=x>Honda</b>")).errors)
        self.assertTrue(packs.validate(change(pack_files(HONDA), sources=[{"title": "x", "url": "javascript:alert(1)"}])).errors)

    @unittest.skipUnless(shutil.which("node"), "needs node")
    def test_the_page_drops_what_the_validator_misses(self):
        """Second line: the renderer itself, on text that was never validated."""
        work = self.tmp / "js"
        (work / "node_modules" / "marked").mkdir(parents=True)
        shutil.copy(ROOT / "web/vendor/marked.esm.js", work / "node_modules/marked/index.js")
        (work / "node_modules/marked/package.json").write_text('{"name": "marked", "type": "module", "main": "index.js"}')
        (work / "package.json").write_text('{"type": "module"}')
        for name in ("markdown.js", "state.js", "ui.js", "units.js"):
            shutil.copy(ROOT / "web/js" / name, work / name)
        bad = ["<script>alert(1)</script>", "<img src=x onerror=alert(1)>", "a <b onclick='x'>b</b>", "[a](javascript:alert(1))",
               "[a](&#106;avascript:alert(1))", "[a](vbscript:x)", "[a](data:text/html,x)", "![x](https://example.com/track.png)",
               '[a](https://example.com/"onmouseover="alert(1))', "<https://ok.example>", "<svg/onload=alert(1)>", "[a](//evil.example)"]
        (work / "run.mjs").write_text("import { toHtml } from './markdown.js';\n"
                                      f"console.log(JSON.stringify({json.dumps(bad)}.map((t) => toHtml(t, {{ articles: true }}))));")
        done = subprocess.run(["node", "run.mjs"], cwd=work, capture_output=True, text=True, timeout=60)
        self.assertEqual(done.returncode, 0, done.stderr)
        for source, html in zip(bad, json.loads(done.stdout)):
            with self.subTest(source):
                self.assertNotRegex(html, r"(?i)<(script|img|iframe|svg|b[ >])|href=\"(?!https?://|#/v/[a-z0-9-]+/knowledge/)|<[^>]*\"\s*on\w+=")


class _Files(BaseHTTPRequestHandler):
    files, seen = {}, []

    def do_GET(self):
        type(self).seen.append((self.path, dict(self.headers)))
        got = self.files.get(self.path)
        if isinstance(got, str):
            self.send_response(302)
            self.send_header("Location", got)
            self.end_headers()
            return
        self.send_response(200 if got is not None else 404)
        self.send_header("Content-Length", str(len(got or b"")))
        self.end_headers()
        self.wfile.write(got or b"")

    def log_message(self, *args):
        pass


class Registry(GarageCase):
    def setUp(self):
        super().setUp()
        self.out = self.tmp / "registry"
        self.index = build_index.build(packs.BUNDLED, self.out)
        self.httpd = HTTPServer(("127.0.0.1", 0), _Files)
        threading.Thread(target=self.httpd.serve_forever, args=(0.02,), daemon=True).start()
        self.addCleanup(self.httpd.server_close)
        self.addCleanup(self.httpd.shutdown)
        _Files.files = {"/" + p.relative_to(self.out).as_posix(): p.read_bytes() for p in self.out.rglob("*") if p.is_file()}
        _Files.seen = []
        self.base = f"http://127.0.0.1:{self.httpd.server_port}"
        os.environ.update(OPENGARAGE_REGISTRY_URL=self.base + "/index.json", OPENGARAGE_REGISTRY_ALLOW_PRIVATE="1")

    def row(self, **fields):
        row = next(r for r in self.index["packs"] if r["id"] == HONDA)
        row.update(fields)
        _Files.files["/index.json"] = json.dumps(self.index).encode()
        registry._cache.clear()
        return row

    def newer(self, version="9.0.0"):
        data = packs.write_zip(change(pack_files(HONDA), version=version), prefix=f"vehicles/{HONDA}/")
        _Files.files["/packs/new.zip"] = data
        self.row(version=version, url="packs/new.zip", sha256=packs.checksum(data))

    def test_index_holds_real_packs_only(self):
        ids = {r["id"] for r in self.index["packs"]}
        self.assertIn(F30, ids)
        self.assertFalse([i for i in ids if packs.is_template(i)])

    def test_install_and_update(self):
        self.assertEqual(packops.install(HONDA).source, "installed")
        add(HONDA)
        self.newer()
        self.assertIn("9.0.0", self.cli("pack", "search", "cb500f"))
        self.assertEqual(packops.check_update()["latest"], "9.0.0")
        self.assertTrue(packops.update()["updated"])
        self.assertEqual(store.load()["pack"]["version"], "9.0.0")
        sent = str(_Files.seen)
        self.assertNotIn("Cookie", sent)
        self.assertNotIn("Authorization", sent)

    def test_wrong_checksum(self):
        self.row(sha256="0" * 64)
        with self.assertRaisesRegex(PackError, "checksum"):
            packops.install(HONDA)
        self.assertEqual(store.library().local_ids(), [])

    def test_a_pack_that_claims_to_be_another(self):
        other = next(r for r in self.index["packs"] if r["id"] == F30)
        self.row(url=other["url"], sha256=other["sha256"])
        with self.assertRaises(PackError):
            packops.install(HONDA)

    def test_other_hosts_and_redirects(self):
        for link in ("https://example.org/x.zip", "//example.org/x.zip", "file:///etc/passwd", f"http://127.0.0.1:{self.httpd.server_port + 1}/x"):
            with self.subTest(link):
                self.row(url=link)
                with self.assertRaises(PackError):
                    packops.install(HONDA)
        _Files.files["/packs/away.zip"] = "http://169.254.169.254/latest/meta-data"
        self.row(url="packs/away.zip")
        with self.assertRaisesRegex(PackError, "another host"):
            packops.install(HONDA)

    def test_private_addresses_are_refused(self):
        del os.environ["OPENGARAGE_REGISTRY_ALLOW_PRIVATE"]
        for link in ("https://127.0.0.1/i.json", "https://localhost/i.json", "https://10.0.0.8/i.json", "https://192.168.1.1/i.json",
                     "https://169.254.169.254/i.json", "https://[::1]/i.json", "https://[::ffff:127.0.0.1]/i.json", "https://0.0.0.0/i.json",
                     "https://2130706433/i.json"):
            with self.subTest(link), self.assertRaisesRegex(PackError, "private|find"):
                registry.fetch(link, 1000)
        with self.assertRaisesRegex(PackError, "https"):
            registry.fetch(self.base + "/index.json", 1000)

    def test_oversized_download(self):
        with self.assertRaisesRegex(PackError, "big"):
            registry.fetch(self.base + "/index.json", 50)

    def test_a_broken_or_missing_registry_does_not_stop_the_app(self):
        _Files.files["/index.json"] = b"<html>"
        self.assertIsNotNone(packops.find("")["registry"]["error"])
        self.assertTrue(packops.find("cb500f")["packs"])
        self.httpd.shutdown()
        self.httpd.server_close()
        registry._cache.clear()
        self.assertTrue(packops.find("cb500f")["packs"])
        add(HONDA)
        del os.environ["OPENGARAGE_REGISTRY_URL"]
        found = packops.find("cb500f")
        self.assertEqual((found["registry"]["url"], found["registry"]["error"]), ("", None))
        self.assertIsNone(packops.check_update()["from"])
        self.assertIn("No vehicle registry", self.cli("pack", "install", "car/acme/none", ok=False))


class ServerFiles(GarageCase):
    """Commands sent to a server must not read or write files there."""

    def test_no_reading_or_writing_on_the_server(self):
        from tests.support import create
        create()
        secret, target = self.tmp / "secret.md", self.tmp / "written"
        secret.write_text("# TOP SECRET\n\nabc\n")
        for argv in (["pack", "article", "stolen", str(secret)], ["record", "add", "x", "--attach", str(secret)],
                     ["record", "add", "x", "--attac", str(secret)], ["doc", "add", str(secret)], ["export", "--out", str(target)],
                     ["export", "--ou", str(target)], [f"--json", "export", f"--out={target}"], ["pack", "validate", str(self.tmp)],
                     ["pack", "export", "--out", str(target)], ["pack", "publish", "--yes", "--out", str(target)],
                     ["pack", "install", str(self.tmp)], ["auth", "init"], ["serve"], ["push"]):
            with self.subTest(argv):
                self.assertNotIn("TOP SECRET", self.cli(*argv, ok=False))
        self.assertFalse(target.exists())
        self.assertEqual(store.load()["documents"], [])
