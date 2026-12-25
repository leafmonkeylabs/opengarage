---
title: Electrical system and electronics explained
category: systems
tags: [battery, agm, ibs, registration, energy-management, alternator, control-units, fem, rem, dme, fuses, obd, led, coding, keys]
parts: [battery, jump_terminals, fusebox_front, fusebox_rear, ecu, obd_port, headlight_l, headlight_r, taillight_l, taillight_r, cluster, infotainment]
verified: 2026-12-20
---
# Electrical system and electronics explained

Where the battery, fuse boxes and control units are on the F30 LCI 318i, how the car manages electrical energy, and what "registering", "coding" and "programming" mean. Locations are given for an Australian right-hand-drive car, with a note wherever the source describes a left-hand-drive car.

## Battery: location and type

- The 12-volt battery is in the **boot, on the right-hand side**, behind a removable trim tray. BMW's F30 training document confirms the position. Putting it at the back helps weight distribution.
- It is an **AGM** (absorbent glass mat) battery. AGM is required on cars with Auto Start-Stop because it tolerates many more charge–discharge cycles than a conventional flooded battery.
- Capacity (Ah) and cold-cranking rating differ by engine and options. BMW's training text quotes 90 Ah for the US four- and six-cylinder cars; the figure for the 318i is **not confirmed** – read the label on your battery.
- A heavy cable runs under the floor to the front of the car. A **safety battery terminal** on the positive clamp fires and disconnects that cable in a serious crash.
- The battery is vented to the outside through a small hose. It must be reconnected whenever the battery is changed.

## Jump-start and charging terminals under the bonnet

- Because the battery is in the boot, BMW provides a **positive post** (under a cap marked +) in the engine-bay power distribution box and a **body earth nut** for the negative lead.
- BMW's training text places that distribution box at the **rear of the engine bay on the bulkhead, on the car's right** – but it describes left-hand-drive cars. One fuse-layout source says the box is on the **left** in right-hand-drive cars. A photo of a right-hand-drive F30 318i M Sport (auctionnation.co.za, Dec 2026) shows the red + cap at the **back of the bay on the car's right** (driver's side), beside the blue washer cap – so that fuse-layout source does not hold for this model. `⚠ verify` on this car: look for the red cap marked +.
- Use these terminals for jump leads and for a battery maintainer. Charging here also lets the battery sensor see the charge going in.

## Intelligent battery sensor (IBS)

- A small electronic module built into the **negative battery clamp**.
- It measures battery voltage, current in and out, and temperature many times a second, and reports to the engine computer.
- From this the car calculates state of charge and state of health. That decides whether Auto Start-Stop is allowed, how hard the alternator charges, and when to warn you.
- Practical consequences:
  - Do not clamp a charger's negative lead straight onto the battery's negative post – that bypasses the sensor. Use the body earth point.
  - A failed or corroded IBS causes odd symptoms: no Auto Start-Stop, battery warnings with a good battery, charging faults.

## Battery registration after replacement

"Registration" tells the car that a new battery has been fitted.

- The car keeps a running model of how aged the battery is and charges an old battery differently from a new one. Without registration it keeps treating the new battery as the worn-out one, which can shorten its life and leave warnings and Auto Start-Stop restrictions in place.
- Registration is a diagnostic-tool function. A dealer, an independent BMW specialist, or an owner with a suitable app and adapter can do it in minutes.
- If the replacement has the **same type and capacity** as the original, registration alone is enough.
- If the **capacity or type changes** (for example a different Ah rating), the car must also be **coded** for the new battery so the charging strategy matches.
- Always replace AGM with AGM.
- Keep power on the car during the swap if possible, or expect to reset the clock, one-touch windows and similar after reconnecting.

## Energy management and why short trips matter

- When you lock the car, the control units go to sleep in stages. A healthy car draws only a tiny standby current once fully asleep, which takes several minutes to around half an hour.
- The front body computer (FEM) controls a switched supply called **terminal 30F**. If the battery is getting low or something keeps the car awake, it cuts 30F to shut down non-essential consumers.
- Before heavy electrical loads such as parking manoeuvres with lots of steering, the car can raise idle speed, raise alternator voltage, or briefly turn off rear-window, mirror and seat heating.
- A start takes a large gulp of energy. On a **short trip** the alternator does not have time to put it back, especially with lights, air-conditioning and heated screens on. Repeated short trips walk the battery down.
- Signs the battery is being run low:
  - Auto Start-Stop rarely or never stops the engine;
  - "Battery discharged while stationary" or "increased battery discharge" messages;
  - the clock or date resetting, comfort functions switched off.
- Remedies: a longer drive each week or two, or a smart battery maintainer connected to the under-bonnet terminals (see diy-checks-and-basic-jobs.md). An AGM battery commonly lasts roughly five to eight years; a 2018 car on its original battery is living on borrowed time.

## Alternator and brake energy regeneration

- The belt-driven alternator is controlled by the engine computer rather than by a simple fixed regulator.
- **Brake Energy Regeneration**: the car charges hardest when you lift off or brake – energy that would otherwise be wasted – and eases alternator load when you accelerate.
- To leave room for that "free" energy, the battery is deliberately kept somewhat below 100% in normal driving. Seeing a system voltage that moves between roughly 12-and-a-bit and over 14 volts while driving is normal on this car, not a fault.
- A **DC/DC converter** steadies the supply to sensitive electronics during Auto Start-Stop restarts so the screen and audio do not flicker.

## Main control units and what they do

Modern BMWs are a network of computers. The important ones on the F30:

| Unit | Full name | What it does |
|---|---|---|
| **FEM** | Front Electronic Module | The front "body computer". Central locking, door and window functions, exterior and interior lighting, wipers and washers, steering-column stalks, power distribution and terminal control. It also holds the **immobiliser** and the key data, and contains the central gateway (ZGM) that links all the data buses. |
| **REM** | Rear Electronic Module | Body functions at the back: rear lights, rear windows, heated rear window, fuel level sensing, boot lighting, and the parking sensors. Works as the FEM's partner. |
| **DME** | Digital Motor Electronics | The engine computer: fuel, ignition, boost, Valvetronic, VANOS, cooling, charging strategy. Stores engine fault codes. |
| **EGS** | Electronic transmission control | The gearbox computer, inside the transmission's mechatronic unit. |
| **DSC** | Dynamic Stability Control | ABS, traction and stability control; reads the wheel speed sensors. |
| **ICM** | Integrated Chassis Management | Central chassis coordinator with the car's motion sensors (yaw, acceleration). Supplies that data to DSC, steering and others. |
| **EPS** | Electromechanical Power Steering | The steering assist motor's controller, on the rack. |
| **ACSM** | Advanced Crash Safety Module | Airbags, belt tensioners, crash detection, battery safety terminal. |
| **KOMBI** | Instrument cluster | Gauges, warning lamps, service (CBS) data and mileage. |
| **HEADUNIT** | iDrive head unit | Audio, navigation, phone, vehicle settings menus, drives the centre screen. |
| **IHKA** | Automatic climate control | Heating and air-conditioning. |
| **GWS** | Gear selector switch | The electronic gear lever. |
| **TCB** | Telematics unit | The built-in SIM for emergency call and ConnectedDrive services. |

Where they are (BMW training, left-hand-drive description):

- **FEM**: in the front **passenger's** footwell at the A-pillar. In a right-hand-drive car that is the **left** side `⚠ verify`.
- **REM**: right-hand side of the boot.
- **DME**: location on the 318i **not confirmed**.

The units talk over several networks: body CAN (K-CAN2), powertrain CAN (PT-CAN), FlexRay for fast chassis and engine data, MOST fibre optics for audio, and Ethernet for programming. This is why one failing module or a low battery can light up warnings from apparently unrelated systems.

## Head unit versions

BMW's LCI training document describes two head units:

- **Basic**: 6.5-inch screen, simpler controller, no built-in navigation in base form.
- **High** (Navigation Professional): 8.8-inch screen, touch-pad controller, hard-disk navigation, linked to the telematics unit.

From mid-2017 production the High unit runs the tile-based **iDrive 6** interface. Which unit your car has is **not confirmed** – screen size and menu style tell you (see owner-quick-guide.md). vehicle-identity.md reports the 6.5-inch Navigation Business system, running iDrive 6 from the 2018 model year, as the Australian 318i standard fit.

## Fuse box locations and finding the fuse chart

| Fuse location | Where | Access |
|---|---|---|
| **Front (interior)** | In the front passenger footwell, behind/under the glovebox, on the FEM. On an Australian car that is the **left** side `⚠ verify`. | Remove the trim panel under the glovebox. |
| **Rear** | Right-hand side of the boot, near the battery. | Open the side trim panel in the boot. |
| **High-current distribution** | At the battery, and in the engine-bay distribution box. | These are bolted-in main fuses, not owner-serviceable. |

Finding which fuse does what:

1. Look for the **folded paper fuse card** stored with the boot fuse box. It lists every fuse number with a symbol for what it feeds, specific to how the car was built.
2. Fuse numbers are moulded into the fuse carrier next to each slot.
3. If the card is missing, a BMW dealer or specialist can print the allocation for your VIN. Generic F30 fuse lists on the web are a rough guide only – allocations changed with build date and options, and they usually show left-hand-drive positions.

Rules:

- Replace a fuse only with the **same rating** (the number and colour).
- A fuse that blows again has a fault behind it. Do not fit a bigger one.
- Spare fuses and a plastic puller are normally clipped in the fuse box.

## LED headlight and tail-light notes

- **Tail-lights:** on the facelifted (LCI) F30, every rear lamp function is LED except the **reversing light, which is a conventional bulb** (type H21W per BMW's training document). An LED failure means replacing the lamp unit or its LED module, not a bulb.
- **Headlights:** the LCI range offered halogen headlights with LED daytime rings, full LED headlights, and adaptive full LED headlights. Xenon was dropped. vehicle-identity.md reports LED headlights as standard on the Australian 318i; confirm by looking at the lamps: a halogen low beam has a visible bulb and warm yellow light; LED units have projector lenses and white light.
- LED headlights have no user-replaceable low or high beam "bulb". Individual sections (for example the daytime-running or indicator module, or the control unit on the back of the lamp) can often be replaced separately, which is much cheaper than a complete headlight.
- The car monitors lamp circuits and reports failures by name in a Check Control message.
- **Front fog lights** on the LCI are LED.
- Moisture: light misting inside a lens that clears after a few minutes of use is normal. Standing water or heavy condensation is a failed seal or vent.

## OBD-II port location in a right-hand-drive car

- BMW's training text puts the diagnostic socket at the driver's A-pillar – the **left** A-pillar in the left-hand-drive car it describes.
- For right-hand drive, UK parts listings show the **driver's (right) footwell side trim panel** with the OBD opening. So on an Australian car look in the driver's footwell, low on the right-hand side near the door, by the bonnet release lever, behind a small flap or cap. `⚠ verify` on your car.
- The socket carries the diagnostic CAN bus for scan tools and an Ethernet connection used for programming.

## Software: coding versus programming

Three different things get called "coding":

| Term | What it means | Typical tool |
|---|---|---|
| **Diagnosis** | Reading fault codes and live data, running tests, resetting service items and adaptations. No change to software. | Any BMW-capable scanner or app; ISTA at workshops |
| **Coding** | Changing settings inside the software already in a control unit – switching features on or off, telling the car about new hardware (a different battery, a retrofit). | BimmerCode, E-Sys, ISTA |
| **Programming (flashing)** | Loading a newer software version into control units. The whole car is brought to a consistent release, called the integration level (I-level). | ISTA with a stable power supply |

Cautions:

- Programming can take a long time and **must** have a workshop-grade power supply connected. A voltage dip mid-flash can ruin a control unit.
- A dealer software update can wipe owner coding.
- Coding the wrong option can disable a function or leave fault codes. Change one thing at a time, keep a backup of the original settings, and write down what was changed in the car's records.
- Stick to convenience settings. Leave airbag, brake, steering and emissions settings alone.

## Key programming caveats

- The immobiliser lives in the **FEM**. Each key is electronically married to that unit, and the engine computer will only start the engine when the FEM approves the key.
- **Ordering a key:** a BMW dealer orders a key cut and pre-coded for your VIN, on proof of identity and ownership. This is the straightforward route.
- **Aftermarket key programming** on FEM cars is possible for specialists but is an involved procedure on the FEM itself. Use someone who does F-series BMWs regularly.
- **All keys lost** is much harder and dearer than adding a spare. Get a second key made while you still have one that works.
- A used key from another car cannot simply be re-used, and a used FEM cannot simply be swapped in – it carries the other car's identity and immobiliser data.
- If you buy the car with one key, check whether the other is still registered; a workshop can see how many keys the car knows and disable a lost one.

## Sources
- [BMW Technical Training ST1113 – F30 General Vehicle Electronics](https://archive.org/download/BMWTechnicalTrainingDocuments/ST1113%20F30%20Complete%20Vehicle/04_F30_General_Vehicle_Electronics1.pdf) — battery location and AGM type, IBS, safety battery terminal, power distribution boxes, terminal 30F, energy management actions, DC/DC converter, FEM/REM/ZGM functions and locations, immobiliser in FEM, bus systems, OBD socket at the driver's A-pillar (left-hand-drive description)
- [BMW Technical Training ST1509 – 3 Series LCI](https://archive.org/download/BMWTechnicalTrainingDocuments/ST1509%203%20Series%20LCI/3%20Series%20LCI.pdf) — LCI lighting (LED functions, H21W reversing bulb, headlight versions, LED fog lights), control unit list, head unit versions
- [fuse-box.info – BMW 3 Series F30/F31/F34 fuses](https://fuse-box.info/bmw/bmw-3-series-f30-f31-f34-2012-2018-fuses-and-relay/amp) — fuse box positions, statement about the engine-bay box in right-hand-drive cars, fuse chart stored near the boot fuse box
- [Global Parts (UK) – F20/F30 front right footwell trim with OBD opening, RHD](https://globalparts.co.uk/window-seals-gaskets-trims/rhd-7272621/bmw-f20-f21-f30-f31-f32-front-right-cover-trim-panel-leg-room-obd-black-7221907) — evidence for the OBD socket in the right-hand footwell on RHD cars
- [NHTSA copy of BMW service bulletin SI B12 08 18](https://static.nhtsa.gov/odi/tsbs/2018/MC-10136333-9999.pdf) — example of I-level programming with ISTA and the requirement for an approved power supply
