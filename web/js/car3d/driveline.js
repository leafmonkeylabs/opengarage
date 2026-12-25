// Pieces that several layouts share: front driveshafts, the transfer case of an all-wheel-drive car,
// the particulate filter, and the battery and inverter of a hybrid. Reference coordinates, see spec.js.
import { kit } from './shapes.js';

export function build(ctx) {
  const { THREE, DIM } = ctx;
  const { V, M, ebox, cyl, revolve, tube, sphere, torus, disc, group } = kit(THREE);
  const lengthways = ctx.layout === 'longitudinal', T = ctx.LAYOUT.turboSide;
  const mk = (id, fill) => { if (!ctx.has(id)) return; const g = group(id); fill(g); ctx.part(id, g); };

  const FX = DIM.front.x, FY = DIM.front.tyreRadius;
  const inner = { l: lengthways ? -0.13 : -0.21, r: lengthways ? 0.13 : 0.01 };
  for (const [sfx, s] of [['l', -1], ['r', 1]]) mk('driveshaft_f' + sfx, (g) => {
    const a = V(FX, FY, inner[sfx]), b = V(FX, FY, s * (DIM.front.z - 0.10)), L = a.distanceTo(b);
    const boot = (t0, t1, r0, r1) => revolve(g, M.rubber(), a, b, Array.from({ length: 11 }, (_, i) => [t0 + ((t1 - t0) * i) / 10, (r0 + ((r1 - r0) * i) / 10) * (i % 2 ? 1 : 0.86)]), 24);
    revolve(g, M.steelDark(), a, b, [[0, 0.03], [0.004, 0.044], [0.06, 0.044], [0.064, 0.038]]);
    boot(0.062, 0.14, 0.045, 0.018);
    revolve(g, M.steel(), a, b, [[0.13, 0.013], [L - 0.14, 0.013]], 16);
    boot(L - 0.07, L - 0.15, 0.045, 0.018);
    revolve(g, M.steelDark(), a, b, [[L - 0.072, 0.038], [L - 0.066, 0.045], [L - 0.028, 0.045], [L - 0.01, 0.03], [L, 0.02]]);
  });
  mk('transfer_case', (g) => {
    if (lengthways) {
      // Behind the gearbox, with a front shaft running forward beside it to a front differential.
      ebox(g, M.alu(), [0.17, 0.33], [0.24, 0.41], [-0.23, 0.07], 0.03);
      cyl(g, M.steelDark(), V(0.33, 0.30, -0.18), V(1.24, 0.27, -0.16), 0.022);
      sphere(g, M.alu(), V(FX - 0.05, 0.31, -0.06), 0.085);
      cyl(g, M.alu(), V(FX, FY, -0.12), V(FX, FY, 0.12), 0.04);
    } else {
      // Angle drive on the back of the gearbox: turns the drive rearwards to the propshaft.
      ebox(g, M.alu(), [1.20, 1.34], [0.27, 0.39], [-0.09, 0.05], 0.03);
      cyl(g, M.alu(), V(1.20, 0.325, 0), V(1.12, 0.32, 0), 0.05, 0.042);
      cyl(g, M.steelDark(), V(1.12, 0.32, 0), V(0.18, 0.318, 0), 0.03);
      torus(g, M.rubber(), V(0.62, 0.319, 0), V(1, 0, 0), 0.042, 0.014);
    }
  });
  mk('dpf', (g) => {
    const y = 0.215, z = T * 0.15;
    revolve(g, M.steel(), V(0.80, y, z), V(0.40, y, z), [[0, 0.03], [0.05, 0.072], [0.35, 0.072], [0.40, 0.03]], 32).scale.set(1, 1, 0.82);
    for (const x of [0.745, 0.455]) torus(g, M.steelDark(), V(x, y, z), V(1, 0, 0), 0.072, 0.004);
    tube(g, M.rubber(), [V(0.74, y + 0.06, z), V(0.74, y + 0.10, z - T * 0.05), V(0.78, 0.45, z - T * 0.08)], 0.005, 6);
  });
  if (lengthways) mk('glow_plugs', (g) => {
    const n = Math.min(6, ctx.engine.cylinders || 4), I = ctx.LAYOUT.intakeManifoldSide;
    for (let i = 0; i < n; i++) { const x = n === 1 ? 1.2 : 1.33 - (0.345 * i) / (n - 1); cyl(g, M.steelBright(), V(x + 0.02, 0.665, I * 0.10), V(x + 0.02, 0.72, I * 0.152), 0.006, 0.006, 8); }
  });
  mk('hybrid_battery', (g) => {
    ebox(g, M.steelDark(), [-1.86, -1.54], [0.455, 0.60], [-0.44, 0.44], 0.02);
    for (let i = 0; i < 7; i++) ebox(g, M.aluDark(), [-1.83, -1.57], [0.598, 0.606], [-0.40 + i * 0.12, -0.33 + i * 0.12], 0.003);
    ebox(g, M.plastic(), [-1.56, -1.50], [0.48, 0.57], [-0.12, 0.12], 0.012);                          // cooling air intake
    ebox(g, std(M, 0xf07a13), [-1.80, -1.72], [0.60, 0.625], [0.30, 0.40], 0.006);
  });
  mk('hybrid_inverter', (g) => {
    ebox(g, M.alu(), [1.03, 1.24], [0.60, 0.73], [-0.42, -0.14], 0.016);
    for (let i = 0; i < 6; i++) ebox(g, M.alu(), [1.05, 1.22], [0.728, 0.74], [-0.40 + i * 0.045, -0.392 + i * 0.045], 0.002);
    for (const dz of [0, 0.035, 0.07]) tube(g, std(M, 0xf07a13), [V(1.10, 0.61, -0.33 + dz), V(1.18, 0.54, -0.32 + dz), V(1.32, 0.48, -0.30 + dz)], 0.009, 8);
    disc(g, M.yellow(), V(1.13, 0.742, -0.20), V(0, 1, 0), 0.018, 0.003, 3);
  });
}

const std = (M, colour) => { const m = M.plastic(); m.color.set(colour); return m; };
