// Engine bay, driveline, fuel and exhaust for a car whose engine sits lengthways and drives the
// rear wheels. transverse.js and electric.js replace the engine and driveline for other layouts and
// reuse the rest of this file. Coordinates: see spec.js. Metres.
import { kit } from './shapes.js';

// Cylinder centres along the block. The block is a fixed size, so more cylinders sit closer together.
function cylinderStations(n) {
  n = Math.max(1, Math.min(6, n || 4));
  if (n === 1) return [1.214];
  const [a, b] = n <= 3 ? [1.305, 1.123] : [1.33, 0.985];
  return Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
}

export function build(ctx) {
  const { THREE, DIM, LAYOUT } = ctx;

  const { V, UP, std, M, add, rboxGeo, rbox, ebox, cyl, disc, revolve, tube, sphere, torus, group, hull2, plateYZ } = kit(THREE);

  // ------------------------------------------------------------ key stations
  const T = LAYOUT.turboSide;            // exhaust side of the engine
  const I = LAYOUT.intakeManifoldSide;   // intake side of the engine
  const ENG = {
    x0: 0.92, x1: 1.38,                  // rear face (gearbox) … front face (belt drive)
    crankY: 0.38,
    blockHalfW: 0.11, headHalfW: 0.12,
    sumpY: 0.19, deckY: 0.585, headTopY: 0.74,
    cylX: cylinderStations(ctx.engine.cylinders),
  };
  const [cylFront, cylBack] = [ENG.cylX[0], ENG.cylX[ENG.cylX.length - 1]];
  const turbo = ctx.has('turbo');

  // ------------------------------------------------------------------ engine
  {
    const g = group('engine');
    const e = ENG;
    // Crankcase / cylinder block.
    ebox(g, M.alu(), [e.x0, e.x1], [0.285, e.deckY], [-e.blockHalfW, e.blockHalfW], 0.015);
    // Bedplate flange where the block meets the sump.
    ebox(g, M.aluDark(), [e.x0 + 0.005, e.x1 - 0.005], [0.27, 0.292], [-0.125, 0.125], 0.006);
    // Stiffening ribs on both flanks.
    for (const s of [-1, 1]) {
      for (let i = 0; i < 5; i++) {
        const x = e.x0 + 0.06 + i * 0.085;
        ebox(g, M.alu(), [x - 0.006, x + 0.006], [0.30, 0.50], [s * 0.105, s * 0.122], 0.004);
      }
    }
    // Oil sump: deeper at the rear.
    ebox(g, M.aluDark(), [e.x0 + 0.01, e.x1 - 0.20], [e.sumpY, 0.275], [-0.115, 0.115], 0.02);
    ebox(g, M.aluDark(), [e.x1 - 0.22, e.x1 - 0.01], [0.225, 0.275], [-0.115, 0.115], 0.015);
    cyl(g, M.steelDark(), V(e.x0 + 0.10, e.sumpY - 0.004, 0.03), V(e.x0 + 0.10, e.sumpY + 0.01, 0.03), 0.011, 0.011, 6); // drain plug
    // Cylinder head and its gasket line.
    ebox(g, M.aluDark(), [e.x0, e.x1], [e.deckY - 0.004, e.deckY + 0.006], [-0.114, 0.114], 0.002);
    ebox(g, M.alu(), [e.x0, e.x1], [e.deckY + 0.004, 0.70], [-e.headHalfW, e.headHalfW], 0.012);
    // Valve cover (black plastic).
    ebox(g, M.plasticGrey(), [e.x0 + 0.005, e.x1 - 0.005], [0.695, e.headTopY], [-0.115, 0.115], 0.014);
    // Timing-chain case at the rear of the block.
    ebox(g, M.aluDark(), [e.x0 - 0.004, e.x0 + 0.03], [0.30, 0.70], [-0.118, 0.118], 0.01);
    // Acoustic engine cover over the intake half of the head.
    ebox(g, M.plastic(), [e.x0 + 0.04, e.x1 - 0.02], [0.738, 0.80], [I * 0.14, I * 0.04], 0.016);
    ebox(g, M.plasticGrey(), [e.x0 + 0.10, e.x1 - 0.08], [0.796, 0.806], [I * 0.115, I * 0.065], 0.004);
    // Exhaust ports and intake ports on the head flanks.
    for (const x of e.cylX) {
      cyl(g, M.castIron(), V(x, 0.655, T * 0.115), V(x, 0.655, T * 0.128), 0.024);
      cyl(g, M.aluDark(), V(x, 0.645, I * 0.115), V(x, 0.645, I * 0.128), 0.026);
    }
    ctx.part('engine', g);
  }

  // ------------------------------------------------------------------- turbo
  // Shaft along X: compressor (cold, aluminium) at the front, turbine (hot, cast iron) behind it.
  const TURBO = { y: 0.585, z: T * 0.235, xComp: 1.255, xTurb: 1.135 };
  TURBO.outlet = V(TURBO.xComp, TURBO.y - 0.062, TURBO.z + T * 0.05);   // compressor outlet (charge air)
  {
    const g = group('turbo');
    const t = TURBO, ax = V(1, 0, 0);
    // Compressor snail and its forward-facing inlet.
    disc(g, M.alu(), V(t.xComp, t.y, t.z), ax, 0.052, 0.036);
    torus(g, M.alu(), V(t.xComp, t.y, t.z), ax, 0.05, 0.02);
    cyl(g, M.alu(), V(t.xComp + 0.015, t.y, t.z), V(t.xComp + 0.058, t.y, t.z), 0.03, 0.033);
    // Compressor outlet stub (tangential, pointing down and outboard).
    cyl(g, M.alu(), V(t.xComp, t.y - 0.03, t.z + T * 0.045), t.outlet, 0.022);
    // Bearing housing with oil feed.
    cyl(g, M.castIron(), V(t.xTurb + 0.02, t.y, t.z), V(t.xComp - 0.02, t.y, t.z), 0.03);
    tube(g, M.steelBright(), [V(1.195, t.y + 0.028, t.z), V(1.195, t.y + 0.07, t.z - T * 0.03), V(1.195, t.y + 0.075, T * 0.125)], 0.004, 6);
    // Turbine snail.
    disc(g, M.castIron(), V(t.xTurb, t.y, t.z), ax, 0.05, 0.04);
    torus(g, M.castIron(), V(t.xTurb, t.y, t.z), ax, 0.047, 0.022);
    cyl(g, M.castIron(), V(t.xTurb - 0.015, t.y, t.z), V(t.xTurb - 0.058, t.y, t.z), 0.036, 0.04); // outlet to the cat
    // Short exhaust manifold: three runners into a collector on top of the turbine.
    const col = V(t.xTurb + 0.01, t.y + 0.058, t.z - T * 0.035);
    for (const x of ENG.cylX) {
      tube(g, M.castIron(), [V(x, 0.655, T * 0.124), V(x - (x - col.x) * 0.35, 0.665, T * 0.165), col], 0.02, 10);
    }
    sphere(g, M.castIron(), col, 0.03);
    ebox(g, M.castIron(), [cylBack - 0.04, cylFront + 0.04], [0.625, 0.685], [T * 0.121, T * 0.131], 0.003); // manifold flange
    // Electric wastegate actuator and its rod.
    ebox(g, M.plastic(), [t.xComp - 0.03, t.xComp + 0.04], [t.y + 0.055, t.y + 0.10], [t.z + T * 0.005, t.z + T * 0.06], 0.008);
    cyl(g, M.steelBright(), V(t.xComp - 0.03, t.y + 0.07, t.z + T * 0.035), V(t.xTurb - 0.01, t.y + 0.045, t.z + T * 0.04), 0.004, 0.004, 6);
    // Heat shield over the hot side.
    ebox(g, M.steelBright(), [t.xTurb - 0.055, t.xTurb + 0.05], [t.y + 0.082, t.y + 0.088], [T * 0.14, t.z + T * 0.06], 0.002);
    ctx.part('turbo', g);
  }

  // ------------------------------------------------------------ exhaust path
  // One continuous run: turbine outlet -> cat -> downpipe -> centre pipe -> rear silencer -> tip.
  const EX = {
    r: 0.028,
    catTop: V(1.045, 0.545, T * 0.25), catBot: V(0.965, 0.325, T * 0.25),
    joinA: V(0.24, 0.225, T * 0.094),      // downpipe -> centre pipe (in the tunnel, low beside the propshaft)
    joinB: V(-1.06, 0.225, T * 0.094),     // centre pipe -> rear section, just ahead of the rear subframe
  };
  {
    const g = group('exhaust_cat');
    const dirC = EX.catBot.clone().sub(EX.catTop).normalize();
    // Into the cat: an elbow from the turbine outlet, or the exhaust manifold itself when there is no turbo.
    if (turbo) {
      tube(g, M.castIron(), [V(TURBO.xTurb - 0.05, TURBO.y, TURBO.z), V(1.062, TURBO.y - 0.005, TURBO.z + T * 0.005),
        EX.catTop.clone().addScaledVector(dirC, -0.03), EX.catTop.clone().addScaledVector(dirC, 0.0)], 0.036, 12);
    } else {
      const top = EX.catTop.clone().addScaledVector(dirC, 0.004);
      for (const x of ENG.cylX) tube(g, M.castIron(), [V(x, 0.655, T * 0.124), V(x - (x - top.x) * 0.4, 0.645, T * 0.20), top.clone().add(V(0.02, 0.05, 0)), top], 0.02, 10);
      ebox(g, M.castIron(), [cylBack - 0.04, cylFront + 0.04], [0.625, 0.685], [T * 0.121, T * 0.131], 0.003);
    }
    // Catalyst can with inlet/outlet cones and weld seams.
    const len = EX.catTop.distanceTo(EX.catBot);
    revolve(g, M.steel(), EX.catTop, EX.catBot, [[-0.005, 0.036], [0.03, 0.066], [len - 0.035, 0.066], [len + 0.01, 0.032]]);
    for (const k of [0.035, len - 0.04]) torus(g, M.steelDark(), EX.catTop.clone().addScaledVector(dirC, k), dirC, 0.066, 0.004);
    // Heat shield band and the two oxygen sensors.
    revolve(g, M.steelBright(), EX.catTop.clone().addScaledVector(dirC, 0.07), EX.catBot, [[0, 0.069], [0.09, 0.069]]);
    const o2a = EX.catTop.clone().addScaledVector(dirC, 0.012), o2b = EX.catBot.clone().addScaledVector(dirC, -0.012);
    cyl(g, M.steelBright(), o2a, o2a.clone().add(V(0.02, 0.03, T * 0.05)), 0.007, 0.007, 8);
    cyl(g, M.steelBright(), o2b, o2b.clone().add(V(-0.03, 0.0, T * 0.06)), 0.007, 0.007, 8);
    // Downpipe: out of the cat, under the floor and into the tunnel.
    const out = EX.catBot.clone().addScaledVector(dirC, 0.005);
    tube(g, M.steel(), [out, V(0.935, 0.268, T * 0.25), V(0.875, 0.212, T * 0.24), V(0.78, 0.183, T * 0.205), V(0.60, 0.18, T * 0.158),
      V(0.44, 0.182, T * 0.142), V(0.33, 0.20, T * 0.117), EX.joinA.clone().add(V(0.03, 0, 0)), EX.joinA], EX.r, 12);
    // Flex section just below the cat, and the flange to the centre pipe.
    cyl(g, M.steelDark(), V(0.925, 0.258, T * 0.249), V(0.88, 0.216, T * 0.241), 0.034);
    disc(g, M.steelDark(), EX.joinA.clone().add(V(0.006, 0, 0)), V(1, 0, 0), 0.04, 0.01);
    ctx.part('exhaust_cat', g);
  }

  // ---------------------------------------------------------------- ignition
  {
    const g = group('ignition');
    for (const x of ENG.cylX) {
      cyl(g, M.rubber(), V(x, 0.70, -0.005), V(x, 0.748, -0.005), 0.016);                       // boot into the plug well
      ebox(g, M.plastic(), [x - 0.026, x + 0.026], [0.742, 0.792], [-0.03, 0.02], 0.007);         // coil body
      ebox(g, M.plasticGrey(), [x - 0.014, x + 0.014], [0.758, 0.782], [I * 0.028, I * 0.046], 0.004); // connector
      ebox(g, M.red(), [x - 0.012, x + 0.012], [0.791, 0.795], [-0.016, 0.006], 0.0015);
    }
    ctx.part('ignition', g);
  }

  // ----------------------------------------------- high-pressure fuel system
  {
    const g = group('fuel_hp');
    const zr = T * 0.075, yr = 0.772;
    cyl(g, M.steelBright(), V(cylBack - 0.05, yr, zr), V(cylFront + 0.045, yr, zr), 0.011, 0.011, 14); // rail
    for (const x of ENG.cylX) {
      cyl(g, M.steelBright(), V(x, yr, zr), V(x, 0.735, zr - T * 0.02), 0.008, 0.007, 10);  // injector
      ebox(g, M.plasticGrey(), [x - 0.011, x + 0.011], [0.74, 0.762], [zr + T * 0.006, zr + T * 0.026], 0.003);
    }
    // High-pressure pump at the rear of the head, driven off the camshaft.
    const px = ENG.x0 + 0.035, pz = T * 0.06;
    cyl(g, M.alu(), V(px, 0.735, pz), V(px, 0.795, pz), 0.026);
    cyl(g, M.steelBright(), V(px, 0.795, pz), V(px, 0.812, pz), 0.014);
    ebox(g, M.plasticGrey(), [px - 0.045, px - 0.02], [0.75, 0.775], [pz - 0.012, pz + 0.012], 0.003);
    tube(g, M.steelBright(), [V(px, 0.806, pz), V(px + 0.03, 0.815, pz + T * 0.012), V(cylBack - 0.045, 0.79, zr), V(cylBack - 0.04, yr, zr)], 0.0045, 6);
    // Low-pressure feed line coming up from the bulkhead.
    tube(g, M.rubber(), [V(px - 0.02, 0.76, pz - T * 0.02), V(px - 0.06, 0.74, pz - T * 0.05), V(0.81, 0.62, -T * 0.10), V(0.765, 0.42, -T * 0.19)], 0.006, 6);
    ctx.part('fuel_hp', g);
  }

  // -------------------------------------------------------------- oil system
  {
    const g = group('oil_system');
    // Oil filter housing: upright canister at the top front of the engine, intake side.
    const fx = 1.362, fz = I * 0.15;
    cyl(g, M.alu(), V(fx, 0.55, fz), V(fx, 0.70, fz), 0.034);
    ebox(g, M.alu(), [fx - 0.034, fx + 0.03], [0.52, 0.60], [I * 0.108, fz + I * 0.02], 0.008);   // foot bolted to the block
    cyl(g, M.plastic(), V(fx, 0.70, fz), V(fx, 0.735, fz), 0.036, 0.033);
    cyl(g, M.plastic(), V(fx, 0.735, fz), V(fx, 0.75, fz), 0.02, 0.02, 6);                        // hex for the cap
    // Oil filler cap on the engine cover.
    const cx = ENG.x1 - 0.12, cz = I * 0.09;
    cyl(g, M.plastic(), V(cx, 0.80, cz), V(cx, 0.818, cz), 0.03);
    ebox(g, M.yellow(), [cx - 0.024, cx + 0.024], [0.817, 0.823], [cz - 0.006, cz + 0.006], 0.002);
    // No dipstick on this engine: the oil level sensor sits in the sump.
    cyl(g, M.plastic(), V(ENG.x0 + 0.20, ENG.sumpY + 0.03, I * 0.112), V(ENG.x0 + 0.20, ENG.sumpY + 0.03, I * 0.135), 0.018);
    ctx.part('oil_system', g);
  }
  // -------------------------------------------------------------- belt drive
  // Everything on the front face of the engine (the timing chain is at the rear).
  const FRONT = {
    x: ENG.x1 + 0.03,                                   // belt plane
    crank: { z: 0, y: ENG.crankY, r: 0.075 },
    alt: { z: I * 0.19, y: 0.475, r: 0.028 },            // alternator, intake side
    pump: { z: I * 0.115, y: 0.305, r: 0.042 },         // mechanical coolant pump
    ac: { z: T * 0.19, y: 0.30, r: 0.05 },              // A/C compressor, opposite the alternator
    tens: { z: T * 0.10, y: 0.50, r: 0.03 },
  };
  {
    const g = group('belt_drive');
    const f = FRONT, ax = V(1, 0, 0);
    const pulley = (p, mat, thick = 0.022) => {
      disc(g, mat, V(f.x, p.y, p.z), ax, p.r, thick);
      disc(g, M.steelDark(), V(f.x + thick / 2 + 0.002, p.y, p.z), ax, p.r * 0.45, 0.006);
    };
    pulley(f.crank, M.steelDark(), 0.026);
    disc(g, M.rubber(), V(f.x - 0.004, f.crank.y, 0), ax, f.crank.r + 0.004, 0.01);   // vibration damper ring
    pulley(f.alt, M.steelBright());
    pulley(f.pump, M.steelBright());
    pulley(f.tens, M.plastic());
    // Belt: a band wrapped round all five pulleys (the A/C pulley belongs to ac_compressor).
    const ring = (extra) => hull2([f.crank, f.alt, f.pump, f.ac, f.tens].flatMap((p) =>
      Array.from({ length: 48 }, (_, i) => {
        const a = (i / 48) * Math.PI * 2;
        return [-p.z + (p.r + extra) * Math.cos(a), p.y + (p.r + extra) * Math.sin(a)];
      }))).map((q) => new THREE.Vector2(q[0], q[1]));
    const band = new THREE.Shape(ring(0.005));
    band.holes.push(new THREE.Path(ring(0.0005)));
    plateYZ(g, M.rubber(), band, f.x - 0.009, 0.018);
    // Alternator body behind its pulley.
    const al = f.alt;
    cyl(g, M.alu(), V(ENG.x1 - 0.135, al.y, al.z), V(ENG.x1 + 0.008, al.y, al.z), 0.058);
    for (const dx of [-0.105, -0.07, -0.035]) torus(g, M.aluDark(), V(ENG.x1 + dx, al.y, al.z), ax, 0.058, 0.004);
    cyl(g, M.copper(), V(ENG.x1 - 0.062, al.y, al.z), V(ENG.x1 - 0.043, al.y, al.z), 0.0595);    // stator windings
    cyl(g, M.plastic(), V(ENG.x1 - 0.155, al.y, al.z), V(ENG.x1 - 0.135, al.y, al.z), 0.047);     // rear cover / regulator
    ebox(g, M.aluDark(), [ENG.x1 - 0.11, ENG.x1 - 0.02], [al.y - 0.03, al.y + 0.03], [I * 0.105, al.z - I * 0.05], 0.006); // bracket
    // Coolant pump housing behind its pulley, with the inlet stub for the lower hose.
    cyl(g, M.alu(), V(ENG.x1 - 0.03, f.pump.y, f.pump.z), V(f.x - 0.012, f.pump.y, f.pump.z), 0.036);
    cyl(g, M.alu(), V(ENG.x1 - 0.005, f.pump.y, f.pump.z), V(ENG.x1 + 0.005, f.pump.y - 0.005, I * 0.168), 0.02);
    // Tensioner arm and spring housing.
    cyl(g, M.aluDark(), V(ENG.x1, f.tens.y - 0.055, f.tens.z - T * 0.035), V(ENG.x1 + 0.018, f.tens.y - 0.055, f.tens.z - T * 0.035), 0.026);
    ebox(g, M.aluDark(), [ENG.x1 + 0.002, ENG.x1 + 0.016], [f.tens.y - 0.065, f.tens.y + 0.008], [f.tens.z - T * 0.045, f.tens.z + T * 0.008], 0.005);
    ctx.part('belt_drive', g);
  }

  // ----------------------------------------------------------- A/C compressor
  {
    const g = group('ac_compressor');
    const p = FRONT.ac, ax = V(1, 0, 0);
    cyl(g, M.alu(), V(ENG.x1 - 0.12, p.y, p.z), V(ENG.x1 + 0.01, p.y, p.z), 0.052);
    for (const dx of [-0.095, -0.03]) torus(g, M.aluDark(), V(ENG.x1 + dx, p.y, p.z), ax, 0.052, 0.004);
    cyl(g, M.aluDark(), V(ENG.x1 - 0.138, p.y, p.z), V(ENG.x1 - 0.12, p.y, p.z), 0.046);
    disc(g, M.steelDark(), V(FRONT.x, p.y, p.z), ax, p.r, 0.022);                               // clutch pulley
    disc(g, M.steelBright(), V(FRONT.x + 0.013, p.y, p.z), ax, p.r * 0.55, 0.006);
    ebox(g, M.aluDark(), [ENG.x1 - 0.10, ENG.x1 - 0.02], [p.y - 0.02, p.y + 0.04], [T * 0.105, p.z - T * 0.04], 0.006); // bracket to the block
    // Refrigerant lines: suction and discharge leave the back of the compressor, climb over the
    // engine-mount arm and run forward to the condenser.
    const top = V(ENG.x1 - 0.118, p.y + 0.05, p.z + T * 0.01);
    ebox(g, M.alu(), [top.x - 0.018, top.x + 0.018], [top.y - 0.006, top.y + 0.014], [top.z - 0.02, top.z + 0.02], 0.004);
    tube(g, M.alu(), [top.clone().add(V(-0.006, 0.01, 0)), V(1.25, 0.43, T * 0.205), V(1.285, 0.468, T * 0.225), V(1.40, 0.462, T * 0.243), V(1.52, 0.455, T * 0.26),
      V(1.74, 0.455, T * 0.30), V(1.90, 0.47, T * 0.325), V(1.955, 0.47, T * 0.30)], 0.008, 8);
    tube(g, M.alu(), [top.clone().add(V(0.008, 0.01, -T * 0.012)), V(1.262, 0.42, T * 0.19), V(1.295, 0.452, T * 0.208), V(1.40, 0.445, T * 0.225), V(1.52, 0.437, T * 0.243),
      V(1.74, 0.432, T * 0.285), V(1.90, 0.44, T * 0.325), V(1.955, 0.44, T * 0.30)], 0.006, 8);
    ctx.part('ac_compressor', g);
  }

  // ------------------------------------------------------------ engine mounts
  // One each side of the block, sitting on the front subframe's mount towers.
  {
    const g = group('engine_mounts');
    const mx = 1.32, mz = 0.365, seatY = 0.318;
    for (const s of [-1, 1]) {
      // Cast arm off the block, reaching out over the subframe.
      ebox(g, M.alu(), [mx - 0.035, mx + 0.035], [0.37, 0.415], [s * 0.105, s * 0.31], 0.012);
      ebox(g, M.alu(), [mx - 0.042, mx + 0.042], [0.362, 0.402], [s * 0.29, s * (mz + 0.04)], 0.012);
      // Hydraulic rubber mount.
      cyl(g, M.steelDark(), V(mx, seatY, s * mz), V(mx, seatY + 0.008, s * mz), 0.042);
      cyl(g, M.rubber(), V(mx, seatY + 0.008, s * mz), V(mx, 0.356, s * mz), 0.038, 0.032);
      cyl(g, M.steelDark(), V(mx, 0.354, s * mz), V(mx, 0.364, s * mz), 0.04);
      cyl(g, M.steelBright(), V(mx, 0.40, s * mz), V(mx, 0.42, s * mz), 0.007, 0.007, 8);     // stud
      cyl(g, M.steelBright(), V(mx, 0.402, s * mz), V(mx, 0.412, s * mz), 0.012, 0.012, 6);   // nut
    }
    ctx.part('engine_mounts', g);
  }

  // ------------------------------------------------------------ cooling pack
  // Behind the grille, front to back: A/C condenser (upper) and charge-air cooler (lower),
  // then the radiator, then the electric fan in its shroud.
  const PACK = { shroudX: [1.862, 1.9], radX: [1.905, 1.94], condX: [1.948, 1.966], icX: [1.962, 2.022], y0: 0.25, y1: 0.635, halfW: 0.31 };
  {
    const g = group('cooling');
    const p = PACK;
    // Radiator core between two plastic side tanks.
    ebox(g, M.aluDark(), p.radX, [p.y0, p.y1], [-(p.halfW - 0.025), p.halfW - 0.025], 0.003);
    for (let i = 1; i < 12; i++) {       // tube rows
      const y = p.y0 + (i * (p.y1 - p.y0)) / 12;
      ebox(g, M.alu(), [p.radX[0] - 0.001, p.radX[1] + 0.001], [y - 0.002, y + 0.002], [-(p.halfW - 0.027), p.halfW - 0.027], 0.001);
    }
    for (const s of [-1, 1]) ebox(g, M.plastic(), [p.radX[0] - 0.004, p.radX[1] + 0.004], [p.y0 - 0.008, p.y1 + 0.008], [s * (p.halfW - 0.027), s * p.halfW], 0.008);
    // A/C condenser in front of the upper part of the radiator, with its receiver-drier.
    ebox(g, M.alu(), p.condX, [0.40, 0.63], [-0.28, 0.28], 0.003);
    for (let i = 1; i < 8; i++) ebox(g, M.aluDark(), [p.condX[0] - 0.001, p.condX[1] + 0.001], [0.40 + i * 0.0288 - 0.0015, 0.40 + i * 0.0288 + 0.0015], [-0.278, 0.278], 0.001);
    cyl(g, M.alu(), V(1.957, 0.41, T * 0.295), V(1.957, 0.62, T * 0.295), 0.014);
    // Fan shroud with a round opening, and the fan inside it.
    const fanY = 0.445, fanR = 0.185;
    const sh = new THREE.Shape();
    sh.moveTo(-p.halfW + 0.02, p.y0); sh.lineTo(p.halfW - 0.02, p.y0); sh.lineTo(p.halfW - 0.02, p.y1); sh.lineTo(-p.halfW + 0.02, p.y1); sh.closePath();
    const hole = new THREE.Path(); hole.absarc(0, fanY, fanR, 0, Math.PI * 2, true); sh.holes.push(hole);
    plateYZ(g, M.plastic(), sh, p.shroudX[0] + 0.02, p.shroudX[1] - p.shroudX[0] - 0.02);
    torus(g, M.plasticGrey(), V(p.shroudX[0] + 0.012, fanY, 0), V(1, 0, 0), fanR, 0.008);
    cyl(g, M.plasticGrey(), V(p.shroudX[0] - 0.012, fanY, 0), V(p.shroudX[0] + 0.03, fanY, 0), 0.05);   // fan motor
    disc(g, M.plastic(), V(p.shroudX[0] + 0.026, fanY, 0), V(1, 0, 0), 0.062, 0.014);                  // hub
    for (let k = 0; k < 7; k++) {
      const arm = new THREE.Group();
      arm.position.set(p.shroudX[0] + 0.026, fanY, 0);
      arm.rotation.x = (k / 7) * Math.PI * 2;
      const blade = add(arm, new THREE.BoxGeometry(0.003, 0.115, 0.058), M.plastic());
      blade.position.y = 0.115; blade.rotation.y = 0.55;
      g.add(arm);
    }
    for (const a of [0.5, 2.6, 4.7]) {   // motor support spokes
      const c = V(p.shroudX[0] + 0.004, fanY, 0);
      cyl(g, M.plasticGrey(), c, c.clone().add(V(0, Math.sin(a) * fanR, Math.cos(a) * fanR)), 0.007, 0.007, 6);
    }
    // Hoses: upper from the thermostat housing on the head, lower back to the belt-driven pump.
    const th = V(ENG.x1 + 0.002, 0.60, T * 0.045);
    cyl(g, M.alu(), V(ENG.x1 - 0.02, 0.60, T * 0.045), V(ENG.x1 + 0.03, 0.60, T * 0.045), 0.027);     // thermostat housing
    tube(g, M.rubber(), [th.clone().add(V(0.02, 0, 0)), V(1.50, 0.585, T * 0.07), V(1.64, 0.575, T * 0.13), V(1.77, 0.585, T * 0.225), V(1.85, 0.59, T * 0.275), V(1.905, 0.59, T * 0.292)], 0.02, 12);
    tube(g, M.rubber(), [V(ENG.x1 + 0.004, 0.30, I * 0.166), V(1.42, 0.328, I * 0.20), V(1.47, 0.362, I * 0.225), V(1.56, 0.376, I * 0.236), V(1.70, 0.376, I * 0.242),
      V(1.79, 0.345, I * 0.252), V(1.855, 0.305, I * 0.268), V(1.905, 0.295, I * 0.288)], 0.02, 12);   // climbs over the steering rack and anti-roll bar
    for (const c of [V(1.425, 0.598, T * 0.05), V(1.875, 0.59, T * 0.284), V(1.425, 0.331, I * 0.203), V(1.875, 0.297, I * 0.276)]) {
      torus(g, M.steelBright(), c, V(1, 0, c.z > 0 ? 0.25 : -0.25), 0.021, 0.003);                     // hose clips
    }
    ctx.part('cooling', g);
  }

  // -------------------------------------------------------- charge-air cooler
  // Air-to-air intercooler low in the cooling pack, plus both charge pipes:
  // hot from the compressor to the cooler, cooled from the cooler back to the throttle body.
  const THROTTLE = V(1.315, 0.615, I * 0.235);
  {
    const g = group('charge_cooler');
    const x = PACK.icX, y0 = 0.245, y1 = 0.378, hw = 0.245;
    const elbowX = 1.987, pipeZ = 0.345;   // the pipes pass outboard of the radiator and hook into the end tanks
    ebox(g, M.alu(), x, [y0, y1], [-hw, hw], 0.003);
    for (let i = 1; i < 6; i++) {
      const y = y0 + (i * (y1 - y0)) / 6;
      ebox(g, M.aluDark(), [x[0] - 0.001, x[1] + 0.001], [y - 0.002, y + 0.002], [-hw + 0.002, hw - 0.002], 0.001);
    }
    for (const s of [-1, 1]) {
      ebox(g, M.plastic(), [x[0] - 0.006, x[1] + 0.004], [y0 - 0.006, y1 + 0.006], [s * hw, s * (hw + 0.05)], 0.012);    // end tank
      cyl(g, M.plastic(), V(elbowX, 0.31, s * (hw + 0.04)), V(elbowX, 0.31, s * pipeZ), 0.03);                           // neck
      sphere(g, M.plastic(), V(elbowX, 0.31, s * pipeZ), 0.031);                                                         // elbow
    }
    const r = 0.027;
    // Hot side: compressor outlet -> over the engine mount, rack and anti-roll bar -> down to the cooler.
    tube(g, M.plastic(), [TURBO.outlet.clone().add(V(0, 0.004, 0)), V(1.27, 0.49, T * 0.30), V(1.33, 0.468, T * 0.318), V(1.42, 0.44, T * 0.327), V(1.54, 0.405, T * 0.337),
      V(1.70, 0.385, T * pipeZ), V(1.80, 0.36, T * pipeZ), V(1.88, 0.322, T * pipeZ), V(1.94, 0.31, T * pipeZ), V(elbowX, 0.31, T * pipeZ)], r, 12);
    // Cold side: cooler -> back along the intake side -> up in front of the engine -> throttle body.
    tube(g, M.plastic(), [V(elbowX, 0.31, I * pipeZ), V(1.94, 0.31, I * pipeZ), V(1.88, 0.322, I * pipeZ), V(1.80, 0.36, I * pipeZ), V(1.70, 0.385, I * pipeZ), V(1.58, 0.41, I * 0.322),
      V(1.505, 0.46, I * 0.268), V(1.462, 0.545, I * 0.25), V(1.40, 0.605, I * 0.243), THROTTLE.clone().add(V(0.01, 0, 0))], r, 12);
    // Silicone couplings with clips at each joint.
    for (const [c, ax] of [
      [TURBO.outlet.clone().add(V(0.004, -0.012, T * 0.004)), V(0.3, -1, T * 0.25)],
      [V(1.912, 0.315, T * pipeZ), V(1, -0.2, 0)], [V(1.912, 0.315, I * pipeZ), V(1, -0.2, 0)],
      [THROTTLE.clone().add(V(0.03, -0.002, -I * 0.002)), V(1, 0, 0)],
    ]) {
      const a = ax.clone().normalize().multiplyScalar(0.022);
      cyl(g, M.rubber(), c.clone().sub(a), c.clone().add(a), r + 0.004);
      torus(g, M.steelBright(), c, ax, r + 0.005, 0.0025);
    }
    // Boost pressure / temperature sensor on the cold pipe.
    ebox(g, M.plasticGrey(), [1.468, 1.492], [0.495, 0.535], [I * 0.222, I * 0.246], 0.004);
    ctx.part('charge_cooler', g);
  }

  // ------------------------------------------------------------------ intake
  // Air box across the front of the bay ahead of the engine, reaching from the centreline towards the
  // turbo side , a snorkel taking cold air from behind the grille,
  // a short clean-air duct back to the turbo, and the plain plastic intake manifold with its throttle
  // body on the intake side of the head.
  {
    const g = group('intake');
    const s = LAYOUT.airboxSide;
    const zr = (a, b) => [s * a, s * b];
    const X = [1.47, 1.80], Z = [-0.04, 0.34];
    // Air box: lower tub, seam and ribbed lid.
    ebox(g, M.plastic(), X, [0.50, 0.615], zr(...Z), 0.022);
    ebox(g, M.plasticGrey(), [X[0] - 0.005, X[1] + 0.005], [0.608, 0.622], zr(Z[0] - 0.005, Z[1] + 0.005), 0.005);   // seam
    ebox(g, M.plastic(), [X[0] + 0.005, X[1] - 0.005], [0.615, 0.70], zr(Z[0] + 0.005, Z[1] - 0.005), 0.025);
    for (let i = 0; i < 5; i++) ebox(g, M.plasticGrey(), [1.52 + i * 0.055, 1.535 + i * 0.055], [0.697, 0.705], zr(0.0, 0.30), 0.003);
    for (const z of [0.02, 0.30]) for (const x of [X[0] - 0.003, X[1] + 0.003]) {                                     // lid clips
      ebox(g, M.steelBright(), [x - 0.003, x + 0.003], [0.585, 0.64], zr(z - 0.012, z + 0.012), 0.002);
    }
    // Snorkel: flat duct over the radiator picking up air behind the grille.
    ebox(g, M.plastic(), [1.78, 1.985], [0.645, 0.69], zr(0.02, 0.22), 0.014);
    ebox(g, M.plasticGrey(), [1.978, 1.989], [0.651, 0.684], zr(0.035, 0.205), 0.003);       // mouth
    // Air-mass meter on the lid outlet, then the short clean-air duct back to the compressor.
    const o = V(X[0] - 0.005, 0.655, s * 0.22);
    const inlet = turbo ? V(TURBO.xComp + 0.058, TURBO.y, TURBO.z) : THROTTLE.clone().add(V(0.01, 0, 0));
    cyl(g, M.plasticGrey(), o.clone().add(V(0.02, 0, 0)), o.clone().add(V(-0.03, -0.002, 0)), 0.038);
    ebox(g, M.plasticGrey(), [1.455, 1.48], [0.688, 0.71], zr(0.20, 0.235), 0.003);          // sensor plug
    if (turbo) tube(g, M.rubber(), [o.clone().add(V(-0.025, 0, 0)), V(1.42, 0.645, s * 0.225), V(1.385, 0.625, T * 0.232), inlet], 0.033, 14);
    else tube(g, M.rubber(), [o.clone().add(V(-0.025, 0, 0)), V(1.425, 0.66, s * 0.17), V(1.42, 0.68, 0), V(1.41, 0.655, I * 0.18), inlet], 0.033, 14);
    if (turbo) for (const x of [1.425, 1.41, 1.395]) torus(g, M.rubber(), V(x, 0.642 - (1.425 - x) * 0.8, s * 0.226), V(1, -0.4, 0), 0.034, 0.004);   // bellows ribs
    torus(g, M.steelBright(), inlet.clone().add(V(0.012, 0, 0)), V(1, 0, 0), 0.034, 0.003);
    // Intake manifold: plenum along the head with three runners.
    const pz = THROTTLE.z, py = THROTTLE.y;
    cyl(g, M.plastic(), V(0.995, py, pz), V(1.27, py, pz), 0.046);
    sphere(g, M.plastic(), V(0.995, py, pz), 0.046, 0.5, 1, 1);
    for (const x of ENG.cylX) {
      tube(g, M.plastic(), [V(x, py - 0.02, pz), V(x, py + 0.045, pz - I * 0.01), V(x, py + 0.06, I * 0.175), V(x, 0.648, I * 0.122)], 0.024, 12);
    }
    ebox(g, M.plasticGrey(), [cylBack - 0.04, cylFront + 0.02], [0.612, 0.682], [I * 0.121, I * 0.131], 0.003);  // port flange
    // Throttle body with its motor.
    cyl(g, M.alu(), V(1.268, py, pz), V(THROTTLE.x + 0.008, py, pz), 0.035);
    ebox(g, M.plastic(), [1.272, 1.312], [py + 0.02, py + 0.07], [pz - 0.03, pz + 0.022], 0.006);
    // Manifold pressure sensor.
    ebox(g, M.plasticGrey(), [1.06, 1.085], [py + 0.04, py + 0.062], [pz - 0.012, pz + 0.012], 0.003);
    ctx.part('intake', g);
  }
  // ------------------------------------------------------ coolant expansion tank
  {
    const g = group('coolant_tank');
    const s = LAYOUT.coolantTankSide;
    const x = [1.50, 1.71], z = [s * 0.29, s * 0.48];
    ebox(g, M.fluid(0x3f7fd6), [x[0] + 0.006, x[1] - 0.006], [0.505, 0.60], [z[0] + s * 0.006, z[1] - s * 0.006], 0.02);   // blue coolant inside
    ebox(g, M.tank(), x, [0.50, 0.69], z, 0.028);
    ebox(g, M.plasticGrey(), [x[0] - 0.002, x[1] + 0.002], [0.60, 0.606], [z[0] - s * 0.002, z[1] + s * 0.002], 0.002);    // moulding seam
    const cap = V(1.635, 0.69, s * 0.40);
    cyl(g, M.plastic(), cap, cap.clone().add(V(0, 0.018, 0)), 0.03);
    cyl(g, M.plastic(), cap.clone().add(V(0, 0.018, 0)), cap.clone().add(V(0, 0.034, 0)), 0.036, 0.034, 12);
    ebox(g, M.yellow(), [cap.x - 0.02, cap.x + 0.02], [cap.y + 0.033, cap.y + 0.037], [cap.z - 0.005, cap.z + 0.005], 0.0015); // warning label
    // Level sensor underneath, vent hose to the radiator, feed hose back to the engine.
    cyl(g, M.plasticGrey(), V(1.56, 0.482, s * 0.36), V(1.56, 0.502, s * 0.36), 0.016);
    tube(g, M.rubber(), [V(1.70, 0.66, s * 0.33), V(1.76, 0.655, s * 0.32), V(1.86, 0.63, s * 0.305), V(1.905, 0.615, s * 0.298)], 0.007, 8);
    tube(g, M.rubber(), [V(1.52, 0.505, s * 0.30), V(1.47, 0.50, s * 0.24), V(1.43, 0.545, s * 0.12), V(ENG.x1 + 0.012, 0.585, T * 0.055)], 0.009, 8);
    ebox(g, M.steelDark(), [1.56, 1.66], [0.53, 0.56], [s * 0.478, s * 0.512], 0.004);   // bracket to the inner guard
    ctx.part('coolant_tank', g);
  }

  // ------------------------------------------------------------- washer tank
  {
    const g = group('washer_tank');
    const s = LAYOUT.washerTankSide;
    // Reservoir tucked low in the corner behind the bumper, ahead of the wheel.
    ebox(g, M.fluid(0x4aa3e8), [1.837, 1.958], [0.25, 0.36], [s * 0.508, s * 0.672], 0.02);
    ebox(g, M.tank(), [1.83, 1.965], [0.245, 0.45], [s * 0.50, s * 0.68], 0.03);
    // Pump on the lower side and the hose to the jets.
    cyl(g, M.plastic(), V(1.86, 0.27, s * 0.488), V(1.86, 0.34, s * 0.488), 0.016);
    tube(g, M.rubber(), [V(1.86, 0.34, s * 0.488), V(1.83, 0.45, s * 0.492), V(1.80, 0.58, s * 0.50), V(1.75, 0.69, s * 0.508), V(1.68, 0.725, s * 0.508), V(1.60, 0.735, s * 0.505)], 0.004, 6);
    // Long filler neck rising out of the corner and running back along the inner wing to the blue cap,
    // which sits just ahead of and inboard of the strut tower.
    const cap = V(1.285, 0.705, s * 0.43);
    tube(g, M.tank(), [V(1.875, 0.44, s * 0.575), V(1.845, 0.56, s * 0.56), V(1.75, 0.655, s * 0.525), V(1.58, 0.69, s * 0.49),
      V(1.42, 0.695, s * 0.455), V(1.33, 0.69, s * 0.435), cap], 0.020, 16);
    cyl(g, M.blue(), cap.clone().add(V(0, -0.004, 0)), cap.clone().add(V(0, 0.014, 0)), 0.03);
    ebox(g, M.blue(), [cap.x - 0.012, cap.x + 0.012], [cap.y + 0.012, cap.y + 0.018], [cap.z + s * 0.022, cap.z + s * 0.04], 0.002); // lid tab
    ctx.part('washer_tank', g);
  }

  // --------------------------------------------------------------------- ECU
  {
    const g = group('ecu');
    const s = LAYOUT.ecuSide;
    const x = [0.86, 1.04], z = [s * 0.30, s * 0.49], y = [0.685, 0.725];
    ebox(g, M.alu(), x, y, z, 0.008);
    for (let i = 0; i < 9; i++) {                 // cooling fins on top
      const zz = s * (0.315 + i * 0.02);
      ebox(g, M.alu(), [x[0] + 0.012, x[1] - 0.012], [y[1] - 0.002, y[1] + 0.016], [zz - 0.003, zz + 0.003], 0.002);
    }
    // Two big multi-pin connectors on the engine side, and the loom heading for the engine.
    for (const dx of [0.05, 0.13]) ebox(g, M.plastic(), [x[0] + dx - 0.03, x[0] + dx + 0.03], [y[0] + 0.004, y[1] - 0.004], [s * 0.268, s * 0.302], 0.005);
    tube(g, M.plastic(), [V(x[0] + 0.05, 0.705, s * 0.27), V(0.93, 0.715, s * 0.20), V(0.96, 0.74, s * 0.15), V(1.0, 0.745, s * 0.118)], 0.011, 8);
    tube(g, M.plastic(), [V(x[0] + 0.13, 0.705, s * 0.27), V(1.0, 0.725, s * 0.23), V(1.03, 0.74, s * 0.18), V(1.06, 0.745, s * 0.142)], 0.009, 8);
    // Bracket down to the inner guard.
    ebox(g, M.steelDark(), [x[0] + 0.03, x[1] - 0.03], [0.665, 0.688], [s * 0.42, s * 0.512], 0.004);
    ctx.part('ecu', g);
  }

  // ---------------------------------------------------------- jump terminals
  {
    const g = group('jump_terminals');
    const s = LAYOUT.jumpPostSide;
    // Positive post in a black holder under a hinged red cap, beside the strut tower.
    const p = V(1.13, 0.70, s * 0.455);
    ebox(g, M.plastic(), [p.x - 0.04, p.x + 0.04], [p.y - 0.03, p.y + 0.012], [p.z - 0.035, s * 0.512], 0.006);
    cyl(g, M.copper(), V(p.x, p.y + 0.01, p.z), V(p.x, p.y + 0.03, p.z), 0.011, 0.011, 10);
    ebox(g, M.red(), [p.x - 0.034, p.x + 0.034], [p.y + 0.012, p.y + 0.05], [p.z - 0.03, p.z + 0.03], 0.008);
    ebox(g, M.plastic(), [p.x - 0.012, p.x + 0.012], [p.y + 0.049, p.y + 0.053], [p.z - 0.003, p.z + 0.003], 0.001);   // "+" bar
    ebox(g, M.plastic(), [p.x - 0.003, p.x + 0.003], [p.y + 0.049, p.y + 0.053], [p.z - 0.012, p.z + 0.012], 0.001);
    // Heavy positive cable running back to the bulkhead (the battery is in the boot).
    tube(g, M.red(), [V(p.x - 0.035, p.y - 0.01, p.z + s * 0.02), V(1.03, 0.685, s * 0.488), V(0.95, 0.695, s * 0.50), V(0.90, 0.715, s * 0.505)], 0.009, 8);
    // Earth stud: bare hex post on the body nearby.
    const e = V(1.235, 0.705, s * 0.50);
    ebox(g, M.steelDark(), [e.x - 0.022, e.x + 0.022], [e.y - 0.012, e.y], [e.z - 0.022, s * 0.512], 0.003);
    cyl(g, M.steelBright(), e, e.clone().add(V(0, 0.012, 0)), 0.013, 0.013, 6);
    cyl(g, M.copper(), e.clone().add(V(0, 0.012, 0)), e.clone().add(V(0, 0.03, 0)), 0.007, 0.007, 10);
    ctx.part('jump_terminals', g);
  }

  // -------------------------------------------------------- brake hydraulics
  const MASTER = { y: 0.665, z: LAYOUT.brakeBoosterSide * 0.385 };
  {
    const g = group('brake_hydraulics');
    const y = MASTER.y, z = MASTER.z, ax = V(1, 0, 0);
    // Vacuum booster: a shallow drum on the bulkhead in front of the driver.
    revolve(g, M.steelDark(), V(0.745, y, z), V(0.87, y, z), [[0, 0.06], [0.004, 0.108], [0.02, 0.118], [0.06, 0.118], [0.075, 0.112], [0.10, 0.07], [0.112, 0.04], [0.112, 0.0001]], 32);
    torus(g, M.steelBright(), V(0.795, y, z), ax, 0.118, 0.004);                       // crimp band
    cyl(g, M.plastic(), V(0.82, y + 0.085, z - 0.05), V(0.845, y + 0.105, z - 0.06), 0.011, 0.011, 10);   // vacuum check valve
    tube(g, M.plastic(), [V(0.845, y + 0.105, z - 0.06), V(0.89, y + 0.115, z - 0.12), V(0.93, y + 0.08, T * 0.17), V(0.95, 0.70, T * 0.122)], 0.007, 8); // vacuum line to the pump on the head
    // Tandem master cylinder.
    cyl(g, M.alu(), V(0.855, y, z), V(1.0, y, z), 0.024);
    ebox(g, M.alu(), [0.86, 0.875], [y - 0.045, y + 0.045], [z - 0.05, z + 0.05], 0.005);   // mounting flange
    cyl(g, M.aluDark(), V(1.0, y, z), V(1.012, y, z), 0.017);
    // Fluid reservoir with the yellow cap.
    ebox(g, M.fluid(0xc9b25a), [0.888, 0.992], [y + 0.027, y + 0.065], [z - 0.045, z + 0.045], 0.008);
    ebox(g, M.tank(), [0.882, 0.998], [y + 0.022, y + 0.10], [z - 0.052, z + 0.052], 0.014);
    cyl(g, M.yellow(), V(0.94, y + 0.098, z), V(0.94, y + 0.118, z), 0.03);
    ebox(g, M.plastic(), [0.93, 0.95], [y + 0.117, y + 0.123], [z - 0.008, z + 0.008], 0.002);   // level sensor plug
    ctx.part('brake_hydraulics', g);
  }

  // ---------------------------------------------------------------- ABS unit
  {
    const g = group('abs_unit');
    const s = LAYOUT.absUnitSide;
    const x = [1.05, 1.15], y = [0.50, 0.59], z = [s * 0.36, s * 0.45];
    ebox(g, M.alu(), x, y, z, 0.005);                                                    // valve block
    cyl(g, M.plastic(), V(1.10, 0.545, z[1]), V(1.10, 0.545, z[1] + s * 0.065), 0.036);  // pump motor
    ebox(g, M.plastic(), [x[0] + 0.004, x[1] - 0.004], [y[0] + 0.004, y[1] + 0.012], [z[0] - s * 0.045, z[0]], 0.006);   // control unit
    ebox(g, M.plasticGrey(), [x[0] + 0.02, x[1] - 0.02], [y[1] + 0.008, y[1] + 0.03], [z[0] - s * 0.04, z[0] - s * 0.008], 0.004); // plug
    // Brake pipes: two in from the master cylinder, four out to the wheels (short stubs shown for those).
    for (let i = 0; i < 6; i++) {
      const px = x[0] + 0.016 + (i % 3) * 0.034, pz = z[0] + s * (i < 3 ? 0.028 : 0.064);
      cyl(g, M.steelBright(), V(px, y[1], pz), V(px, y[1] + 0.012, pz), 0.007, 0.007, 6);          // union nut
      if (i < 2) {
        // From the master cylinder: across the bulkhead behind the engine, then into the block from above.
        const b = LAYOUT.brakeBoosterSide, ly = 0.64 + i * 0.012, mx = 0.905 + i * 0.05;
        tube(g, M.steelBright(), [V(mx, MASTER.y, MASTER.z - b * 0.022), V(mx, MASTER.y - 0.008, MASTER.z - b * 0.05), V(0.86, ly, b * 0.24), V(0.79 + i * 0.006, ly, b * 0.12),
          V(0.775 + i * 0.012, ly, 0), V(0.79 + i * 0.006, ly, s * 0.18), V(0.86, ly, s * 0.30), V(px - 0.05, ly, pz - s * 0.02), V(px, y[1] + 0.035, pz), V(px, y[1] + 0.008, pz)], 0.003, 6, 0.3);
      } else {
        tube(g, M.steelBright(), [V(px, y[1] + 0.01, pz), V(px, y[1] + 0.04, pz), V(px + (i % 3 - 1) * 0.02, y[1] + 0.06, pz + s * 0.03)], 0.003, 6);
      }
    }
    // Rubber-mounted bracket down to the inner guard.
    ebox(g, M.steelDark(), [x[0] + 0.01, x[1] - 0.01], [y[0] - 0.02, y[0] + 0.002], [z[0], s * 0.512], 0.004);
    ctx.part('abs_unit', g);
  }
  // ------------------------------------------------------------ transmission
  // Bolted to the back of the engine, sloping gently down to the output flange.
  const GB = { a: V(ENG.x0, ENG.crankY, 0), b: V(0.20, 0.318, 0) };
  GB.len = GB.a.distanceTo(GB.b);
  GB.tilt = Math.atan2(GB.a.y - GB.b.y, GB.a.x - GB.b.x);
  const DIFF = { x: DIM.rearAxleX, y: 0.31, inX: DIM.rearAxleX + 0.14 };
  {
    const g = group('transmission');
    const L = GB.len;
    // Bell housing (torque converter inside), main case, tail housing — one turned profile.
    revolve(g, M.alu(), GB.a, GB.b, [[0, 0.06], [0, 0.19], [0.018, 0.192], [0.03, 0.184], [0.14, 0.136], [0.17, 0.13],
      [0.19, 0.127], [0.45, 0.108], [0.50, 0.094], [0.60, 0.078], [L - 0.03, 0.07], [L - 0.03, 0.03]], 36);
    for (const t of [0.012, 0.19, 0.47]) {                                             // flanges where the housings bolt together
      const c = GB.a.clone().lerp(GB.b, t / L), r = t < 0.1 ? 0.193 : t < 0.3 ? 0.129 : 0.102;
      torus(g, M.aluDark(), c, GB.b.clone().sub(GB.a), r, 0.006);
    }
    // Everything else is built in a frame that follows the gearbox axis (local -X = rearward).
    const f = new THREE.Group();
    f.position.copy(GB.a); f.rotation.z = GB.tilt;
    g.add(f);
    for (let i = 0; i < 5; i++) {                                                      // ribs over the top of the case
      const a = (-0.5 + i * 0.25) * 1.6;
      const rib = add(f, new THREE.BoxGeometry(0.27, 0.014, 0.008), M.alu());
      rib.position.set(-0.325, Math.cos(a) * 0.118, Math.sin(a) * 0.118);
      rib.rotation.x = a; rib.rotation.z = 0.075 * Math.cos(a);
    }
    ebox(f, M.alu(), [-0.49, -0.18], [-0.118, -0.03], [-0.10, 0.10], 0.02);          // valve-body housing under the case
    ebox(f, M.aluDark(), [-0.495, -0.175], [-0.124, -0.112], [-0.112, 0.112], 0.004);  // pan flange
    ebox(f, M.plastic(), [-0.49, -0.18], [-0.158, -0.118], [-0.106, 0.106], 0.018);    // plastic oil pan with built-in filter
    cyl(f, M.steelDark(), V(-0.30, -0.162, 0.05), V(-0.30, -0.15, 0.05), 0.012, 0.012, 6);       // drain plug
    cyl(f, M.plastic(), V(-0.36, -0.06, I * 0.10), V(-0.36, -0.045, I * 0.142), 0.022);          // mechatronic connector sleeve
    // Fluid cooler lines running forward along the case.
    for (const dy of [0, 0.022]) tube(f, M.steelBright(), [V(-0.20, -0.07 + dy, I * 0.118), V(-0.08, -0.10 + dy, I * 0.165), V(0.0, -0.10 + dy, I * 0.20), V(0.10, -0.10 + dy, I * 0.185)], 0.005, 6);
    // Output flange, and the rubber mount under the tail housing.
    disc(f, M.steelDark(), V(-L + 0.012, 0, 0), V(1, 0, 0), 0.052, 0.024);
    ebox(f, M.rubber(), [-0.66, -0.58], [-0.105, -0.07], [-0.045, 0.045], 0.008);
    ebox(f, M.steelDark(), [-0.665, -0.575], [-0.118, -0.103], [-0.06, 0.06], 0.004);
    ctx.part('transmission', g);
  }

  // --------------------------------------------------------------- propshaft
  {
    const g = group('propshaft');
    const ax = V(1, 0, 0);
    const p0 = V(GB.b.x, GB.b.y, 0), pm = V(-0.45, 0.306, 0), p1 = V(DIFF.inX, DIFF.y, 0);
    const at = (x) => (x > pm.x ? p0.clone().lerp(pm, (p0.x - x) / (p0.x - pm.x)) : pm.clone().lerp(p1, (pm.x - x) / (pm.x - p1.x)));
    // Rubber flex disc (guibo) bolted between the gearbox flange and the shaft.
    disc(g, M.rubber(), at(0.178), ax, 0.068, 0.034, 6);
    disc(g, M.rubber(), at(0.178), ax, 0.05, 0.036);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6, c = at(0.178).add(V(0, Math.cos(a) * 0.05, Math.sin(a) * 0.05));
      cyl(g, M.steelBright(), c.clone().add(V(-0.021, 0, 0)), c.clone().add(V(0.021, 0, 0)), 0.008, 0.008, 6);
    }
    // Front tube.
    revolve(g, M.steelDark(), at(0.16), at(-0.48), [[0, 0.05], [0.012, 0.05], [0.03, 0.032], [0.535, 0.032], [0.56, 0.022], [0.64, 0.022]]);
    // Centre support bearing in its rubber carrier, bolted across the tunnel.
    torus(g, M.rubber(), pm, ax, 0.04, 0.017);
    disc(g, M.steelBright(), pm, ax, 0.03, 0.026);
    torus(g, M.steelDark(), pm, ax, 0.058, 0.005);
    ebox(g, M.steelDark(), [pm.x - 0.018, pm.x + 0.018], [0.344, 0.356], [-0.105, 0.105], 0.004);
    for (const s of [-1, 1]) cyl(g, M.steelBright(), V(pm.x, 0.336, s * 0.092), V(pm.x, 0.362, s * 0.092), 0.007, 0.007, 6);
    // Sliding joint behind the bearing, rear tube, rear constant-velocity joint.
    revolve(g, M.steelDark(), at(-0.47), at(-1.19), [[0, 0.022], [0.012, 0.04], [0.05, 0.04], [0.065, 0.03], [0.70, 0.03], [0.72, 0.022]]);
    cyl(g, M.rubber(), at(-0.515), at(-0.545), 0.041, 0.032);
    cyl(g, M.rubber(), at(-1.165), at(-1.205), 0.026, 0.044);                              // boot
    cyl(g, M.steelDark(), at(-1.205), at(-1.243), 0.047);
    // Balance weights welded on the tubes.
    ebox(g, M.steelBright(), [-0.20, -0.16], [at(-0.18).y + 0.030, at(-0.18).y + 0.035], [-0.012, 0.012], 0.001);
    ebox(g, M.steelBright(), [-0.90, -0.86], [at(-0.88).y + 0.028, at(-0.88).y + 0.033], [-0.012, 0.012], 0.001);
    ctx.part('propshaft', g);
  }

  // ------------------------------------------------------------ differential
  {
    const g = group('differential');
    const c = V(DIFF.x, DIFF.y, 0), ax = V(1, 0, 0);
    sphere(g, M.alu(), c, 0.1, 1.05, 1.0, 0.98);                                           // main housing
    // Pinion nose and input flange.
    revolve(g, M.alu(), V(DIFF.x + 0.05, DIFF.y, 0), V(DIFF.inX, DIFF.y, 0), [[0, 0.085], [0.04, 0.066], [0.075, 0.056], [0.078, 0.03]]);
    disc(g, M.steelDark(), V(DIFF.inX - 0.007, DIFF.y, 0), ax, 0.05, 0.016);
    for (const a of [0.6, 2.0, 4.3, 5.7]) {                                                // nose ribs
      const rib = add(g, new THREE.BoxGeometry(0.075, 0.03, 0.008), M.alu());
      rib.position.set(DIFF.x + 0.085, DIFF.y + Math.cos(a) * 0.066, Math.sin(a) * 0.066);
      rib.rotation.x = a;
    }
    // Finned rear cover.
    disc(g, M.aluDark(), V(DIFF.x - 0.088, DIFF.y, 0), ax, 0.094, 0.022, 32);
    for (let i = -3; i <= 3; i++) {
      const z = i * 0.024, h = Math.sqrt(0.088 * 0.088 - z * z);
      ebox(g, M.aluDark(), [DIFF.x - 0.122, DIFF.x - 0.097], [DIFF.y - h, DIFF.y + h], [z - 0.004, z + 0.004], 0.003);
    }
    cyl(g, M.steelBright(), V(DIFF.x - 0.101, DIFF.y + 0.045, 0.06), V(DIFF.x - 0.108, DIFF.y + 0.045, 0.06), 0.011, 0.011, 6);  // fill plug
    // Output flanges for the axle shafts.
    for (const s of [-1, 1]) {
      cyl(g, M.alu(), V(DIFF.x, DIFF.y, s * 0.07), V(DIFF.x, DIFF.y, s * 0.108), 0.06, 0.052);
      disc(g, M.steelDark(), V(DIFF.x, DIFF.y, s * 0.116), V(0, 0, 1), 0.05, 0.016);
    }
    // Mounting ears with rubber bushes (front pair, rear single).
    for (const s of [-1, 1]) {
      ebox(g, M.alu(), [DIFF.x + 0.04, DIFF.x + 0.09], [DIFF.y + 0.045, DIFF.y + 0.085], [s * 0.05, s * 0.125], 0.008);
      cyl(g, M.rubber(), V(DIFF.x + 0.04, DIFF.y + 0.07, s * 0.115), V(DIFF.x + 0.09, DIFF.y + 0.07, s * 0.115), 0.024);
    }
    cyl(g, M.rubber(), V(DIFF.x - 0.105, DIFF.y + 0.085, -0.03), V(DIFF.x - 0.105, DIFF.y + 0.085, 0.03), 0.024);
    cyl(g, M.plastic(), V(DIFF.x, DIFF.y + 0.095, 0), V(DIFF.x, DIFF.y + 0.115, 0), 0.008, 0.008, 8);     // breather
    ctx.part('differential', g);
  }

  // --------------------------------------------------------------- halfshafts
  function halfshaft(id, s) {
    const g = group(id);
    const a = V(DIFF.x, DIFF.y, s * 0.124), b = V(DIM.rear.x, DIM.rear.tyreRadius, s * (DIM.rear.z - 0.10));
    const L = a.distanceTo(b);
    const boot = (t0, t1, r0, r1) => {             // ribbed rubber boot from t0 (radius r0) to t1 (radius r1)
      const n = 5, prof = [];
      for (let i = 0; i <= n * 2; i++) {
        const k = i / (n * 2), r = r0 + (r1 - r0) * k;
        prof.push([t0 + (t1 - t0) * k, i % 2 ? r * 1.0 : r * 0.84]);
      }
      prof[0][1] = r0; prof[prof.length - 1][1] = r1;
      revolve(g, M.rubber(), a, b, prof, 24);
    };
    revolve(g, M.steelDark(), a, b, [[0, 0.03], [0.004, 0.046], [0.062, 0.046], [0.066, 0.04]]);          // inner joint
    boot(0.064, 0.15, 0.047, 0.019);
    revolve(g, M.steel(), a, b, [[0.14, 0.014], [L - 0.15, 0.014]], 16);                                    // shaft
    boot(L - 0.07, L - 0.155, 0.047, 0.019);
    revolve(g, M.steelDark(), a, b, [[L - 0.072, 0.04], [L - 0.068, 0.047], [L - 0.03, 0.047], [L - 0.012, 0.03], [L - 0.012, 0.02], [L, 0.02]]); // outer joint + stub
    for (const t of [0.07, 0.146, L - 0.076, L - 0.151]) {                                                  // boot clamps
      const c = a.clone().lerp(b, t / L), big = t < 0.1 || t > L - 0.1;
      torus(g, M.steelBright(), c, b.clone().sub(a), big ? 0.047 : 0.0195, 0.0025);
    }
    ctx.part(id, g);
  }
  halfshaft('halfshaft_l', -1);
  halfshaft('halfshaft_r', 1);
  // ---------------------------------------------------------------- fuel tank
  // Saddle tank under the rear seat cushion, between the rear footwell and the rear subframe:
  // two lobes joined by a thin bridge over the propshaft and exhaust.
  const F = LAYOUT.fuelFillerSide;
  const TANK = { x0: -1.045, x1: -0.70, y0: 0.20, y1: 0.36, halfW: 0.55, notch: [-0.14, 0.14], notchY: 0.343 };
  const FUEL_LINE_Z = -T * 0.21;          // feed line runs under the floor on the side away from the exhaust
  // Closed 2D outline with rounded corners.
  function roundedShape(pts, r) {
    const s = new THREE.Shape(), n = pts.length;
    for (let i = 0; i < n; i++) {
      const p = pts[i], a = pts[(i + n - 1) % n], b = pts[(i + 1) % n];
      const da = Math.hypot(a[0] - p[0], a[1] - p[1]), db = Math.hypot(b[0] - p[0], b[1] - p[1]);
      const ra = Math.min(r, da / 2), rb = Math.min(r, db / 2);
      const p0 = [p[0] + ((a[0] - p[0]) / da) * ra, p[1] + ((a[1] - p[1]) / da) * ra];
      const p1 = [p[0] + ((b[0] - p[0]) / db) * rb, p[1] + ((b[1] - p[1]) / db) * rb];
      if (i === 0) s.moveTo(p0[0], p0[1]); else s.lineTo(p0[0], p0[1]);
      s.quadraticCurveTo(p[0], p[1], p1[0], p1[1]);
    }
    s.closePath();
    return s;
  }
  {
    const g = group('fuel_tank');
    const t = TANK, bv = 0.004;
    // Cross-section in (z, y), drawn inset by the bevel; plateYZ-style extrusion wants (-z, y).
    const zy = [[-t.halfW + bv, t.y0 + bv], [t.notch[0] - bv, t.y0 + bv], [t.notch[0] - bv, t.notchY + bv], [t.notch[1] + bv, t.notchY + bv],
      [t.notch[1] + bv, t.y0 + bv], [t.halfW - bv, t.y0 + bv], [t.halfW - bv, t.y1 - bv - 0.03], [t.halfW - 0.10, t.y1 - bv],
      [-t.halfW + 0.10, t.y1 - bv], [-t.halfW + bv, t.y1 - bv - 0.03]];
    const shape = roundedShape(zy.map((p) => [-p[0], p[1]]), 0.02);
    const body = add(g, new THREE.ExtrudeGeometry(shape, { depth: t.x1 - t.x0 - 2 * bv, bevelEnabled: true, bevelSize: bv, bevelThickness: bv, bevelSegments: 2, curveSegments: 6 }), M.plasticGrey());
    body.rotation.y = Math.PI / 2; body.position.x = t.x0 + bv;
    // Retaining straps under each lobe.
    for (const s of [-1, 1]) {
      const z0 = s > 0 ? t.notch[1] + 0.03 : -t.halfW + 0.03, z1 = s > 0 ? t.halfW - 0.03 : t.notch[0] - 0.03;
      ebox(g, M.steelBright(), [-0.89, -0.855], [t.y0 - 0.006, t.y0 - 0.001], [z0, z1], 0.002);
      ebox(g, M.steelBright(), [-0.89, -0.855], [t.y0 - 0.006, t.y0 + 0.09], [s * (t.halfW + 0.001), s * (t.halfW + 0.005)], 0.002);
    }
    // In-tank pump module under a locking ring on the filler-side lobe; level sender on the other lobe.
    const pump = V(-0.87, t.y1, F * 0.34);
    cyl(g, M.plastic(), pump.clone().add(V(0, -0.004, 0)), pump.clone().add(V(0, 0.008, 0)), 0.062);
    torus(g, M.steelBright(), pump.clone().add(V(0, 0.005, 0)), V(0, 1, 0), 0.064, 0.004);
    ebox(g, M.plasticGrey(), [pump.x - 0.02, pump.x + 0.02], [t.y1 + 0.006, t.y1 + 0.018], [pump.z - 0.03, pump.z - 0.005], 0.003);   // electrical plug
    const send = V(-0.87, t.y1, -F * 0.34);
    cyl(g, M.plastic(), send.clone().add(V(0, -0.004, 0)), send.clone().add(V(0, 0.007, 0)), 0.046);
    torus(g, M.steelBright(), send.clone().add(V(0, 0.004, 0)), V(0, 1, 0), 0.048, 0.0035);
    // Filler pipe stub at the back of the filler-side lobe (the neck carries on up behind the wheel-arch liner).
    tube(g, M.plastic(), [V(t.x0 + 0.015, 0.27, F * 0.49), V(t.x0 - 0.025, 0.272, F * 0.492), V(t.x0 - 0.05, 0.288, F * 0.495)], 0.018, 10);
    // Feed line: pump -> across the top of the tank -> forward under the floor -> up to the engine bay.
    const ly = t.y1 + 0.012;
    tube(g, M.steelBright(), [pump.clone().add(V(0.03, 0.012, 0)), V(-0.80, ly, F * 0.26), V(-0.77, ly, F * 0.05), V(-0.75, ly, FUEL_LINE_Z * 0.6), V(-0.715, ly - 0.002, FUEL_LINE_Z),
      V(-0.692, t.y1 - 0.03, FUEL_LINE_Z), V(-0.688, 0.24, FUEL_LINE_Z), V(-0.672, 0.185, FUEL_LINE_Z), V(-0.62, 0.172, FUEL_LINE_Z), V(0.0, 0.172, FUEL_LINE_Z), V(0.60, 0.172, FUEL_LINE_Z),
      V(0.70, 0.183, FUEL_LINE_Z), V(0.745, 0.30, FUEL_LINE_Z + T * 0.01), V(0.765, 0.42, FUEL_LINE_Z + T * 0.02)], 0.005, 6, 0.3);
    ctx.part('fuel_tank', g);
  }

  // -------------------------------------------------------------------- evap
  {
    const g = group('evap');
    // Charcoal canister beside the tank on the filler side, ahead of the rear wheel.
    const x = [-1.0, -0.84], y = [0.215, 0.355], z = [F * 0.575, F * 0.70];
    ebox(g, M.plastic(), x, y, z, 0.018);
    for (let i = 0; i < 3; i++) ebox(g, M.plasticGrey(), [x[0] + 0.03 + i * 0.04, x[0] + 0.04 + i * 0.04], [y[1] - 0.002, y[1] + 0.006], [z[0] + F * 0.02, z[1] - F * 0.02], 0.002);
    // Vapour hose from the tank's vent valve, purge line heading forward to the engine, and the vent with its dust filter.
    cyl(g, M.plasticGrey(), V(-0.93, TANK.y1 - 0.004, F * 0.47), V(-0.93, TANK.y1 + 0.01, F * 0.47), 0.014);
    tube(g, M.rubber(), [V(-0.93, TANK.y1 + 0.006, F * 0.47), V(-0.925, TANK.y1 + 0.008, F * 0.53), V(-0.92, TANK.y1 + 0.004, F * 0.59), V(-0.915, y[1] - 0.004, F * 0.625)], 0.007, 8);
    tube(g, M.plastic(), [V(x[1] - 0.004, 0.30, F * 0.62), V(-0.80, 0.30, F * 0.60), V(-0.74, 0.28, F * 0.575), V(-0.705, 0.245, F * 0.562), V(-0.69, 0.205, F * 0.56)], 0.005, 6);
    cyl(g, M.plasticGrey(), V(x[1] - 0.002, 0.245, F * 0.66), V(x[1] + 0.024, 0.245, F * 0.66), 0.018);
    ctx.part('evap', g);
  }

  // ------------------------------------------------------- exhaust centre pipe
  {
    const g = group('exhaust_mid');
    const a = EX.joinA, b = EX.joinB;
    cyl(g, M.steel(), a, b, EX.r);
    // Centre resonator: a slim upright-oval can (the tunnel is narrow), between the gearbox and the centre bearing.
    const ra = V(0.0, a.y, a.z), rb = V(-0.38, a.y, a.z);
    const res = revolve(g, M.steel(), ra, rb, [[0, EX.r], [0.035, 0.052], [0.345, 0.052], [0.38, EX.r]], 28);
    res.scale.set(1, 1, 0.73);                                            // local z = sideways for an X-axis part
    for (const dx of [-0.04, -0.34]) {
      const seam = torus(g, M.steelDark(), V(ra.x + dx, a.y, a.z), V(1, 0, 0), 0.052, 0.003);
      seam.scale.set(0.73, 1, 1);
    }
    // Flange at the front; slip joint with a clamp where the rear section plugs in.
    disc(g, M.steelDark(), a.clone().add(V(-0.006, 0, 0)), V(1, 0, 0), 0.04, 0.01);
    cyl(g, M.steelDark(), b.clone().add(V(0.05, 0, 0)), b.clone(), 0.032);
    torus(g, M.steelBright(), b.clone().add(V(0.025, 0, 0)), V(1, 0, 0), 0.034, 0.004);
    // Rubber hangers to the tunnel wall.
    for (const x of [0.12, -0.56]) {
      cyl(g, M.steelBright(), V(x, a.y, a.z), V(x, a.y + 0.05, a.z + T * 0.02), 0.005, 0.005, 6);
      ebox(g, M.rubber(), [x - 0.012, x + 0.012], [a.y + 0.04, a.y + 0.085], [a.z + T * 0.006, a.z + T * 0.036], 0.006);
    }
    ctx.part('exhaust_mid', g);
  }

  // ---------------------------------------------------- exhaust rear section
  {
    const g = group('exhaust_rear');
    const tp = LAYOUT.tailpipeSide;
    const sx = -2.05, sy = 0.34, zc = tp * 0.10, halfL = 0.36, rx = 0.10, ry = 0.085;
    const inlet = V(sx + rx - 0.004, sy - 0.005, T * 0.18);
    // Pipe: under the subframe's front crossmember, out beside the differential, under the axle
    // shaft and anti-roll bar, then up into the silencer.
    const zr = T * 0.205;
    tube(g, M.steel(), [EX.joinB.clone().add(V(0.045, 0, 0)), EX.joinB.clone(), V(-1.15, 0.225, T * 0.102), V(-1.24, 0.224, T * 0.142), V(-1.32, 0.222, T * 0.192),
      V(-1.405, 0.221, zr), V(-1.52, 0.223, zr), V(-1.66, 0.232, T * 0.20), V(-1.78, 0.258, T * 0.19), V(-1.87, 0.305, T * 0.183), V(-1.92, sy - 0.008, T * 0.18), inlet], EX.r, 12);
    // Transverse oval rear silencer behind the axle.
    const za = V(sx, sy, zc - halfL), zb = V(sx, sy, zc + halfL), L = halfL * 2;
    const can = revolve(g, M.steel(), za, zb, [[0, 0.0001], [0, 0.07], [0.012, 0.092], [0.028, rx], [L - 0.028, rx], [L - 0.012, 0.092], [L, 0.07], [L, 0.0001]], 36);
    can.scale.set(1, 1, ry / rx);                                         // local z = vertical for a Z-axis part
    for (const k of [0.03, L - 0.03]) {
      const seam = revolve(g, M.steelDark(), V(sx, sy, zc - halfL + k - 0.004), V(sx, sy, zc - halfL + k + 0.004), [[0, rx + 0.003], [0.008, rx + 0.003]], 36);
      seam.scale.set(1, 1, ry / rx);
    }
    // Hangers on top of the silencer.
    for (const s of [-1, 1]) {
      const hz = zc + s * 0.25;
      cyl(g, M.steelBright(), V(sx + 0.02, sy + ry - 0.01, hz), V(sx + 0.02, sy + ry + 0.012, hz), 0.005, 0.005, 6);
      ebox(g, M.rubber(), [sx + 0.006, sx + 0.034], [sy + ry + 0.002, sy + ry + 0.016], [hz - 0.025, hz + 0.025], 0.005);
    }
    // Single tailpipe on the tailpipe side, stopping just inside the bumper (lined up with the chrome trim tip).
    const tz = tp * 0.43, ty = 0.345, tipA = V(-2.295, ty, tz), tipB = V(-2.40, ty, tz);
    tube(g, M.steel(), [V(sx - rx + 0.012, sy, tp * 0.415), V(-2.19, sy + 0.002, tp * 0.42), V(-2.25, ty, tz), V(-2.31, ty, tz)], EX.r, 12);
    const tip = revolve(g, M.steelBright(), tipA, tipB, [[0, 0.03], [0.006, 0.037], [0.105, 0.037], [0.105, 0.033], [0.012, 0.032], [0.012, 0.03]], 28);
    tip.material.side = THREE.DoubleSide;
    disc(g, std(0x0a0a0a, 0.2, 0.9), V(-2.31, ty, tz), V(1, 0, 0), 0.0315, 0.004);    // sooty inside of the tip
    ctx.part('exhaust_rear', g);
  }
}
