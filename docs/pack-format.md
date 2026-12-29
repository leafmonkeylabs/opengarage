# Vehicle pack format

Format version: **1** (`"schema": 1` in `vehicle.json`).

A vehicle pack is a folder of data that describes one model of vehicle. It holds no code and nothing about a particular owner.

```
vehicles/<type>/<make>/<name>/
  vehicle.json       what it is: identity, engine, size, tyres, sources
  parts.json         the parts, in groups
  schedule.json      service items and intervals
  tours.json         optional: guided tours of the parts
  knowledge/*.md     articles
  model.glb          optional: a 3D body (car shapes only)
```

No other files are allowed. Check a pack with:

```bash
./opengarage pack validate path/to/folder-or-zip
```

It lists every problem, with the file and field. Errors must be fixed. Warnings are advice.

The easiest start is to let setup make a pack from a template, then edit it. The templates are in `vehicles/<type>/template/`.

## Limits

| | Limit |
|---|---|
| Each JSON file | 768 KB |
| Each article | 256 KB |
| `model.glb` | 20 MB |
| Files in a pack | 120 |
| All files together | 32 MB |
| Zip | 24 MB |

Text is UTF-8 and plain: no HTML. Links must start with `http://` or `https://`, or name another article in the pack.

## vehicle.json

```json
{
 "schema": 1,
 "id": "motorcycle/acme/runner-2021",
 "type": "motorcycle",
 "version": "1.0.0",
 "status": "starter",
 "name": "Acme Runner (2021 on)",
 "make": "Acme",
 "model": "Runner",
 "years": { "from": 2021 },
 "body": { "style": "naked", "seats": 2 },
 "fuel": "petrol",
 "engine": { "arrangement": "single", "cooling": "air", "cylinders": 1, "displacement_cc": 125 },
 "drivetrain": { "final_drive": "chain", "transmission": "5-speed manual" },
 "dimensions": { "length": 1980, "wheelbase": 1290 },
 "tyres": { "front": "80/100-18", "rear": "90/90-18" },
 "licence": "CC-BY-4.0",
 "sources": [
  { "title": "Acme: Runner specifications", "url": "https://acme.example/runner", "read": "2026-12-25", "for": "size and engine" }
 ],
 "verify": ["dimensions.wheelbase"]
}
```

### Identity

| Field | | |
|---|---|---|
| `schema` | required | `1` |
| `id` | required | `type/make/name`, in lower-case letters, digits and hyphens. Must match the folder. Never change it after publishing. |
| `type` | required | `car`, `motorcycle`, `scooter`, `van`, `pickup`, `three-wheeler`, `truck`, `boat`, `tractor`, `other`, or a word of your own |
| `meter` | optional | `distance` or `hours`. Boats and tractors count engine hours unless you say otherwise; everything else counts distance. |
| `version` | required | `1.0.0` style |
| `status` | required | `draft`, `starter`, `full`, or `template` |
| `name`, `make`, `model` | required | as people would write them |
| `generation` | optional | series or frame code |
| `years` | required | `from`, and `to` if it is no longer sold |
| `markets` | optional | where these figures apply |
| `licence` | required | `CC-BY-4.0`, `CC-BY-SA-4.0` or `CC0-1.0` |
| `sources` | expected | `title` and `url`; also `read` (date) and `for` |
| `verify` | optional | fields you couldn't confirm |
| `contributors` | optional | `name`, and a `url` if you like |
| `notes`, `based_on`, `updated` | optional | |

### Description

What is required depends on the 3D shape. Cars, vans and pickups have the car shape. Motorcycles and scooters have the motorcycle shape. All other types have none, and may leave out everything in this table.

| Field | Car shape | Motorcycle shape |
|---|---|---|
| `body.style` | required: `sedan`, `hatch`, `wagon`, `suv`, `coupe`, `mpv`, `pickup`, `van` | `naked`, `sport`, `touring`, `adventure`, `cruiser`, `off-road`, `commuter`, `scooter` |
| `body.grille` | `single`, `twin`, `closed` | not allowed |
| `body.doors` | optional | not allowed |
| `body.seats`, `body.shape_note` | optional; the note replaces the line under the 3D view | same |
| `steering` | required: `["left"]`, `["right"]` or both | not allowed |
| `fuel` | required: `petrol`, `diesel`, `hybrid`, `plug-in-hybrid`, `electric`, `gas` | same |
| `engine.layout` | required unless electric: `transverse`, `longitudinal` | optional |
| `engine.aspiration` | `natural`, `turbo`, `supercharged` | same |
| `engine.arrangement` | `single`, `parallel-twin`, `v-twin`, `boxer`, `inline-three`, `inline-four`, `v-four`, `inline-six`, `v-six`, `v-eight` | same |
| `engine.cooling` | `liquid`, `air`, `oil` | same |
| `engine.cylinders`, `displacement_cc`, `power_kw`, `torque_nm`, `code`, `description` | optional | optional |
| `battery` | required if electric: `capacity_kwh`, `usable_kwh`, `voltage`, `range_km`, `chemistry`, `cooling`, `connector` (fill in what you know) | same |
| `drivetrain.drive` | required: `fwd`, `rwd`, `awd` | optional |
| `drivetrain.motors` | required if electric: `["front"]`, `["rear"]` or both | optional |
| `drivetrain.final_drive` | optional | `chain`, `belt`, `shaft`, `cvt`, `hub` |
| `drivetrain.transmission`, `power_kw`, `torque_nm` | optional | optional |
| `layout.fuel_filler_side`, `layout.tailpipe_side` | `left`, `right` | same |
| `layout.charge_port` | `front`, `front-left`, `front-right`, `rear-left`, `rear-right` | same |
| `layout.battery_12v` | `engine-bay`, `boot`, `under-seat` | same |
| `tyres.front`, `tyres.rear` | like `205/55 R16` | like `110/70-17` or `3.50-10` |
| `performance` | `weight_kg` (empty), `zero_to_100` (seconds), `top_speed` (km/h), each optional; used by the Mods page | same |
| `colours` | list of `name` and `hex` | same |

`dimensions` are in millimetres. A car shape needs `length`, `width`, `height` and `wheelbase`. Also possible: `track_front`, `track_rear`, `ground_clearance`, `front_overhang`, `front_disc`, `rear_disc`, `seat_height`. Width is without mirrors.

An electric vehicle has no `engine`.

## parts.json

```json
{
 "systems": [{ "id": "brakes", "name": "Brakes & wheels" }],
 "parts": [{
  "id": "brake_front",
  "name": "Front brake",
  "system": "brakes",
  "internal": false,
  "summary": "What it is, in one or two sentences.",
  "learn": "How it works.",
  "watch": "Signs that something is wrong.",
  "service": "How it is looked after.",
  "kb": ["regular-checks"],
  "schedule": ["brake_pads"]
 }]
}
```

- `id`: lower-case letters, digits and underscores. If the 3D view knows the id, it shows the part. Otherwise the part appears only in the list. The ids it knows are the ones in the templates, plus those in `web/js/car3d/spec.js` and `web/js/moto3d/build.js`.
- `internal`: `true` for parts seen only in X-ray mode.
- `kb`: article names without `.md`. `schedule`: ids from `schedule.json`.

List only parts the vehicle has. The validator refuses an engine, exhaust or fuel tank on an electric vehicle, and a turbo on an engine without one.

## schedule.json

```json
{
 "note": "Where these intervals come from.",
 "items": [
  { "id": "oil_service", "name": "Engine oil and filter", "part": "oil_system", "interval_km": 6000, "interval_months": 12 }
 ]
}
```

- Distances are always in **km**, whatever the owner's units are. The app converts.
- With `"meter": "hours"`, use `interval_hours` in place of `interval_km`.
- Give a distance or hours, months, or both. With neither, the item is "on condition".
- `cbs`: `true` if the vehicle's own display decides when it is due.
- `part` and `note` are optional.

## tours.json

```json
{ "tours": [{ "title": "Before a ride", "steps": [{ "part": "brake_front", "note": "Squeeze the lever: it should feel firm." }] }] }
```

## knowledge/*.md

```markdown
---
title: Fluids
category: specs
tags: [oil, coolant]
---
# Fluids

Your text. Tables and lists are fine. Mark anything unconfirmed with ⚠ verify.
```

File names use lower-case letters, digits and hyphens. `category` is one of `ownership`, `specs`, `systems`, `maintenance`, `diy`, `troubleshooting` or `general`. Link to another article as `[fluids](fluids.md)`.

## A 3D model of your own

A pack with a car shape can bring a body in `model.glb`, which replaces the drawn one. The parts inside, such as the engine and brakes, are still drawn from the pack's data. Motorcycle shapes don't use `model.glb` yet.

**Licence.** You need the right to share the file under a licence others can use. Say so in `vehicle.json`, or the pack is refused:

```json
"model_file": { "licence": "CC-BY-4.0", "credit": "Author's name", "url": "https://where.it.came.from" }
```

Models taken from games, or downloaded without a clear licence, can't be accepted. Neither can models with maker badges.

**File.** Binary glTF 2.0, with every texture and buffer inside the file.

- Real size in metres. +X is forward, +Y up, +Z the vehicle's right. The ground is at Y = 0 and the origin is midway between the axles.
- One top-level node per part, named after the part id: `bonnet`, `door_fl`, `headlight_r`. A node with any other name is drawn but can't be clicked.
- To use the app's own materials, so that the colour can be changed, name a mesh `<part>-<material>` with one of `paint`, `glass`, `black`, `gloss`, `chrome`, `lens`, `redlens`, `mirror`. Any other mesh keeps the material in the file.

If the file can't be loaded, the app draws the general shape instead.

## Versions and the owner's changes

An owner can change intervals, add items and rewrite part texts. Those changes are kept in their garage, not in the pack, and win over the pack. An update replaces the pack's files and leaves the changes alone. This works because they refer to parts and items by `id`, so keep ids stable.

## Registry index

`scripts/build_index.py` checks every pack and writes a folder you can put on any static host:

```bash
python3 scripts/build_index.py --out public/registry
```

```
index.json        { "schema": 1, "name": "…", "packs": [ … ] }
packs/*.zip
```

Each entry has the pack's id, version, name, make, model, years, fuel, engine and markets, plus `url` (relative to the index), `sha256` and `size`. Point a garage at it with `OPENGARAGE_REGISTRY_URL=https://your.site/registry/index.json`. The packs must be on the same host as the index.
