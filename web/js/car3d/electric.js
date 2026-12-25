// Battery electric car: traction battery under the floor, a drive unit on each driven axle, and the
// power electronics. No engine, tank, exhaust or gearbox. Reference coordinates, see spec.js.
import { kit } from './shapes.js';

const ORANGE = 0xf07a13;

export function build(ctx) {
  const { THREE, DIM, LAYOUT } = ctx;
  const { V, M, std, ebox, cyl, disc, revolve, tube, sphere, torus, group } = kit(THREE);
  const hv = () => std(ORANGE, 0.05, 0.55);
  const mk = (id, fill) => { if (!ctx.has(id)) return; const g = group(id); fill(g); ctx.part(id, g); };
  const PK = { x0: -0.96, x1: 0.80, y0: 0.150, y1: 0.215, half: 0.60 };

  mk('traction_battery', (g) => {
    ebox(g, M.aluDark(), [PK.x0, PK.x1], [PK.y0, PK.y1 - 0.004], [-PK.half, PK.half], 0.014);
    ebox(g, M.steelDark(), [PK.x0 + 0.02, PK.x1 - 0.02], [PK.y1 - 0.006, PK.y1], [-PK.half + 0.02, PK.half - 0.02], 0.002);
    for (let i = 0; i < 8; i++) for (const s of [-1, 1]) {                                 // modules, seen from below and in x-ray
      const x = PK.x0 + 0.06 + i * 0.21;
      ebox(g, M.plasticGrey(), [x, x + 0.17], [PK.y0 - 0.005, PK.y0 + 0.004], [s * 0.05, s * 0.55], 0.003);
    }
    for (const s of [-1, 1]) ebox(g, M.alu(), [PK.x0 + 0.05, PK.x1 - 0.05], [PK.y0 + 0.01, PK.y0 + 0.035], [s * PK.half, s * (PK.half + 0.045)], 0.008);   // side rails
    ebox(g, hv(), [PK.x1 - 0.02, PK.x1 + 0.035], [PK.y0 + 0.012, PK.y1 - 0.01], [-0.10, 0.02], 0.006);
    ebox(g, M.steelDark(), [-0.95, -0.72], [PK.y1 - 0.002, 0.335], [-0.50, 0.50], 0.02);     // second tier under the rear seat
  });

  // Motor, reduction gear and differential in one casting, set across the car.
  const unit = (g, x, face) => {
    const y = 0.335, mx = x + face * 0.10;
    cyl(g, M.alu(), V(mx, y + 0.03, -0.02), V(mx, y + 0.03, 0.26), 0.115, 0.115, 40);
    for (let i = 0; i < 6; i++) torus(g, M.aluDark(), V(mx, y + 0.03, 0.02 + i * 0.042), V(0, 0, 1), 0.116, 0.004);
    cyl(g, M.aluDark(), V(mx, y + 0.03, 0.26), V(mx, y + 0.03, 0.285), 0.10, 0.08, 40);
    revolve(g, M.alu(), V(mx, y + 0.03, -0.02), V(mx, y + 0.03, -0.17), [[0, 0.125], [0.05, 0.128], [0.12, 0.105], [0.15, 0.06], [0.15, 0.0001]], 36);
    sphere(g, M.alu(), V(x, y - 0.005, -0.10), 0.10, 1, 1, 0.72);
    for (const z of [-0.185, 0.0]) disc(g, M.steelDark(), V(x, y - 0.005, z), V(0, 0, 1), 0.045, 0.02);
    ebox(g, hv(), [mx - 0.04, mx + 0.04], [y + 0.12, y + 0.165], [0.13, 0.22], 0.008);
  };
  mk('drive_unit_front', (g) => unit(g, DIM.front.x, 1));
  mk('drive_unit_rear', (g) => unit(g, DIM.rear.x, -1));
  // The rear half-shafts of powertrain.js expect a differential on the centreline: the rear unit has it.

  const front = ctx.has('drive_unit_front');
  const inv = front ? { x: [1.38, 1.62], y: [0.52, 0.62], z: [-0.12, 0.24] } : { x: [-1.60, -1.40], y: [0.485, 0.56], z: [-0.12, 0.22] };
  mk('inverter', (g) => {
    ebox(g, M.alu(), inv.x, inv.y, inv.z, 0.014);
    for (let i = 0; i < 7; i++) ebox(g, M.aluDark(), [inv.x[0] + 0.02, inv.x[1] - 0.02], [inv.y[1] - 0.002, inv.y[1] + 0.008], [inv.z[0] + 0.03 + i * 0.045, inv.z[0] + 0.036 + i * 0.045], 0.002);
    disc(g, M.yellow(), V((inv.x[0] + inv.x[1]) / 2, inv.y[1] + 0.012, inv.z[1] - 0.04), V(0, 1, 0), 0.02, 0.002, 3);
  });
  const chg = front ? { x: [1.10, 1.32], y: [0.55, 0.65], z: [-0.16, 0.20] } : { x: [1.30, 1.55], y: [0.45, 0.55], z: [-0.18, 0.18] };
  mk('onboard_charger', (g) => {
    ebox(g, M.aluDark(), chg.x, chg.y, chg.z, 0.012);
    for (let i = 0; i < 8; i++) ebox(g, M.alu(), [chg.x[0] + 0.015, chg.x[1] - 0.015], [chg.y[1] - 0.002, chg.y[1] + 0.012], [chg.z[0] + 0.02 + i * 0.042, chg.z[0] + 0.026 + i * 0.042], 0.002);
  });
  mk('hv_cables', (g) => {
    const r = 0.011, from = V(PK.x1 + 0.03, 0.18, -0.05), c = V(chg.x[0], (chg.y[0] + chg.y[1]) / 2, -0.05);
    for (const dz of [-0.018, 0.018]) {
      const d = V(0, 0, dz);
      if (front) tube(g, hv(), [from.clone().add(d), V(0.92, 0.25, -0.05 + dz), V(1.00, 0.44, -0.05 + dz), V(1.30, 0.50, -0.02 + dz), V(inv.x[0] + 0.04, inv.y[0] + 0.01, dz)], r, 8);
      else tube(g, hv(), [V(-0.95, 0.30, 0.05 + dz), V(-1.10, 0.36, 0.05 + dz), V(-1.24, 0.50, 0.05 + dz), V(inv.x[1] - 0.02, inv.y[0] + 0.03, 0.05 + dz)], r, 8);
    }
    if (front && ctx.has('drive_unit_rear')) tube(g, hv(), [V(-0.95, 0.30, 0.05), V(-1.12, 0.38, 0.06), V(-1.32, 0.46, 0.14), V(-1.49, 0.49, 0.17)], r, 8);
    tube(g, hv(), [from, V(0.93, 0.28, -0.07), V(1.0, 0.50, -0.06), c], r, 8);
    if (ctx.has('ac_compressor')) tube(g, hv(), [V(chg.x[1], chg.y[0] + 0.02, 0.15), V(1.52, 0.46, 0.30), V(1.66, 0.42, 0.31)], 0.007, 8);
    // To the charge port.
    const at = LAYOUT.chargePort, s = at.endsWith('right') ? 1 : -1;
    const start = V((chg.x[0] + chg.x[1]) / 2, chg.y[0] + 0.03, s * 0.17);
    if (at === 'front') tube(g, hv(), [V(chg.x[1], chg.y[0] + 0.05, 0.1), V(1.78, 0.66, 0.06), V(1.95, 0.69, 0.02), V(2.08, 0.69, 0)], r, 8);
    else if (at.startsWith('front')) tube(g, hv(), [start, V(1.10, 0.60, s * 0.38), V(0.98, 0.72, s * 0.60), V(0.93, 0.79, s * 0.80)], r, 8);
    else tube(g, hv(), [V(-0.93, 0.31, s * 0.46), V(-1.10, 0.42, s * 0.50), V(-1.55, 0.66, s * 0.52), V(-1.78, 0.82, s * 0.66), V(-1.80, 0.85, s * 0.80)], r, 8);
  });
  mk('ac_compressor', (g) => {
    cyl(g, M.alu(), V(1.70, 0.40, 0.20), V(1.70, 0.40, 0.38), 0.05); cyl(g, M.aluDark(), V(1.70, 0.40, 0.38), V(1.70, 0.40, 0.42), 0.046);
    tube(g, M.alu(), [V(1.70, 0.45, 0.24), V(1.78, 0.47, 0.28), V(1.90, 0.47, 0.32), V(1.955, 0.47, 0.30)], 0.008, 8);
  });
}
