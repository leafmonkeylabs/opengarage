---
title: Drivetrain explained – ZF 8-speed automatic, propshaft, differential, half-shafts
category: systems
tags: [transmission, zf-8hp, 8hp50, torque-converter, mechatronic, atf, propshaft, differential, halfshaft, rear-wheel-drive]
parts: [transmission, gear_selector, propshaft, differential, halfshaft_l, halfshaft_r]
verified: 2026-12-20
---
# Drivetrain explained – ZF 8-speed automatic, propshaft, differential, half-shafts

How power gets from the back of the engine to the rear wheels of the F30 LCI 318i, what each part does, how it behaves in each drive mode, and what wear feels like. Gear ratios, fluid grades and quantities are in specs-dimensions-performance.md and fluids-and-capacities.md.

## The power path

Engine → torque converter → 8-speed automatic gearbox → propshaft (under the centre tunnel) → rear differential → two half-shafts → rear wheels.

The 318i is rear-wheel drive only. There is no transfer case and nothing drives the front wheels.

## Which ZF 8HP this car has

- The gearbox is the **ZF 8HP50**, which BMW labels **GA8HP50Z**. This is confirmed twice: BMW's 3 Series LCI training document names GA8HP50Z as the LCI automatic, and the parts catalogue for the F30 LCI 318i lists every gearbox part under GA8HP50Z.
- Reading the name: G = gearbox, A = automatic, 8 = eight forward gears, HP = hydraulic control with planetary gears, 50 = torque class (roughly 500 Nm), Z = made by ZF.
- It is the second generation of the 8HP, developed from the 8HP45 used in pre-LCI four-cylinder cars. BMW's training text lists the changes: a wider ratio spread from two revised gear sets, and revised springs in two of the internal brakes to cut drag.
- The 318i's 220 Nm is far below what the unit is rated for. In this car the gearbox is lightly stressed.

Be careful with online advice for the 8HP45 (pre-LCI) or 8HP70/75 (bigger engines): the design is the same family, but parts and fluid quantities differ.

## Inside the gearbox

- **Four planetary gear sets** in a row give eight forward ratios and reverse.
- **Five shift elements** select the gears: two brakes (called A and B) and three clutches (C, D, E). In every gear three are closed and only two are open. Fewer open elements means less internal drag, which is one reason this gearbox is efficient.
- Most shifts swap just one element for another, which is why changes are quick and smooth and why it can skip gears (for example 8th straight to 2nd on kick-down).
- An oil pump driven from the converter housing supplies pressure. It only turns when the engine runs – the reason an automatic must not be towed with its driven wheels on the road.

## Torque converter and lock-up

- The torque converter is a fluid coupling between engine and gearbox. It lets the car sit in gear at a stop and multiplies torque when pulling away.
- Inside it is a **lock-up clutch**. Once the car is rolling, this clutch connects engine and gearbox mechanically so no power is lost in fluid slip.
- On the 8HP the lock-up clutch closes very early – shortly after pulling away – and then stays locked, or slips by a controlled small amount, through most driving. That is why the car feels direct, more like a dual-clutch gearbox than an old-style automatic.
- A torsional damper in the converter soaks up the engine's firing pulses. With a three-cylinder at low revs this damper works hard; a light drone or tremor at very low revs in a high gear under load is the engine's natural rhythm coming through.

## Mechatronic unit

- The "mechatronic" is the gearbox's brain and hands in one assembly: the hydraulic valve body, the pressure-control solenoids, sensors, and the transmission control unit (BMW calls the control function EGS).
- It is bolted to the underside of the gearbox **inside the oil pan**, bathed in fluid.
- It connects to the car's wiring through a plug with a sealing sleeve in the gearbox case. That sleeve is a known place for a slow fluid weep on 8HP gearboxes in general.
- The control unit *adapts*: it constantly measures how long each clutch takes to fill and corrects the pressures as parts wear. After a fluid service or repair, a workshop can reset these adaptations so the gearbox relearns.
- Shifting is by wire. The lever is only a switch; the parking lock is applied and released inside the gearbox by its own mechanism. That is why there is no simple cable to pull if the car is stuck in P (see owner-quick-guide.md).

## Start-stop pressure accumulator

When the engine stops at traffic lights, the gearbox oil pump stops too. A spring-loaded **hydraulic impulse reservoir** (listed in the 318i parts catalogue) stores a charge of pressurised oil and releases it at restart, so the clutches for first gear are filled the moment the engine fires. Without it there would be a delay and a jolt.

## How it behaves in each drive mode

| Mode | Shift behaviour |
|---|---|
| ECO PRO | Shifts up as early as possible, avoids downshifts, softens the accelerator. With the automatic it can decouple and coast when you lift off `⚠ verify`. |
| COMFORT | Balanced. Upshifts early in gentle driving, kicks down promptly when asked. |
| SPORT | Holds each gear longer, downshifts sooner under braking, sharper accelerator. |
| Lever pushed left (S) | Sport shift program regardless of mode. |
| Lever tapped forward/back, or paddles (M) | You choose the gear. The gearbox still downshifts as you slow and blocks any shift that would over-rev or stall the engine. |

The gearbox also uses information the car already has: it avoids upshifting mid-corner and holds gears downhill. With Navigation Professional, BMW's "ConnectedShift" can pick a gear in advance for a bend or junction the map knows about.

## Fluid: "lifetime fill" versus ZF's advice

- **BMW's position:** the automatic transmission fluid is filled for life. There is no fluid change in the service schedule, and Condition Based Service never asks for one.
- **ZF's position (the manufacturer of the gearbox):** change the fluid. ZF's service information for the 8HP oil-change kit recommends a change **every 80,000 to 120,000 km, or after 8 years at the latest**, sooner with hard use. ZF's current workshop pages point to its List of Lubricants for the interval and say shorter intervals suit sporty driving, lots of short trips, sustained high speed and towing.
- Why they differ: "lifetime" in a manufacturer's schedule is tied to design life and running-cost targets. Fluid still ages – heat breaks down its friction additives and it carries clutch dust – and fresh fluid keeps shifts consistent as the car gets older.
- **Practical view for this car:** a 2018 car reaches ZF's 8-year mark in 2026. A fluid service is reasonable preventive maintenance if it has not been done. It is a judgement call, not a BMW requirement.

What a proper 8HP fluid service involves:

1. New **oil pan** – on this gearbox the pan is plastic and the filter is built into it, so the pan is replaced, not cleaned.
2. New pan seal and bolts, and often a new mechatronic sealing sleeve while the pan is off.
3. The correct fluid: **ZF Lifeguard Fluid 8** or the equivalent BMW-approved fluid. See fluids-and-capacities.md. Generic "universal ATF" is not acceptable.
4. Filling with the engine running and checking the level at the filler plug **at a specified fluid temperature** read with a scan tool. Too hot or too cold gives a wrong level.
5. Often a second drain-and-fill, because one drain only removes part of the fluid.
6. Adaptation reset and a relearn drive.

This is not a driveway job without a lift, a scan tool and the temperature procedure.

## Gearbox cooling

Transmission fluid is cooled and warmed by engine coolant through a small heat exchanger (the parts catalogue lists coolant hoses to a "transmission oil heat exchanger"). This brings the fluid up to temperature quickly after a cold start and stops it overheating under load. A coolant leak at these hoses shows up near the gearbox, not at the radiator.

## Propshaft, flex disc and centre bearing

- The propshaft carries drive from the gearbox output to the differential.
- At the gearbox end it bolts on through a **flex disc** (also called a Hardy coupling or giubo): a thick rubber ring reinforced with cord. It absorbs driveline shock and small misalignment.
- Part-way along, a **centre bearing** in a rubber housing holds the shaft to the body. The 318i parts catalogue lists both the Hardy coupling and the centre bearing.
- At the differential end the shaft plugs onto the differential input and is secured with a threaded insert nut `⚠ verify`.

Wear signs:
- cracked or perished flex disc – a thud when taking up drive or changing between D and R, vibration under acceleration;
- worn centre bearing – a hum or vibration felt through the floor around certain speeds, sometimes a rattle on take-off.

## Rear differential

- The differential turns the drive through 90° and lets the two rear wheels rotate at different speeds in a corner.
- **Final drive ratio:** the parts catalogue lists **3.15:1** for the 318i with automatic transmission (and 3.08:1 otherwise). Treat 3.15 as the expected figure for this car and confirm against the tag on the differential or a VIN lookup before ordering parts.
- It is an **open differential** – no mechanical limited-slip unit. In normal driving, traction control deals with a spinning rear wheel by trimming engine torque and applying that wheel's brake. BMW's F30 training material also lists a brake-based differential-lock function (ADB) that works when DSC is switched off: braking the spinning wheel pushes torque across to the one with grip.
- The unit is bolted into the rear subframe on rubber mounts and has a tuned vibration absorber attached.
- It is filled with synthetic hypoid gear oil. BMW treats this as a lifetime fill too; many specialists change it at high kilometres. Grade and quantity: fluids-and-capacities.md.

Wear signs:
- a whine that changes pitch between accelerating and coasting – gear or bearing wear;
- oil mist or drips at the side seals (where the half-shafts enter) or the front input seal;
- a clunk on take-up – more often mounts, flex disc or half-shaft joints than the gears themselves.

## Half-shafts

- Each rear wheel is driven by a half-shaft (BMW: output shaft) with a constant-velocity joint at each end, sealed by a rubber boot full of grease.
- The outer end passes through the wheel bearing and hub and is held by a large nut.

Wear signs:
- a torn boot throwing grease around the inside of the wheel – cheap to fix if caught early, a new shaft if the joint has run dry;
- vibration under acceleration that disappears when coasting;
- clicking when pulling away on lock (less common on rear-drive cars than front-drive ones).

## Symptom guide

| What you notice | Likely area | Urgency |
|---|---|---|
| Harsh or flaring shifts, worse when hot | Old fluid, adaptations, or mechatronic | Have it scanned; fix soon |
| Delay then a bump engaging D or R | Low fluid, fluid age, engine/gearbox mounts | Fix soon |
| Bump on restart after an auto stop | Start-stop accumulator, mounts | Fix soon |
| Shudder at light throttle and low revs | Torque converter lock-up slip control, fluid; rule out an engine misfire first | Fix soon |
| "Transmission fault" message, stuck in one gear | Electrical or hydraulic fault in the mechatronic; low battery voltage can also cause it | Workshop |
| Red-brown oily drips under the middle of the car | Pan seal, sealing sleeve, cooler lines | Check level soon – low fluid damages the gearbox |
| Thud on take-up, D-to-R clunk | Flex disc, differential mounts, half-shaft joints | Fix soon |
| Hum or vibration from the centre at a set speed | Centre bearing, propshaft balance | Fix soon |
| Whine from the rear that changes on and off the throttle | Differential | Have it assessed |
| Dark gear-oil smell or wetness around the differential | Seal leak | Check level; fix soon |

## Sources
- [BMW Technical Training ST1509 – 3 Series LCI](https://archive.org/download/BMWTechnicalTrainingDocuments/ST1509%203%20Series%20LCI/3%20Series%20LCI.pdf) — GA8HP50Z as the LCI automatic, changes from GA8HP45Z, ConnectedShift, emergency release needing a special tool
- [BMW parts catalogue data for F30 LCI 318i B38 – automatic transmission (bmwfans.info)](https://bmwfans.info/parts-catalog/F30N/Europe/318i-B38/browse/automatic_transmission) — GA8HP50Z parts groups: oil pan, mechatronics, hydraulic impulse reservoir, torque converter
- [BMW parts catalogue data – rear axle drive (bmwfans.info)](https://bmwfans.info/parts-catalog/F30N/Europe/318i-B38/browse/rear_axle/rear_axle_drive) — final drive I=3.15 with automatic transmission, I=3.08 otherwise; hypoid axle oil; vibration absorber
- [BMW parts catalogue data – drive shaft (bmwfans.info)](https://bmwfans.info/parts-catalog/F30N/Europe/318i-B38/browse/drive_shaft) — Hardy coupling (flex disc) and centre bearing
- [ZF Aftermarket – reasons for a transmission oil change](https://aftermarket.zf.com/en/aftermarket-portal/knowledge-hub/inbrief-zf-oil-change-kits/) — ZF's case for fluid changes, kit contents (plastic pan with integrated filter), shorter intervals for hard use
- [ZF service information for the 8HP oil change kit (copy hosted on a forum)](https://www.audiworld.com/forums/attachments/a6-s6-c6-platform-discussion-58/95075d1539734130-how-often-does-tranny-needs-service-zf_si_oelwechselkit_8hp_50130_en.pdf) — 80,000–120,000 km or 8 years recommendation
- [ZF 8HP transmission – Wikipedia](https://en.wikipedia.org/wiki/ZF_8HP_transmission) — four gear sets and five shift elements, 8HP50 as second generation with a 500 Nm class rating, F30 LCI application
- [BMW Technical Training ST1113 – F30 Chassis Dynamics](https://archive.org/download/BMWTechnicalTrainingDocuments/ST1113%20F30%20Complete%20Vehicle/03_F30_Chassis_Dynamics1.pdf) — ADB brake-based differential lock function listed as active in DSC OFF
