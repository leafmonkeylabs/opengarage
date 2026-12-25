---
title: Service schedule - Condition Based Service, practical intervals and resets
category: maintenance
tags: [service, cbs, condition-based-service, schedule, intervals, oil-service, brake-fluid, vehicle-check, microfilter, air-filter, spark-plugs, brake-pads, reset, service-inclusive, lifetime-fluids]
parts: [engine, oil_system, ignition, intake, cabin_filter, brake_fl, brake_fr, brake_rl, brake_rr, brake_hydraulics, transmission, differential, cooling, cluster, infotainment]
verified: 2026-12-20
---
# Service schedule - Condition Based Service, practical intervals and resets

How the 318i decides when it needs servicing, what each service item means, a realistic schedule for a car now out of warranty in Australia, and how to read and reset the service indicators.

## How Condition Based Service (CBS) works

The F30 has no fixed logbook schedule. Instead the car tracks a list of separate service items and shows, for each one, a remaining distance, a due date, or both.

- Each item counts down on its own. Some are driven by sensors (brake pad wear, oil condition and level), some by an algorithm using fuel burned, engine temperature, trip length and time (engine oil), and some by a simple timer or distance counter (brake fluid, vehicle check).
- Status is colour-coded: OK, due soon (yellow), overdue (red).
- Several items are "linked" to the oil service: instead of their own countdown, they fall due at every oil service, every second one, and so on.
- After work is done, the matching item is reset through the instrument cluster or a diagnostic tool. Resetting does not do the service; it only restarts the counter.

## CBS items and typical intervals

BMW publishes different intervals by market. The figures below are the typical European/Australian-pattern values; the car's own display overrides them.

| CBS item | What is done | Typical BMW interval | Confidence |
|---|---|---|---|
| Engine oil | Oil and filter change, service indicator reset | Calculated; commonly up to 25,000-30,000 km or 24 months, whichever first | Upper limit 30,000 km / 24 months from third-party schedules |
| Brake fluid | Complete fluid change | Every 24 months after the first change | confirmed pattern |
| Vehicle check | General inspection of the car: lights, wipers, belts, leaks, steering, suspension, brakes, tyres, underbody | not confirmed | No interval for this model was found. The service menu shows when it is next due |
| Microfilter (cabin filter) | Replace activated-carbon cabin filter | Linked to the oil service. An F30 forum listing of European intervals has it at every oil service; BMW schedules for other models say every second oil service or every 2 years | not confirmed for this model |
| Air filter | Replace engine air filter element | Linked to the oil service; every second oil service in the F30 forum listing. A Haynes schedule for the 5 Series caps it at 60,000 km / 48 months | ⚠ verify for the B38 |
| Spark plugs | Replace all three plugs | Linked to the oil service; published ranges run 30,000-60,000 km depending on engine | exact multiple for the B38 not confirmed - the cluster shows the remaining distance |
| Front brake pads | Replace pads and the wear sensor | By wear. Sensor on the front-left wheel | sensor-driven |
| Rear brake pads | Replace pads and the wear sensor | By wear. One sensor on the rear axle | sensor-driven |
| Statutory inspection | Reminder for roadworthy/registration inspection | Date set by the workshop; often unused in Australia | - |

Brake discs, the battery, tyres, wiper blades, coolant, transmission fluid and differential oil are **not** CBS items. They are either inspected during the vehicle check or have no BMW interval at all.

## A sensible schedule for Australian conditions

BMW's long intervals were set for fuel-economy and fleet-cost reasons on new cars. For a car that is now several years old, with a small turbocharged direct-injection engine, and used in heat and stop-start traffic, independent BMW specialists generally recommend shorter intervals. Use whichever comes first, time or distance.

| Item | Interval | Notes |
|---|---|---|
| Engine oil and filter | 10,000-15,000 km or 12 months | Use a BMW Longlife-approved oil. Roughly halving BMW's interval is the single most worthwhile change |
| Cabin microfilter | 12-24 months, or with every second oil change | Sooner in dusty or bushfire-smoke conditions |
| Engine air filter | 30,000-45,000 km or 3 years | Sooner in dusty areas |
| Spark plugs | 30,000-60,000 km (the published range for this model line); follow the car's own countdown if it is shorter | Three plugs |
| Brake fluid | 2 years | Same as BMW |
| Brake pads and discs | Inspect at every service | Budget on discs with every second set of pads |
| Coolant | 4-5 years | BMW gives no interval. Keep to the same coolant type |
| Automatic transmission fluid and pan/filter | 80,000-120,000 km or 8 years | BMW says lifetime; ZF, the gearbox maker, recommends this interval |
| Rear differential oil | About 100,000 km | BMW says lifetime |
| Drive belt | Inspect every service; replace on condition (cracks, glazing, noise) | No BMW interval found |
| Battery | Test yearly from about 5 years old | A replacement must be registered to the car |
| Wiper blades | 12 months | |
| Tyres | Pressure monthly; alignment check yearly or with new tyres | Staggered tyres cannot be rotated front to rear |
| A/C | No routine regas. Service only if cooling falls off | |
| Timing chain | No interval. Listen for rattle on cold start | Reported as uncommon on the B38; when it does need doing, labour is most of the bill |

The intervals in this table are consolidated workshop practice, not BMW figures. Items marked "BMW says lifetime" will never appear in the car's service display, so track them by date and odometer in the dashboard.

## Reading the service status

**In iDrive**
1. Open the vehicle status menu. A BMW manual of the same era gives the path as "Vehicle information" then "Vehicle status"; the top-level menu name on iDrive 6 (2018 model year) may differ. ⚠ verify the wording on the car.
2. Choose "Service required" (or "Service requirements").
3. Each CBS item is listed with its remaining distance and/or due date and a status colour. Selecting an item shows more detail.

**In the instrument cluster**
- The same list can be opened without iDrive through the cluster's service menu (see reset procedure below, steps 1-3) and read without resetting anything.

**Oil level** is read electronically (the engine has a level sensor and no dipstick in the parts catalogue). The exact menu entry and measuring conditions were not confirmed; see the owner's manual section on engine oil.

## Resetting service indicators

Reset an item only after the work has been done.

**Instrument cluster method (no tools)**
1. Close the doors. Press the start/stop button without touching the brake pedal so the ignition is on but the engine is off.
2. Wait for any start-up messages to clear.
3. Press and hold the trip-reset button at the bottom-left corner of the instrument cluster for about 10 seconds, until a service item appears in the cluster display.
4. Short presses of the same button step through the items: engine oil, front brake pads, rear brake pads, brake fluid, vehicle check, and so on.
5. On the item to reset, press and hold until "Reset?" appears, release, then press and hold again to confirm. The display shows the reset in progress and then a new interval.
6. Switch the ignition off.

Sources differ slightly on hold times and wording; the sequence above is the common F-series procedure. If it does not work, a BMW-capable diagnostic tool can reset any item.

**Things that block a reset**
- Brake pad items will not reset if the wear sensor has been worn through. Fit a new sensor first.
- Owners report that some items refuse a reset when they were reset recently or are nowhere near due.
- Brake fluid and vehicle check take a date; on some cars the tool asks for the service date.

## Service records

Whether this car keeps an electronic service history in iDrive, and who can write to it, was not confirmed. Ask a BMW dealer to print the service history held against the VIN, and keep invoices for all work - the Records and Documents pages are the place to store them.

## BMW Service Inclusive in Australia

Service Inclusive is BMW Australia's pre-paid servicing plan. BMW does not offer a per-service capped-price menu.

| Plan | Covers |
|---|---|
| Service Inclusive Basic | Scheduled CBS servicing: engine oil and filter, microfilter, air filter, spark plugs, brake fluid, vehicle check, including labour |
| Service Inclusive Plus | Basic, plus wear items: brake pads and discs, wiper blades, and clutch on manual cars |

- Standard term for petrol and diesel models is 5 years or 80,000 km, whichever comes first. Shorter 3 year / 40,000 km packages exist.
- Price for the 3 Series, Basic, 5 years / 80,000 km: quoted at $2,225 on BMW Australia's current page and $2,475 in a 2025 CarsGuide table. Prices change; confirm with a dealer.
- For used cars, BMW Australia lists a 3 year / 40,000 km Basic package for the 3 and 4 Series at $1,960, for vehicles older than 12 months that do not already have an active package. Whether a 2018 car still qualifies is not confirmed - ask a dealer with the VIN.
- A 5 year / 80,000 km package bought with this car when new will have run out by now. Packages are recorded against the VIN (⚠ verify transferability with a dealer), so it is worth asking a dealer whether any cover is still attached to the car.
- Work under the plan must be done at an authorised BMW dealer.

## Sources
- [BMW technical training - F30 displays, indicators and controls](https://archive.org/download/BMWTechnicalTrainingDocuments/ST1113%20F30%20Complete%20Vehicle/06_F30%20Displays%2C%20Indicators%20and%20Controls.pdf) - service items are reset through the cluster reset mode or the workshop system
- [RealOEM - 318i maintenance service parts](https://www.realoem.com/bmw/enUS/showparts?id=8E32-EUR-01-2018-F30N-BMW-318i&diagId=02_0083) - which consumables make up a service on this car
- [cararac.com - BMW 3 Series oil table](https://cararac.com/engine_oil/bmw/3-series.html) - 30,000 km / 24 month maximum oil interval
- [Haynes - BMW 3 Series maintenance plans](https://uk.haynes.com/pages/maintenance-plans-car-bmw-3-series) - typical ranges for microfilter, air filter, spark plugs, brake fluid, coolant
- [Bimmerpost F30 forum - European service intervals](https://f30.bimmerpost.com/forums/showthread.php?p=11412850) - oil 30,000 km / 24 months, microfilter with oil service, air filter every second oil service
- [ZF Aftermarket - 8HP oil change service information](https://www.audiworld.com/forums/attachments/a6-s6-c6-platform-discussion-58/95075d1539734130-how-often-does-tranny-needs-service-zf_si_oelwechselkit_8hp_50130_en.pdf) - 80,000-120,000 km or 8 year transmission oil change
- [Turner Motorsport - F30 maintenance package notes](https://www.turnermotorsport.com/p-338841-f30-328i-320i-2012-maintenance-service-package/) - extra oil change between BMW's scheduled services for out-of-warranty cars
- [BMW Insights - F30 service light reset](https://bmwinsights.com/how-to-reset-2017-bmw-330i-service-light/) - cluster reset sequence
- [CarTipsDaily - BMW vehicle check reset](https://cartipsdaily.com/bmw-vehicle-check-reset) - F-series cluster reset sequence
- [BMW X1 owner's manual (ManualsLib)](https://www.manualslib.com/manual/1294314/Bmw-X1.html?page=113) - iDrive "Vehicle information / Vehicle status" menu path
- [BMW Australia - Service Inclusive](https://bmw.com.au/en-au/offers-and-services/personal-services/service-inclusive.html) - plan terms and 3 Series pricing
- [CarsGuide - BMW capped price servicing](https://www.carsguide.com.au/car-advice/bmw-capped-price-servicing-cost-schedule-info-71482) - Basic vs Plus coverage, 5 year / 80,000 km term, price table
