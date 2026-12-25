"""From an empty garage to a published pack, as a user would do it."""
import json
import zipfile

from garage import fleet, packops, packs, store
from tests.support import F30, HONDA, LEAF, GarageCase, add, change, create, pack_files


def bigger(files, version="9.0.0", **interval):
    """A newer version of a pack, with the oil service interval changed."""
    sched = json.loads(files["schedule.json"])
    sched["items"][0].update(interval or {"interval_km": 7000})
    return {**change(files, version=version), "schedule.json": json.dumps(sched).encode()}


class FreshStart(GarageCase):
    def setup_with(self, *argv):
        self.cli("setup", *argv)
        return store.load(), store.pack_status(store.load())

    def test_ready_made_packs(self):
        for name, pack_id, shape, country in (("f30", F30, "car", "AU"), ("leaf", LEAF, "car", "GB"), ("honda", HONDA, "motorcycle", "DE")):
            with self.subTest(pack_id):
                self.garage(name)
                self.assertEqual(fleet.index()["vehicles"], [])
                db, st = self.setup_with("--pack", pack_id, "--country", country)
                self.assertEqual((st["id"], st["shape"]), (pack_id, shape))
                self.assertEqual(store.settings_of(db)["distance"], "mi" if country == "GB" else "km")
                self.assertTrue(store.currency_of(db))
                self.assertIn(st["name"].split(" (")[0].split()[0], self.cli("status"))

    def test_nothing_is_assumed_before_setup(self):
        self.assertFalse(fleet.defaults()["currency"])
        self.assertFalse(fleet.defaults().get("country"))
        self.assertIn("setup", self.cli("status"))

    def test_create_export_validate_install_elsewhere(self):
        for name, args in (
                ("car", ["--type", "car", "--fuel", "petrol", "--body", "suv", "--drive", "awd"]),
                ("bike", ["--type", "motorcycle", "--fuel", "petrol"]),
                ("boat", ["--type", "boat", "--fuel", "diesel"])):
            with self.subTest(name):
                self.garage(name + "-a")
                self.setup_with("--new", "--make", "Acme", "--model", "Thing", "--year-from", "2021", "--country", "US", *args)
                from garage import makepack
                res = makepack.write_out(packops.export(), self.tmp / (name + "-out"))
                self.assertEqual(packs.validate(packs.read_folder(res["folder"])).errors, [])
                self.garage(name + "-b")
                chosen = packops.install_files(packs.read_zip(res["zip"].read_bytes()))
                self.cli("setup", "--pack", chosen.id, "--country", "US")
                st = store.pack_status(store.load())
                self.assertEqual((st["name"], st["type"]), ("Acme Thing", args[1]))
                self.assertGreater(len(store.schedule_catalog()), 5)

    def test_a_motorcycle_from_start_to_first_service(self):
        self.setup_with("--pack", HONDA, "--country", "US")
        self.cli("reading", "1000")
        self.assertEqual(round(store.meter(store.load())["value"]), 1609)         # typed in miles, kept in km
        ids = [i["id"] for i in store.schedule_catalog()]
        self.assertTrue([i for i in ids if "chain" in i])
        self.cli("record", "add", "Chain", "--items", next(i for i in ids if "chain" in i), "--reading", "1000")
        self.assertIn(" mi", self.cli("schedule"))

    def test_electric_fuel_log_counts_kwh(self):
        self.setup_with("--pack", LEAF, "--country", "NZ")
        self.cli("fuel", "add", "-l", "30", "-o", "1000", "--date", "2026-01-01")
        self.assertIn("kWh", self.cli("fuel", "add", "-l", "30", "-o", "1200", "--date", "2026-01-05"))


class OwnersChanges(GarageCase):
    def edit(self):
        self.cli("schedule", "set", "oil_service", "--every", "9000")
        self.cli("schedule", "set", "ceramic", "--name", "Ceramic coating", "--months", "12")
        with store.edit() as db:
            store.set_part_override(db, "engine", {"summary": "Mine has a new timing chain."})
        self.cli("details", "set", "vin=WBA00000000000000", "rego=TEST-123")
        self.cli("issue", "add", "Squeak", "--part", "engine")

    def check(self):
        items = {i["id"]: i for i in store.schedule_catalog()}
        self.assertEqual(items["oil_service"]["interval_use"], 9000)
        self.assertEqual(items["ceramic"]["interval_months"], 12)
        self.assertEqual(store.parts_by_id()["engine"]["summary"], "Mine has a new timing chain.")
        db = store.load()
        self.assertEqual((db["vehicle"]["rego"], len(db["issues"])), ("TEST-123", 1))

    def test_survive_an_update(self):
        packops.install_files(pack_files(F30))
        add(F30)
        self.edit()
        packops.install_files(bigger(pack_files(F30)))
        found = packops.check_update()
        self.assertEqual(found["latest"], "9.0.0")
        self.assertTrue(next(c for c in found["changes"]["intervals"] if c["id"] == "oil_service")["yours"])
        self.assertTrue(packops.update()["updated"])
        self.assertEqual(store.load()["pack"]["version"], "9.0.0")
        self.check()
        with store.edit() as db:
            store.reset_schedule_override(db, "oil_service")
        self.assertEqual({i["id"]: i for i in store.schedule_catalog()}["oil_service"]["interval_use"], 7000)

    def test_pack_file_is_not_changed_by_the_owners_edits(self):
        before = pack_files(F30)
        add(F30)
        self.edit()
        self.assertEqual(pack_files(F30), before)
        self.assertEqual(packops.export(), before)
        mine = packops.export(with_my_edits=True)
        self.assertIn(b"new timing chain", mine["parts.json"])


class Publish(GarageCase):
    SECRET = ["WBA8E32050K123456", "KDJ-4821", "Harbour Mutual", "Corner Street Garage", "LOAN-99817", "Northern Lending", "Big Red",
              "Paid too much", "84213"]

    def fill(self):
        create(type="car", generation="Mk1")
        vin, plate, insurer, shop, account, lender, nick, note, reading = self.SECRET
        self.cli("details", "set", f"vin={vin}", f"rego={plate}", f"insurer={insurer}", f"nickname={nick}")
        self.cli("reading", reading)
        self.cli("record", "add", "Service", "--vendor", shop, "--cost", "512.75", "--reading", reading)
        self.cli("note", "add", note)
        self.cli("finance", "add", "--lender", lender, "--account", account, "--principal", "9000", "--term", "12", "--rate", "5",
                 "--first-due", "2026-02-01")
        with store.edit() as db:
            store.add_document(db, "invoice-secret.txt", data=b"512.75 paid by card")

    def test_owner_data_is_left_out(self):
        from garage import makepack
        self.fill()
        files = packops.export(with_my_edits=True)
        self.assertLessEqual({n.split("/")[0] for n in files}, {"vehicle.json", "parts.json", "schedule.json", "tours.json", "knowledge"})
        res = makepack.write_out(files, self.tmp / "out")
        with zipfile.ZipFile(res["zip"]) as zf:
            everything = b"\n".join([zf.read(n) + n.encode() for n in zf.namelist()]).decode()
        for text in [*self.SECRET, "512.75", "invoice-secret"]:
            self.assertNotIn(text.lower(), everything.lower())
        self.assertFalse(makepack.review(files, packops.secrets())["blocked"])

    def test_owner_data_typed_into_the_pack_blocks_it(self):
        from garage import makepack
        self.fill()
        for text in ("My plate is kdj 4821", "wba8e32050k123456", "Ask Corner Street Garage"):
            with self.subTest(text):
                files = {**packops.export(), "knowledge/mine.md": f"# Mine\n\n{text}\n".encode()}
                rev = makepack.review(files, packops.secrets())
                self.assertTrue(rev["blocked"])
                self.assertTrue(any(h["sure"] for h in rev["private"]))

    def test_things_that_look_personal_are_pointed_out(self):
        from garage import makepack
        text = "# A\n\nVIN WVWZZZ1KZAW123456\nmail someone@example.org\ncall +44 20 7946 0958\nplate: AB12 CDE\n"
        kinds = {h["kind"] for h in makepack.scan_private({"knowledge/a.md": text.encode()})}
        self.assertEqual(kinds, {"VIN", "email", "phone number", "number plate"})

    def test_publish_command_shows_first_and_writes_only_with_yes(self):
        from garage import cli
        import contextlib
        import io
        self.fill()
        out = io.StringIO()
        target = self.tmp / "pub"
        with contextlib.redirect_stdout(out):
            code = cli.run_local(["pack", "publish", "--out", str(target), "--contributor", "tester", "--yes"])
        self.assertEqual(code, 0)
        text = out.getvalue()
        self.assertIn("vehicle.json", text)
        self.assertIn("git push", text)
        self.assertTrue(list(target.glob("*.zip")))
