"""Checks a pack must pass before it is used."""
import json
import shutil
import tempfile
import unittest
from pathlib import Path

from garage import makepack, packs
from tests.support import F30, HONDA, LEAF, GarageCase, change, create, pack_files
from garage import store


def errors(files, expect=None):
    return "\n".join(packs.validate(files, expect).errors)


class Bundled(unittest.TestCase):
    def test_every_bundled_pack_is_valid(self):
        ids = [p.parent.relative_to(packs.BUNDLED).as_posix() for p in packs.BUNDLED.glob("*/*/*/vehicle.json")]
        self.assertGreaterEqual(len(ids), 14)
        for pack_id in ids:
            with self.subTest(pack_id):
                self.assertEqual(errors(pack_files(pack_id), pack_id), "")

    def test_files_saved_on_windows_are_read_the_same(self):
        """Notepad and git on Windows change line endings; Notepad can also add a byte-order mark."""
        with tempfile.TemporaryDirectory() as tmp:
            copy = Path(tmp) / "pack"
            shutil.copytree(packs.BUNDLED / HONDA, copy)
            for path in [*copy.rglob("*.md"), *copy.rglob("*.json")]:
                path.write_bytes(b"\xef\xbb\xbf" + path.read_bytes().replace(b"\r\n", b"\n").replace(b"\n", b"\r\n"))
            self.assertEqual(packs.read_folder(copy), packs.read_folder(packs.BUNDLED / HONDA))

    def test_bundled_packs_hold_nothing_that_looks_personal(self):
        for pack_id in (F30, LEAF, HONDA):
            with self.subTest(pack_id):
                self.assertEqual(makepack.scan_private(pack_files(pack_id)), [])

    def test_starter_figures_have_sources(self):
        for pack_id in (LEAF, HONDA):
            info = json.loads(pack_files(pack_id)["vehicle.json"])
            self.assertEqual(info["status"], "starter")
            self.assertTrue(info["sources"] and all(s["url"].startswith("https://") for s in info["sources"]))

    def test_electric_packs_have_no_engine_parts(self):
        engine = {"engine", "turbo", "ignition", "exhaust", "fuel_tank", "oil_filter", "spark_plugs", "injectors"}
        for pack_id in (LEAF, "car/template/electric", "motorcycle/template/electric"):
            ids = {p["id"] for p in json.loads(pack_files(pack_id)["parts.json"])["parts"]}
            self.assertEqual(ids & engine, set(), pack_id)

    def test_motorcycles_have_no_car_parts(self):
        for pack_id in (HONDA, "motorcycle/template/petrol-chain"):
            ids = {p["id"] for p in json.loads(pack_files(pack_id)["parts.json"])["parts"]}
            self.assertFalse([i for i in ids if "door" in i or "windscreen" == i or i.endswith(("_fl", "_fr", "_rl", "_rr"))], pack_id)


class Rejected(unittest.TestCase):
    def setUp(self):
        self.files = pack_files()

    def test_missing_and_broken_files(self):
        for name in packs.REQUIRED:
            self.assertIn(name, errors({k: v for k, v in self.files.items() if k != name}))
        self.assertIn("vehicle.json", errors({**self.files, "vehicle.json": b"{ not json"}))
        self.assertIn("vehicle.json", errors({**self.files, "vehicle.json": b"[1, 2]"}))
        self.assertTrue(errors({**self.files, "vehicle.json": b'{"a":' * 100000}))

    def test_identity(self):
        self.assertIn("type", errors(change(self.files, type="Car!")))
        self.assertIn("id", errors(change(self.files, id="../../etc")))
        self.assertIn("version", errors(change(self.files, version="1.0")))
        self.assertIn("schema", errors(change(self.files, schema=99)))
        self.assertIn("licence", errors(change(self.files, licence="All rights reserved")))
        self.assertTrue(errors(self.files, "car/bmw/other"))

    def test_the_message_names_the_field_and_the_range(self):
        info = json.loads(self.files["vehicle.json"])
        text = errors(change(self.files, dimensions={**info["dimensions"], "length": 4.6}))
        self.assertIn("length", text)
        self.assertIn("mm", text)

    def test_parts_and_schedule_refer_to_things_that_exist(self):
        parts = json.loads(self.files["parts.json"])
        parts["parts"][0]["system"] = "nowhere"
        self.assertIn("nowhere", errors({**self.files, "parts.json": json.dumps(parts).encode()}))
        sched = json.loads(self.files["schedule.json"])
        sched["items"][0]["part"] = "no_such_part"
        self.assertIn("no_such_part", errors({**self.files, "schedule.json": json.dumps(sched).encode()}))

    def test_model_must_be_a_self_contained_glb_with_a_licence(self):
        self.assertIn("model.glb", errors({**self.files, "model.glb": b"not a glb"}))


class OtherKinds(GarageCase):
    def test_unknown_type_works_without_a_3d_view(self):
        made = create(type="hovercraft", make="Test", model="Skimmer", meter="hours")
        self.assertEqual(made["id"], "hovercraft/test/skimmer-2020")
        snap = store.pack_status(store.load())
        self.assertIsNone(snap["shape"])
        parts = store.parts_catalog()["parts"]
        self.assertGreater(len(parts), 5)
        self.assertFalse([p["id"] for p in parts if "door" in p["id"] or "wheel" in p["id"]])
        self.cli("issue", "add", "Loose panel", "--part", parts[0]["id"])
        self.assertIn("Loose panel", self.cli("status"))

    def test_hours_based_interval(self):
        create(type="boat", make="Test", model="Tender")
        self.assertEqual(store.meter_kind(), "hours")
        self.cli("reading", "100")
        self.cli("record", "add", "Oil change", "--items", "oil_service", "--reading", "100")
        item = next(i for i in store.schedule_status(store.load()) if i["id"] == "oil_service")
        self.assertEqual(item["due_reading"], 200)
        self.assertEqual(item["state"], "ok")
        self.cli("reading", "201")
        item = next(i for i in store.schedule_status(store.load()) if i["id"] == "oil_service")
        self.assertEqual(item["state"], "overdue")
        text = self.cli("schedule")
        self.assertIn("200 h", text)
        self.assertNotIn(" km", text)

    def test_parts_follow_the_vehicle(self):
        ids = lambda: {p["id"] for p in store.parts_catalog()["parts"]}   # noqa: E731
        create(model="Front", drive="fwd", engine_layout="transverse", aspiration="natural")
        front = ids()
        self.garage("rear")
        create(model="Rear", drive="rwd", engine_layout="longitudinal", aspiration="turbo")
        rear = ids()
        self.assertNotIn("turbo", front)
        self.assertNotIn("propshaft", front)
        self.assertLessEqual({"turbo", "propshaft", "differential"}, rear)
