---
title: Warning lights and Check Control messages
category: troubleshooting
tags: [warning-lights, check-control, cluster, engine-light, drivetrain-malfunction, oil, coolant, brakes, tpms, airbag, service]
parts: [cluster, engine, oil_system, cooling, battery, brake_hydraulics, abs_unit, steering_rack, airbags, transmission, wheel_fl, wheel_fr, wheel_rl, wheel_rr]
verified: 2026-12-20
---
# Warning lights and Check Control messages

What the instrument cluster lamps and text messages on the F30 318i mean, how urgent each one is, and what to check first. Written from general BMW F30 behaviour; the exact wording on your screen always wins.

## How BMW warnings work on this car

The car warns you in two layers:

1. **Lamps** in the cluster (symbols).
2. **Check Control messages**: a symbol plus a line of text in the cluster, with a longer explanation in iDrive.

To re-read messages later: iDrive → **My Vehicle** (or **Vehicle info**) → **Vehicle status** → **Check Control**. Stored messages stay listed until the cause is fixed.

Colour tells you the urgency:

| Colour | Meaning | What to do |
|---|---|---|
| Red | Danger to you or the car | Stop as soon as it is safe |
| Yellow / orange | Fault or reduced function | Drive gently, have it checked soon |
| Green / blue | A system is switched on | Nothing |

A yellow warning triangle in the cluster simply means "there is a Check Control message waiting – read it".

**Good habit:** photograph the message and note what you were doing (cold start, accelerating, raining). That detail is worth more to a mechanic than the symbol alone. Log it in the car's records.

## Urgency key used on this page

- **STOP NOW** – pull over safely, switch off, do not continue.
- **WORKSHOP** – drive gently and directly to a workshop; avoid high revs and long trips.
- **SOON** – safe to use normally; book it in within days to a couple of weeks.

## Engine lamps: full engine vs half engine

BMW uses two different engine symbols. They mean different things.

| Symbol | Meaning | Urgency | First checks |
|---|---|---|---|
| **Full engine outline, steady yellow** (the standard OBD "check engine" lamp) | The engine computer has stored an emissions-related fault. The car usually drives normally. | SOON | Is the fuel cap clicked tight? Scan for codes (see diagnostics-and-fault-codes.md). |
| **Full engine outline, flashing** | Active misfire severe enough to overheat the catalytic converter. | WORKSHOP – ease off immediately, low revs, shortest route | Do not keep accelerating hard. Likely an ignition coil or spark plug. |
| **Half-filled engine outline, yellow**, usually with "Drivetrain: drive moderately" or "full power not available" | The engine is protecting itself by limiting power (limp mode). | WORKSHOP | Stop, switch off for a minute, restart. If power returns, still scan for codes. Check oil level and coolant level. |
| **Engine / drivetrain message in red**, "stop carefully" | Serious drivetrain fault. | STOP NOW | Do not restart repeatedly. Arrange a tow. |

## Drivetrain malfunction

"Drivetrain malfunction" is BMW's general message for any fault that makes the engine or gearbox computer reduce power. It is a category, not a diagnosis.

On the B38 engine, causes reported most often are:

- a misfire (ignition coil, spark plug, or carbon-fouled intake valves),
- a boost problem (split hose, loose charge pipe clamp, wastegate actuator),
- a fuel pressure fault,
- a VANOS (camshaft timing) fault.

**First checks:** note whether the engine is running rough (misfire) or running smoothly but weak (boost or fuel). Read the fault codes before clearing anything. If the engine is shaking or the full engine lamp flashes, stop driving it.

## Oil pressure and oil level

| Lamp / message | Meaning | Urgency | First checks |
|---|---|---|---|
| **Red oil can** | Oil **pressure** too low. The engine is not being lubricated. | STOP NOW – switch off immediately | Do not restart. Check the oil level reading once stationary. If the level is fine, the car needs a tow. |
| **Yellow oil can**, "Engine oil level at minimum. Add 1 litre" | Oil **level** low. | SOON – top up at the next stop | Add 1 litre of approved oil (see diy-checks-and-basic-jobs.md and fluids-and-capacities.md). |
| Yellow oil can, "engine oil level too high" | Overfilled. | WORKSHOP | Do not drive hard. Too much oil can damage the engine. |
| "Oil level sensor fault" / no reading | The electronic sensor is not giving a value. | SOON | There is no dipstick on this engine, so a failed sensor means you cannot check the level – get it fixed. |

Pressure and level are different problems. A red oil can is one of the few lamps where driving "just to the next exit" can destroy the engine.

## Coolant temperature and coolant level

| Lamp / message | Meaning | Urgency | First checks |
|---|---|---|---|
| **Red thermometer**, "Engine overheated" | Coolant temperature too high. | STOP NOW | Stop, switch off, let it cool. **Never open the coolant cap hot.** Look for steam or coolant on the ground. |
| Yellow thermometer / "Engine temperature too high – drive moderately" | Getting hot; the car is reducing load. | WORKSHOP | Ease off, turn the air-conditioning off, let it recover. |
| **Yellow coolant-level symbol**, "Coolant level too low" | The expansion tank float has dropped. | SOON – check when cold | Top up to the mark with the correct coolant mix. If it needs topping up again within weeks, there is a leak (see known-issues-and-recalls.md). |

Note: petrol F30s show an **oil temperature** gauge in the cluster, not a coolant gauge `⚠ verify` on your car. It rises slowly – oil takes much longer to warm than coolant – so wait until the needle has moved well off the cold stop before using high revs.

## Battery and charging

| Lamp / message | Meaning | Urgency | First checks |
|---|---|---|---|
| **Red battery** | The alternator is not charging. The car is running on the battery alone and will stop when it is drained. | WORKSHOP – switch off non-essential loads; do not switch the engine off until you arrive | A broken drive belt also stops the water pump on this engine, so watch for overheating. |
| Yellow battery, "Battery discharged while stationary" | Something drew power while parked, or the battery is weak. | SOON | Take a long drive or use a maintainer. Repeats point to an ageing battery or a module not going to sleep. |
| "Increased battery discharge", comfort functions switched off | Energy management is shedding load to protect starting ability. | SOON | Same as above. |

## Brakes

| Lamp / message | Meaning | Urgency | First checks |
|---|---|---|---|
| **Red BRAKE / red circle with "!" or "P"**, goes out when the lever is lowered | Handbrake applied. | None | Lower the lever fully. |
| Same red lamp, **stays on with the handbrake off**, "Brake fluid" | Brake fluid level low. | STOP NOW if the pedal feels soft or long; otherwise WORKSHOP | Low fluid means worn pads or a leak. Do not just top up and forget it. |
| **Yellow circle with dashed arcs**, "Brake pads worn" | A pad wear sensor has been ground through. | SOON – typically some hundreds of kilometres of pad left, not thousands | Have pads and discs measured. The sensor must be replaced with the pads. |

## ABS and DSC

| Lamp / message | Meaning | Urgency | First checks |
|---|---|---|---|
| **DSC triangle with circling arrow, flashing** | Stability or traction control is intervening right now. | None | Normal on a slippery road. Ease off. |
| DSC lamp **steady**, with "DSC OFF" or "TRACTION" | You switched to DSC OFF or DTC with the button. | None | Short press of the DSC button to return to normal. |
| DSC lamp steady with a fault message, often together with **ABS** and **BRAKE** lamps | Stability control and/or ABS not working. Normal braking still works, but without anti-lock or skid correction. | WORKSHOP | Very often a wheel speed sensor or its wiring. Low battery voltage can also trigger this cluster of lamps. |
| Yellow **ABS** alone | Anti-lock function unavailable. | WORKSHOP | As above. |

## Tyre pressure

| Lamp / message | Meaning | Urgency | First checks |
|---|---|---|---|
| **Yellow tyre cross-section with "!"**, steady, with a message naming a wheel or "tyre pressure loss" | One or more tyres have lost pressure. | Pull over soon and look | On run-flat tyres: maximum 80 km/h, limited distance (see owner-quick-guide.md). On normal tyres: stop and inspect. |
| Same lamp **flashing, then steady** | The monitoring system itself has a fault or was not reset after a tyre or pressure change. | SOON | Set pressures cold, then run the reset (diy-checks-and-basic-jobs.md). |

Whether your car measures pressure directly (a sensor in each wheel) or indirectly (from wheel speeds) is **not confirmed** – see chassis-brakes-steering-explained.md for how to tell.

## Steering

| Lamp / message | Meaning | Urgency | First checks |
|---|---|---|---|
| **Yellow steering wheel with "!"** | Electric power steering fault; assistance may be reduced. | WORKSHOP | The car steers, but heavily. Restarting sometimes restores it; still have the fault read. |
| **Red steering wheel** | Power steering failed. | STOP NOW, continue only if you can steer safely at low speed | Tow recommended. |

## Airbag and restraints

| Lamp / message | Meaning | Urgency | First checks |
|---|---|---|---|
| **Red seated figure with airbag / belt symbol** staying on after start | Fault in the airbag or belt-tensioner system. Airbags may not deploy correctly. | WORKSHOP | Often a seat occupancy mat, a connector under a front seat, or low battery voltage. Do not probe airbag connectors yourself. |
| Red belt symbol with chime | A belt is not fastened. | – | Something heavy on the passenger seat can trigger it. |

## Transmission

| Lamp / message | Meaning | Urgency | First checks |
|---|---|---|---|
| **Yellow cog with "!"**, "Transmission fault – drive moderately" | Gearbox computer has a fault; may hold one gear. | WORKSHOP | Stop, switch off, wait a minute, restart. Scan for codes. |
| Cog with thermometer / "Transmission overheated" | Fluid too hot. | Stop and let it cool with the engine idling in P | Avoid heavy load; have the fluid and cooling checked. |
| Red transmission message | Serious fault. | STOP NOW | Tow on a flatbed. |

## Service due symbols (CBS)

Condition Based Service (CBS) tracks each maintenance item separately. At start-up the cluster briefly shows the next item with the distance or date remaining.

| Symbol | Item |
|---|---|
| Oil can | Engine oil service |
| Circle with brackets (front / rear axle shown) | Front or rear brake pads |
| Brake symbol with a drop or liquid lines | Brake fluid (time-based) |
| Car on a lift | Vehicle check (general inspection) |
| Spark plug | Spark plugs |
| § or calendar symbol | Statutory inspection date, if someone set it |

- **Green / OK**: nothing due.
- **Yellow triangle**: due now or very soon.
- **Red**: overdue.

To view and reset items, see diy-checks-and-basic-jobs.md. Intervals and what each service includes are in service-schedule.md.

## Everyday information lamps

| Lamp | Meaning |
|---|---|
| Yellow fuel pump | Reserve reached; range is shown in the cluster. |
| Windscreen with fountain | Washer fluid low. |
| Bulb with "!" | An exterior light has failed (the message names it). |
| Car with open door / bonnet / boot | Something is not latched. |
| "A" in a circular arrow | Auto Start-Stop status: lit when the engine is auto-stopped; crossed out when the system is unavailable or switched off. |
| Green arrows / headlight symbols | Indicators, lights on. Blue headlight = high beam. |
| Snowflake | Outside temperature near freezing (rarely relevant in most of Australia). |

## When to stop immediately – short list

Stop safely and switch off for any of these:

1. Red oil can.
2. Red thermometer or steam from the bonnet.
3. Red brake lamp with a soft or sinking pedal.
4. Red steering lamp.
5. Red drivetrain or transmission message.
6. Flashing engine lamp with a shaking engine (pull over; drive on only gently and briefly if you must).

## Sources
- [BMW 3 Series (F30) owner's manual, 2013 US edition](https://www.manualsdir.com/manuals/661577/bmw-2013-3-series.html?page=97) — tyre pressure monitor behaviour (flashing then steady for system fault), run-flat limits, oil level message asking for 1 litre; facts only, reworded
- [BMW Technical Training ST1113 – F30 Chassis Dynamics](https://archive.org/download/BMWTechnicalTrainingDocuments/ST1113%20F30%20Complete%20Vehicle/03_F30_Chassis_Dynamics1.pdf) — DSC / DTC / DSC OFF modes, single-stage pad wear sensors
- [BMW Technical Training ST1508 – B46 engine (covers the shared B38/B46 design)](https://archive.org/download/BMWTechnicalTrainingDocuments/ST1508%20F48%20Complete%20Vehicle/02_B46%20Engine.pdf) — no dipstick, electronic oil level sensor, misfire monitoring by the engine computer
