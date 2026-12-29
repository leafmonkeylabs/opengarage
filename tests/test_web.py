"""The web server: sign-in, setup over HTTP, headers and the MCP endpoint."""
import json
import os
import re
import shutil
import subprocess
import sys
import unittest

from garage import auth, mcp, packs, server, store
from tests.support import F30, HONDA, ROOT, SIGN_IN, GarageCase, add, pack_files


class SignIn(GarageCase):
    def start(self, host, **env):
        clean = {k: v for k, v in os.environ.items() if k not in SIGN_IN}
        return subprocess.run([sys.executable, str(ROOT / "opengarage"), "serve", "--host", host, "--port", "0"], cwd=self.tmp,
                              env={**clean, "OPENGARAGE_DATA": str(self.tmp / "x"), **env}, capture_output=True, text=True, timeout=20)

    def test_refuses_other_addresses_without_a_login(self):
        for host in ("0.0.0.0", "::", "192.168.1.20", "example.org"):
            with self.subTest(host):
                done = self.start(host)
                self.assertNotEqual(done.returncode, 0)
                self.assertIn("Refusing to listen", done.stderr + done.stdout)
        done = self.start("0.0.0.0", OPENGARAGE_USERNAME="only-a-name")
        self.assertNotEqual(done.returncode, 0)

    def test_local_mode_answers_only_to_local_names(self):
        self.serve()
        add(HONDA)
        self.assertEqual(self.http("GET", "/api/state")[0], 200)
        self.assertEqual(self.http("GET", "/api/state", host="evil.example")[0], 403)          # DNS rebinding
        self.assertEqual(self.http("POST", "/api/issues", {"title": "x"}, {"X-Garage": None})[0], 403)

    def test_everything_needs_a_sign_in_once_it_is_on(self):
        add(HONDA)
        user, password = self.turn_on_login()
        self.serve()
        for method, path in (("GET", "/api/state"), ("GET", "/api/setup"), ("GET", "/api/packs"), ("GET", "/api/pack/export"), ("GET", "/pack/model.glb"),
                             ("GET", "/files/x"), ("POST", "/api/pack/use"), ("POST", "/api/pack/install"), ("PUT", "/api/settings"),
                             ("POST", "/mcp"), ("POST", "/api/issues"), ("GET", "/api/export"),
                             ("GET", "/api/garage"), ("GET", "/api/rev"), ("GET", "/api/v/cb500f/state"), ("GET", "/files/cb500f/x"),
                             ("POST", "/api/vehicles"), ("POST", "/api/vehicles/cb500f/remove")):
            with self.subTest(path):
                self.assertEqual(self.http(method, path, {} if method != "GET" else None)[0], 401)
        self.assertEqual(self.http("POST", "/auth/login", {"username": user, "password": "wrong password"})[0], 400)
        status, head, _ = self.http("POST", "/auth/login", {"username": user, "password": password})
        self.assertEqual(status, 200)
        cookie = head["Set-Cookie"]
        self.assertIn("HttpOnly", cookie)
        self.assertRegex(cookie, "SameSite=(Lax|Strict)")
        me = {"Cookie": cookie.split(";")[0]}
        self.assertEqual(self.http("GET", "/api/state", headers=me)[0], 200)
        self.assertEqual(self.http("POST", "/api/issues", {"title": "x"}, {**me, "X-Garage": None})[0], 403)   # another site's form
        self.assertEqual(self.http("GET", "/api/state", headers={"Cookie": me["Cookie"][:-3] + "abc"})[0], 401)

    def test_guessing_is_limited(self):
        user, _ = self.turn_on_login()
        self.serve()
        for i in range(auth.MAX_FAILS):
            self.http("POST", "/auth/login", {"username": user, "password": f"guess number {i}"}, {"X-Forwarded-For": f"10.0.0.{i}"})
        _, _, body = self.http("POST", "/auth/login", {"username": "someone", "password": "guess again"}, {"X-Forwarded-For": "10.9.9.9"})
        self.assertIn("Too many", str(body))


class Setup(GarageCase):
    def setUp(self):
        super().setUp()
        self.serve()

    def test_choose_a_pack(self):
        self.assertEqual(self.http("GET", "/api/garage")[2]["vehicles"], [])
        self.assertEqual(self.http("GET", "/api/state")[0], 400)
        kinds = [t["id"] for t in self.http("GET", "/api/setup")[2]["types"]]
        self.assertLessEqual({"car", "motorcycle", "scooter", "van", "pickup", "boat", "other"}, set(kinds))
        found = self.http("GET", "/api/packs?type=motorcycle&text=honda")[2]["packs"]
        self.assertEqual([p["id"] for p in found], [HONDA])
        status, _, made = self.http("POST", "/api/vehicles", {"pack": HONDA, "nickname": "Red bike", "country": "US", "reading": "1000"})
        self.assertEqual((status, made["id"], made["settings"]["currency"]), (201, "red-bike", "USD"))
        self.assertEqual(self.http("GET", "/api/state")[2]["meter"]["value"], 1609)
        cat = self.http("GET", "/api/v/red-bike/catalog")[2]
        self.assertEqual(cat["shape"], "motorcycle")

    def test_create_download_and_install_the_zip(self):
        status, _, made = self.http("POST", "/api/vehicles", {"new": {"type": "motorcycle", "make": "Acme", "model": "One", "year_from": "2022",
                                                                       "fuel": "petrol", "wheelbase": "1400"}})
        self.assertEqual(status, 201, made)
        status, _, blob = self.http("GET", "/api/pack/download?contributor=tester")
        self.assertEqual(status, 200)
        files = packs.read_zip(blob)
        self.assertEqual(json.loads(files["vehicle.json"])["contributors"], [{"name": "tester"}])
        self.garage("two")
        status, _, got = self.http("POST", "/api/pack/install", blob, {"Content-Type": "application/zip"})
        self.assertIn(status, (200, 201), got)
        self.assertEqual(got["id"], "motorcycle/acme/one-2022")

    def test_a_bad_pack_gets_a_clear_answer(self):
        status, _, got = self.http("POST", "/api/pack/install", b"nonsense", {"Content-Type": "application/zip"})
        self.assertEqual((status, got["error"]), (400, "That is not a readable zip file."))

    def test_static_files_stay_in_the_web_folder(self):
        for path in ("/../garage/auth.py", "/%2e%2e/garage/auth.py", "/js/..%2f..%2fgarage/auth.py", "/files/..%2f..%2fauth.json"):
            with self.subTest(path):
                self.assertIn(self.http("GET", path)[0], (400, 403, 404))

    def test_the_page_forbids_other_scripts(self):
        _, head, page = self.http("GET", "/")
        csp = head["Content-Security-Policy"]
        self.assertIn("object-src 'none'", csp)
        self.assertNotIn("unsafe-inline", csp.split("script-src")[1].split(";")[0])
        self.assertEqual(len(re.findall(rb"<script(?![^>]*\bsrc=)", page)), 1)         # only the import map

    def test_vercel_sends_the_same_policy_and_routes(self):
        conf = json.loads((ROOT / "vercel.json").read_text())
        sent = [x["value"] for h in conf["headers"] for x in h["headers"] if x["key"] == "Content-Security-Policy"]
        self.assertEqual(sent, [server._page_policy((ROOT / "web/index.html").read_bytes())])
        routes = " ".join(r["source"] for r in conf["rewrites"])
        for path in ("/api/", "/auth/", "/oauth/", "/mcp", "/files/", "/pack/", "/manifest.webmanifest", "/.well-known/", "/calendar.ics"):
            self.assertIn(path, routes)


class Mcp(GarageCase):
    def call(self, method, **params):
        status, body = mcp.handle({"jsonrpc": "2.0", "id": 1, "method": method, "params": params})
        self.assertEqual(status, 200)
        self.assertNotIn("error", body, body)
        return body["result"]

    def tool(self, tool, **args):
        res = self.call("tools/call", name=tool, arguments=args)
        self.assertFalse(res["isError"], res)
        return res["content"][0]["text"]

    def test_tells_the_assistant_which_vehicle(self):
        self.assertIn("No vehicle is set up", self.call("initialize")["instructions"])
        self.cli("setup", "--pack", HONDA, "--country", "DE")
        text = self.call("initialize")
        self.assertIn("CB500F", text["instructions"])
        self.assertNotIn("car", re.sub("starting|care|card", "", text["instructions"]).split())
        self.assertEqual(text["serverInfo"]["title"], "OpenGarage")

    def test_every_tool_runs(self):
        self.cli("setup", "--pack", F30, "--country", "AU")
        args = {
            "search_knowledge": {"query": "oil"}, "read_knowledge": {"slug": "glossary"}, "part_info": {"id": "engine"},
            "show_on_vehicle": {"part": "engine", "note": "here"}, "tour": {"steps": [{"part": "engine", "note": "a"}]},
            "set_part_status": {"id": "engine", "status": "ok"}, "update_vehicle": {"fields": {"rego": "ABC123"}},
            "set_reading": {"reading": 50000}, "add_issue": {"title": "Leak", "part": "engine"}, "show_issue": {"id": "ISS-001"},
            "update_issue": {"id": "ISS-001", "severity": "low"}, "add_issue_note": {"id": "ISS-001", "text": "n"},
            "add_record": {"title": "Oil", "items": ["oil_service"], "reading": 50000}, "show_record": {"id": "REC-001"},
            "update_record": {"id": "REC-001", "cost": 10}, "resolve_issue": {"id": "ISS-001", "record": "REC-001"},
            "log_fuel": {"amount": 40, "reading": 50100}, "add_reminder": {"title": "Wash", "due": "2030-01-01"},
            "upload_document": {"name": "a.txt", "content_base64": "aGVsbG8="}, "read_document": {"id": "DOC-001"},
            "update_document": {"id": "DOC-001", "link": "REC-001"}, "add_note": {"text": "n"},
            "add_vehicle": None, "add_loan": {"lender": "Bank", "principal": 1000, "term_months": 12, "rate_pa": 5, "first_due": "2026-01-31",
                         "structure": "revolving"},
            "add_mod": {"name": "Alloys", "slot": "wheels", "price": 900, "currency": "EUR",
                        "look": {"generator": "wheel", "style": "mesh", "spokes": 10}, "perf": {"weight_kg": -4, "basis": "estimate"}},
            "show_mod": {"id": "MOD-001"}, "update_mod": {"id": "MOD-001", "fit": "likely"},
            "save_build": {"name": "Track", "mods": ["MOD-001", "try-lip"], "colours": {"paint": "#0f4c9c:metallic"}},
            "build_stats": {"id": "BLD-001"}, "show_build_on_vehicle": {"id": "BLD-001", "slot": "wheels", "note": "look"},
            "record_payment": {"amount": 100, "date": "2026-02-01"}, "finance_plan": {"months": 12},
            "tick_closing_step": None, "run_command": {"args": ["schedule", "set", "oil_service", "--every", "9000"]},
        }
        order = [t for t in args if args[t] is not None]
        for name in order + [t for t in mcp.TOOLS if t not in args]:
            with self.subTest(name):
                self.assertTrue(self.tool(name, **args.get(name, {})))
        steps = json.loads(self.tool("closing_steps"))["result"]
        step = (steps if isinstance(steps, list) else steps["steps"])[0]
        self.tool("tick_closing_step", loan="LN-001", step=str(step.get("id") or step.get("key") or 1))
        self.assertEqual({i["id"]: i for i in store.schedule_catalog()}["oil_service"]["interval_use"], 9000)

    def test_unknown_tool_and_method(self):
        self.assertIn("error", mcp.handle({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "nope"}})[1])
        self.assertIn("error", mcp.handle({"jsonrpc": "2.0", "id": 1, "method": "nope"})[1])


class WebFiles(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "needs node")
    def test_scripts_parse(self):
        for path in sorted((ROOT / "web").rglob("*.js")):
            if "vendor" not in path.parts:
                with self.subTest(path.name):
                    done = subprocess.run(["node", "--input-type=module", "--check"], input=path.read_text(encoding="utf-8"),
                                          capture_output=True, encoding="utf-8")
                    self.assertEqual(done.returncode, 0, done.stderr)

    @unittest.skipUnless(shutil.which("node"), "needs node")
    def test_offline_copies_are_kept_per_vehicle(self):
        run = """
const vm = await import('node:vm'), fs = await import('node:fs');
const saved = {}, on = {};
let net = (url) => new Response(JSON.stringify({ from: url }), { status: 200 });
const cache = { match: async (r) => saved[r.url]?.clone(), put: async (r, res) => { saved[r.url] = res; }, addAll: async () => {} };
const self = { addEventListener: (k, fn) => { on[k] = fn; }, location: { origin: 'http://x' }, clients: {}, skipWaiting() {} };
vm.runInNewContext(fs.readFileSync(process.argv[2], 'utf8'), { self, caches: { open: async () => cache, delete: async () => {} }, fetch: async (r) => net(r.url),
  URL, Response, Headers, setTimeout, clearTimeout, Promise, JSON, Error });
const ask = (path) => { let out = null; on.fetch({ request: { method: 'GET', url: 'http://x' + path, mode: 'cors' }, respondWith: (p) => { out = p; } }); return out; };
await ask('/api/v/leaf/state'); await ask('/api/garage');
net = () => { throw new Error('offline'); };
const leaf = await ask('/api/v/leaf/state'), f30 = await ask('/api/v/f30/state');
console.log(JSON.stringify([(await leaf.json()).from, leaf.headers.get('X-Garage-Offline') !== null, f30.status, (await ask('/api/garage')).status,
  ask('/api/v/leaf/export'), ask('/files/leaf/a.pdf'), ask('/api/rev')]));
"""
        done = subprocess.run(["node", "--input-type=module", "-", str(ROOT / "web/sw.js")], input=run, capture_output=True, text=True)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(json.loads(done.stdout), ["http://x/api/v/leaf/state", True, 503, 200, None, None, None])

    def test_every_part_has_a_shape_or_is_listed(self):
        """Parts in the car and motorcycle packs should be known to the 3D view."""
        spec = (ROOT / "web/js/car3d/spec.js").read_text()
        for pack_id in [F30, "car/nissan/leaf-ze1-40kwh"] + [f"car/template/{t}" for t in ("petrol-fwd", "petrol-rwd", "electric", "diesel-fwd", "hybrid-fwd")]:
            for part in json.loads(pack_files(pack_id)["parts.json"])["parts"]:
                with self.subTest(pack=pack_id, part=part["id"]):
                    self.assertRegex(spec, rf"\b{part['id']}\b")
