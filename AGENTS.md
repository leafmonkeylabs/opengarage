# Guide for coding agents

OpenGarage is a self-hosted logbook and guide for one owner's vehicles. Read `CONTRIBUTING.md` for the rules and `docs/pack-format.md` before touching a pack.

## Rules

- Python 3.10+ standard library only (`pypdf` is optional). Plain ES modules in `web/`, no build step, no new dependencies.
- Never write to a real garage while testing. Set `OPENGARAGE_DATA` to a temporary folder. The tests do this for you.
- Never commit `data/`, `.env` or anything from someone's garage: plate, VIN, records, costs, documents.
- The core must work for any type of vehicle. No assumptions about wheels, doors, steering side, fuel or kilometres.
- Usage is stored in km or whole engine hours, volume in litres or kWh. Convert only at the edges (`garage/units.py`, `web/js/units.js`).
- Packs are untrusted. In Python, read them only through `garage/packs.py`. In the browser, build elements with `h()` and show Markdown with `renderMarkdown()`; never use `innerHTML`.
- Never guess the vehicle. `fleet.current()` is the only place that decides, and it raises `WhichVehicle` when it isn't clear. Nothing on the server may remember a "current" vehicle.
- A vehicle id from outside goes through `store.check_vehicle_id()` before it reaches a path, key or address. A document's file name goes through `store.document_key()`.
- Never add up money in different currencies.
- A command that opens a file named by the user must use `cli.own_path()`, so it can't be used against a server.
- Don't invent specifications. Every figure in a pack needs a source you have read, or `⚠ verify`.
- Write short, plain sentences in the interface and docs. Say "vehicle" unless something is only about cars.

## Commands

```bash
python3 -m unittest
./opengarage pack validate
OPENGARAGE_DATA=/tmp/try ./opengarage serve --port 3999
```

## Map

| Where | What |
|---|---|
| `opengarage` | starts the command line |
| `garage/brand.py` | the project's name, in one place |
| `garage/kinds.py` | types of vehicle: label, 3D shape, meter |
| `garage/packs.py` | pack format: limits, reading, validation, library |
| `garage/makepack.py`, `packops.py` | create, edit, publish checks; use, install, update |
| `garage/registry.py` | optional online index of packs |
| `garage/fleet.py` | the list of vehicles, shared settings, archive and removal, overview |
| `garage/store.py` | one vehicle's record, the owner's overrides, due dates |
| `garage/mods.py`, `modslots.py` | modifications: checks on parts, looks and builds, and the guide for agents; the slots and sample shapes per type |
| `garage/perf.py` | the estimate of what parts do |
| `garage/finance.py`, `notify.py`, `kb.py` | loan, reminders, article search |
| `garage/backend.py` | storage: files, or Upstash and Vercel Blob |
| `garage/server.py`, `auth.py`, `mcp.py` | HTTP, sign-in and OAuth, MCP tools |
| `garage/cli*.py`, `remote.py` | commands, and running them on a hosted garage |
| `web/js/` | pages; `app.js` addresses and switching, `overview.js` all vehicles, `setup.js` adding one, `vehicle.js` its pack, units and publishing |
| `web/js/view3d.js` | the viewer; `car3d/` and `moto3d/` build the shapes |
| `web/js/mods.js`, `mods3d.js`, `perf.js` | the Mods page, its shapes on the 3D view, and the same estimate as `perf.py` |
| `vehicles/<type>/<make>/<name>/` | packs; make `template` is for templates |
| `scripts/build_index.py` | builds a registry from `vehicles/` |
| `tests/` | `support.py` gives each test an empty garage |

## Where data is kept

| Key or file | What |
|---|---|
| `garage.json` | vehicle ids, shared settings, calendar key, trash list |
| `garage/<vehicle>/record.json` | everything recorded about one vehicle |
| `garage/<vehicle>/files/`, `manuals/`, `trash/` | its documents |
| `vehicles/` | packs you made or installed, shared by all vehicles |
| `trash/` | removed vehicles |
| `counters.json` | record numbers, shared so that REC-014 exists once |

With Upstash and Vercel Blob the names are the same, except that record numbers are `serial:…` keys. Each vehicle's record has its own lock. If you need both, take the vehicle's lock first, then the garage's.

## Things to know

- In the browser, `api('GET', '/api/state')` means the vehicle on screen: `at()` in `ui.js` puts its id in the address. Pass an id for any other.

- The owner's changes to intervals and part texts are overrides in their data. They must survive a pack update.
- The MCP tools and the remote command line both run commands through `cli.run_captured()`.
- If you change the import map in `web/index.html`, update the policy hash in `vercel.json`. A test compares them.
- `garage/perf.py` and `web/js/perf.js` are the same sum. Change both together; a test compares them. A figure that can't be worked out is `None`, never a guess.
- A part's `look` is untrusted data: `mods.check_look()` limits every key and number, and `mods3d.js` only draws from what it lets through. A new shape needs a line in both.
- Sample parts (`try-…`) are plain shapes without brands, prices or performance figures. Keep them that way.
- 3D: metres, X forward, Y up, Z to the vehicle's right, ground at Y = 0, origin midway between the axles. One reference car is stretched to the pack's size in `car3d/fit.js`.
