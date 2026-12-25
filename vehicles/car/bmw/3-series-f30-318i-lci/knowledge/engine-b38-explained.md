---
title: The B38 engine explained
category: systems
tags: [engine, b38, three-cylinder, turbo, valvetronic, vanos, direct-injection, cooling, oil, timing-chain, start-stop]
parts: [engine, turbo, intake, charge_cooler, cooling, coolant_tank, oil_system, ignition, fuel_hp, belt_drive, engine_mounts, ecu]
verified: 2026-12-20
---
# The B38 engine explained

How the 1.5-litre three-cylinder turbo petrol engine in the F30 LCI 318i works, part by part, written for a beginner but kept technically correct. Numbers such as capacities and torque values live in specs-dimensions-performance.md, parts-and-torque-reference.md and fluids-and-capacities.md; this page explains the hardware.

## What "B38B15M0" means

BMW's engine code is a description:

| Part | Meaning |
|---|---|
| B | BMW's modular engine family (launched 2013–2014) |
| 3 | Three cylinders in line |
| 8 | Turbocharged, Valvetronic, direct injection ("TVDI") petrol concept |
| B | Petrol, **longitudinal** installation (an "A" here means transverse, as in a Mini or 2 Series Active Tourer) |
| 15 | 1.5 litres |
| M | Middle output class |
| 0 | First version (later "technical update" engines end in 1 or 2) |

Why this matters: a lot of B38 information online is about the **transverse** B38A15 in Minis and front-drive BMWs, or about the later updated ("TU") engines. Parts and plumbing differ. This page says where a fact comes from the transverse engine or the related four-cylinder.

In the F30 318i the engine makes 100 kW and 220 Nm.

## Three cylinders in a row

- The engine is one bank of three cylinders, mounted lengthways (north–south), driving the rear wheels.
- Each cylinder is about 500 cc. Bore and stroke (82 × 94.6 mm) are the same as BMW's four- and six-cylinder engines in this family; a B48 four-cylinder is, loosely, the same cylinder repeated once more.
- Cylinder 1 is at the front (belt end). The flywheel and gearbox are at the back.
- The block is aluminium. The cylinder walls are not separate iron liners but a thin sprayed iron coating (BMW calls the process LDS). It is light and low-friction; it also means the bores cannot be re-machined in a rebuild.

## Firing order and the balance shaft

- The three crank pins are spaced 120° apart. A four-stroke engine fires each cylinder once every two crank turns, so a cylinder fires every 240° of rotation. Published firing order: **1-2-3** `⚠ verify` (single non-BMW source).
- Because the power strokes are evenly spaced, the engine pulls smoothly. The catch is a **rocking motion**: the front piston goes up while the rear one comes down, so the engine tries to see-saw end to end.
- To cancel that, the B38 has **one balance shaft** in the block, driven by a gear from the crankshaft and turning the opposite way. Weights on it produce an equal and opposite see-saw. The parts catalogue for the 318i lists exactly one "compensating shaft" with its gear and needle bearings.
- What is left over is absorbed by the engine mounts and by dampers in the drivetrain. A three-cylinder still has a distinctive off-beat sound and a slight tremor at idle – that is character, not a fault. A sudden *increase* in vibration is worth investigating (mounts or a misfire).

## Turbocharger and wastegate

- A turbocharger uses exhaust gas to spin a turbine, which drives a compressor that packs more air into the cylinders. More air allows more fuel and more torque from a small engine.
- The B38 uses **one single-scroll turbocharger** bolted to the exhaust side of the head, with the exhaust manifold and turbine housing made as one unit. (Twin-scroll turbos, used on the four-cylinder, separate the exhaust pulses of cylinder pairs; with three evenly spaced cylinders there is nothing to separate.)
- On the transverse B38, Continental supplied a turbo with a water-cooled **aluminium** turbine housing. Whether the longitudinal 318i unit uses the same aluminium housing is **not confirmed**.
- The turbo's centre bearing is lubricated by engine oil and cooled by engine coolant. Oil feed, oil return and coolant pipes all connect to it – these joints are where leaks appear with age.
- **Wastegate:** a flap that lets exhaust bypass the turbine to limit boost. On this engine family it is moved by an **electric actuator** (a small motor with a position sensor), not by vacuum. The engine computer positions it precisely. If the actuator loses power the flap opens, so the engine loses boost rather than over-boosting. A worn flap or linkage can rattle lightly at low revs.
- There is no separate blow-off valve on this family; BMW's training material says pressure spikes are handled by software.

## Charge-air cooling: air-to-air on this car

Compressing air heats it. Hot air is less dense, so it is cooled before entering the engine.

- **On the F30 318i the charge-air cooler is an air-to-air unit mounted at the front of the car, low down in the cooling pack.** Compressed air leaves the turbo, travels through a plastic charge-air line to the cooler, then back through a second line to the throttle body and intake manifold.
- Evidence: the 318i parts catalogue lists a plain plastic intake manifold (about 1.1 kg, with only a pressure/temperature sensor) and two "charge air lines". There are no coolant connections to the manifold. Front-mounted coolers sold for the F20/F30 are listed for both the older N20 and the B38.
- This differs from the F30 **330i (B48)** and **340i (B58)**, where the cooler is a water-cooled block built into the intake manifold with its own low-temperature coolant circuit. Do not apply 330i/340i charge-cooler advice to the 318i.
- Status: confirmed from parts data, not from a BMW training text. Check by eye: follow the fat plastic pipes from the turbo – they run forward to a slim radiator-like cooler beneath the main radiator.

A split charge-air hose or a loose clamp between turbo and throttle causes a hissing sound, low power and a "drivetrain" warning.

## Direct injection

- A low-pressure electric pump in the fuel tank feeds the engine.
- A **high-pressure pump** on the cylinder head, driven by a lobe on a camshaft, raises pressure to as much as **200 bar** on this first-generation engine. (Later TU engines went to 350 bar.)
- A fuel rail feeds one **solenoid injector per cylinder**, spraying straight into the combustion chamber rather than into the intake port.
- Benefits: the fuel spray cools the charge, which resists knock and allows an 11:1 compression ratio with a turbo.
- Side effect: no fuel ever washes over the intake valves, so oily vapour from the crankcase breather can bake onto them over many kilometres (see known-issues-and-recalls.md).

## Valvetronic and double VANOS

Two systems control how the engine breathes.

**Double VANOS** – variable camshaft *timing* on both camshafts.
- Each camshaft has a hydraulic adjuster on its sprocket. Oil pressure, switched by a solenoid valve, twists the camshaft a few degrees earlier or later relative to the crankshaft.
- This tunes overlap for low-rev torque, high-rev power and internal exhaust-gas recirculation.
- It depends on clean oil at the right pressure. Sludgy oil or a sticking solenoid produces VANOS fault codes and rough running.

**Valvetronic** – variable intake valve *lift*.
- Between the intake camshaft and the rocker there is an extra lever riding on an eccentric shaft. An electric servo motor turns the eccentric shaft, which changes how far the intake valves open – from a fraction of a millimetre to almost 10 mm.
- The engine controls its power mainly by valve lift instead of by a throttle plate. That removes most of the pumping loss a conventional throttle causes, saving fuel at part load.
- A throttle butterfly is still fitted. It stays mostly open and is used for fine control, for crankcase ventilation vacuum, and as a backup if Valvetronic fails.
- After the servo motor is replaced, the end stops must be re-learned with a diagnostic tool.

## Timing chain location

- The camshafts are driven by a chain at the **rear of the engine, on the gearbox side** – not at the front as on most engines.
- On this family the drive is in two stages: a lower chain from the crankshaft to an intermediate sprocket, and an upper chain from there to the camshafts, with a hydraulic tensioner and plastic guides. A separate small chain drives the oil pump.
- Consequence: the chain is well protected and usually quiet for life, but if it ever needs replacing, the gearbox (or engine) has to come out. It is a major job. Regular oil changes are the best protection.

## Belt drive

At the front of the engine one multi-rib belt, with an automatic tensioner, is driven by the crankshaft pulley. The pulley has a built-in vibration damper. The belt turns:

- the alternator,
- the air-conditioning compressor,
- the **coolant pump** (see below).

A snapped belt therefore means no charging **and** no coolant circulation. Stop the engine if the red battery lamp and rising temperature appear together.

## Cooling system and heat management module

- **Coolant pump: mechanical, belt-driven.** The 318i parts catalogue lists a coolant pump with its own belt pulley. (BMW's older N20 and N55 engines used an electric main pump – the B38 does not.)
- **Heat management module instead of a thermostat.** The same catalogue lists a "heat management module" on the 318i, the identical part used on the four-cylinder B46/B48 in rear-drive cars. It is an electrically driven rotary valve that the engine computer turns to decide where coolant goes: held in the engine for a fast warm-up, sent to the heater, or sent to the radiator. A normal thermostat just opens with heat; this unit is commanded.
- Note for cross-checking: BMW's 2014 training text for the *transverse* engine describes a map-controlled thermostat. The longitudinal 318i parts list shows the heat management module. Follow the parts list for this car.
- **Radiator** at the front with an electric fan.
- **Expansion tank** with a pressure cap and a level sensor. Never open it hot.
- **Oil-to-coolant heat exchanger** on the oil filter housing warms the oil quickly and then stops it overheating.
- **Gearbox oil heat exchanger**: coolant hoses run to a small exchanger for the automatic transmission fluid.
- **Turbo cooling**: coolant lines run to the turbocharger. The transverse engine has a small 20 W electric after-run pump that keeps coolant moving through the turbo after switch-off; its presence on the 318i is **not confirmed**.
- **Auxiliary radiator**: the catalogue shows an "additional radiator" for cars with automatic transmission or the hot-climate version from 2018 production. Whether your car has one is **not confirmed** – look behind the front bumper corner or have a workshop check by VIN.
- BMW treats the coolant as a long-life fill. Type and mix ratio are in fluids-and-capacities.md. Coolant types must not be mixed.

## Map-controlled oil pump

- A normal oil pump delivers more oil the faster it spins and wastes the excess through a relief valve. The B38's pump is a **variable-displacement vane pump**: an adjusting ring changes how much oil it moves per turn.
- The engine computer compares actual oil pressure with a stored target map (by speed, load and temperature) and adjusts the pump through a control valve. Low pressure when little is needed saves fuel; full pressure under load.
- The pump is chain-driven from the crankshaft and shares its housing with the **vacuum pump** that supplies the brake booster.
- If the control fails, a mechanical fallback keeps pressure high.
- The **oil filter** is a paper cartridge in a housing that also carries the oil-coolant heat exchanger. Its seals are a classic place for an oil or coolant weep on BMW engines.

## Electronic oil level measurement (no dipstick)

- There is **no dipstick**. A sensor in the sump measures the level and the car reports it in the cluster / iDrive.
- A quick status reading is available after driving; a more detailed measurement runs with the engine warm, idling, on level ground.
- If the sensor fails you cannot check the level at all, so treat an oil-level sensor fault as something to fix promptly.
- How to read it: diy-checks-and-basic-jobs.md.

## Crankcase ventilation (PCV)

- Some combustion gas always leaks past the piston rings into the crankcase. It must be removed and burned, not vented.
- The oil separator and pressure control valve are built into the **plastic cylinder head cover**.
- Two paths: at light load the gas is drawn through passages into the intake ports; under boost (when the manifold is pressurised) it is routed by a hose to the clean-air pipe ahead of the turbo.
- When the diaphragm or seals age you get whistling, oil seepage round the cover, rough idle or higher oil consumption. The fix is usually a new cover assembly.

## Ignition and engine computer

- One ignition coil sits on top of each spark plug – three coils, three plugs. The computer watches each cylinder's combustion and logs misfires per cylinder.
- Knock sensors on the block let it run as much ignition advance as the fuel allows, which is why fuel grade affects performance and economy.
- The engine computer (BMW calls it the DME) is a Bosch **MEVD17.2.3** according to BMW's training material for the B38. Its mounting position in the F30 318i is **not confirmed**.

## Engine mounts

- The engine and gearbox sit on rubber mounts: one each side of the engine on the front subframe and one under the gearbox.
- They isolate the three-cylinder's vibration from the body and stop the engine rocking under load. Whether the 318i's mounts are plain rubber or fluid-filled is **not confirmed**.
- Worn mounts show up as more idle vibration through the seat and wheel, and a thump when pulling away or when Start-Stop restarts.

## Start-stop hardware

Auto Start-Stop needs more than software:

- a **starter motor** built for many more start cycles (this car uses an ordinary geared starter, not a belt starter-generator),
- an **AGM battery** in the boot that tolerates repeated deep cycling,
- an **intelligent battery sensor** so the car knows the battery can restart the engine before it allows a stop,
- a **DC/DC converter** that holds voltage steady for the electronics while the starter cranks,
- a **hydraulic accumulator** inside the automatic gearbox that stores oil pressure, so the clutches engage instantly on restart (see drivetrain-explained.md).

## Parts shared with the B48 four-cylinder

BMW designed the B38 (three-cylinder), B48 (four) and B58 (six) as one family around a common 500 cc cylinder.

- Same bore, stroke and cylinder spacing; same combustion chamber design.
- Same concepts throughout: rear timing chain, Valvetronic, double VANOS, direct injection, map-controlled oil pump, sprayed bores, electric wastegate.
- Many service parts are shared or near-identical – for example, the 318i's heat management module carries the same part number as the one on rear-drive B46/B48 cars.
- BMW has said up to about 60% of parts are common between petrol engines in the family `⚠ verify`.
- What is different: one fewer cylinder, one balance shaft instead of two, a single-scroll instead of twin-scroll turbo, and on the 318i an air-to-air charge cooler.

Practical upshot: a mechanic who knows the B48 already knows most of this engine.

## Where things sit in a right-hand-drive F30

| Component | Position | Status |
|---|---|---|
| Engine | Lengthways, set well back; cylinder 1 at the front | Confirmed (rear-drive layout) |
| Drive belt, alternator, A/C compressor, coolant pump | Front of the engine | Confirmed (belt-driven pump in parts list) |
| Timing chain | Rear of the engine, against the bulkhead | Confirmed for the B38/B48 family |
| Charge-air cooler | Front of the car, low, in the radiator pack | Confirmed from parts data (air-to-air) |
| Radiator and fan | Front | Confirmed |
| Oil filler cap, ignition coils | Top of the engine, under the plastic cover | Confirmed |
| Turbocharger and exhaust manifold | Car's **right** – the **driver's side** in a right-hand-drive car | Observed on a right-hand-drive car |
| Intake manifold, throttle body | Opposite side: car's **left**, passenger side | `⚠ verify` – same reasoning |
| Air filter box | Across the front of the bay **ahead of the engine**, from the middle towards the car's **right** (driver's side), with a short duct back to the turbo | Seen on a photo of a right-hand-drive (South African) F30 318i M Sport engine bay listed on auctionnation.co.za, seen Dec 2026 |
| Coolant expansion tank | Car's **left** (passenger side), at the front of the bay beside the engine – on your right as you stand in front of the car | Observed on a right-hand-drive car; matches a photo of a right-hand-drive (South African) F30 318i M Sport engine bay listed on auctionnation.co.za, seen Dec 2026 |
| Washer fluid filler (blue cap) | Car's **right** (driver's side), at the back of the bay just ahead of the strut tower, next to the red jump-start cap; the reservoir itself is low in the front corner behind the bumper | Seen on a photo of a right-hand-drive (South African) F30 318i M Sport engine bay listed on auctionnation.co.za, seen Dec 2026; `⚠ verify` on this car |
| Brake fluid reservoir | Rear of the bay under the scuttle cover on the driver's (right) side, above the brake servo | `⚠ verify` – follows the pedal position in RHD cars |
| Jump-start positive post (red cap) and engine-bay power distribution box | Rear of the bay by the bulkhead, on the car's **right** (driver's side) | Seen on a photo of a right-hand-drive (South African) F30 318i M Sport engine bay listed on auctionnation.co.za, seen Dec 2026; `⚠ verify` on this car |
| Battery | Boot, right-hand side | Confirmed (BMW training) |

To settle the unconfirmed items, open the bonnet with this table and note what you see; then update the car's records. The owner check points are easy to recognise: a blue cap for washer fluid, a black pressure cap with a warning symbol for coolant, and the oil filler cap on top of the engine.

## Sources
- [BMW Technical Training ST1508 – B46 engine (describes the shared B38/B46 design; transverse installation)](https://archive.org/download/BMWTechnicalTrainingDocuments/ST1508%20F48%20Complete%20Vehicle/02_B46%20Engine.pdf) — engine designation scheme, sprayed bores, rear timing chain, Valvetronic 4th generation, electric wastegate, no blow-off valve, map-controlled oil pump with vacuum pump, no dipstick, crankcase ventilation paths, 200 bar fuel system, MEVD17.2.3
- [BMW parts catalogue data for F30 LCI 318i B38 (bmwfans.info)](https://bmwfans.info/parts-catalog/F30N/Europe/318i-B38/browse/engine) — one compensating (balance) shaft, belt-driven coolant pump, heat management module 11 53 7 644 811, plain intake manifold and charge air lines, wastegate actuator set, additional radiator applicability
- [BimmerWorld listing for heat management module 11537644811](https://www.bimmerworld.com/Cooling/Thermostats/Heat-Management-Module-AM-B46-11537644811.html) — same part number used on rear-drive B46/B48 cars; rotary-valve description
- [BMW B38 – Wikipedia](https://en.wikipedia.org/wiki/BMW_B38) — single-scroll turbo, Continental aluminium turbine housing (transverse engine), bore and stroke, compression ratio, model applications
- [Auto Świat – BMW/Mini 1.5T B38 technical and fault overview (Polish)](https://www.auto-swiat.pl/uzywane/co-warto-kupic/silnik-bmwmini-15t-b38-usterki-awarie-technika-eksploatacja/ypsyqv5) — timing chain at gearbox end, separate oil pump chain, balance shaft, single-scroll turbo
- [Euro Premium Parts – B38 engine guide](https://europremiumparts.com/blogs/bmw-buying-guides/bmw-b38-engine-guide-reliability-common-problems-tuning-potential) — firing order 1-2-3, B38A15 vs B38B15 distinction
- [Global Parts listing for charge air cooler 7618809](https://globalparts.co.uk/intercoolers/7618809/bmw-f20-f21-f30-f31-f32-n20-b38-charge-air-cooler-intercooler-radiator-7618809) — front-mounted air-to-air cooler listed for N20 and B38 in F20/F30
- [BMW Canada parts – intake system with charge air cooler 11618603914](https://shop.bmw.ca/p/BMW__/Intake-system-with-charge-air-cooler/69530816/11618603914.html) — shows the 330i (B48) uses a manifold-integrated cooler, unlike the 318i
- [BMW Technical Training ST1113 – F30 General Vehicle Electronics](https://archive.org/download/BMWTechnicalTrainingDocuments/ST1113%20F30%20Complete%20Vehicle/04_F30_General_Vehicle_Electronics1.pdf) — battery location, DC/DC converter with Auto Start-Stop, power distribution box position (left-hand-drive description)
- [fuse-box.info – BMW 3 Series F30](https://fuse-box.info/bmw/bmw-3-series-f30-f31-f34-2012-2018-fuses-and-relay/amp) — statement that the engine-bay box is on the opposite side in right-hand-drive cars
