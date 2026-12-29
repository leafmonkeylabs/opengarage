"""Modifications: parts, looks, builds, what is fitted, and the estimate."""
import json
import shutil
import struct
import subprocess
import unittest

from .support import F30, HONDA, LEAF, ROOT, GarageCase, add, change, create, pack_files  # first: it points away from a real garage

from garage import cli_mods, fleet, mods, modslots, packs, perf, store


def glb(head=None, magic=b"glTF"):
    text = json.dumps({"asset": {"version": "2.0"}, **(head or {})}).encode()
    text += b" " * (-len(text) % 4)
    return magic + struct.pack("<II", 2, 20 + len(text)) + struct.pack("<II", len(text), 0x4E4F534A) + text


class Slots(GarageCase):
    def slots(self, vid):
        with store.acting_on(vid):
            db = store.load()
            return mods.slots(db), mods.samples(db), db

    def test_slots_follow_the_vehicle(self):
        car, _, _ = self.slots(add(F30, "bmw"))
        leaf, _, _ = self.slots(add(LEAF, "leaf"))
        bike, _, _ = self.slots(add(HONDA, "bike"))
        self.assertTrue({"exhaust", "turbo", "engine_tune", "rear_spoiler"} <= set(car))
        self.assertFalse({"exhaust", "turbo", "intake"} & set(leaf))
        self.assertEqual(leaf["engine_tune"]["name"], "Motor software")
        self.assertTrue({"luggage", "guards", "screen", "exhaust"} <= set(bike))
        self.assertFalse({"rear_spoiler", "window_tint", "bonnet", "turbo"} & set(bike))

    def test_a_vehicle_without_a_shape_still_has_parts_and_builds(self):
        create(type="tractor", model="Field", fuel="diesel", meter="hours")
        db = store.load()
        self.assertIn("extra", mods.slots(db))
        self.assertFalse([s for s in mods.samples(db) if (s["look"] or {}).get("generator")])
        self.cli("mod", "add", "Front loader", "--slot", "extra", "--price", "3000", "--currency", "EUR")
        self.cli("build", "add", "Farm", "--mods", "MOD-001")
        self.assertIn("Farm", self.cli("build", "list"))
        self.cli("build", "stats", "BLD-001")

    def test_every_sample_is_a_look_we_accept(self):
        seen = set()
        for pack, vid in ((F30, "a"), (LEAF, "b"), (HONDA, "c")):
            _, samples, db = self.slots(add(pack, vid))
            for s in samples:
                with self.subTest(s["id"]):
                    self.assertEqual(mods.check_look(db, s["look"]), s["look"])
                    self.assertNotIn("price", {k for k, v in s.items() if v})
                    seen.add(s["id"])
        self.assertTrue({s["id"] for s in modslots.SAMPLES} <= seen)


class Parts(GarageCase):
    def setUp(self):
        super().setUp()
        self.cli("setup", "--pack", F30)

    def bad(self, message, *argv):
        self.assertRegex(self.cli("mod", "add", "X", "--slot", "wheels", *argv, ok=False), message)

    def test_add_change_and_remove(self):
        look = {"generator": "wheel", "style": "twin", "spokes": 5, "colour": "#101114", "finish": "satin"}
        m = self.cli_json("mod", "add", "Alloys", "--slot", "wheels", "--price", "900", "--currency", "usd", "--look", json.dumps(look))
        self.assertEqual((m["id"], m["price"], m["currency"], m["look"], m["fit"]), ("MOD-001", 900, "USD", look, "check"))
        self.cli("mod", "update", "MOD-001", "--fit", "confirmed")
        self.assertIn("Alloys", self.cli("mod", "list", "--slot", "wheels"))
        self.cli("build", "add", "One", "--mods", "MOD-001,try-lip")
        self.cli("mod", "fit", "MOD-001")
        self.cli("mod", "rm", "MOD-001")
        db = store.load()
        self.assertEqual((db["mods"], db["fitted"]["mods"], list(db["builds"][0]["mods"])), ([], {}, ["front_lip"]))

    def test_refused(self):
        self.bad("web address", "--url", "javascript:alert(1)")
        self.bad("(?i)look", "--look", '{"colour": "red; background: url(x)"}')
        self.bad("does not take", "--look", '{"generator": "wheel", "script": 1}')
        self.bad(".", "--look", '{"generator": "nope"}')
        self.bad(".", "--look", '{"shapes": [{"type": "box", "size": [NaN, 1, 1]}]}')
        self.bad(".", "--look", '{"shapes": [{"type": "box", "size": [1e9, 1, 1]}]}')
        self.bad(".", "--look", '{"shapes": %s}' % json.dumps([{"type": "sphere", "r": 1}] * 401))
        self.bad(".", "--look", "[" * 5000)
        self.bad("basis", "--perf", '{"power_kw": 10}')
        self.bad("does not take", "--perf", '{"nitrous": 10, "basis": "maker"}')
        self.assertIn("slot", self.cli("mod", "add", "X", "--slot", "warp_drive", ok=False))
        self.cli("mod", "update", "try-lip", "--name", "Mine", ok=False)
        self.assertEqual(store.load()["mods"], [])

    def test_a_shape_is_refused_where_it_cannot_go(self):
        with store.acting_on(add(HONDA, "bike")):
            with self.assertRaises(store.GarageError):
                mods.check_look(store.load(), {"generator": "diffuser"})

    def test_uploaded_models(self):
        def upload(name, data):
            with store.edit() as db:
                return store.add_document(db, name, data=data, category="model")["id"]
        good = upload("wing.glb", glb())
        self.cli("mod", "add", "Wing", "--slot", "extra", "--look", json.dumps({"model": good, "at": [0, 1, 0]}))
        row = mods.snapshot(store.load())["mods"][0]
        self.assertTrue(row["look"]["model_url"].startswith("/files/"))
        for name, data, why in (("a.glb", b"not a model at all....", "valid"), ("b.glb", glb({"extensionsRequired": ["KHR_draco_mesh_compression"]}), "compression"),
                                ("c.glb", glb({"buffers": [{"uri": "https://example.com/x.bin"}]}), "other files"), ("d.txt", glb(), "not a .glb")):
            with self.subTest(name):
                self.bad(why, "--look", json.dumps({"model": upload(name, data)}))
        self.cli("doc", "rm", good)
        self.assertIsNone(store.load()["mods"][0]["look"])

    def test_a_server_never_opens_a_named_file(self):
        secret = self.tmp / "secret.json"
        secret.write_text('{"colour": "#123456"}')
        self.assertNotIn("123456", self.cli("mod", "add", "X", "--slot", "wheels", "--look", f"@{secret}", ok=False, via="remote"))
        self.assertEqual(cli_mods.inline_files(["mod", "add", "X", "--look", f"@{secret}", "--notes", "@me"]),
                         ["mod", "add", "X", "--look", secret.read_text(), "--notes", "@me"])


class Builds(GarageCase):
    def setUp(self):
        super().setUp()
        self.cli("setup", "--pack", F30)
        self.cli("mod", "add", "Alloys", "--slot", "wheels", "--price", "900", "--currency", "USD")
        self.cli("mod", "add", "Tune", "--slot", "engine_tune", "--price", "450", "--currency", "EUR", "--perf", '{"power_hp": 30, "basis": "seller"}')

    def test_one_part_per_slot_and_no_mixed_money(self):
        self.assertIn("Two parts", self.cli("build", "add", "Two", "--mods", "try-wheel-five,try-wheel-mesh", ok=False))
        self.cli("build", "add", "Both", "--mods", "MOD-001,MOD-002,try-lip", "--colour", "paint=#0f4c9c:metallic")
        total = mods.snapshot(store.load())["builds"][0]["total"]
        self.assertEqual(total, {"by_currency": {"USD": 900, "EUR": 450}, "unpriced": 0})
        self.assertIn("already", self.cli("build", "add", "both", ok=False))
        self.cli("build", "add", "Bad", "--colour", "paint=blue", ok=False)
        self.cli("build", "add", "Bad", "--colour", "suspension=#112233", ok=False)

    def test_show_on_the_dashboard(self):
        self.cli("build", "add", "Both", "--mods", "MOD-001")
        self.cli("build", "display", "BLD-001", "--slot", "wheels", "--note", "look")
        room = store.load()["showroom"]
        self.assertEqual((room["build"], room["slot"], room["note"]), ("BLD-001", "wheels", "look"))
        self.cli("build", "display", "MOD-002")
        self.assertNotEqual(store.load()["showroom"]["id"], room["id"])

    def test_addresses(self):
        self.serve()
        at = f"/api/v/{fleet.index()['vehicles'][0]['id']}"
        self.assertEqual(self.http("POST", f"{at}/builds", {"name": "Web", "mods": {"wheels": "MOD-001"}})[0], 201)
        self.assertEqual(self.http("PUT", f"{at}/fitted/wheels", {"mod": "MOD-001"})[0], 200)
        self.assertEqual(self.http("PUT", f"{at}/fitted/wheels", {"mod": "MOD-002"})[0], 400)
        self.assertEqual(self.http("PUT", f"{at}/standard", {"weight_kg": 1450})[0], 200)
        state = self.http("GET", f"{at}/state")[2]["modding"]
        self.assertEqual((state["fitted"]["mods"], state["standard"]["weight_kg"], len(state["builds"])), ({"wheels": "MOD-001"}, 1450, 1))
        self.assertTrue(self.http("GET", f"{at}/catalog")[2]["modding"]["slots"])

    def test_archived_vehicles_do_not_change(self):
        vid = fleet.index()["vehicles"][0]["id"]
        self.cli("vehicle", "archive", vid)
        self.assertIn("archived", self.cli("--vehicle", vid, "build", "add", "No", ok=False))


class Estimate(GarageCase):
    ST = {"power_kw": 100, "torque_nm": 220, "weight_kg": 1450, "zero_to_100": 9.1, "top_speed": 210, "moves": True, "cda": 0.68, "share": 0.55}

    def test_standard_is_100(self):
        out = perf.estimate(self.ST, [])
        self.assertEqual((set(out["scales"].values()), out["rating"], out["zero_to_100"], out["top_speed"]), ({100}, 100, 9.1, 210))

    def test_directions(self):
        out = perf.estimate(self.ST, [{"perf": {"power_kw": 20, "torque_nm": 50}}, {"perf": {"weight_kg": -50, "brake": 8}}])
        self.assertLess(out["zero_to_100"], 9.1)
        self.assertGreater(out["top_speed"], 210)
        self.assertEqual((out["power_kw"], out["scales"]["braking"]), (120, 108))

    def test_nothing_is_made_up(self):
        out = perf.estimate({**self.ST, "weight_kg": None, "zero_to_100": None}, [{"perf": {"power_kw": 20}}])
        self.assertEqual((out["scales"]["acceleration"], out["zero_to_100"], out["weight_kg"], out["kw_per_tonne"]), (None,) * 4)

    def test_pack_figures(self):
        good = change(pack_files(LEAF), performance={"weight_kg": 1500, "top_speed": 144})
        self.assertFalse(packs.validate(good).errors)
        self.assertTrue(packs.validate(change(pack_files(LEAF), performance={"weight_kg": "heavy"})).errors)
        self.assertTrue(packs.validate(change(pack_files(LEAF), performance={"top_speed": 9000})).errors)

    @unittest.skipUnless(shutil.which("node"), "needs node")
    def test_the_page_does_the_same_sum(self):
        cases = []
        for st in (self.ST, {**self.ST, "weight_kg": None}, {**self.ST, "torque_nm": None, "power_kw": 35, "weight_kg": 190, "cda": 0.45, "share": 0.85},
                   {**self.ST, "power_kw": 4, "torque_nm": 20, "weight_kg": 600}, {**self.ST, "moves": False}, {**self.ST, "power_kw": None}):
            for parts in ([], [{"perf": {"power_kw": 22, "torque_nm": 60}}], [{"perf": {"weight_kg": -30, "grip": 5, "brake": 7}}, {"perf": {"fade": 40, "traction": 10}}, {"perf": None}],
                          [{"perf": {"power_kw": -500}}]):
                cases.append([st, parts])
        code = (f"import {{ estimate }} from {json.dumps((ROOT / 'web/js/perf.js').as_uri())};"
                f"console.log(JSON.stringify({json.dumps(cases)}.map(([s, p]) => estimate(s, p))));")
        done = subprocess.run(["node", "--input-type=module", "-e", code], capture_output=True, text=True)
        self.assertEqual(done.returncode, 0, done.stderr)
        for case, page in zip(cases, json.loads(done.stdout)):
            with self.subTest(case):
                self.assertEqual(perf.estimate(*case), page)


if __name__ == "__main__":
    unittest.main()
