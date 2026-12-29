// The 3D view of anything car-shaped: cars, vans and pickups. The builders in ./car3d/ make one
// reference car; what is built depends on the pack (engine or motors, driven wheels, body style),
// and fit.js then stretches it to the pack's size.
import { createViewer } from './view3d.js';
import { DIM, PARTS, layoutFor, bodyShape } from './car3d/spec.js';
import { fitFor } from './car3d/fit.js';

const XRAY_ONLY = ['airbags', 'hvac', 'cabin_filter', 'fusebox_front'];   // would look odd seen through the glass
const SPARES = ['foglight_l', 'foglight_r', 'parking_sensors', 'fuel_filler', 'charge_port', 'wipers', 'mirror_l', 'mirror_r', 'grille'];
// What powertrain.js still provides when the engine sits across the car, or when there is none.
const BAY = ['cooling', 'coolant_tank', 'washer_tank', 'ecu', 'jump_terminals', 'brake_hydraulics', 'abs_unit', 'fuel_tank', 'evap',
  'exhaust_mid', 'exhaust_rear', 'propshaft', 'differential', 'halfshaft_l', 'halfshaft_r'];

export function createView(container, options) {
  const info = options.info || {};
  const electric = info.fuel === 'electric';
  const layout = electric ? 'electric' : info.engine?.layout === 'longitudinal' ? 'longitudinal' : 'transverse';
  const shape = bodyShape(info.body?.style, info.body?.grille);
  const fit = fitFor(info, layout, shape);
  const L = fit.length / DIM.length, W = fit.width / DIM.width, H = fit.height / DIM.height;
  const at = (x, y, z) => [x * L, y * H, z * W];
  const wheels = fit.wheels;

  const corner = (part, w, side, front) => ({ part, side, front, ...w });
  const view = createViewer(container, options, {
    grounded: /^(wheel|brake)_(fl|fr|rl|rr)$/,
    place: {
      bike: false, style: info.body?.style || 'sedan', width: fit.width, height: fit.height, length: fit.length, nose: fit.nose, tail: fit.tail, floor: fit.floor,
      pipeSide: layoutFor(info, options.steering).tailpipeSide,
      wheels: [corner('wheel_fl', wheels.front, -1, true), corner('wheel_fr', wheels.front, 1, true), corner('wheel_rl', wheels.rear, -1, false), corner('wheel_rr', wheels.rear, 1, false)],
    },
    noun: 'car', parts: PARTS, spares: SPARES, xrayOnly: XRAY_ONLY, fading: /^(headlight|foglight|taillight)_/,
    size: { length: fit.length, width: fit.width, height: fit.height, middle: (fit.nose + fit.tail) / 2 },
    presets: {
      three_quarter: { pos: at(4.7, 2.0, 4.5), target: at(0, 0.62, 0) },
      front: { pos: at(7.4, 1.25, 0.001), target: at(0, 0.68, 0) },
      rear: { pos: at(-7.6, 1.35, 0.001), target: at(0, 0.68, 0) },
      left: { pos: at(0.001, 1.1, -7.6), target: at(0, 0.66, 0) },
      right: { pos: at(0.001, 1.1, 7.6), target: at(0, 0.66, 0) },
      top: { pos: at(-0.01, 9.2, 0.001), target: at(0, 0.4, 0) },
      engine_bay: { pos: at(3.3, 2.5, 1.7), target: [wheels.front.x - 0.05, 0.62 * H, 0], mode: 'xray', close: true },
      underbody: { pos: at(1.2, -3.4, 2.6), target: at(0, 0.3, 0), mode: 'xray', below: true },
      cabin: { pos: at(-0.2, 1.75, 2.5), target: at(0.1, 0.8, 0.1), mode: 'xray', close: true },
    },
    aim(rec, c, fore, side) {
      const inboard = Math.abs(c.z) < 0.62 * W;
      // Dash and console controls face the seats: look forward at them from behind.
      if (rec.system === 'interior' && c.x > 0.2 * L && c.y > 0.45 * H) return { dir: [-1, 0.5, side * 0.28] };
      // Under the floor (gearbox, propshaft, exhaust, tank, traction battery): look up from below.
      if (rec.internal && inboard && c.y < 0.36 * H && c.x < 0.75 * L) return { dir: [fore * 0.7, -0.5, side * 0.85], below: true };
      // Inside the bay, cabin or boot: look down past the wheels and sills.
      if (rec.internal && inboard) return { dir: [fore * 0.75, 1.05, side * 0.6] };
      return null;
    },
    fit: fit.apply,
    context: { DIM, LAYOUT: layoutFor(info, options.steering), shape, profile: shape.profile, WHEELS: wheels, layout, engine: info.engine || {}, drive: info.drivetrain?.drive },
    async build(ctx) {
      const load = (name) => import(`./car3d/${name}.js`);
      const body = options.model ? await (await load('model')).build(ctx, options.modelUrl) : new Set();
      const except = (ids) => ({ ...ctx, part(id, obj, opts) { if (!ids.has(id)) ctx.part(id, obj, opts); }, trim(obj, opts) { if (!body.size || !opts?.shell) ctx.trim(obj, opts); } });
      if (!body.size) (await load('exterior')).build(ctx);
      const rest = except(body);
      const only = (ids) => ({ ...rest, part(id, obj, opts) { if (ids.includes(id)) rest.part(id, obj, opts); } });
      (await load('powertrain')).build(layout === 'longitudinal' ? rest : only(BAY));
      if (layout === 'transverse') (await load('transverse')).build(rest);
      if (electric) (await load('electric')).build(rest);
      (await load('driveline')).build(rest);
      (await load('chassis')).build(rest);
    },
  });
  view.note = info.body?.shape_note || (options.model ? '' : 'A general shape set to this vehicle’s size, not an exact model.');
  return view;
}
