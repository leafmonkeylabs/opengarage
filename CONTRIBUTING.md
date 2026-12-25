# Contributing

## Add your vehicle

You don't need to write code, and you can do nearly all of it in the app.

### 1. Check that it isn't there yet

Search in setup, or run `./opengarage pack search make model`. If a starter pack exists, improve it: open the Vehicle page and choose **Make my own copy**.

### 2. Create it

Run `./opengarage serve`, choose **Add vehicle** (the first time you are there already), pick the type, then **Create my own**. The form asks for the basics and the size. In the terminal, use `./opengarage vehicle add`.

The 3D view uses the length, width, height, wheelbase and tyre sizes, so get those right. Leave out what you don't know.

### 3. Improve it

- **Parts**: on the Vehicle page, **Add a part**. To change a text, open the part and choose **Edit this text**.
- **Service intervals**: click an interval on the Schedule page. Use the maker's schedule for your market.
- **Articles**: on the Vehicle page, **Add an article**. Fluids, known faults, how-tos and warning lights are good topics.

You can also edit the files by hand. Your pack is in `data/vehicles/<type>/<make>/<name>/`, and [docs/pack-format.md](docs/pack-format.md) explains every field.

### 4. Say where the figures come from

- Give a source for every figure: a page you have read, added to `sources` in `vehicle.json`.
- If you can't confirm a figure, leave it out or write `⚠ verify` next to it, and list the field under `verify`.
- Write in your own words. Don't copy text, drawings or tables from a manual, a website or a paid database.
- No maker logos or badges, and no 3D model without the right to share it.
- Never guess torque settings, fluids, pressures, or anything about airbags and high voltage.

### 5. Prepare it

On the Vehicle page choose **Publish…**, or run:

```bash
./opengarage pack publish --with-my-edits --contributor "Your name or handle"
```

You see the exact files that will be shared, and a warning about anything that looks like a VIN, plate, email or phone number. Read the files yourself too. Your records, costs and documents are never included. Nothing is sent anywhere: you get a folder and a zip.

### 6. Open a pull request

The publish step prints the commands. In short: fork this repository, copy the folder to `vehicles/<type>/<make>/<name>/`, check it, and open a pull request.

```bash
./opengarage pack validate vehicles/motorcycle/acme/runner-2021
```

Your pack is shared under CC BY 4.0 with your name or handle as credit.

### Status

- `starter`: size, parts, a schedule and a few articles, all sourced.
- `full`: also articles on fluids, known faults, warning lights and basic jobs, with intervals from the maker's schedule.

### Update a pack

Raise `version`: the last number for corrections, the middle one for new content, the first if parts or service items were removed or renamed. Don't rename the `id` of a part or service item without a good reason, because owners' records point to it.

## Change the code

The rules that keep this project easy to run:

- Python standard library only, and no build step for the web app.
- One owner, any number of vehicles. No multi-user features.
- A vehicle is always named or implied by being the only one. Never guess, and never keep a "current vehicle" on the server.
- Packs are untrusted data. They are never run, and never put on a page without escaping.
- Nothing in the core may assume four wheels, doors, a steering side or kilometres. Those come from the vehicle's type and pack.
- Don't change the sign-in checks without a test.

```bash
python3 -m unittest                      # all tests; needs nothing installed (Node, if present, runs a few more)
./opengarage pack validate               # every pack in vehicles/
OPENGARAGE_DATA=/tmp/try ./opengarage serve --port 3999    # try things in an empty garage
```

[AGENTS.md](AGENTS.md) has a map of the code. It is written for AI coding tools, and works for people too.

### A new kind of vehicle

Any word works as a type already, with a plain parts list. To give it a label, a default meter or a 3D shape, add a row to `garage/kinds.py`. A new 3D shape also needs a builder next to `web/js/car3d.js` and `web/js/moto3d.js`.

## Be kind

This project follows the [code of conduct](CODE_OF_CONDUCT.md).
