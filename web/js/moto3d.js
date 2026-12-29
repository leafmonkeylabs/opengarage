// The 3D view of motorcycles and scooters: a plain two-wheeler set out from the pack's wheelbase, seat
// height and tyre sizes, with the engine, final drive and bodywork the pack names. See moto3d/build.js.
import { createViewer } from './view3d.js';
import { tyre } from './car3d/fit.js';
import { build, PARTS } from './moto3d/build.js';

const mm = (v, other) => (Number.isFinite(v) ? v / 1000 : other);

export function createView(container, options) {
  const info = options.info || {}, d = info.dimensions || {};
  const style = info.body?.style || (info.type === 'scooter' ? 'scooter' : 'naked');
  const scooter = style === 'scooter';
  const usual = (r, w) => ({ tyreRadius: r, tyreWidth: w, rimRadius: r * 0.7 });
  const front = tyre(info.tyres?.front) || (scooter ? usual(0.25, 0.10) : style === 'off-road' ? usual(0.345, 0.08) : usual(0.30, 0.12));
  const rear = tyre(info.tyres?.rear) || (scooter ? usual(0.25, 0.11) : style === 'off-road' ? usual(0.33, 0.11) : usual(0.312, 0.15));
  const base = mm(d.wheelbase, scooter ? 1.32 : style === 'cruiser' ? 1.60 : 1.42);
  const seat = mm(d.seat_height, scooter ? 0.77 : { cruiser: 0.69, adventure: 0.85, 'off-road': 0.90 }[style] || 0.80);
  const length = mm(d.length, base + front.tyreRadius + rear.tyreRadius + 0.06);
  const height = Math.max(mm(d.height, seat + 0.30), seat + 0.2), width = mm(d.width, 0.78);
  const spec = {
    style, scooter, base, seat, length, height, width, clearance: mm(d.ground_clearance, scooter ? 0.12 : 0.155),
    front: { ...front, disc: mm(d.front_disc, scooter ? 0.20 : 0.30) / 2 }, rear: { ...rear, disc: mm(d.rear_disc, scooter ? 0.18 : 0.24) / 2 },
    electric: info.fuel === 'electric', engine: info.engine || {}, final: info.drivetrain?.final_drive || (scooter ? 'cvt' : 'chain'),
    port: info.layout?.charge_port || '',
  };
  const y = height * 0.45;
  const anchors = {};                          // points on the finished shape that modifications hang from; build.js fills them in
  const view = createViewer(container, options, {
    grounded: /^(wheel|brake)_(front|rear)$/,
    place: {
      bike: true, style, width, height, length, nose: length / 2, tail: -length / 2, floor: spec.clearance, anchors,
      wheels: [{ part: 'wheel_front', x: base / 2, z: 0, side: 1, front: true, ...front }, { part: 'wheel_rear', x: -base / 2, z: 0, side: 1, front: false, ...rear }],
    },
    noun: scooter ? 'scooter' : 'motorcycle', parts: PARTS, spares: Object.keys(PARTS), xrayOnly: [], fading: /^(headlight|taillight|indicators|mirrors|instruments)$/,
    size: { length, width, height, middle: 0 },
    presets: {
      three_quarter: { pos: [2.1, 1.25, 2.4], target: [0, y, 0] },
      front: { pos: [3.4, y + 0.25, 0.001], target: [0, y, 0] },
      rear: { pos: [-3.4, y + 0.3, 0.001], target: [0, y, 0] },
      left: { pos: [0.001, y + 0.1, -3.4], target: [0, y, 0] },
      right: { pos: [0.001, y + 0.1, 3.4], target: [0, y, 0] },
      top: { pos: [-0.01, 4.2, 0.001], target: [0, 0.4, 0] },
    },
    context: { spec, anchors },
    build: async (ctx) => build(ctx),
  });
  view.note = info.body?.shape_note || `A general ${scooter ? 'scooter' : 'motorcycle'} shape set to this size, not an exact model.`;
  return view;
}
