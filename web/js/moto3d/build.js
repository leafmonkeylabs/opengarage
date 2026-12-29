// Builds a motorcycle or scooter. Coordinates in metres: +X forward, +Y up, +Z = the rider's right,
// ground at Y = 0, origin midway between the wheels. Everything hangs off a few hard points worked out
// from the pack's numbers, so a longer wheelbase or a lower seat moves the parts with it.
import { kit } from '../car3d/shapes.js';

const T = (system, ids, internal = false) => Object.fromEntries(ids.map((id) => [id, { system, internal }]));
export const PARTS = {
  ...T('engine', ['engine', 'oil_system', 'radiator', 'exhaust', 'clutch', 'gearbox', 'cvt', 'final_gear', 'final_drive', 'drive_unit', 'hub_motor', 'traction_battery']),
  ...T('engine', ['air_filter', 'ignition', 'coolant_tank', 'ecu', 'fuel_system', 'charging', 'controller', 'charger', 'battery', 'storage'], true),
  ...T('body', ['fuel_tank', 'frame', 'steering_head', 'fork', 'swingarm', 'shock', 'stand', 'wheel_front', 'wheel_rear', 'brake_front', 'brake_rear',
    'brake_hydraulics', 'headlight', 'taillight', 'indicators', 'seat', 'fender_front', 'fender_rear', 'bodywork', 'handlebar', 'instruments', 'footpegs', 'mirrors', 'charge_port']),
};

export function build(ctx) {
  const { THREE, materials, has, spec, anchors } = ctx;
  const { V, M, std, ebox, cyl, disc, revolve, tube, sphere, torus, group, hull2, add } = kit(THREE);
  const { style, scooter, base, seat, clearance: gc, electric } = spec;
  const Z = V(0, 0, 1), F = V(base / 2, spec.front.tyreRadius, 0), R = V(-base / 2, spec.rear.tyreRadius, 0);
  const mk = (id, fill, opts) => { if (!has(id)) return; const g = group(id); fill(g); if (g.children.length) ctx.part(id, g, opts); };
  const shell = { shell: true };
  const black = () => std(0x0f1012, 0.2, 0.45), seatMat = () => std(0x17181b, 0.05, 0.85), orange = () => std(0xf07a13, 0.05, 0.55);
  const glow = (c, i) => std(c, 0.1, 0.3, { emissive: c, emissiveIntensity: i });

  // A smooth body lofted through oval sections. Each is [x, y, half-width, half-height, tilt]; tilt turns
  // the section in the side view (0 = upright, for a body that runs fore and aft).
  function loft(g, mat, rows, power = 2.4, seg = 28) {
    const curve = new THREE.CatmullRomCurve3(rows.map((r) => V(r[0], r[1], 0)), false, 'centripetal');
    const n = (rows.length - 1) * 7, pos = [], idx = [];
    for (let i = 0; i <= n; i++) {
      const u = i / n, f = u * (rows.length - 1), k = Math.min(rows.length - 2, Math.floor(f)), t = f - k, s = t * t * (3 - 2 * t);
      const c = curve.getPoint(u), mix = (j) => (rows[k][j] || 0) + ((rows[k + 1][j] || 0) - (rows[k][j] || 0)) * s;
      const w = mix(2), h = mix(3), a = mix(4);
      for (let j = 0; j < seg; j++) {
        const q = (j / seg) * Math.PI * 2, co = Math.cos(q), si = Math.sin(q);
        const z = w * Math.sign(co) * Math.abs(co) ** (2 / power), e = h * Math.sign(si) * Math.abs(si) ** (2 / power);
        pos.push(c.x - Math.sin(a) * e, c.y + Math.cos(a) * e, z);
      }
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < seg; j++) { const a = i * seg + j, b = i * seg + ((j + 1) % seg); idx.push(a, a + seg, b, b, a + seg, b + seg); }
    for (const i of [0, n]) {
      const c = pos.length / 3, q = curve.getPoint(i / n); pos.push(q.x, q.y, 0);
      for (let j = 0; j < seg; j++) { const a = i * seg + j, b = i * seg + ((j + 1) % seg); if (i) idx.push(c, b, a); else idx.push(c, a, b); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    mat.side = THREE.DoubleSide;
    return add(g, geo, mat);
  }
  // A curved guard over a wheel, from angle a0 to a1 (0 = forward, 90 = straight up).
  function guard(g, mat, c, r, half, a0, a1) {
    const pos = [], idx = [], n = 30, m = 8;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
      const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180, k = (j / m) * 2 - 1, rr = r - 0.028 * k ** 4;
      pos.push(c.x + rr * Math.cos(a), c.y + rr * Math.sin(a), k * half);
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = i * (m + 1) + j; idx.push(a, a + 1, a + m + 1, a + 1, a + m + 2, a + m + 1); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    mat.side = THREE.DoubleSide;
    return add(g, geo, mat);
  }

  // ---------------------------------------------------------------- hard points
  const rake = { cruiser: 0.56, adventure: 0.47, 'off-road': 0.46, sport: 0.41, scooter: 0.46 }[style] ?? 0.44;
  const u = V(-Math.sin(rake), Math.cos(rake), 0);                                    // up along the fork
  const forkTopY = seat + ({ cruiser: 0.24, sport: 0.06, 'off-road': 0.10, adventure: 0.14, scooter: 0.06 }[style] ?? 0.13);
  const onFork = (t) => F.clone().addScaledVector(u, t), forkLen = (forkTopY - F.y) / u.y;
  const back = V(-Math.cos(rake), -Math.sin(rake), 0);                                // square to the fork, rearwards
  const headTop = onFork(forkLen - 0.02).addScaledVector(back, 0.035), headLow = onFork(forkLen - 0.21).addScaledVector(back, 0.035);
  const pivot = V(-base / 2 + 0.385 * base, R.y + 0.085, 0);
  const barY = seat + ({ cruiser: 0.30, sport: 0.05, adventure: 0.33, 'off-road': 0.27, touring: 0.24, scooter: 0.27 }[style] ?? 0.23);
  const bar = V(headTop.x - (style === 'cruiser' ? 0.16 : style === 'sport' ? -0.02 : 0.05), barY, 0), halfBar = Math.min(0.46, Math.max(0.30, spec.width / 2 - 0.03));
  const tailX = Math.max(-base / 2 - rearOver(), F.x + F.y - spec.length + 0.12);
  function rearOver() { return style === 'cruiser' ? 0.12 : 0.24; }
  const forkZ = spec.front.tyreWidth / 2 + 0.045, armZ = spec.rear.tyreWidth / 2 + 0.035;

  // For mods3d.js: where a windscreen, crash guards and luggage go. The exhaust adds where its silencer starts and ends.
  const muffler = (g, a, b, profile, seg) => { revolve(g, M.steelDark(), a, b, profile, seg).material.name = 'silencer'; };

  // ---------------------------------------------------------------- wheels and brakes
  const wire = style === 'off-road' || style === 'adventure';
  function wheel(c, t) {
    return (g) => {
      const { tyreRadius: r, tyreWidth: w, rimRadius: q } = t, hw = w / 2;
      const prof = [[-hw * 0.72, q], [-hw * 0.95, q + (r - q) * 0.35], [-hw, q + (r - q) * 0.62], [-hw * 0.8, r - w * 0.13], [-hw * 0.42, r - w * 0.03], [0, r],
        [hw * 0.42, r - w * 0.03], [hw * 0.8, r - w * 0.13], [hw, q + (r - q) * 0.62], [hw * 0.95, q + (r - q) * 0.35], [hw * 0.72, q]];
      revolve(g, M.rubber(), c, c.clone().add(Z), prof, 64).material.side = THREE.DoubleSide;
      revolve(g, M.aluDark(), c, c.clone().add(Z), [[-hw * 0.74, q + 0.006], [-hw * 0.7, q - 0.012], [-hw * 0.3, q - 0.026], [hw * 0.3, q - 0.026], [hw * 0.7, q - 0.012], [hw * 0.74, q + 0.006]], 64).material.side = THREE.DoubleSide;
      cyl(g, M.aluDark(), V(c.x, c.y, -hw * 0.9), V(c.x, c.y, hw * 0.9), 0.034);
      cyl(g, M.steelBright(), V(c.x, c.y, -hw - 0.05), V(c.x, c.y, hw + 0.05), 0.009, 0.009, 10);
      const n = wire ? 18 : 5;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + 0.3;
        for (const s of [-1, 1]) {
          const b = a + (wire ? s * 0.22 : s * 0.13);
          const spoke = cyl(g, wire ? M.steelBright() : M.aluDark(), V(c.x + Math.cos(a) * 0.03, c.y + Math.sin(a) * 0.03, wire ? s * hw * 0.7 : 0), V(c.x + Math.cos(b) * (q - 0.018), c.y + Math.sin(b) * (q - 0.018), 0), wire ? 0.002 : 0.012, wire ? 0.002 : 0.009, wire ? 5 : 12);
          if (wire) spoke.material.name = 'spoke';
        }
      }
    };
  }
  mk('wheel_front', wheel(F, spec.front)); mk('wheel_rear', wheel(R, spec.rear));
  function brake(c, r, zs, angle) {
    return (g) => {
      for (const z of zs) {
        const s = Math.sign(z);
        disc(g, std(0x8b8f94, 0.85, 0.35), V(c.x, c.y, z), Z, r, 0.005, 48); disc(g, M.steelDark(), V(c.x, c.y, z), Z, r * 0.68, 0.006, 36);
        const p = V(c.x + Math.cos(angle) * r * 0.86, c.y + Math.sin(angle) * r * 0.86, z), cal = new THREE.Group();
        cal.position.copy(p); cal.rotation.z = angle; g.add(cal);
        ebox(cal, M.steelDark(), [-0.028, 0.034], [-0.052, 0.052], [-0.026, 0.026], 0.01);
        for (const y of [-0.022, 0.022]) cyl(cal, M.steelBright(), V(0.008, y, s * 0.024), V(0.008, y, s * 0.032), 0.013);
      }
    };
  }
  const twinDisc = !scooter && ['sport', 'touring', 'adventure'].includes(style);
  const zf = spec.front.tyreWidth / 2 + 0.014, zr = spec.rear.tyreWidth / 2 + 0.012;
  mk('brake_front', brake(F, spec.front.disc, twinDisc ? [-zf, zf] : [-zf], Math.PI * 0.78));
  mk('brake_rear', brake(R, spec.rear.disc, [zr], scooter ? 2.4 : 0.75));

  // ---------------------------------------------------------------- front end
  mk('fork', (g) => {
    const short = scooter ? forkLen - 0.28 : forkLen;
    for (const s of [-1, 1]) {
      const at = (t) => onFork(t).add(V(0, 0, s * forkZ));
      cyl(g, M.aluDark(), at(-0.03), at(short * 0.45), 0.027, 0.027);
      cyl(g, M.steelBright(), at(short * 0.44), at(short), 0.0205);
      disc(g, M.rubber(), at(short * 0.455), u, 0.029, 0.02);
      if (style === 'off-road') cyl(g, M.rubber(), at(short * 0.46), at(short * 0.72), 0.032, 0.029, 12);
    }
    const yoke = (t) => { const a = onFork(t).add(V(0, 0, -forkZ - 0.02)), b = onFork(t).add(V(0, 0, forkZ + 0.02)); const m = cyl(g, M.alu(), a, b, 0.03); m.scale.z = 1; };
    yoke(short - 0.015); if (!scooter) yoke(short - 0.20);
  });
  mk('steering_head', (g) => {
    cyl(g, M.steelDark(), headLow, headTop, 0.032); for (const p of [headLow, headTop]) disc(g, M.steelBright(), p, u, 0.036, 0.014);
    if (scooter) cyl(g, M.steelDark(), onFork(forkLen - 0.29), headLow, 0.024);
  });
  mk('fender_front', (g) => {
    const high = style === 'off-road';
    const r = F.y + (high ? 0.15 : 0.022), half = spec.front.tyreWidth / 2 + (scooter ? 0.03 : 0.012);
    if (high) guard(g, materials.paint, F.clone().add(V(-0.03, 0, 0)), r, half + 0.02, 50, 135); else guard(g, materials.paint, F, r, half, scooter ? 25 : 40, scooter ? 165 : 160);
  }, shell);
  mk('handlebar', (g) => {
    const clamp = headTop.clone().add(V(0, 0.03, 0)), sport = style === 'sport', tip = (s) => V(bar.x - (sport ? 0.03 : 0.07), barY - (sport ? 0.02 : 0), s * halfBar);
    if (sport) for (const s of [-1, 1]) { const a = onFork(forkLen - 0.03).add(V(0, 0, s * forkZ)); cyl(g, M.steelDark(), a, tip(s), 0.011); }
    else tube(g, M.steelDark(), [tip(-1), V(bar.x - 0.01, barY - 0.005, -halfBar * 0.55), V(clamp.x + 0.015, clamp.y + 0.02, -0.06), V(clamp.x + 0.015, clamp.y + 0.02, 0.06), V(bar.x - 0.01, barY - 0.005, halfBar * 0.55), tip(1)], 0.011, 12);
    for (const s of [-1, 1]) {
      const a = tip(s), b = sport ? onFork(forkLen - 0.03).add(V(0, 0, s * forkZ)) : V(bar.x - 0.01, barY - 0.005, s * halfBar * 0.55), k = b.clone().sub(a).normalize();
      cyl(g, M.rubber(), a, a.clone().addScaledVector(k, 0.12), 0.0175);
      const m = a.clone().addScaledVector(k, 0.15); cyl(g, M.plastic(), m, m.clone().addScaledVector(k, 0.05), 0.023);
      const l = a.clone().add(V(0.055, 0.0, s * 0.0)); tube(g, M.steelDark(), [m.clone().add(V(0.03, 0, 0)), l.clone().addScaledVector(k, 0.09), l], 0.006, 8);
    }
    if (!sport) cyl(g, M.steelDark(), clamp.clone().add(V(0, -0.04, 0)), clamp.clone().add(V(0.012, 0.02, 0)), 0.02);
  });
  mk('brake_hydraulics', (g) => {
    const p = V(bar.x - 0.02, barY + 0.012, halfBar * 0.62);
    ebox(g, M.plastic(), [p.x, p.x + 0.045], [p.y, p.y + 0.035], [p.z - 0.03, p.z + 0.03], 0.006); ebox(g, M.fluid(0xc9b25a), [p.x + 0.006, p.x + 0.04], [p.y + 0.034, p.y + 0.038], [p.z - 0.024, p.z + 0.024], 0.001);
    tube(g, M.rubber(), [p.clone().add(V(0.04, 0.01, -0.03)), V(headTop.x + 0.10, headTop.y - 0.02, 0.06), onFork(forkLen * 0.55).add(V(0.02, 0, -0.02)), onFork(0.20).add(V(-0.02, 0, -forkZ))], 0.005, 8);
  });
  mk('mirrors', (g) => { for (const s of [-1, 1]) {
    const a = V(bar.x + 0.0, barY + 0.01, s * halfBar * 0.6), b = V(bar.x + 0.04, barY + 0.19, s * (halfBar * 0.6 + 0.10));
    tube(g, M.steelDark(), [a, V(bar.x + 0.05, barY + 0.09, s * (halfBar * 0.6 + 0.03)), b], 0.005, 8);
    sphere(g, black(), b, 0.05, 0.35, 0.75, 1.25); const m = disc(g, std(0xb9c2cb, 1, 0.05), b.clone().add(V(-0.017, 0, 0)), V(1, 0, 0), 0.045, 0.003, 24); m.scale.set(0.8, 1, 1.15); } }, shell);

  // ---------------------------------------------------------------- headlight and instruments
  const noseC = scooter ? V(headTop.x + 0.10, barY - 0.02, 0) : onFork(forkLen - 0.09).add(V(0.12, 0, 0));
  anchors.nose = noseC;
  mk('headlight', (g) => {
    const c = noseC, big = scooter ? 0.062 : style === 'off-road' ? 0.06 : 0.082;
    if (style === 'sport' || style === 'touring' || style === 'adventure') {
      for (const s of [-1, 1]) { const m = sphere(g, glow(0xeaf2ff, 0.9), V(c.x + 0.075, c.y, s * 0.062), 0.05, 0.5, 0.5, 1.0); m.rotation.y = -s * 0.5; }
    } else {
      revolve(g, scooter ? materials.paint : black(), V(c.x - 0.09, c.y, 0), V(c.x + 0.05, c.y, 0), [[0, 0.02], [0.03, big * 0.75], [0.09, big], [0.13, big * 1.02], [0.14, big * 0.95]], 32);
      revolve(g, M.steelBright(), V(c.x, c.y, 0), V(c.x + 1, c.y, 0), [[0.036, big * 0.96], [0.052, big * 1.05], [0.058, big * 0.93]], 32);
      const lens = sphere(g, glow(0xf4f7ff, 0.8), V(c.x + 0.042, c.y, 0), big * 0.93, 0.35, 1, 1); lens.renderOrder = 1;
    }
  }, shell);
  mk('instruments', (g) => {
    const c = scooter ? V(headTop.x + 0.02, barY + 0.055, 0) : V(headTop.x + 0.055, Math.max(headTop.y + 0.05, barY - 0.05), 0), d = new THREE.Group();
    d.position.copy(c); d.rotation.z = -0.75; g.add(d);
    ebox(d, M.plastic(), [-0.05, 0.05], [-0.018, 0.012], [-0.085, 0.085], 0.012); ebox(d, std(0x0a1a2c, 0.2, 0.2, { emissive: 0x12304f, emissiveIntensity: 0.8 }), [-0.036, 0.036], [0.011, 0.014], [-0.068, 0.068], 0.001);
  }, shell);
  mk('indicators', (g) => {
    for (const s of [-1, 1]) for (const [x, y, z] of [[noseC.x - 0.02, noseC.y - 0.03, 0.17], [tailX + 0.12, seat - (scooter ? 0.10 : 0.06), 0.15]]) {
      cyl(g, M.plastic(), V(x, y, s * 0.05), V(x, y, s * z), 0.006, 0.006, 8); sphere(g, glow(0xff8a00, 0.4), V(x, y, s * (z + 0.02)), 0.022, 0.9, 0.8, 1.3); } });

  // ---------------------------------------------------------------- rear end and frame
  const susTop = V(pivot.x - 0.03, seat - 0.13, 0);
  if (!scooter) {
    mk('frame', (g) => {
      const r = 0.017, cradle = ['naked', 'commuter', 'cruiser', 'off-road'].includes(style), dark = () => M.steelDark();
      for (const s of [-1, 1]) {
        tube(g, dark(), [headTop.clone().addScaledVector(u, -0.03), V(0.16 * base, seat - 0.05, s * 0.10), V(pivot.x + 0.10, seat - 0.14, s * 0.115), V(pivot.x, pivot.y + 0.12, s * 0.115), V(pivot.x, pivot.y - 0.10, s * 0.11)], r, 12);
        tube(g, dark(), [V(pivot.x + 0.12, seat - 0.12, s * 0.11), V(pivot.x - 0.18, seat - 0.075, s * 0.10), V(tailX + 0.16, seat - 0.035, s * 0.07)], 0.012, 10);
        tube(g, dark(), [V(pivot.x, pivot.y + 0.05, s * 0.112), V(pivot.x - 0.18, seat - 0.14, s * 0.105), V(pivot.x - 0.33, seat - 0.065, s * 0.09)], 0.010, 10);
        if (cradle) tube(g, dark(), [headLow, V(headLow.x - 0.06, headLow.y - 0.16, s * 0.06), V(pivot.x + 0.45, gc + 0.12, s * 0.10), V(pivot.x + 0.36, gc + 0.015, s * 0.11), V(pivot.x + 0.08, gc + 0.015, s * 0.11), V(pivot.x, pivot.y - 0.10, s * 0.11)], 0.0145, 10);
        else tube(g, dark(), [headLow, V(pivot.x + 0.38, gc + 0.42, s * 0.12), V(pivot.x + 0.33, gc + 0.32, s * 0.125)], 0.02, 10);
      }
      cyl(g, dark(), V(pivot.x, pivot.y, -0.12), V(pivot.x, pivot.y, 0.12), 0.026);
    });
    mk('swingarm', (g) => {
      for (const s of [-1, 1]) { tube(g, M.aluDark(), [V(pivot.x, pivot.y, s * 0.085), V(pivot.x - 0.14, pivot.y - 0.01, s * Math.max(0.085, armZ - 0.01)), V(R.x + 0.05, R.y + 0.008, s * armZ), V(R.x - 0.045, R.y, s * armZ)], 0.022, 12); disc(g, M.steelBright(), V(R.x, R.y, s * (armZ + 0.022)), Z, 0.017, 0.01, 6); }
      cyl(g, M.aluDark(), V(pivot.x, pivot.y, -0.10), V(pivot.x, pivot.y, 0.10), 0.034); cyl(g, M.aluDark(), V(pivot.x - 0.12, pivot.y, -0.10), V(pivot.x - 0.12, pivot.y, 0.10), 0.024);
    });
  } else {
    mk('frame', (g) => {
      const f = gc + 0.05;
      tube(g, M.steelDark(), [headLow, V(headLow.x - 0.02, f + 0.28, 0), V(headLow.x - 0.10, f + 0.05, 0), V(headLow.x - 0.20, f, 0)], 0.026, 12);
      for (const s of [-1, 1]) tube(g, M.steelDark(), [V(headLow.x - 0.18, f, s * 0.03), V(headLow.x - 0.26, f, s * 0.11), V(pivot.x + 0.12, f, s * 0.13), V(pivot.x - 0.02, f + 0.12, s * 0.13), V(pivot.x - 0.18, seat - 0.20, s * 0.13), V(tailX + 0.20, seat - 0.13, s * 0.10)], 0.016, 12);
      for (const x of [headLow.x - 0.28, pivot.x + 0.1]) cyl(g, M.steelDark(), V(x, f, -0.12), V(x, f, 0.12), 0.013);
    });
  }
  mk('shock', (g) => {
    const pair = scooter || ['cruiser', 'commuter'].includes(style);
    const one = (a, b, z) => {
      a = a.clone().setZ(z); b = b.clone().setZ(z); const L = a.distanceTo(b), k = b.clone().sub(a).normalize();
      cyl(g, M.steelDark(), a, a.clone().addScaledVector(k, L * 0.55), 0.017); cyl(g, M.steelBright(), a.clone().addScaledVector(k, L * 0.5), b, 0.008);
      const pts = []; for (let i = 0; i <= 90; i++) { const q = i / 90, w = q * Math.PI * 2 * 6, p = a.clone().addScaledVector(k, L * (0.12 + 0.8 * q)); pts.push(p.add(V(-k.y, k.x, 0).multiplyScalar(Math.cos(w) * 0.032)).add(V(0, 0, Math.sin(w) * 0.032))); }
      add(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 260, 0.0055, 8), std(0xb3201c, 0.3, 0.45));
      for (const p of [a, b]) disc(g, M.rubber(), p, Z, 0.018, 0.03);
    };
    if (pair) for (const s of scooter ? [-1] : [-1, 1]) one(V(R.x + 0.02, R.y + 0.05, 0), V(R.x + 0.10, Math.min(seat - 0.10, R.y + 0.40), 0), s * (armZ + (scooter ? 0.05 : 0.035)));
    else one(V(pivot.x - 0.075, pivot.y - 0.05, 0), susTop, 0);
  });
  mk('fender_rear', (g) => {
    const r = R.y + 0.03, half = spec.rear.tyreWidth / 2 + 0.012;
    if (style === 'cruiser') guard(g, materials.paint, R, r + 0.02, half + 0.01, 25, 175);
    else { guard(g, black(), R, r, half, 70, 125); const a = V(tailX + 0.10, seat - 0.05, 0), b = V(Math.min(tailX, R.x - R.y * 0.75), R.y + 0.18, 0); loft(g, black(), [[a.x, a.y, 0.05, 0.016, -1.0], [(a.x + b.x) / 2 - 0.01, (a.y + b.y) / 2, 0.045, 0.010, -1.0], [b.x, b.y, 0.05, 0.006, -1.0]]);
      const pl = add(g, new THREE.BoxGeometry(0.005, 0.13, 0.20), std(0xd9dcdf, 0, 0.5)); pl.position.set(b.x - 0.02, b.y + 0.05, 0); pl.rotation.z = -0.35; }
  }, shell);
  mk('taillight', (g) => { const x = style === 'cruiser' ? R.x - R.y * 0.72 : tailX, y = style === 'cruiser' ? R.y + R.y * 0.82 : seat - (scooter ? 0.03 : 0.0); const m = sphere(g, glow(0xd4141b, 0.7), V(x, y, 0), 0.05, 0.5, 0.55, scooter ? 1.7 : 1.3); m.rotation.z = 0.2; }, shell);
  mk('stand', (g) => {
    const a = V(pivot.x + 0.06, gc + 0.05, -0.12), b = V(pivot.x + 0.02 - 0.27, gc - 0.02, -0.155);
    cyl(g, M.steelDark(), a, b, 0.011); cyl(g, M.steelDark(), b, b.clone().add(V(-0.03, -0.012, -0.04)), 0.011); cyl(g, M.steelBright(), a.clone().add(V(-0.03, 0.02, 0.005)), a.clone().lerp(b, 0.5), 0.006, 0.006, 8);
  });
  mk('footpegs', (g) => { for (const s of [-1, 1]) for (const [x, y] of [[style === 'cruiser' ? pivot.x + 0.40 : pivot.x + 0.02, gc + (style === 'cruiser' ? 0.10 : 0.15)], [pivot.x - 0.24, gc + 0.27]]) {
    cyl(g, M.rubber(), V(x, y, s * 0.17), V(x, y, s * 0.27), 0.013, 0.013, 12); cyl(g, M.alu(), V(x, y, s * 0.12), V(x, y, s * 0.17), 0.009); cyl(g, M.alu(), V(x, y, s * 0.125), V(pivot.x - 0.02, pivot.y + 0.03, s * 0.118), 0.010); } });

  // ---------------------------------------------------------------- seat, tank and bodywork
  if (!scooter) {
    const low = style === 'cruiser' ? 0.04 : 0, front = headTop.x - 0.05, mid = pivot.x + 0.03;
    const at = (k) => front + (mid - front) * k, slim = style === 'off-road' ? 0.72 : style === 'commuter' ? 0.88 : 1, tall = style === 'adventure' || style === 'touring' ? 1.15 : slim;
    const top = electric ? seat + 0.03 : seat + 0.055 + low;
    const tankRows = [[at(0), top + 0.01, 0.045 * slim, 0.045], [at(0.12), top + 0.035, 0.105 * slim, 0.085 * tall], [at(0.42), top + 0.045, 0.142 * slim, 0.105 * tall], [at(0.75), top + 0.015, 0.125 * slim, 0.09 * tall], [at(1.0), top - 0.03, 0.07 * slim, 0.05]];
    mk('fuel_tank', (g) => { loft(g, materials.paint, tankRows, 2.7); const c = V(at(0.42), top + 0.045 + 0.105 * tall, 0); cyl(g, M.steelBright(), c.clone().add(V(0, -0.006, 0)), c.clone().add(V(0, 0.006, 0)), 0.034, 0.030); }, shell);
    const s0 = mid + 0.035, step = style === 'off-road' || style === 'commuter' || style === 'cruiser' ? 0.0 : 0.055;
    mk('seat', (g) => loft(g, seatMat(), [[s0, seat - 0.005, 0.055, 0.03], [s0 - 0.10, seat - 0.032, 0.115, 0.034], [s0 - 0.26, seat - 0.034, 0.145, 0.036], [s0 - 0.36, seat - 0.022 + step * 0.6, 0.125, 0.036], [(s0 - 0.36 + tailX) / 2, seat - 0.015 + step, 0.11, 0.032], [tailX + 0.10, seat - 0.02 + step, 0.075, 0.026]], 3), shell);
    mk('bodywork', (g) => {
      if (electric && !has('fuel_tank')) loft(g, materials.paint, tankRows, 2.7);
      if (style !== 'cruiser') loft(g, materials.paint, [[s0 - 0.12, seat - 0.105, 0.11, 0.035], [s0 - 0.30, seat - 0.085, 0.118, 0.042], [(s0 + tailX) / 2 - 0.12, seat - 0.055 + step * 0.4, 0.10, 0.04], [tailX + 0.04, seat - 0.015 + step * 0.4, 0.055, 0.026]], 2.8);
      for (const s of [-1, 1]) { const p = sphere(g, black(), V(pivot.x + 0.02, (pivot.y + seat) / 2 + 0.04, s * 0.112), 0.10, 1, 0.75, 0.16); p.rotation.z = 0.5; }
      if (['sport', 'touring', 'adventure'].includes(style)) {
        const c = noseC, big = style === 'touring' ? 1.25 : 1;
        loft(g, materials.paint, [[c.x + 0.10, c.y - 0.02, 0.05 * big, 0.045], [c.x + 0.05, c.y, 0.115 * big, 0.085 * big], [c.x - 0.05, c.y + 0.01, 0.16 * big, 0.12 * big]], 2.4);
        const glass = loft(g, materials.glass, [[c.x + 0.04, c.y + 0.06, 0.10 * big, 0.006, 1.9], [c.x - 0.03, c.y + 0.16 * big, 0.12 * big, 0.004, 1.9], [c.x - 0.10, c.y + 0.27 * big, 0.10 * big, 0.003, 1.9]], 2.2); glass.renderOrder = 2;
        if (style === 'adventure') loft(g, materials.paint, [[c.x + 0.05, c.y - 0.07, 0.08, 0.015], [c.x + 0.20, c.y - 0.10, 0.055, 0.010], [c.x + 0.33, c.y - 0.15, 0.02, 0.006]], 2.4);
        else for (const s of [-1, 1]) {      // side panels down to the belly
          const m = loft(new THREE.Group(), materials.paint, [[c.x - 0.02, c.y - 0.02, 0.012, 0.12, 0.2], [headLow.x - 0.06, headLow.y - 0.16, 0.012, 0.17, 0.35], [pivot.x + 0.40, gc + 0.22, 0.012, 0.15, 0.3], [pivot.x + 0.16, gc + 0.12, 0.012, 0.07, 0.1]], 5);
          m.position.z = s * 0.185; m.rotation.y = s * 0.03; g.add(m);
        }
      }
      if (style === 'touring') for (const s of [-1, 1]) ebox(g, materials.paint, [R.x - 0.24, R.x + 0.20], [seat - 0.32, seat - 0.05], [s * 0.18, s * 0.36], 0.04).name = 'pannier';
    }, shell);
  } else {
    const floor = gc + 0.095, sx = headLow.x, mid = pivot.x + 0.10;
    mk('bodywork', (g) => {
      loft(g, materials.paint, [[sx - 0.02, floor + 0.02, 0.15, 0.035, 1.9], [sx + 0.02, floor + 0.22, 0.20, 0.05, 1.85], [sx - 0.03, floor + 0.42, 0.21, 0.055, 1.95], [headTop.x + 0.02, seat + 0.02, 0.15, 0.05, 2.0], [headTop.x, barY - 0.08, 0.09, 0.04, 2.0]], 3);       // leg shield and front apron
      loft(g, black(), [[sx + 0.0, floor - 0.01, 0.15, 0.035], [sx - 0.15, floor - 0.02, 0.17, 0.035], [mid, floor - 0.02, 0.17, 0.035], [mid - 0.08, floor, 0.14, 0.03]], 5);                                // floorboard
      loft(g, materials.paint, [[mid + 0.01, floor + 0.03, 0.12, 0.05, 1.7], [mid - 0.03, floor + 0.20, 0.135, 0.06, 1.7], [mid - 0.06, seat - 0.08, 0.12, 0.05, 1.7]], 3);                                    // under the seat, facing the rider's feet
      loft(g, materials.paint, [[mid - 0.02, seat - 0.15, 0.13, 0.11], [mid - 0.22, seat - 0.15, 0.165, 0.10], [(mid + tailX) / 2 - 0.10, seat - 0.12, 0.155, 0.085], [tailX + 0.03, seat - 0.055, 0.08, 0.04]], 3);
      loft(g, materials.paint, [[bar.x + 0.11, barY - 0.02, 0.05, 0.045], [bar.x + 0.03, barY, 0.10, 0.06], [bar.x - 0.05, barY, 0.10, 0.045]], 2.4);                                                              // handlebar cover
    }, shell);
    mk('seat', (g) => loft(g, seatMat(), [[mid + 0.02, seat - 0.035, 0.09, 0.025], [mid - 0.12, seat - 0.038, 0.15, 0.036], [mid - 0.30, seat - 0.03, 0.155, 0.036], [(mid + tailX) / 2 - 0.12, seat - 0.0, 0.13, 0.036], [tailX + 0.14, seat + 0.005, 0.09, 0.028]], 3), shell);
    mk('storage', (g) => { ebox(g, M.plasticGrey(), [mid - 0.36, mid - 0.06], [seat - 0.27, seat - 0.075], [-0.115, 0.115], 0.03); });
    mk('fuel_tank', (g) => { ebox(g, M.tank(), [mid - 0.62, mid - 0.40], [seat - 0.20, seat - 0.085], [-0.11, 0.11], 0.03); cyl(g, M.plastic(), V(mid - 0.50, seat - 0.088, 0), V(mid - 0.50, seat - 0.06, 0), 0.032); });
  }

  // ---------------------------------------------------------------- engine, or motor and battery
  const eng = spec.engine, n = eng.cylinders || 1, kind = eng.arrangement || (n === 1 ? 'single' : n === 2 ? 'parallel-twin' : 'inline-four');
  const air = eng.cooling === 'air', cx = pivot.x + 0.25, cy = gc + 0.17;
  const inline = ['parallel-twin', 'inline-three', 'inline-four', 'inline-six'].includes(kind), half = inline ? 0.075 + 0.036 * n : 0.115;
  const jug = (g, p, tilt, w, h = 0.24) => {      // one cylinder block with its head, standing on p
    const q = new THREE.Group(); q.position.copy(p); q.rotation.z = tilt; g.add(q);
    ebox(q, M.alu(), [-0.062, 0.062], [0, h * 0.5], [-w, w], 0.012);
    if (air) for (let i = 0; i < 7; i++) ebox(q, M.aluDark(), [-0.085, 0.085], [0.02 + i * h * 0.075, 0.026 + i * h * 0.075], [-w - 0.02, w + 0.02], 0.002);
    ebox(q, M.aluDark(), [-0.075, 0.075], [h * 0.5, h * 0.82], [-w - 0.006, w + 0.006], 0.014); ebox(q, M.steelDark(), [-0.066, 0.066], [h * 0.81, h], [-w + 0.004, w - 0.004], 0.02);
    return q;
  };
  const tilt = kind === 'single' ? -0.2 : -0.38, seatOf = V(cx + 0.09, cy + 0.085, 0);
  const tipOf = (p, a, h) => p.clone().add(V(-Math.sin(a) * h, Math.cos(a) * h, 0));
  anchors.guards = { x0: headLow.x - 0.05, y0: gc + 0.04, y1: scooter ? gc + 0.36 : headLow.y - 0.12, half: scooter ? 0.20 : electric ? 0.12 : half };
  anchors.luggage = { x: tailX + 0.10, y: seat + (scooter ? 0.02 : 0.05), side: scooter ? 0.19 : 0.17, wheel: R.y };
  if (!electric && !scooter) {
    mk('engine', (g) => {
      ebox(g, M.aluDark(), [cx - 0.21, cx + 0.20], [cy - 0.10, cy + 0.10], [-half, half], 0.045);
      for (const s of [-1, 1]) { disc(g, M.alu(), V(cx + 0.09, cy, s * (half + 0.012)), Z, 0.088, 0.04, 36); disc(g, M.steelDark(), V(cx + 0.09, cy, s * (half + 0.034)), Z, 0.05, 0.006, 24); }
      if (kind === 'v-twin') { jug(g, V(cx + 0.09, cy + 0.07, 0), -0.55, 0.075); jug(g, V(cx + 0.03, cy + 0.07, 0), 0.38, 0.075); }
      else if (kind === 'boxer') for (const s of [-1, 1]) { const q = jug(g, V(cx + 0.06, cy + 0.02, s * half), 0, 0.07, 0.20); q.rotation.set(s * Math.PI / 2, 0, 0); }
      else jug(g, seatOf, tilt, inline ? half - 0.03 : 0.075);
    });
    const head = kind === 'v-twin' ? tipOf(V(cx + 0.09, cy + 0.07, 0), -0.55, 0.2) : kind === 'boxer' ? V(cx + 0.06, cy + 0.02, 0) : tipOf(seatOf, tilt, 0.19);
    const zs = inline ? Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * 0.072) : [0];
    const pr = V(Math.cos(tilt), Math.sin(tilt), 0);
    mk('ignition', (g) => { for (const z of zs) { const p = tipOf(seatOf, tilt, 0.235).setZ(z); cyl(g, M.rubber(), p, tipOf(seatOf, tilt, 0.275).setZ(z), 0.014); } if (kind === 'v-twin') { const p = tipOf(V(cx + 0.03, cy + 0.07, 0), 0.38, 0.24); cyl(g, M.rubber(), p, p.clone().add(V(-0.012, 0.035, 0)), 0.014); } });
    mk('gearbox', (g) => { ebox(g, M.alu(), [cx - 0.235, cx - 0.045], [cy - 0.075, cy + 0.115], [-half + 0.015, half - 0.012], 0.035); cyl(g, M.steelDark(), V(cx - 0.17, cy - 0.02, -half - 0.04), V(cx - 0.17, cy - 0.02, -half), 0.012); tube(g, M.steelDark(), [V(cx - 0.17, cy - 0.02, -half - 0.035), V(cx - 0.07, cy - 0.03, -half - 0.06), V(cx - 0.02, cy - 0.02, -half - 0.075), V(cx - 0.02, cy - 0.02, -half - 0.13)], 0.006, 8); });
    mk('clutch', (g) => { disc(g, M.alu(), V(cx - 0.055, cy + 0.045, half + 0.022), Z, 0.074, 0.05, 36); disc(g, M.steelDark(), V(cx - 0.055, cy + 0.045, half + 0.05), Z, 0.045, 0.008, 28); for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; cyl(g, M.steelBright(), V(cx - 0.055 + Math.cos(a) * 0.062, cy + 0.045 + Math.sin(a) * 0.062, half + 0.045), V(cx - 0.055 + Math.cos(a) * 0.062, cy + 0.045 + Math.sin(a) * 0.062, half + 0.052), 0.005, 0.005, 6); } });
    mk('oil_system', (g) => { ebox(g, M.steelDark(), [cx - 0.10, cx + 0.12], [cy - 0.135, cy - 0.09], [-half * 0.7, half * 0.7], 0.018); cyl(g, M.plastic(), V(cx + 0.195, cy - 0.03, 0), V(cx + 0.265, cy - 0.04, 0), 0.034); cyl(g, M.steelBright(), V(cx, cy - 0.142, 0), V(cx, cy - 0.132, 0), 0.01, 0.01, 6); });
    mk('charging', (g) => { disc(g, M.copper(), V(cx + 0.09, cy, -half - 0.03), Z, 0.062, 0.02, 32); disc(g, M.steelBright(), V(cx + 0.09, cy, -half - 0.042), Z, 0.07, 0.006, 32); ebox(g, M.aluDark(), [cx - 0.30, cx - 0.24], [seat - 0.21, seat - 0.15], [-0.10, -0.07], 0.004); });
    mk('fuel_system', (g) => { for (const z of zs) { const p = tipOf(seatOf, tilt, 0.165).setZ(z).addScaledVector(pr, -0.075), q = p.clone().add(V(-0.085, 0.05, 0)); cyl(g, M.alu(), p, q, 0.024, 0.027); cyl(g, M.steelBright(), p.clone().lerp(q, 0.4).add(V(0, 0.02, 0)), p.clone().lerp(q, 0.4).add(V(-0.01, 0.055, 0)), 0.007); } });
    mk('air_filter', (g) => { ebox(g, M.plastic(), [pivot.x - 0.02, Math.max(pivot.x + 0.15, cx - 0.06)], [seat - 0.20, seat - 0.065], [-0.095, 0.095], 0.03); ebox(g, std(0xe6e3d6, 0, 0.95), [pivot.x + 0.0, pivot.x + 0.012], [seat - 0.18, seat - 0.085], [-0.08, 0.08], 0.002); });
    const radX = Math.min(cx + 0.33, F.x - F.y - 0.075), rad = new THREE.Vector3(radX, cy + 0.27, 0);
    if (!air) {
      mk('radiator', (g) => { const q = new THREE.Group(); q.position.copy(rad); q.rotation.z = 0.28; g.add(q); ebox(q, M.aluDark(), [-0.014, 0.014], [-0.13, 0.13], [-0.145, 0.145], 0.003); for (let i = 1; i < 11; i++) ebox(q, M.alu(), [-0.0155, 0.0155], [-0.13 + i * 0.0236, -0.1285 + i * 0.0236], [-0.143, 0.143], 0.0006); for (const s of [-1, 1]) ebox(q, M.plastic(), [-0.02, 0.02], [-0.135, 0.135], [s * 0.143, s * 0.17], 0.008); disc(q, M.plastic(), V(-0.03, 0, 0), V(1, 0, 0), 0.09, 0.02);
        tube(g, M.rubber(), [rad.clone().add(V(-0.05, 0.10, 0.13)), V(cx + 0.18, cy + 0.33, 0.12), head.clone().add(V(0.06, 0, 0.07))], 0.013, 10); tube(g, M.rubber(), [rad.clone().add(V(0.02, -0.11, -0.13)), V(cx + 0.22, cy + 0.05, -half - 0.0), V(cx + 0.14, cy - 0.02, -half - 0.02)], 0.013, 10); });
      mk('coolant_tank', (g) => { ebox(g, M.fluid(0x3f9f6a), [cx + 0.215, cx + 0.255], [cy - 0.02, cy + 0.05], [-0.125, -0.085], 0.008); ebox(g, M.tank(), [cx + 0.21, cx + 0.26], [cy - 0.03, cy + 0.10], [-0.13, -0.08], 0.012); cyl(g, M.plastic(), V(cx + 0.235, cy + 0.10, -0.105), V(cx + 0.235, cy + 0.118, -0.105), 0.013); });
    }
    mk('exhaust', (g) => {
      const low = style === 'cruiser', join = V(cx + 0.02, gc + 0.035, 0.05), port = (z) => tipOf(seatOf, tilt, 0.15).setZ(z).addScaledVector(pr, 0.07);
      for (const z of zs) tube(g, M.steel(), [port(z), port(z).add(V(0.06, -0.02, 0)), V(cx + 0.27, cy + 0.02, z * 0.9 + 0.01), V(cx + 0.21, gc + 0.045, z * 0.7 + 0.02), join], 0.0165, 10);
      const a = V(pivot.x - 0.03, low ? gc + 0.10 : gc + 0.13, 0.15), b = low ? V(R.x - 0.10, R.y - 0.02, 0.19) : ['sport', 'adventure', 'off-road'].includes(style) ? V(R.x - 0.02, R.y + 0.27, 0.19) : V(R.x + 0.03, R.y + 0.09, 0.20), m = a.clone().lerp(b, 0.38);
      tube(g, M.steel(), [join, V(cx - 0.12, gc + 0.04, 0.09), V(pivot.x + 0.02, gc + 0.07, 0.14), a, m], 0.022, 12);
      const L = m.distanceTo(b); anchors.silencer = [m, b]; muffler(g, m, b, [[0, 0.022], [0.04, 0.046], [L - 0.05, 0.05], [L, 0.038], [L, 0.018]], 32); muffler(g, m, b, [[L - 0.004, 0.024], [L + 0.012, 0.024], [L + 0.012, 0.018]], 24);
    });
    mk('ecu', (g) => { ebox(g, M.aluDark(), [pivot.x - 0.20, pivot.x - 0.08], [seat - 0.098, seat - 0.075], [0.02, 0.10], 0.005); });
    mk('battery', (g) => { ebox(g, M.plastic(), [pivot.x - 0.17, pivot.x - 0.055], [seat - 0.20, seat - 0.105], [-0.075, 0.075], 0.006); for (const s of [-1, 1]) ebox(g, s > 0 ? M.red() : M.steelDark(), [pivot.x - 0.075, pivot.x - 0.057], [seat - 0.106, seat - 0.096], [s * 0.045, s * 0.068], 0.002); });
  }
  if (!electric && scooter) {
    // The engine swings with the rear wheel: cylinder lying forward, belt drive case on the left.
    const e = V(R.x + 0.40, R.y - 0.005, 0), zc = -(spec.rear.tyreWidth / 2 + 0.065);
    mk('engine', (g) => { ebox(g, M.aluDark(), [e.x - 0.10, e.x + 0.075], [e.y - 0.085, e.y + 0.085], [-0.085, 0.10], 0.035); jug(g, V(e.x + 0.06, e.y + 0.01, 0.01), -1.35, 0.06, 0.20); disc(g, M.plastic(), V(e.x - 0.01, e.y, 0.115), Z, 0.085, 0.035, 32); });
    mk('cvt', (g) => { loft(g, M.alu(), [[e.x + 0.07, e.y, 0.03, 0.06], [e.x, e.y, 0.038, 0.10], [(e.x + R.x) / 2, R.y, 0.036, 0.085], [R.x, R.y, 0.038, 0.09], [R.x - 0.09, R.y, 0.03, 0.05]], 3.5).position.z = zc; disc(g, M.plastic(), V(e.x - 0.01, e.y, zc - 0.04), Z, 0.07, 0.01, 32); });
    mk('final_gear', (g) => { disc(g, M.aluDark(), V(R.x, R.y, zc + 0.045), Z, 0.07, 0.04, 32); cyl(g, M.steelBright(), V(R.x - 0.045, R.y - 0.05, zc - 0.03), V(R.x - 0.045, R.y - 0.05, zc - 0.045), 0.008, 0.008, 6); });
    mk('swingarm', (g) => { ebox(g, M.aluDark(), [R.x, e.x - 0.05], [R.y - 0.03, R.y + 0.03], [zc - 0.02, zc + 0.02], 0.01); });
    mk('oil_system', (g) => { cyl(g, M.plastic(), V(e.x - 0.05, e.y + 0.06, 0.09), V(e.x - 0.05, e.y + 0.10, 0.10), 0.012); cyl(g, M.steelBright(), V(e.x - 0.02, e.y - 0.098, 0.02), V(e.x - 0.02, e.y - 0.084, 0.02), 0.012, 0.012, 6); });
    mk('ignition', (g) => { cyl(g, M.rubber(), V(e.x + 0.17, e.y + 0.055, 0.045), V(e.x + 0.18, e.y + 0.07, 0.07), 0.012); tube(g, M.rubber(), [V(e.x + 0.18, e.y + 0.07, 0.07), V(e.x + 0.15, e.y + 0.14, 0.075), V(e.x + 0.10, e.y + 0.17, 0.08)], 0.004, 6); });
    mk('fuel_system', (g) => { tube(g, M.alu(), [V(e.x + 0.17, e.y + 0.09, 0.01), V(e.x + 0.13, e.y + 0.15, 0), V(e.x + 0.03, e.y + 0.165, -0.02)], 0.018, 10); });
    mk('air_filter', (g) => { ebox(g, M.plastic(), [R.x - 0.02, R.x + 0.24], [R.y + 0.10, R.y + 0.21], [zc - 0.045, zc + 0.03], 0.025); });
    mk('charging', (g) => { disc(g, M.copper(), V(e.x - 0.01, e.y, 0.088), Z, 0.06, 0.02, 32); });
    if (!air) { mk('radiator', (g) => { ebox(g, M.aluDark(), [e.x - 0.08, e.x + 0.06], [e.y - 0.07, e.y + 0.07], [0.134, 0.156], 0.004); disc(g, M.plastic(), V(e.x - 0.01, e.y, 0.16), Z, 0.055, 0.008); }); mk('coolant_tank', (g) => ebox(g, M.tank(), [headLow.x - 0.13, headLow.x - 0.07], [gc + 0.18, gc + 0.30], [0.05, 0.12], 0.012)); }
    mk('exhaust', (g) => { const a = V(e.x - 0.06, R.y - 0.05, 0.15), b = V(R.x - 0.19, R.y + 0.05, 0.17), L = a.distanceTo(b); anchors.silencer = [a, b]; tube(g, M.steel(), [V(e.x + 0.18, e.y - 0.06, 0.02), V(e.x + 0.16, e.y - 0.12, 0.06), V(e.x + 0.04, e.y - 0.12, 0.13), a], 0.014, 10); muffler(g, a, b, [[0, 0.018], [0.05, 0.048], [L - 0.03, 0.055], [L, 0.035], [L, 0.012]], 32); });
    mk('ecu', (g) => ebox(g, M.aluDark(), [headLow.x - 0.06, headLow.x - 0.045], [gc + 0.34, gc + 0.42], [-0.05, 0.05], 0.004));
    mk('battery', (g) => { ebox(g, M.plastic(), [pivot.x + 0.13, pivot.x + 0.24], [gc + 0.030, gc + 0.068], [-0.075, 0.075], 0.006); ebox(g, M.red(), [pivot.x + 0.215, pivot.x + 0.235], [gc + 0.067, gc + 0.071], [0.045, 0.07], 0.002); });
  }
  if (electric) {
    const bx = scooter ? [pivot.x - 0.18, pivot.x + 0.08] : [pivot.x + 0.13, Math.min(pivot.x + 0.45, F.x - F.y - 0.07)], by = scooter ? [gc + 0.20, seat - 0.12] : [gc + 0.03, seat - 0.075];
    mk('traction_battery', (g) => { ebox(g, M.steelDark(), bx, by, [-0.115, 0.115], 0.02); for (let i = 1; i < 7; i++) { const y = by[0] + ((by[1] - by[0]) * i) / 7; ebox(g, M.aluDark(), [bx[0] - 0.004, bx[1] + 0.004], [y - 0.004, y + 0.004], [-0.119, 0.119], 0.002); } tube(g, orange(), [V(bx[0] + 0.02, by[0] + 0.06, 0.10), V(bx[0] - 0.04, by[0] + 0.03, 0.10), V(bx[0] - 0.08, by[0] + 0.02, 0.06)], 0.009, 8); });
    mk('drive_unit', (g) => { const c = V(pivot.x + 0.04, gc + 0.14, 0); cyl(g, M.alu(), c.clone().setZ(-0.11), c.clone().setZ(0.11), 0.095, 0.095, 40); for (let i = 0; i < 5; i++) torus(g, M.aluDark(), c.clone().setZ(-0.07 + i * 0.035), Z, 0.096, 0.004); disc(g, M.steelDark(), c.clone().setZ(0.115), Z, 0.06, 0.01); });
    mk('hub_motor', (g) => { cyl(g, M.alu(), R.clone().setZ(-0.05), R.clone().setZ(0.05), spec.rear.rimRadius * 0.72, spec.rear.rimRadius * 0.72, 40); tube(g, orange(), [R.clone().setZ(-0.07), V(R.x + 0.12, R.y + 0.05, -armZ - 0.01), V(pivot.x, pivot.y + 0.04, -0.10)], 0.007, 8); });
    mk('controller', (g) => { const y = scooter ? gc + 0.10 : pivot.y + 0.09, x = pivot.x - (scooter ? -0.10 : 0.16); ebox(g, M.alu(), [x, x + 0.15], [y, y + 0.05], [-0.07, 0.07], 0.008); for (let i = 0; i < 6; i++) ebox(g, M.alu(), [x + 0.01, x + 0.14], [y + 0.048, y + 0.062], [-0.06 + i * 0.022, -0.056 + i * 0.022], 0.001); });
    mk('charger', (g) => ebox(g, M.aluDark(), [pivot.x - 0.17, pivot.x - 0.03], [seat - 0.165, seat - 0.11], [-0.075, 0.075], 0.01));
    mk('charge_port', (g) => { const s = spec.port.endsWith('right') ? 1 : -1, c = V(pivot.x + 0.16, seat - (scooter ? 0.17 : 0.02), s * 0.135); disc(g, black(), c, Z, 0.032, 0.014, 28); disc(g, orange(), c.clone().add(V(0, 0, s * 0.008)), Z, 0.018, 0.004, 24); });
    mk('battery', (g) => ebox(g, M.plastic(), [pivot.x - 0.29, pivot.x - 0.20], [seat - 0.15, seat - 0.085], [-0.05, 0.05], 0.006));
    if (scooter) mk('swingarm', (g) => { for (const s of [-1, 1]) cyl(g, M.aluDark(), V(pivot.x, pivot.y - 0.05, s * armZ), V(R.x - 0.04, R.y, s * armZ), 0.022); });
  }

  // ---------------------------------------------------------------- final drive
  mk('final_drive', (g) => {
    const c = electric ? V(pivot.x + 0.04, gc + 0.14, 0) : V(cx - 0.175, cy + 0.03, 0), z = -Math.max(armZ - 0.03, 0.075), kindOf = spec.final;
    if (kindOf === 'shaft') { cyl(g, M.aluDark(), V(pivot.x, pivot.y, armZ), V(R.x + 0.06, R.y, armZ), 0.03); sphere(g, M.alu(), V(R.x, R.y, armZ - 0.005), 0.075, 1, 1, 0.55); return; }
    const small = 0.034, big = kindOf === 'belt' ? 0.105 : 0.095, ring = (r) => hull2([[c, small], [R, big]].flatMap(([p, q]) => Array.from({ length: 48 }, (_, i) => { const a = (i / 48) * Math.PI * 2; return [p.x + (q + r) * Math.cos(a), p.y + (q + r) * Math.sin(a)]; }))).map((q) => new THREE.Vector2(...q));
    disc(g, M.steelDark(), c.clone().setZ(z), Z, small, 0.012); disc(g, M.steelBright(), R.clone().setZ(z), Z, big, 0.007, 48); disc(g, M.aluDark(), R.clone().setZ(z), Z, big * 0.62, 0.012, 36);
    const band = new THREE.Shape(ring(0.008)); band.holes.push(new THREE.Path(ring(-0.002)));
    const deep = kindOf === 'belt' ? 0.022 : 0.013; add(g, new THREE.ExtrudeGeometry(band, { depth: deep, bevelEnabled: false }), kindOf === 'belt' ? M.rubber() : std(0x6d6a62, 0.7, 0.45)).position.z = z - deep / 2;
    if (kindOf === 'chain') {      // link plates, so it reads as a chain
      const pts = ring(0.003), n = 88; let len = 0; const seg = pts.map((p, i) => { const q = pts[(i + 1) % pts.length], d = Math.hypot(q.x - p.x, q.y - p.y); len += d; return d; });
      const pins = []; let i = 0, run = 0; for (let k = 0; k < n; k++) { const at = (k / n) * len; while (run + seg[i] < at) { run += seg[i]; i++; } const p = pts[i], q = pts[(i + 1) % pts.length], t = (at - run) / seg[i]; pins.push([p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t]); }
      const geo = new THREE.CylinderGeometry(0.0062, 0.0062, 0.02, 8); geo.rotateX(Math.PI / 2); const mat = M.steelBright();
      for (const [x, y] of pins) { const m = add(g, geo.clone(), mat); m.position.set(x, y, z); }
    }
  });
}
