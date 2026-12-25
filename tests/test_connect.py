"""Connecting an AI app on this computer: the stdio server, and the settings written for each app."""
import json
import os
import socket
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from garage import connect, server, store
from tests.support import HONDA, LEAF, ROOT, GarageCase


def talk(messages, env):
    """Start `opengarage mcp` the way an AI app does, from another folder, and return its answers."""
    text = "\n".join(m if isinstance(m, str) else json.dumps(m) for m in messages) + "\n"
    run = subprocess.run([sys.executable, str(ROOT / "opengarage"), "mcp"], input=text.encode(), capture_output=True, timeout=60,
                         env={**os.environ, **env}, cwd=tempfile.gettempdir())
    return [json.loads(line) for line in run.stdout.decode("utf-8").splitlines()], run


def ask(n, method, **params):
    return {"jsonrpc": "2.0", "id": n, "method": method, "params": params}


class Stdio(GarageCase):
    def test_a_whole_conversation(self):
        self.cli("vehicle", "add", "--pack", LEAF, "--short-id", "leaf")
        self.cli("vehicle", "add", "--pack", HONDA, "--short-id", "bike")
        out, run = talk([
            ask(1, "initialize", protocolVersion="2025-06-18", capabilities={}, clientInfo={"name": "t", "version": "1"}),
            {"jsonrpc": "2.0", "method": "notifications/initialized"},
            ask(2, "tools/list"), "{not json", "",
            ask(3, "tools/call", name="add_issue", arguments={"title": "Kühler undicht ⚠", "vehicle": "bike"}),
            ask(4, "tools/call", name="list_issues", arguments={}),
            ask(5, "tools/call", name="run_command", arguments={"args": ["mcp"]}),
        ], {"OPENGARAGE_DATA": str(store.DATA)})
        by_id = {m["id"]: m for m in out}
        self.assertEqual(len(out), 6)                                    # nothing but answers, none for the notification
        self.assertEqual(by_id[1]["result"]["protocolVersion"], "2025-06-18")
        self.assertGreater(len(by_id[2]["result"]["tools"]), 40)
        self.assertEqual(by_id[None]["error"]["code"], -32700)
        self.assertFalse(by_id[3]["result"]["isError"])
        self.assertTrue(by_id[4]["result"]["isError"])                   # two vehicles: it has to say which
        self.assertTrue(by_id[5]["result"]["isError"])
        store.forget_loaded()
        self.assertIn("Kühler undicht ⚠", self.cli("--vehicle", "bike", "issue", "list"))
        self.assertEqual(run.returncode, 0)

    def test_a_hosted_garage_that_cannot_be_reached_is_an_answer_not_a_crash(self):
        out, _ = talk([ask(1, "tools/list")], {"OPENGARAGE_DATA": str(store.DATA), "OPENGARAGE_URL": "http://127.0.0.1:9", "OPENGARAGE_TOKEN": "x"})
        self.assertIn("Cannot reach", out[0]["error"]["message"])


class Settings(GarageCase):
    def setUp(self):
        super().setUp()
        self.file = self.tmp / "app folder" / "config.json"
        name, _, then = connect.APPS["claude-desktop"]
        patch = mock.patch.dict(connect.APPS, {"claude-desktop": (name, lambda: self.file, then)})
        patch.start()
        self.addCleanup(patch.stop)

    def test_the_command_has_full_paths_that_exist(self):
        e = connect.entry()
        self.assertTrue(Path(e["command"]).is_absolute() and Path(e["command"]).exists())
        self.assertTrue(Path(e["args"][0]).is_absolute() and Path(e["args"][0]).is_file())

    def test_other_settings_stay_and_the_old_file_is_kept(self):
        self.file.parent.mkdir()
        before = json.dumps({"theme": "dark", "mcpServers": {"files": {"command": "x"}}})
        self.file.write_text(before, encoding="utf-8-sig")               # some Windows editors add a byte-order mark
        connect.write("claude-desktop")
        connect.write("claude-desktop")
        now = json.loads(self.file.read_text(encoding="utf-8"))
        self.assertEqual((now["theme"], now["mcpServers"]["files"]), ("dark", {"command": "x"}))
        self.assertEqual(now["mcpServers"]["opengarage"]["args"][-1], "mcp")
        self.assertEqual(self.file.with_name("config.json.before-opengarage").read_text(encoding="utf-8-sig"), before)

    def test_a_new_file_is_made_and_a_broken_one_is_left_alone(self):
        self.assertIsNone(connect.write("claude-desktop")["backup"])
        for broken in ("{ // my notes\n}", "[]", '{"mcpServers": []}'):
            self.file.write_text(broken, encoding="utf-8")
            with self.assertRaises(store.GarageError):
                connect.write("claude-desktop")
            self.assertEqual(self.file.read_text(encoding="utf-8"), broken)

    def test_every_app_prints_something_to_use(self):
        for app in connect.APPS:
            text = connect.command(app) if app in ("claude-code", "codex") else json.dumps(connect.config(app))
            self.assertIn("opengarage", text)

    def test_only_on_your_own_computer(self):
        for words in (["connect"], ["connect", "claude-desktop", "--write"], ["mcp"], ["--json", "connect", "cursor", "--write"]):
            self.assertIn("only runs on your own computer", self.cli(*words, ok=False))
        self.assertFalse(self.file.exists())


class Start(GarageCase):
    @unittest.skipIf(os.name == "nt", "Windows lets two programs share a port")
    def test_a_port_that_is_taken_is_explained(self):
        with socket.socket() as held:
            held.bind(("127.0.0.1", 0))
            held.listen()
            with self.assertRaises(SystemExit) as stop:
                server.serve(held.getsockname()[1])
        self.assertIn("already in use", str(stop.exception.code))
