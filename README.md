# OpenGarage

A private logbook and guide for the vehicles in your garage: cars, motorcycles, scooters, vans, pickups, boats or anything else you look after. You run it yourself, and your records stay with you.

- **Garage**: a 3D view of your vehicle. Click a part to see what it is, how it works and what to watch for. Parts with open issues light up (one button turns the colours off), and X-ray mode shows what is under the skin.
- **Issues, history, fuel, schedule**: what is wrong, what was done, what it cost and what is due next, by distance, engine hours or date.
- **Mods**: try wheels, colours, spoilers, luggage and other parts on the 3D view, save them as builds, and compare an estimate of what they do.
- **Documents**: inspection reports, invoices and photos.
- **Finance**: an optional loan tracker, for equal instalments or an interest-only revolving loan.
- **Knowledge**: searchable articles about your vehicle.
- **Works with AI assistants**: a built-in MCP server lets an assistant read the garage and update it for you.
- **Several vehicles**: each has its own records, documents, schedule and units. One page shows what is due on all of them.

It is made for one owner: there is one login, not an account per person.

![You tell your AI app the front brake squeals. It logs the issue, and the 3D view turns to the brake.](docs/images/demo.gif)

*The 3D view is recorded from the app, driven by its real tools. The chat beside it is drawn, and the bike's records are made up.*

## Set it up with your AI

You don't have to be technical. Open an AI app that can run commands on your computer, such as Claude Code, Codex, Cursor or Gemini CLI, and paste this. Any other AI chat can use it too: it will tell you what to click and type, one step at a time.

```text
Please set up OpenGarage on this computer for me. I am not technical, so use plain
words and do one step at a time.

OpenGarage is a free, open-source logbook for my vehicles:
https://github.com/leafmonkeylabs/opengarage
Follow its guides, and don't guess: docs/setup.md to install it and docs/connect-ai.md
to connect an AI app.

If you can run commands here, do the steps yourself and tell me briefly what you did.
If you can't, guide me and wait for my answer after each step.

1. Find out if I have Windows, a Mac or Linux.
2. Check for Python 3.10 or newer. If it is missing, ask me before you install it, and
   get it only from the place setup.md names.
3. Put OpenGarage in a folder called "opengarage" in my home folder. If that folder
   is already there before you start, stop and ask me: my records may be in it.
4. Start it, check that http://127.0.0.1:3190 answers, and open that page for me or
   tell me to.
5. Ask me what vehicle I have: make, model, year, fuel, country and the reading on the
   odometer. Look for a ready-made pack with "pack search". If there is none, make one
   from a template with "vehicle add --new" ("vehicle add --help" lists the options).
6. Ask which AI app I want to use with it, and connect that app with the "connect"
   command. Tell me if I have to restart it.
7. Show me that it works, then tell me in a few lines how to start it again tomorrow
   and how to back up my data folder.

Rules:
- Never ask me to type a password or a token in this chat.
- Keep it on this computer only. Don't put it on the internet or change my firewall or
  router.
- Don't change or delete anything else on my computer. If something fails, show me the
  message and explain it.
```

Prefer to do it yourself? Follow the [step-by-step guide for Windows, Mac and Linux](docs/setup.md), then [connect your AI](docs/connect-ai.md): Claude, ChatGPT, Codex, Gemini, Cursor, VS Code, LM Studio and others.

## Vehicle packs

What the app knows about a vehicle comes from a **vehicle pack**: a small folder of data with its size, parts, service intervals and articles. Your own records are never part of it.

| Pack | What it is |
|---|---|
| BMW 318i sedan (F30 LCI) | Full guide |
| Nissan Leaf 40 kWh (ZE1) | Starter |
| Honda CB500F (2019 on) | Starter |
| Templates | Petrol, diesel, hybrid and electric cars; petrol and electric motorcycles; petrol scooters; anything else, by distance or engine hours |

If your vehicle isn't there, setup makes a pack from a template and a short form. You can use it at once, improve it as you go, and [publish it](CONTRIBUTING.md) so the next owner has a head start.

"Starter" means the basics are there and sourced, but it is not a full guide. Always check intervals and figures against your handbook.

## Run it on your computer

You need Python 3.10 or newer, and nothing else. If you are new to this, use the [step-by-step guide](docs/setup.md).

```bash
git clone https://github.com/leafmonkeylabs/opengarage.git
cd opengarage
./opengarage serve
```

On Windows, write `python opengarage` in place of `./opengarage`, here and everywhere below.

Open http://127.0.0.1:3190 and choose what kind of vehicle you have. Add more later with **Add vehicle**. Prefer the terminal? Run `./opengarage setup`. Every change is tested on Windows, macOS and Linux.

Everything is kept in the `data/` folder. Back up that folder. Nobody else can reach the app in this mode, so there is no login.

To read text from uploaded PDFs, also run `pip install pypdf`.

## Host it with Docker

In your copy of this repository:

```bash
cp .env.example .env
docker compose build
docker compose run --rm garage python opengarage auth init   # asks for a user name and password
```

Paste the three values it prints into `.env`, then:

```bash
docker compose up -d
```

It listens on http://127.0.0.1:3190 on that machine, and your data is in the `garage-data` volume. To reach it from outside, put a reverse proxy with HTTPS in front, set `OPENGARAGE_PUBLIC_URL`, and set `OPENGARAGE_TRUST_PROXY=1` if the proxy sets `X-Forwarded-For`.

Without Docker, set the same values and run `./opengarage serve --host 0.0.0.0`. The server refuses to listen on any address but your own computer until a login is set up.

## Host it on Vercel

1. Import your fork as a project. There is no build step.
2. Add an Upstash Redis database and a **private** Vercel Blob store. Vercel sets their variables for you.
3. Run `./opengarage auth init` on your computer and add the three values it prints as environment variables. If you want daily reminders, also set `CRON_SECRET` to a long random text.
4. Deploy, open the site and sign in.

To use the hosted garage from your terminal, run `./opengarage login https://your-garage.example`. To move a local garage there, run `./opengarage push`.

## Command line

```bash
./opengarage status
./opengarage reading 48200
./opengarage issue add "Squeal when braking" --part brake_fl --severity medium
./opengarage record add "Oil service" --items oil_service --cost 180
./opengarage pack search honda
./opengarage --help
```

With several vehicles, say which one you mean:

```bash
./opengarage vehicle add --pack motorcycle/honda/cb500f-2019 --nickname "Red bike"
./opengarage vehicle list                  # their ids: leaf, red-bike
./opengarage reading 5200 --vehicle red-bike
./opengarage vehicle use leaf              # from now on, on this computer only
./opengarage status                        # all of them, if none is chosen
```

`--vehicle` goes before the `OPENGARAGE_VEHICLE` variable, and that goes before `vehicle use`. If nothing says which, the command stops and lists them.

For a vehicle you sold, `vehicle archive ID` keeps everything readable and stops its reminders. `vehicle remove ID --yes` moves its data to `data/trash/`, and `vehicle restore ID` undoes either.

Add `--json` to any command for output a script can read.

## Connect an AI assistant

**[Connect your AI](docs/connect-ai.md)** has the steps for each app, with pictures. In short:

- **An app on your computer** (Claude Desktop, Claude Code, Codex, Cursor, Gemini CLI, VS Code, LM Studio): run `./opengarage connect` and choose the app. It then starts `./opengarage mcp` by itself. No address or login is needed.
- **A website or phone app** (Claude, ChatGPT, Gemini): it needs a hosted garage. Give it your address ending in `/mcp` and sign in when asked, or make a token with `./opengarage token create NAME`.

With several vehicles, the assistant has to name the vehicle on every call. If it doesn't, it gets the list back instead of a guess. It can archive a vehicle but not remove one.

## Settings

Country, currency and units are asked during setup and can be changed later. They hold for the whole garage; a vehicle can have its own, on its Vehicle page or with `settings --vehicle ID`. Server options are environment variables, listed in [.env.example](.env.example).

**Packs from other people.** The app doesn't contact any online service for packs unless you set `OPENGARAGE_REGISTRY_URL` to an index made with [`scripts/build_index.py`](scripts/build_index.py). Downloads are checked against the index and fully validated before use. You can always install a pack from a zip file.

## Try modifications

The **Mods** page starts with plain sample shapes and colours for your type of vehicle. They are there to get an idea, and are not products. Add a real part with its price, web page and how sure you are that it fits, or ask your AI to look it up and draw it. Keep a set as a **build**, compare it with the vehicle as it is now, and mark a part as fitted when it is really on.

![A blue car with gold wheels on the Mods page, with an estimate beside it and the parts of the build on the right](docs/images/mods.jpg)

*A made-up car with made-up parts and figures.*

```bash
./opengarage mod list --slot wheels
./opengarage mod guide                     # how to add and draw a real part
./opengarage build add "Weekend" --mods try-lip,try-wheel-mesh --colour paint=#0f4c9c:metallic
./opengarage build stats BLD-001
```

- **The figures are estimates.** The standard vehicle is 100 on every scale, and the rest is worked out from what the maker or seller of each part says. Give the standard power, weight, 0-100 km/h time and top speed to see real units. What isn't known is left out, not guessed.
- **The shapes are approximate.** They show the idea, not whether a part fits. You can also upload a `.glb` file.
- Prices in different currencies are listed side by side, not added up.
- Whether a change is legal, and whether your insurer accepts it, is for you to check.

## What the 3D view can and can't do

Shapes are drawn from the size, layout and engine in the pack. They are not exact models, and the app says so under the picture.

- Cars: sedan, hatch, SUV and pickup shapes. A coupe is drawn as a sedan; a wagon, MPV or van as an SUV. Every car shares one style of nose, lamps and wheels.
- Motorcycles and scooters: eight styles, with chain, belt, shaft, CVT or hub drive.
- Three-wheelers, trucks, boats, tractors and other types: a plain parts list, no 3D yet. The Mods page still keeps their parts, colours and builds.

A car pack can bring its own 3D body. See [the pack format](docs/pack-format.md#a-3d-model-of-your-own).

## Screenshots

The vehicles and records here are made up.

| All vehicles | A motorcycle |
|---|---|
| ![Overview with three vehicles](docs/images/overview.jpg) | ![3D view of a motorcycle](docs/images/motorcycle.jpg) |

![X-ray view of an electric car, with its parts listed on the left](docs/images/xray.jpg)

![Service schedule](docs/images/schedule.jpg)

## Contributing

New vehicle packs are the most useful thing you can add, and need no programming: see [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, see [SECURITY.md](SECURITY.md).

## Licence

Code: [MIT](LICENSE). Vehicle packs: [CC BY 4.0, templates CC0](vehicles/LICENSE.md). Included libraries: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

OpenGarage is not connected to any vehicle maker. It gives general information, not professional advice: for safety-critical work follow the maker's instructions or ask a workshop.
