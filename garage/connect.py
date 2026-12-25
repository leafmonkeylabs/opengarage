"""Connect an AI app on this computer: the settings each app needs to start `opengarage mcp` by itself.

Nothing listens on the network and no login is needed: the AI app runs the command and talks to it directly.
"""
from __future__ import annotations

import json
import os
import shutil
import sys
from pathlib import Path

from . import brand, store


def _claude_desktop() -> Path:
    if os.name == "nt":
        return Path(os.environ.get("APPDATA") or Path.home() / "AppData" / "Roaming") / "Claude" / "claude_desktop_config.json"
    base = Path.home() / ("Library/Application Support" if sys.platform == "darwin" else ".config")
    return base / "Claude" / "claude_desktop_config.json"


# app: (name, settings file or None, how to finish)
APPS = {
    "claude-desktop": ("Claude Desktop", _claude_desktop, "Quit Claude completely and open it again."),
    "cursor": ("Cursor", lambda: Path.home() / ".cursor" / "mcp.json", "Restart Cursor."),
    "gemini-cli": ("Gemini CLI", lambda: Path.home() / ".gemini" / "settings.json", "Start Gemini CLI again."),
    "vscode": ("VS Code (Copilot)", lambda: Path(os.environ.get("COPILOT_HOME") or Path.home() / ".copilot") / "mcp-config.json",
               "Restart VS Code."),
    "claude-code": ("Claude Code", None, "Run that command, then start Claude Code again."),
    "codex": ("Codex", None, "Run that command, then start Codex again."),
    "other": ("another app", None, "Paste this where the app keeps its MCP servers (LM Studio: Program > Install > Edit mcp.json)."),
}


def entry() -> dict:
    """How to start the garage from any folder: full paths, because AI apps don't start in this one."""
    out = {"command": sys.executable, "args": [str(store.ROOT / "opengarage"), "mcp"]}
    if os.environ.get("OPENGARAGE_DATA"):
        out["env"] = {"OPENGARAGE_DATA": str(store.DATA.resolve())}
    return out


def _quote(word: str) -> str:
    if os.name == "nt":
        return f'"{word}"' if " " in word else word
    import shlex
    return shlex.quote(word)


def command(app: str) -> str:
    """The one-line command that adds the garage to Claude Code or Codex."""
    e = entry()
    start = " ".join(_quote(w) for w in [e["command"], *e["args"]])
    env = "".join(f" --env {_quote(f'{k}={v}')}" for k, v in e.get("env", {}).items())
    if app == "claude-code":
        return f"claude mcp add --scope user{env} --transport stdio {brand.SLUG} -- {start}"
    return f"codex mcp add {brand.SLUG}{env} -- {start}"


def config(app: str) -> dict:
    e = entry()
    if app == "vscode":
        e = {"type": "stdio", **e, "tools": ["*"]}
    return {"mcpServers": {brand.SLUG: e}}


def write(app: str) -> dict:
    """Add the garage to the app's settings file. Everything already in it stays, and the old file is kept as a copy."""
    if app not in APPS or not APPS[app][1]:
        raise store.GarageError(f"There is no settings file to change for {APPS[app][0]}. Use what `{brand.CLI} connect {app}` prints.")
    path = APPS[app][1]()
    data, backup = {}, None
    if path.exists():
        text = path.read_text(encoding="utf-8-sig")
        try:
            data = json.loads(text) if text.strip() else {}
        except ValueError:
            data = None
        if not isinstance(data, dict) or not isinstance(data.get("mcpServers", {}), dict):
            raise store.GarageError(f"{path} is not plain JSON, so it was left alone. Add the lines by hand.")
        backup = path.with_name(path.name + ".before-opengarage")
        if not backup.exists():
            shutil.copy2(path, backup)
    data.setdefault("mcpServers", {}).update(config(app)["mcpServers"])
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return {"app": APPS[app][0], "file": str(path), "backup": str(backup) if backup else None, "then": APPS[app][2]}
