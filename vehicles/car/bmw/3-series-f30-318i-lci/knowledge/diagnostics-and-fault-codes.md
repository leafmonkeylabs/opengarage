---
title: Diagnostics and fault codes
category: troubleshooting
tags: [diagnostics, obd2, fault-codes, dtc, bimmerlink, bimmercode, carly, ista, misfire, boost, vanos, shadow-memory, clearing-codes, live-data]
parts: [obd_port, ecu, engine, turbo, ignition, fuel_hp, transmission, abs_unit, battery, cluster]
verified: 2026-12-20
---
# Diagnostics and fault codes

How fault codes work on the F30 318i, which tools read them, what to scan after a warning, the codes most likely to appear on the B38 engine in plain language, and when clearing codes helps or hurts.

## Two code systems: generic OBD-II and BMW's own

The car speaks two "languages" through the same diagnostic socket.

| | Generic OBD-II codes | BMW-specific codes |
|---|---|---|
| Look like | A letter and four digits: **P0302** | Usually six characters, digits and letters A–F: **120308**, **130E20** |
| Who defines them | A worldwide standard. P0xxx means the same on any make. | BMW. Meanings come from BMW's own tables. |
| What they cover | Emissions-related faults in the engine (and some gearbox) computer | **Every** control unit: engine, gearbox, brakes/stability, steering, airbags, body computers, cluster, head unit, climate and more |
| Read by | Any cheap reader or app | A BMW-capable tool or app |
| Detail | A code, plus one "freeze frame" of engine data | The code, whether it is present right now, how many times it occurred, and the odometer reading and conditions when it was stored |

Letters in generic codes: **P** powertrain, **C** chassis, **B** body, **U** network. The first digit tells you who defined it: P**0**xxx is universal, P**1**xxx is manufacturer-specific.

One real fault often shows up in both systems – for example a misfire on cylinder 2 as generic P0302 and as a BMW misfire code for the same cylinder. The BMW entry is the more useful one.

**A code names a symptom the computer measured, not the part to buy.** "Boost pressure too low" can be a split hose, a loose clamp, a wastegate problem or a sensor. Diagnosis starts from the code; it does not end there.

## Where to plug in

The 16-pin diagnostic socket is in the driver's footwell. On a right-hand-drive car, look low on the right-hand side trim near the door and the bonnet release `⚠ verify` – details in electrical-and-electronics-explained.md.

## Tools, from simple to workshop-grade

| Tool | What it does | Limits |
|---|---|---|
| **Generic OBD-II reader or Bluetooth dongle with a free app** | Reads and clears generic engine codes, shows the check-engine status, readiness monitors and basic live data | Engine emissions faults only. Cannot see airbag, ABS/DSC, body or gearbox detail. Cannot register a battery or reset services. |
| **BimmerLink** (phone app + supported adapter) | BMW-specific diagnosis: reads and clears fault codes in all control units, shows live sensor values, and offers service functions such as battery registration | Diagnosis only – it does not change coding. No guided fault-finding. Feature list changes; check the current app before relying on a function. |
| **BimmerCode** (same maker, same adapters) | **Coding**: switching features and settings in control units, with automatic backups | Not a diagnostic tool. Does not read fault codes in any depth. |
| **Carly** (app + its own adapter, subscription) | All-in-one: fault reading across units, service resets, battery registration, coding, used-car checks | Ongoing subscription cost; depth per function varies. |
| **BMW-capable handheld scanners** (Foxwell, Autel, Launch and similar) | All-module fault reading, service functions, battery registration, some adaptations | Quality depends on model and software version. |
| **ISTA** (BMW's workshop system) | Everything: full fault memory with BMW's descriptions, guided test plans, wiring diagrams, service functions, adaptations, and programming of control units | Workshop software needing a proper interface, a powerful laptop and – for programming – a stable power supply. Dealers and BMW specialists use it. |

Adapters: F-series BMWs are reached either by a Bluetooth/Wi-Fi OBD adapter from the app's supported list, or by an **ENET cable** (OBD-to-Ethernet), which is the faster and more stable choice for coding.

For most owners a supported adapter with a BMW-specific diagnosis app covers day-to-day needs: reading every module after a warning, registering a battery, and watching live data.

Cautions:
- Buy the adapter the app recommends. Cheap clones drop the connection, which matters mid-coding.
- Do not leave a dongle plugged in. It can keep modules awake and drain the battery, and it is an open wireless door to the car.
- Never code or clear faults while driving.
- Connect a charger or maintainer for any long session with the ignition on. Low voltage creates new faults.

## What to do after a warning appears

1. **Stay safe first.** Red warning: stop (see warning-lights-and-messages.md).
2. **Capture the message.** Photo of the cluster text; note speed, engine temperature, weather, fuel level, what you were doing.
3. **Scan all control units**, not just the engine. Use a BMW-capable tool if you have one.
4. **Save the full result before clearing anything** – export or screenshot every code with its status, count and odometer value.
5. **Look at the timing.** Codes stored at the same odometer reading belong together. Twenty codes at one reading, mostly about voltage or lost communication, usually means one electrical event (weak battery, jump start), not twenty faults.
6. **Find the primary fault.** Engine misfire, boost, fuel or sensor codes are primary; "torque reduced", stability-control and gearbox "signal invalid from engine" entries are usually consequences.
7. **Check the basics** the code points to: oil and coolant level, hose clamps on the boost pipes, fuel cap, battery state.
8. **Decide:** safe to keep driving and watch, or book a workshop. Give them the saved scan.
9. **Log it** in the car's records with the codes and odometer.

## Common B38 / F30 fault codes in plain language

Only codes whose meaning could be confirmed are listed with numbers. BMW's exact text varies with software version, so treat the wording as a paraphrase and let your tool's description take priority.

### Misfires

| Code | Plain meaning | Usual causes on this engine |
|---|---|---|
| P0300 | Misfires detected on several cylinders or at random | Fuel quality, low fuel pressure, air leak, carbon on intake valves, worn plugs |
| P0301 / P0302 / P0303 | Misfire on cylinder 1 / 2 / 3 (cylinder 1 is at the front of the engine) | Ignition coil or spark plug on that cylinder most often; then injector; then a mechanical problem |
| BMW 1400xx–1403xx family (for example 140010) | BMW's misfire entries: several cylinders, or a specific cylinder; some add "with fuel cut-off" | Same as above. "With fuel cut-off" means the computer shut that injector off to protect the catalytic converter – do not keep driving. Exact number-to-cylinder mapping `⚠ verify` in your tool. |

Quick test for a single-cylinder misfire: swap that cylinder's ignition coil with a neighbour, clear the code, drive. If the misfire moves with the coil, replace the coil. If it stays, look at the plug, then the injector.

### Boost and turbo

| Code | Plain meaning | Usual causes |
|---|---|---|
| P0299 | Turbo underboost – less pressure than requested | Split or blown-off boost hose, loose clamp, wastegate not closing, air leak at the charge-air cooler |
| P0234 | Overboost – more pressure than requested | Wastegate sticking closed, actuator fault, sensor fault |
| BMW **120308** | Charging-pressure control: pressure too low | As P0299 |
| BMW **120408** | Charging-pressure control: pressure too high | As P0234 |
| BMW **123518** | Electric wastegate actuator: stiff movement | Wastegate linkage or actuator wear. Reported from a Mini bulletin for the transverse engine `⚠ verify` for the 318i. |

A boost fault with a hiss under acceleration is almost always a hose. Look before paying for a turbo.

### Mixture and fuel

| Code | Plain meaning | Usual causes |
|---|---|---|
| P0171 | Mixture too lean (the computer is adding fuel to compensate) | Unmetered air: crankcase-ventilation diaphragm in the cylinder head cover, split intake hose, loose oil filler cap; or low fuel pressure |
| P0172 | Mixture too rich | Leaking injector, fuel in the oil from many short trips, sensor fault |
| P0087 | Fuel rail pressure too low | High-pressure pump, low-pressure supply, pressure sensor, very low fuel |
| P0442 / P0455 / P0456 | Leak in the fuel-vapour (evap) system: small / large / very small | Fuel cap not sealing is the first thing to check, then the vent valve and hoses |

### Camshaft timing (VANOS) and Valvetronic

| Code | Plain meaning | Usual causes |
|---|---|---|
| P0011 / P0012 | Intake camshaft timing more advanced / more retarded than commanded | Oil level or condition, VANOS solenoid valve, adjuster; software |
| P0014 / P0015 | The same for the exhaust camshaft | As above |
| P0016 / P0017 | Crankshaft and camshaft signals do not line up | Can be a sensor; can also indicate timing-chain wear – have it diagnosed properly |
| BMW **130104 / 130108** | Intake VANOS control fault (camshaft sticking / target position not reached) `⚠ verify` wording | As above |
| BMW **130304 / 130308** | Exhaust VANOS control fault `⚠ verify` wording | As above |

A BMW bulletin (SI B12 08 18) ties this group of 13xxxx codes to an engine-software error on several related engines built up to March 2018, fixed by reprogramming. The 318i's engine is not named in it, but if these codes appear with no mechanical cause, ask whether newer engine software exists before replacing parts.

Valvetronic faults (the eccentric-shaft motor or its position sensing) typically bring rough idle and reduced power; the engine falls back to using the throttle plate. The motor's end stops must be re-learned with a diagnostic tool after repair. No specific code numbers were confirmed.

### Cooling and temperature

| Code | Plain meaning | Usual causes |
|---|---|---|
| P0128 | Engine not reaching normal temperature quickly enough | On this car, the heat management module (the electronically controlled coolant valve) or a temperature sensor |
| P0117 / P0118 | Coolant temperature sensor signal too low / too high | Sensor or wiring |

### Emissions hardware

| Code | Plain meaning | Usual causes |
|---|---|---|
| P0420 | Catalytic converter efficiency below threshold | An ageing catalyst, but first rule out misfires, exhaust leaks and oxygen-sensor faults |
| P0130–P0141 range | Oxygen (lambda) sensor signal or heater faults | Sensor, wiring, exhaust leak |

### Electrical and chassis entries you are likely to see

No code numbers were confirmed for these; they are described by type.

- **Undervoltage / overvoltage** entries in many units – after a flat battery, jump start or battery change. Harmless if they do not return.
- **"No message from …" / communication faults** – one unit did not hear another. Usually a side effect of low voltage; if it names the same unit repeatedly, that unit or its wiring is suspect.
- **Wheel speed sensor** faults in the stability-control unit – ABS and DSC lamps together; sensor or wiring at one wheel.
- **Battery / energy-management entries** – "closed-circuit current exceeded", "battery deep discharge", battery sensor faults. Point to an ageing battery or something not going to sleep.
- **Transmission adaptation or pressure entries** – after fluid ageing or battery events; persistent ones need a specialist.
- **Tyre monitor not initialised** – run the reset after setting pressures.

## Shadow faults and information entries

BMW control units keep more than one list.

- The **main fault memory** holds confirmed faults. These are what light warning lamps and what basic tools display.
- A second list – usually called the **shadow memory**, sometimes "info memory" or "history memory" – holds events the control unit noticed but did not confirm as a fault: a value that drifted briefly out of range, a single misfire burst, a momentary lost message.
- Shadow entries do **not** light a lamp, and many apps do not show them at all. ISTA and the deeper tools list them separately.

How to treat them:

- On their own they are background noise. Every car has some.
- They become useful when you are chasing an **intermittent** problem: a shadow entry at the same odometer reading as the hiccup you felt is a strong clue.
- Do not let anyone sell a repair on the strength of a shadow entry alone, with no symptom and no confirmed fault.

Also note each fault's **status**: "present" (happening now) versus "not present / stored" (happened earlier), and its **frequency counter**. One occurrence 20,000 km ago is history; forty occurrences in the last week is a live problem.

## Live data worth watching

With a BMW-capable app you can watch values instead of waiting for a code:

| Value | What it tells you |
|---|---|
| Coolant and oil temperature | Whether the engine reaches and holds normal temperature |
| Boost pressure: target vs actual | A gap under load means a leak or wastegate issue |
| Fuel trims (short- and long-term) | Large positive correction = lean (air leak, fuel supply); large negative = rich |
| Fuel rail pressure: target vs actual | Supply or pump problems |
| Misfire counters per cylinder | Which cylinder is unhappy, before a code sets |
| VANOS angles: target vs actual | Slow or sticking camshaft adjustment |
| Battery voltage and state of charge | Battery health, and whether short trips are running it down |

Record a short log while the problem is happening. It is the most useful thing you can hand a workshop.

## Clearing codes: when it makes sense

**Sensible**

- **After a repair**, to confirm the fault stays away.
- **After a known electrical event** (flat battery, battery replacement, jump start) – once you have saved the list – to remove the cascade of voltage and communication entries.
- **To test whether a stored fault is still active**: save, clear, drive the same conditions, rescan.
- To put out a lamp for something already fixed, such as a loose fuel cap.

**Not sensible**

- **Before you have saved the scan.** Clearing erases the freeze-frame data a mechanic needs. This is the most common self-inflicted diagnostic problem.
- **Instead of a repair.** A real fault comes back – sometimes after damage has been done.
- **With a flashing engine lamp or active misfire.** Fix the cause; the catalytic converter is at risk.
- **Airbag, brake or steering faults** you do not understand. Have them diagnosed.
- **Just before an inspection or sale** to hide a problem. Clearing also resets the engine computer's self-test "readiness" flags, which shows that codes were recently wiped, and the fault will return for the next owner.

What clearing does **not** do: it does not reset service intervals, register a battery, or erase learned adaptations – those are separate functions. And a fault that is present right now will simply set again, often before you have unplugged the tool.

## When to go straight to a specialist

- Any red warning, overheating or oil-pressure warning.
- Misfires that return after a coil or plug swap.
- Timing correlation codes (P0016 / P0017) or a rattle at cold start.
- Airbag, steering or brake-system faults.
- Gearbox faults that return after a restart.
- Anything needing programming, control-unit replacement or key work.

Choose a workshop that uses ISTA or equivalent BMW-level equipment, and ask for the printed fault memory and test results with the invoice.

## Sources
- [NHTSA copy of BMW service bulletin SI B12 08 18](https://static.nhtsa.gov/odi/tsbs/2018/MC-10136333-9999.pdf) — BMW six-character VANOS fault codes, software cause, ISTA programming, engines covered
- [NHTSA copy of BMW/MINI service action SI M11 13 16](https://static.nhtsa.gov/odi/tsbs/2016/MC-10146800-9999.pdf) — example of a crankshaft-sensor fault code as a symptom of a mechanical problem
- [BMW Technical Training ST1508 – B46 engine (shared B38/B46 design)](https://archive.org/download/BMWTechnicalTrainingDocuments/ST1508%20F48%20Complete%20Vehicle/02_B46%20Engine.pdf) — Valvetronic fallback to throttle control and teach-in, misfire monitoring per cylinder, electric wastegate position sensing
- [BMW Technical Training ST1113 – F30 General Vehicle Electronics](https://archive.org/download/BMWTechnicalTrainingDocuments/ST1113%20F30%20Complete%20Vehicle/04_F30_General_Vehicle_Electronics1.pdf) — diagnostic socket, bus systems and gateway, energy-management fault entries
- [BimmerLink](https://bimmerlink.app) — app scope: fault reading in all control units, live values, service functions
- [BimmerCode](https://bimmercode.app) — app scope: coding with backups, supported adapters
- [Carly](https://www.mycarly.com) — app scope: diagnostics, coding and service functions by subscription
- [Euro Premium Parts – B38 engine guide](https://europremiumparts.com/blogs/bmw-buying-guides/bmw-b38-engine-guide-reliability-common-problems-tuning-potential) — misfire codes P0300–P0303 linked to carbon build-up and ignition parts on the B38
