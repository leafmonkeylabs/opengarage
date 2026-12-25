// Engine and gearbox set across the car, driving the front wheels (and the rear ones through a
// propshaft when the pack is all-wheel drive). A general arrangement: engine on the car's right,
// gearbox on its left, exhaust at the back, intake at the front. Reference coordinates, see spec.js.
import { kit } from './shapes.js';

export function build(ctx) {
  const { THREE } = ctx;
  const { V, M, ebox, cyl, disc, revolve, tube, sphere, torus, group, hull2, add } = kit(THREE);
  const n = Math.max(1, Math.min(6, ctx.engine.cylinders || 4));
  const E = { x0: 1.385, x1: 1.615, z0: 0.02, z1: 0.46, crankX: 1.50, crankY: 0.43, sump: 0.285, deck: 0.60, head: 0.70, top: 0.75 };
  const cz = Array.from({ length: n }, (_, i) => (n === 1 ? 0.24 : 0.075 + (0.33 * i) / (n - 1)));
  const Z = V(0, 0, 1);
  const turbo = ctx.has('turbo');

  const mk = (id, fill) => { if (!ctx.has(id)) return; const g = group(id); fill(g); ctx.part(id, g); };

  mk('engine', (g) => {
    ebox(g, M.alu(), [E.x0, E.x1], [0.35, E.deck], [E.z0, E.z1], 0.015);
    for (let i = 0; i < 5; i++) for (const x of [E.x0, E.x1]) ebox(g, M.alu(), [x - 0.008, x + 0.008], [0.37, 0.53], [0.07 + i * 0.08, 0.082 + i * 0.08], 0.004);
    ebox(g, M.aluDark(), [E.x0 + 0.01, E.x1 - 0.01], [E.sump, 0.35], [E.z0 + 0.01, E.z1 - 0.02], 0.022);
    ebox(g, M.alu(), [E.x0 + 0.004, E.x1 - 0.004], [E.deck + 0.002, E.head], [E.z0, E.z1], 0.012);
    ebox(g, M.plasticGrey(), [E.x0 + 0.02, E.x1 - 0.02], [E.head - 0.004, E.top], [E.z0 + 0.01, E.z1 - 0.01], 0.014);
    ebox(g, M.aluDark(), [E.x0 + 0.01, E.x1 - 0.01], [0.36, 0.71], [E.z1 - 0.004, E.z1 + 0.022], 0.01);          // timing cover
    for (const z of cz) { cyl(g, M.castIron(), V(E.x0 + 0.004, 0.655, z), V(E.x0 - 0.01, 0.655, z), 0.022); cyl(g, M.aluDark(), V(E.x1 - 0.004, 0.655, z), V(E.x1 + 0.008, 0.655, z), 0.024); }
  });
  mk('ignition', (g) => { for (const z of cz) { cyl(g, M.rubber(), V(E.crankX, 0.70, z), V(E.crankX, 0.752, z), 0.015); ebox(g, M.plastic(), [E.crankX - 0.024, E.crankX + 0.024], [0.75, 0.785], [z - 0.02, z + 0.02], 0.006); ebox(g, M.red(), [E.crankX - 0.01, E.crankX + 0.01], [0.784, 0.788], [z - 0.01, z + 0.01], 0.001); } });
  mk('glow_plugs', (g) => { for (const z of cz) { cyl(g, M.steelBright(), V(E.x1 - 0.03, 0.665, z + 0.028), V(E.x1 + 0.03, 0.715, z + 0.028), 0.006, 0.006, 8); } tube(g, M.red(), [V(E.x1 + 0.03, 0.717, cz[0] + 0.028), V(E.x1 + 0.034, 0.72, 0.24), V(E.x1 + 0.03, 0.717, cz[n - 1] + 0.03)], 0.004, 6); });
  mk('fuel_hp', (g) => {
    const x = E.x1 - 0.045, y = 0.772;
    cyl(g, M.steelBright(), V(x, y, cz[0] - 0.03), V(x, y, cz[n - 1] + 0.03), 0.010, 0.010, 14);
    for (const z of cz) { cyl(g, M.steelBright(), V(x, y, z), V(x - 0.012, 0.735, z), 0.007, 0.006, 10); ebox(g, M.plasticGrey(), [x + 0.004, x + 0.022], [0.742, 0.762], [z - 0.01, z + 0.01], 0.003); }
    cyl(g, M.alu(), V(E.x0 + 0.05, 0.745, 0.05), V(E.x0 + 0.05, 0.80, 0.05), 0.024);
    tube(g, M.steelBright(), [V(E.x0 + 0.05, 0.80, 0.05), V(1.50, 0.815, 0.045), V(x, y + 0.01, cz[0] - 0.02)], 0.004, 6);
  });
  mk('oil_system', (g) => {
    cyl(g, M.plastic(), V(E.x1 + 0.045, 0.36, 0.13), V(E.x1 + 0.045, 0.47, 0.13), 0.034);
    ebox(g, M.alu(), [E.x1 - 0.004, E.x1 + 0.045], [0.45, 0.50], [0.10, 0.16], 0.008);
    cyl(g, M.plastic(), V(E.x0 + 0.055, E.top - 0.002, 0.36), V(E.x0 + 0.055, E.top + 0.02, 0.36), 0.028);
    cyl(g, M.steelDark(), V(1.47, E.sump - 0.004, 0.30), V(1.47, E.sump + 0.01, 0.30), 0.011, 0.011, 6);
  });

  // Belt drive on the free end of the engine (the car's right).
  const P = { z: E.z1 + 0.036, crank: { x: E.crankX, y: E.crankY, r: 0.07 }, alt: { x: 1.685, y: 0.62, r: 0.028 }, pump: { x: 1.60, y: 0.60, r: 0.04 }, ac: { x: 1.685, y: 0.42, r: 0.05 } };
  mk('belt_drive', (g) => {
    const wheels = [P.crank, P.alt, P.pump, ...(ctx.has('ac_compressor') ? [P.ac] : [])];
    for (const p of [P.crank, P.alt, P.pump]) { disc(g, M.steelDark(), V(p.x, p.y, P.z), Z, p.r, 0.022); disc(g, M.steelBright(), V(p.x, p.y, P.z + 0.012), Z, p.r * 0.45, 0.005); }
    const ring = (r) => hull2(wheels.flatMap((p) => Array.from({ length: 40 }, (_, i) => { const a = (i / 40) * Math.PI * 2; return [p.x + (p.r + r) * Math.cos(a), p.y + (p.r + r) * Math.sin(a)]; }))).map((q) => new THREE.Vector2(...q));
    const band = new THREE.Shape(ring(0.005)); band.holes.push(new THREE.Path(ring(0.0005)));
    add(g, new THREE.ExtrudeGeometry(band, { depth: 0.018, bevelEnabled: false }), M.rubber()).position.z = P.z - 0.009;
    cyl(g, M.alu(), V(P.alt.x, P.alt.y, 0.31), V(P.alt.x, P.alt.y, P.z - 0.014), 0.054);                            // alternator
    cyl(g, M.copper(), V(P.alt.x, P.alt.y, 0.385), V(P.alt.x, P.alt.y, 0.405), 0.0555);
  });
  mk('ac_compressor', (g) => {
    cyl(g, M.alu(), V(P.ac.x, P.ac.y, 0.31), V(P.ac.x, P.ac.y, P.z - 0.014), 0.05);
    disc(g, M.steelDark(), V(P.ac.x, P.ac.y, P.z), Z, P.ac.r, 0.022);
    tube(g, M.alu(), [V(1.69, 0.46, 0.33), V(1.76, 0.48, 0.32), V(1.86, 0.47, 0.32), V(1.955, 0.46, 0.30)], 0.008, 8);
  });
  mk('engine_mounts', (g) => {
    ebox(g, M.alu(), [1.46, 1.55], [0.61, 0.64], [E.z1 + 0.05, 0.60], 0.01);                                       // right: hangs the engine from the wing
    cyl(g, M.rubber(), V(1.505, 0.575, 0.575), V(1.505, 0.61, 0.575), 0.042);
    ebox(g, M.alu(), [1.46, 1.55], [0.56, 0.59], [-0.55, -0.40], 0.01);                                             // left: on top of the gearbox
    cyl(g, M.rubber(), V(1.505, 0.525, -0.53), V(1.505, 0.56, -0.53), 0.042);
    cyl(g, M.alu(), V(1.36, 0.30, -0.02), V(1.20, 0.27, -0.02), 0.014);                                             // lower torque rod
    for (const x of [1.36, 1.20]) cyl(g, M.rubber(), V(x, x > 1.3 ? 0.30 : 0.27, -0.045), V(x, x > 1.3 ? 0.30 : 0.27, 0.005), 0.03);
  });

  // Exhaust: manifold at the back of the engine, turbo if there is one, cat, then under the floor.
  const col = V(1.29, 0.53, 0.20), out = V(0.24, 0.225, 0.094);                    // where the centre pipe starts (powertrain.js)
  mk('turbo', (g) => {
    for (const z of cz) tube(g, M.castIron(), [V(E.x0 - 0.008, 0.655, z), V(1.33, 0.66, z * 0.8 + 0.04), V(col.x, col.y + 0.06, col.z)], 0.018, 10);
    disc(g, M.castIron(), V(col.x, col.y, col.z), Z, 0.05, 0.04); torus(g, M.castIron(), V(col.x, col.y, col.z), Z, 0.045, 0.022);
    cyl(g, M.castIron(), V(col.x, col.y, col.z - 0.02), V(col.x, col.y, col.z - 0.09), 0.028);
    disc(g, M.alu(), V(col.x, col.y, col.z - 0.11), Z, 0.05, 0.036); torus(g, M.alu(), V(col.x, col.y, col.z - 0.11), Z, 0.047, 0.02);
    cyl(g, M.alu(), V(col.x, col.y, col.z - 0.13), V(col.x, col.y, col.z - 0.17), 0.03);
  });
  mk('exhaust_cat', (g) => {
    if (!turbo) for (const z of cz) tube(g, M.castIron(), [V(E.x0 - 0.008, 0.655, z), V(1.32, 0.65, z * 0.8 + 0.04), V(1.29, 0.57, 0.20), V(1.275, 0.52, 0.20)], 0.018, 10);
    const a = V(1.275, 0.50, 0.20), b = V(1.19, 0.32, 0.20), len = a.distanceTo(b);
    revolve(g, M.steel(), a, b, [[-0.01, 0.034], [0.02, 0.062], [len - 0.03, 0.062], [len + 0.01, 0.03]]);
    tube(g, M.steel(), [b, V(1.15, 0.235, 0.19), V(1.02, 0.19, 0.17), V(0.80, 0.18, 0.15), V(0.45, 0.185, 0.12), out], 0.028, 12);
    cyl(g, M.steelBright(), a.clone().add(V(-0.01, 0.0, 0)), a.clone().add(V(-0.02, 0.03, -0.06)), 0.007, 0.007, 8);
  });

  // Intake: air box over the gearbox, manifold across the front of the head.
  const pl = V(E.x1 + 0.085, 0.60, 0);                                             // plenum
  mk('intake', (g) => {
    ebox(g, M.plastic(), [1.40, 1.68], [0.585, 0.69], [-0.44, -0.13], 0.024); ebox(g, M.plasticGrey(), [1.395, 1.685], [0.682, 0.694], [-0.445, -0.125], 0.004);
    ebox(g, M.plastic(), [1.405, 1.675], [0.69, 0.76], [-0.435, -0.135], 0.022);
    ebox(g, M.plastic(), [1.67, 1.985], [0.645, 0.69], [-0.27, -0.12], 0.014);                                       // snorkel to the grille
    if (turbo) tube(g, M.rubber(), [V(1.41, 0.72, -0.20), V(1.33, 0.70, -0.12), V(1.29, 0.60, -0.03), V(col.x, col.y, col.z - 0.17)], 0.03, 12);
    else tube(g, M.rubber(), [V(1.60, 0.74, -0.14), V(1.64, 0.76, -0.06), V(pl.x, 0.70, -0.045), V(pl.x, pl.y, 0.0)], 0.03, 12);
    cyl(g, M.plastic(), V(pl.x, pl.y, 0.05), V(pl.x, pl.y, 0.30), 0.042); sphere(g, M.plastic(), V(pl.x, pl.y, 0.30), 0.042, 1, 1, 0.5);
    for (const z of cz) tube(g, M.plastic(), [V(pl.x, pl.y, Math.min(0.29, z)), V(pl.x + 0.01, pl.y + 0.065, Math.min(0.30, z)), V(E.x1 + 0.045, 0.685, z), V(E.x1 + 0.006, 0.655, z)], 0.02, 10);
    cyl(g, M.alu(), V(pl.x, pl.y, -0.01), V(pl.x, pl.y, 0.055), 0.034);                                              // throttle body
  });
  mk('charge_cooler', (g) => {
    const x = [1.962, 2.022], y0 = 0.245, y1 = 0.378, hw = 0.245;
    ebox(g, M.alu(), x, [y0, y1], [-hw, hw], 0.003);
    for (let i = 1; i < 6; i++) ebox(g, M.aluDark(), [x[0] - 0.001, x[1] + 0.001], [y0 + i * 0.022 - 0.002, y0 + i * 0.022 + 0.002], [-hw, hw], 0.001);
    for (const s of [-1, 1]) ebox(g, M.plastic(), [x[0] - 0.006, x[1] + 0.004], [y0 - 0.006, y1 + 0.006], [s * hw, s * (hw + 0.05)], 0.012);
    const comp = V(col.x - 0.04, col.y - 0.04, col.z - 0.11);
    tube(g, M.plastic(), [comp, V(1.22, 0.42, 0.0), V(1.24, 0.38, -0.30), V(1.42, 0.44, -0.47), V(1.66, 0.42, -0.42), V(1.85, 0.34, -0.36), V(1.99, 0.31, -0.29)], 0.026, 12);
    tube(g, M.plastic(), [V(1.99, 0.31, 0.29), V(1.90, 0.33, 0.35), V(1.80, 0.44, 0.30), V(1.76, 0.56, 0.10), V(pl.x, pl.y, -0.03), V(pl.x, pl.y, 0.0)], 0.026, 12);
  });

  // Gearbox with the final drive behind it.
  const FD = { x: 1.405, y: 0.33, z: -0.10 };
  mk('transmission', (g) => {
    revolve(g, M.alu(), V(E.crankX, E.crankY, E.z0), V(E.crankX, E.crankY, -0.40), [[0, 0.05], [0, 0.155], [0.02, 0.157], [0.09, 0.128], [0.10, 0.115], [0.36, 0.098], [0.41, 0.075], [0.42, 0.02]], 32);
    for (const z of [0.012, -0.095, -0.30]) torus(g, M.aluDark(), V(E.crankX, E.crankY, z), Z, z > 0 ? 0.157 : z > -0.2 ? 0.117 : 0.103, 0.005);
    sphere(g, M.alu(), V(FD.x, FD.y, FD.z), 0.105, 1, 0.95, 0.85);
    for (const s of [-1, 1]) disc(g, M.steelDark(), V(FD.x, FD.y, FD.z + s * 0.095), Z, 0.046, 0.02);
    ebox(g, M.aluDark(), [1.44, 1.56], [0.29, 0.34], [-0.32, -0.12], 0.012);
    cyl(g, M.steelDark(), V(1.50, 0.283, -0.22), V(1.50, 0.293, -0.22), 0.011, 0.011, 6);
  });
}
