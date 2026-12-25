// Shared facts for the 3D car: the space the builders work in, which side things sit on,
// the body styles, and the parts that have a shape.
//
// Every car is modelled once, at one reference size, and then stretched to the size in its pack
// (fit.js). The numbers below describe that reference body. They are not any other car's dimensions.
//
// Coordinates, in metres: +X forward, +Y up, +Z = the car's RIGHT side.
// Ground is Y = 0. Origin is under the middle of the wheelbase, on the centreline.
// "_l / fl / rl" parts are at -Z, "_r / fr / rr" parts at +Z.

export const DIM = {
  length: 4.633, width: 1.811, height: 1.429, wheelbase: 2.810,
  frontAxleX: 1.405, rearAxleX: -1.405,
  noseX: 2.181,          // front overhang 0.776
  tailX: -2.452,         // rear overhang 1.047
  groundClearance: 0.14,
  // Wheel centres. z is the wheel's centre plane; tyres sit ~10-18 mm inside the arch lip.
  front: { x: 1.405, z: 0.775, tyreRadius: 0.330, tyreWidth: 0.225, rimRadius: 0.2286 },
  rear: { x: -1.405, z: 0.768, tyreRadius: 0.330, tyreWidth: 0.255, rimRadius: 0.2286 },
  archRadius: 0.372,
  // Stations along the body (X).
  cowlX: 0.80,             // windscreen base / bulkhead top
  firewallX: 0.72,         // bulkhead between engine bay and cabin, at floor level
  windscreenTopX: 0.05,
  roofPeakX: -0.50,
  rearScreenTopX: -1.35,
  rearScreenBaseX: -2.06,
  frontDoorFrontX: 0.62, bPillarX: -0.42, rearDoorRearX: -1.30,
  rearSeatBackX: -1.42,    // boot starts behind this
  // Heights (Y).
  cabinFloorY: 0.20, bootFloorY: 0.44, tunnelTopY: 0.36,
  frontStrutTopY: 0.90, rearDamperTopY: 0.78,
  discRadius: 0.150, discThicknessFront: 0.022, discThicknessRear: 0.020,
};

// Which side things are on: +1 = right, -1 = left. The pack and the owner's settings decide where
// they can; the rest is a common arrangement. Geometry follows these values.
export function layoutFor(info, steering) {
  const lay = info.layout || {}, side = (v, other) => (v === 'right' ? 1 : v === 'left' ? -1 : other);
  const driver = side(steering, side((info.steering || [])[0], -1));
  const filler = side(lay.fuel_filler_side, 1);
  return {
    driverSide: driver,
    turboSide: 1, intakeManifoldSide: -1, airboxSide: 1, coolantTankSide: -1, washerTankSide: 1, jumpPostSide: 1,
    brakeBoosterSide: driver, absUnitSide: -1, ecuSide: -1,
    battery: lay.battery_12v || 'engine-bay',
    batterySide: lay.battery_12v === 'boot' ? 1 : -driver,
    rearFuseBoxSide: 1, frontFuseBoxSide: -driver, obdPortSide: driver, cabinFilterSide: -driver,
    fuelFillerSide: filler, tailpipeSide: side(lay.tailpipe_side, -1), chargePort: lay.charge_port || 'front-left',
  };
}

// Monotone cubic interpolation through [x, y] points: smooth, never overshoots.
export function curve(points) {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const n = xs.length, d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i]
      + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

// The lower body as functions of X, for every style.
const base = {
  // Half the body width at its widest point for this station.
  // (The plan view is rounded, so the width closes to nothing at the very nose and tail.)
  // Tail in plan: a superellipse, so the gently bowed rear face rolls round the corners without a kink.
  halfWidth: curve([[-2.452, 0.0], [-2.4514, 0.1875], [-2.4504, 0.25], [-2.4496, 0.2812], [-2.4487, 0.3125], [-2.4475, 0.3438], [-2.446, 0.375], [-2.4442, 0.4062], [-2.442, 0.4375], [-2.4394, 0.4688], [-2.4364, 0.5], [-2.4327, 0.5312], [-2.4285, 0.5625], [-2.4235, 0.5938], [-2.4176, 0.625], [-2.4106, 0.6562], [-2.4023, 0.6875], [-2.3923, 0.7188], [-2.38, 0.75], [-2.3644, 0.7812], [-2.3434, 0.8125], [-2.3114, 0.8438], [-2.17, 0.875],
    [-2.0, 0.887], [-1.405, 0.9055], [-0.7, 0.892],
    [0, 0.890], [0.7, 0.892], [1.405, 0.9055], [1.60, 0.898], [1.74, 0.878], [1.85, 0.842], [1.94, 0.79], [2.01, 0.725],
    [2.07, 0.645], [2.115, 0.56], [2.147, 0.46], [2.166, 0.36], [2.176, 0.25], [2.180, 0.13], [2.181, 0]]),
  // Underside of the body (sills, bumper lower edges).
  bottomY: curve([[-2.452, 0.37], [-2.451, 0.345], [-2.446, 0.32], [-2.43, 0.298], [-2.40, 0.284], [-2.34, 0.274], [-2.25, 0.266],
    [-2.0, 0.235], [-1.5, 0.17], [1.0, 0.15], [1.95, 0.163], [2.07, 0.178], [2.125, 0.198], [2.158, 0.235], [2.172, 0.285],
    [2.179, 0.345], [2.181, 0.42]]),
  // Shoulder / belt line: top of the doors and guards at the body side.
  // The tail drops in two stages: the upright boot-lid face, then the bumper standing proud below it.
  beltY: curve([[-2.452, 0.775], [-2.449, 0.79], [-2.44, 0.803], [-2.418, 0.82], [-2.412, 0.925], [-2.402, 0.965], [-2.385, 0.985],
    [-2.35, 0.998], [-2.2, 1.008], [-1.95, 1.01], [-1.30, 1.00], [-0.42, 0.965], [0.62, 0.935], [0.80, 0.925], [1.405, 0.86],
    [1.9, 0.785], [2.05, 0.742], [2.11, 0.72], [2.15, 0.70], [2.168, 0.675], [2.177, 0.61], [2.181, 0.49]]),
  // Centreline top of the lower body: bonnet and boot lid (under the cabin it is just the belt).
  // The boot lid ends in a small spoiler lip; the nose stays tall right to the front (upright face).
  deckY: curve([[-2.452, 0.785], [-2.449, 0.80], [-2.44, 0.812], [-2.418, 0.83], [-2.412, 0.94], [-2.402, 0.985], [-2.385, 1.008],
    [-2.35, 1.024], [-2.25, 1.037], [-2.12, 1.044], [-2.06, 1.046], [-1.95, 1.05], [-1.30, 1.02], [-0.42, 0.985], [0.62, 0.955], [0.80, 0.98], [1.405, 0.905],
    [1.9, 0.815], [2.05, 0.772], [2.11, 0.75], [2.15, 0.728], [2.168, 0.70], [2.177, 0.63], [2.181, 0.50]]),
};

// Body styles. Each gives the roof line and where the rear screen starts and ends; everything else is shared.
//   roof     centreline height of the glasshouse: [x, y] points
//   top      x of the top of the rear screen         foot   x of its bottom edge
//   sweep    plan curvature of the top surfaces      half   half-width of the pillar line
//   beltAt   height of the window line, as a share of the car's height (0.65 unless given)
//   lid      half-width of the rear screen and lid   quarterGlass  [front, rear] x of a window behind the rear door
const FRONT = [[-0.1, 1.41], [0.1, 1.375], [0.45, 1.20], [0.80, 0.985], [0.83, 0.97]];
const SWEEP_FRONT = [[-0.3, 0], [0.05, 0.25], [0.83, 0.25], [1.05, 0.07], [2.181, 0.07]];
const HALF_FRONT = [[-0.5, 0.60], [0.05, 0.575], [0.80, 0.72], [1.4, 0.71], [1.95, 0.63], [2.10, 0.50], [2.181, 0.30]];
const STYLES = {
  sedan: {
    roof: [[-2.08, 1.036], [-2.06, 1.046], [-1.75, 1.19], [-1.45, 1.32], [-1.35, 1.355], [-1.0, 1.405], [-0.5, 1.429]], top: -1.35, foot: -2.08,
    sweep: [[-2.452, 0], [-2.38, 0], [-2.22, -0.12], [-2.06, -0.22], [-1.35, -0.22], [-0.95, 0]],
    half: [[-2.452, 0.45], [-2.40, 0.62], [-2.25, 0.665], [-2.06, 0.67], [-1.35, 0.575]],
    lid: [[-2.452, 0.60], [-2.38, 0.62], [-2.25, 0.645], [-2.08, 0.642], [-1.35, 0.545], [0, 0.545]],
    parcelShelf: true, fair: true,
  },
  hatch: {
    roof: [[-2.40, 1.0], [-2.37, 1.03], [-2.27, 1.12], [-1.97, 1.322], [-1.86, 1.362], [-1.5, 1.402], [-1.0, 1.424], [-0.5, 1.429]], top: -1.87, foot: -2.37,
    sweep: [[-2.452, 0], [-2.41, -0.02], [-2.35, -0.07], [-1.86, -0.11], [-1.4, 0]],
    half: [[-2.452, 0.45], [-2.41, 0.62], [-2.36, 0.65], [-1.87, 0.565], [-1.35, 0.585]],
    lid: [[-2.452, 0.60], [-2.40, 0.605], [-2.36, 0.61], [-1.87, 0.525], [0, 0.525]], quarterGlass: [-1.40, -1.86],
  },
  suv: {
    roof: [[-2.41, 1.0], [-2.385, 1.03], [-2.34, 1.10], [-2.22, 1.29], [-2.13, 1.362], [-1.7, 1.405], [-1.0, 1.429], [-0.5, 1.429]], top: -2.14, foot: -2.385,
    sweep: [[-2.452, 0], [-2.41, -0.02], [-2.35, -0.05], [-2.0, -0.06], [-1.5, 0]],
    half: [[-2.452, 0.45], [-2.42, 0.62], [-2.37, 0.66], [-2.14, 0.605], [-1.35, 0.60]],
    lid: [[-2.452, 0.60], [-2.41, 0.61], [-2.37, 0.62], [-2.14, 0.565], [0, 0.565]], quarterGlass: [-1.40, -2.08], beltAt: 0.675,
  },
  pickup: {
    roof: [[-1.42, 1.02], [-1.39, 1.03], [-1.33, 1.12], [-1.24, 1.29], [-1.17, 1.36], [-0.95, 1.41], [-0.6, 1.429], [-0.5, 1.429]], top: -1.18, foot: -1.39,
    sweep: [[-2.452, 0], [-1.45, 0], [-1.38, -0.03], [-1.1, -0.03], [-0.9, 0]],
    half: [[-2.452, 0.45], [-2.40, 0.64], [-2.25, 0.70], [-1.45, 0.70], [-1.36, 0.66], [-1.18, 0.60]],
    lid: [[-2.452, 0.60], [-2.38, 0.63], [-2.25, 0.66], [-1.45, 0.66], [-1.36, 0.61], [-1.18, 0.55], [0, 0.55]], beltAt: 0.67, rearSeat: [0.20, -0.045],
  },
};
const LIKE = { coupe: 'sedan', wagon: 'suv', mpv: 'suv', van: 'suv' };

export function bodyShape(style, grille) {
  const id = STYLES[style] ? style : LIKE[style] || 'sedan', d = STYLES[id];
  const roof = curve([...d.roof, ...FRONT]), from = d.roof[0][0];
  return {
    ...d, id, grille: grille || 'single',
    sweep: curve([...d.sweep, ...SWEEP_FRONT]), half: curve([...d.half, ...HALF_FRONT]), lid: curve(d.lid),
    // Height of the glasshouse over the centreline; null in front of and behind it.
    profile: { ...base, roofY: (x) => (x < from || x > 0.83 ? null : roof(x)) },
  };
}

export const PARTS = {
  engine: { system: 'engine', internal: true },
  turbo: { system: 'engine', internal: true },
  intake: { system: 'engine', internal: true },
  charge_cooler: { system: 'engine', internal: true },
  cooling: { system: 'engine', internal: true },
  coolant_tank: { system: 'engine', internal: true },
  oil_system: { system: 'engine', internal: true },
  ignition: { system: 'engine', internal: true },
  fuel_hp: { system: 'engine', internal: true },
  belt_drive: { system: 'engine', internal: true },
  ac_compressor: { system: 'engine', internal: true },
  engine_mounts: { system: 'engine', internal: true },
  ecu: { system: 'engine', internal: true },
  fuel_tank: { system: 'fuel', internal: true },
  fuel_filler: { system: 'fuel', internal: false },
  evap: { system: 'fuel', internal: true },
  exhaust_cat: { system: 'fuel', internal: true },
  exhaust_mid: { system: 'fuel', internal: true },
  exhaust_rear: { system: 'fuel', internal: true },
  transmission: { system: 'drivetrain', internal: true },
  propshaft: { system: 'drivetrain', internal: true },
  differential: { system: 'drivetrain', internal: true },
  halfshaft_l: { system: 'drivetrain', internal: true },
  halfshaft_r: { system: 'drivetrain', internal: true },
  strut_fl: { system: 'suspension', internal: true },
  strut_fr: { system: 'suspension', internal: true },
  arms_fl: { system: 'suspension', internal: true },
  arms_fr: { system: 'suspension', internal: true },
  arb_front: { system: 'suspension', internal: true },
  steering_rack: { system: 'suspension', internal: true },
  subframe_front: { system: 'suspension', internal: true },
  damper_rl: { system: 'suspension', internal: true },
  damper_rr: { system: 'suspension', internal: true },
  arms_rl: { system: 'suspension', internal: true },
  arms_rr: { system: 'suspension', internal: true },
  arb_rear: { system: 'suspension', internal: true },
  subframe_rear: { system: 'suspension', internal: true },
  brake_fl: { system: 'brakes', internal: false },
  brake_fr: { system: 'brakes', internal: false },
  brake_rl: { system: 'brakes', internal: false },
  brake_rr: { system: 'brakes', internal: false },
  wheel_fl: { system: 'brakes', internal: false },
  wheel_fr: { system: 'brakes', internal: false },
  wheel_rl: { system: 'brakes', internal: false },
  wheel_rr: { system: 'brakes', internal: false },
  handbrake: { system: 'brakes', internal: true },
  brake_hydraulics: { system: 'brakes', internal: true },
  abs_unit: { system: 'brakes', internal: true },
  battery: { system: 'electrical', internal: true },
  jump_terminals: { system: 'electrical', internal: true },
  fusebox_front: { system: 'electrical', internal: true },
  fusebox_rear: { system: 'electrical', internal: true },
  obd_port: { system: 'electrical', internal: true },
  headlight_l: { system: 'electrical', internal: false },
  headlight_r: { system: 'electrical', internal: false },
  foglight_l: { system: 'electrical', internal: false },
  foglight_r: { system: 'electrical', internal: false },
  taillight_l: { system: 'electrical', internal: false },
  taillight_r: { system: 'electrical', internal: false },
  parking_sensors: { system: 'electrical', internal: false },
  bonnet: { system: 'body', internal: false },
  boot: { system: 'body', internal: false },
  door_fl: { system: 'body', internal: false },
  door_fr: { system: 'body', internal: false },
  door_rl: { system: 'body', internal: false },
  door_rr: { system: 'body', internal: false },
  fender_l: { system: 'body', internal: false },
  fender_r: { system: 'body', internal: false },
  quarter_l: { system: 'body', internal: false },
  quarter_r: { system: 'body', internal: false },
  roof: { system: 'body', internal: false },
  windscreen: { system: 'body', internal: false },
  rear_window: { system: 'body', internal: false },
  bumper_front: { system: 'body', internal: false },
  bumper_rear: { system: 'body', internal: false },
  grille: { system: 'body', internal: false },
  mirror_l: { system: 'body', internal: false },
  mirror_r: { system: 'body', internal: false },
  wipers: { system: 'body', internal: false },
  washer_tank: { system: 'body', internal: true },
  underbody: { system: 'body', internal: false },
  cluster: { system: 'interior', internal: true },
  infotainment: { system: 'interior', internal: true },
  steering_wheel: { system: 'interior', internal: true },
  gear_selector: { system: 'interior', internal: true },
  seat_driver: { system: 'interior', internal: true },
  seat_passenger: { system: 'interior', internal: true },
  seat_rear: { system: 'interior', internal: true },
  hvac: { system: 'interior', internal: true },
  cabin_filter: { system: 'interior', internal: true },
  airbags: { system: 'interior', internal: true },
  glow_plugs: { system: 'engine', internal: true },
  hybrid_battery: { system: 'engine', internal: true },
  hybrid_inverter: { system: 'engine', internal: true },
  traction_battery: { system: 'engine', internal: true },
  drive_unit_front: { system: 'engine', internal: true },
  drive_unit_rear: { system: 'engine', internal: true },
  inverter: { system: 'engine', internal: true },
  onboard_charger: { system: 'engine', internal: true },
  hv_cables: { system: 'engine', internal: true },
  dpf: { system: 'fuel', internal: true },
  transfer_case: { system: 'drivetrain', internal: true },
  driveshaft_fl: { system: 'drivetrain', internal: true },
  driveshaft_fr: { system: 'drivetrain', internal: true },
  charge_port: { system: 'electrical', internal: false },
};

/*
BUILDERS (exterior.js, powertrain.js, transverse.js, electric.js, chassis.js)

  export function build(ctx) { ... }

ctx gives you:
  ctx.THREE                    the three.js namespace
  ctx.DIM, ctx.LAYOUT, ctx.shape, ctx.profile
  ctx.WHEELS                   { front, rear }: this car's own wheel positions, tyre and disc sizes
  ctx.engine, ctx.drive        the pack's engine details and driven wheels
  ctx.has(id)                  true when the pack has this part
  ctx.materials.paint          shared body-colour material. Use it for every painted panel.
  ctx.materials.glass          shared tinted glass material.
  ctx.part(id, object3D, opts) add a clickable part, already positioned. A part that the pack does not have
                               is left out (or, for body panels, drawn but not clickable).
                               opts.shell = true   exterior skin: goes see-through in x-ray mode
                               opts.fitted = true  already at the car's real size: do not stretch it
  ctx.trim(object3D, opts)     geometry that cannot be clicked. opts.system ties it to a layer.

Rules: metres, reference coordinates as above (unless fitted); a fresh material for every mesh unless it is
ctx.materials.paint or .glass; no lights, cameras, listeners, DOM or animation. Geometry only.
*/
