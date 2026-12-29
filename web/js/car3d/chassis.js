// Chassis, wheels, brakes, electrical and cabin geometry for the 3D car.
// One of the geometry modules built against spec.js (see the BUILDER CONTRACT there).
// Coordinates in metres: +X forward, +Y up, +Z = car's right side. Ground Y = 0.
// Left parts (_l / fl / rl) are at -Z, right parts at +Z.

export function build(ctx) {
  const T = ctx.THREE;
  const { DIM, LAYOUT, profile } = ctx;
  const V = (x, y, z) => new T.Vector3(x, y, z);
  const TAU = Math.PI * 2;

  // ------------------------------------------------------------------ materials
  // Every call returns a fresh instance: the viewer tints parts through `emissive`.
  const std = (color, roughness, metalness, extra) =>
    new T.MeshStandardMaterial(Object.assign({ color, roughness, metalness }, extra || {}));
  const M = {
    rubber: () => std(0x0c0c0d, 0.92, 0.0),
    alloyDark: () => std(0x9b9fa5, 0.34, 0.85),      // silver-grey painted alloy
    alloyBright: () => std(0xc4c8cd, 0.26, 0.9),     // spoke faces
    alloy: () => std(0x9da1a6, 0.38, 0.8),           // bare cast aluminium
    iron: () => std(0x6f7276, 0.5, 0.85),            // disc friction face
    ironDark: () => std(0x2a2b2d, 0.8, 0.5),
    caliper: () => std(0xc1231e, 0.38, 0.25, { name: 'caliper' }),        // red calipers
    steel: () => std(0x17181a, 0.6, 0.55),           // black e-coated steel
    steelBare: () => std(0x8a8d91, 0.35, 0.9),
    chrome: () => std(0xd8dadd, 0.12, 1.0),
    damper: () => std(0xd9a514, 0.45, 0.45),         // yellow damper body
    spring: () => std(0x1d3f8f, 0.5, 0.45),          // blue coil spring
    rubberBoot: () => std(0x101011, 0.95, 0.0),
    plastic: () => std(0x1b1c1e, 0.75, 0.05),
    plasticGrey: () => std(0x3a3c40, 0.7, 0.05),
    leather: () => std(0x2b2c30, 0.55, 0.05),
    cloth: () => std(0x3b3e45, 0.95, 0.0),
    carpet: () => std(0x202124, 1.0, 0.0),
    screen: () => std(0x05070a, 0.15, 0.3, { emissive: 0x0a1a2c, emissiveIntensity: 0.6 }),
    red: () => std(0xb3231d, 0.5, 0.1),
    blue: () => std(0x1f5fbf, 0.5, 0.1),
    yellow: () => std(0xd8b21a, 0.5, 0.1),
    green: () => std(0x2f9b4a, 0.5, 0.1),
    white: () => std(0xdcdcdc, 0.6, 0.0),
    lead: () => std(0x8f9296, 0.45, 0.8),
    airbag: () => std(0xb9b3a2, 0.85, 0.0),
    filter: () => std(0xe6e3d6, 0.95, 0.0),
  };

  // ------------------------------------------------------------------ helpers
  const mesh = (geo, material) => new T.Mesh(geo, material);
  const group = (...kids) => { const g = new T.Group(); kids.forEach((k) => k && g.add(k)); return g; };
  const at = (obj, x, y, z) => { obj.position.set(x, y, z); return obj; };

  // Box with rounded edges, centred on the origin. sx/sy/sz are the outer sizes.
  // `k` is the number of facets across each rounded edge (smooth-shaded).
  function rbox(sx, sy, sz, r, material, k) {
    const half = [sx / 2, sy / 2, sz / 2];
    r = Math.max(0.0005, Math.min(r, half[0] - 1e-4, half[1] - 1e-4, half[2] - 1e-4));
    k = k || (r < 0.005 ? 1 : r < 0.025 ? 2 : 3);
    const n = 2 * k + 1, geo = new T.BoxGeometry(sx, sy, sz, n, n, n);
    const pos = geo.attributes.position, nor = geo.attributes.normal, p = [0, 0, 0], c = [0, 0, 0];
    for (let i = 0; i < pos.count; i++) {
      p[0] = pos.getX(i); p[1] = pos.getY(i); p[2] = pos.getZ(i);
      let len = 0;
      for (let a = 0; a < 3; a++) {
        const h = half[a], idx = Math.round((p[a] + h) / (2 * h) * n);
        // grid lines bunch up inside the rounded zone at each end; fan them evenly by angle
        let d = 0;
        if (idx <= k) d = -Math.tan((1 - idx / k) * Math.PI / 4);
        else if (idx >= n - k) d = Math.tan((1 - (n - idx) / k) * Math.PI / 4);
        c[a] = d === 0 ? (idx <= k ? -(h - r) : h - r) : Math.sign(d) * (h - r);
        p[a] = d; len += d * d;
      }
      len = Math.sqrt(len) || 1;
      pos.setXYZ(i, c[0] + p[0] / len * r, c[1] + p[1] / len * r, c[2] + p[2] / len * r);
      nor.setXYZ(i, p[0] / len, p[1] / len, p[2] / len);
    }
    return mesh(geo, material);
  }

  // Cylinder (or cone, if r2 given) between two points.
  function rod(a, b, r, material, r2, seg) {
    const d = b.clone().sub(a), len = d.length();
    const m = mesh(new T.CylinderGeometry(r2 === undefined ? r : r2, r, len, seg || 14), material);
    m.position.copy(a).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize());
    return m;
  }

  // Flat bar between two points: `w` wide across, `t` thick along `up`.
  function bar(a, b, w, t, up, material, r) {
    const d = b.clone().sub(a), len = d.length();
    const ex = d.clone().normalize();
    const ez = up.clone().addScaledVector(ex, -up.dot(ex)).normalize();
    const ey = ez.clone().cross(ex);
    const m = r ? rbox(len, w, t, r, material) : mesh(new T.BoxGeometry(len, w, t), material);
    m.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(ex, ey, ez));
    m.position.copy(a).addScaledVector(d, 0.5);
    return m;
  }

  // Smooth tube through points.
  function tube(points, r, material, seg) {
    const c = new T.CatmullRomCurve3(points, false, 'catmullrom', 0.35);
    return mesh(new T.TubeGeometry(c, seg || points.length * 10, r, 10, false), material);
  }

  // Coil spring between two points.
  function helix(a, b, coilR, wireR, turns, material) {
    const axis = b.clone().sub(a), len = axis.length();
    const q = new T.Quaternion().setFromUnitVectors(V(0, 1, 0), axis.clone().normalize());
    const pts = [], n = Math.round(turns * 20);
    for (let i = 0; i <= n; i++) {
      const t = i / n, ang = t * turns * TAU;
      // close the end coils flat, like a real spring seat
      const e = 0.5 / turns, y = t < e ? 0 : t > 1 - e ? 1 : (t - e) / (1 - 2 * e);
      const p = V(Math.cos(ang) * coilR, wireR + y * (len - 2 * wireR), Math.sin(ang) * coilR);
      pts.push(p.applyQuaternion(q).add(a));
    }
    const c = new T.CatmullRomCurve3(pts);
    return mesh(new T.TubeGeometry(c, n * 2, wireR, 8, false), material);
  }

  // Solid of revolution about the Z axis. Profile points are [radius, z].
  function latheZ(pts, material, seg) {
    const geo = new T.LatheGeometry(pts.map((p) => new T.Vector2(p[0], p[1])), seg || 48);
    geo.rotateX(Math.PI / 2);
    material.side = T.DoubleSide;
    return mesh(geo, material);
  }

  // Cylinder whose axis is Z.
  function cylZ(r, len, material, seg, r2) {
    const geo = new T.CylinderGeometry(r2 === undefined ? r : r2, r, len, seg || 24);
    geo.rotateX(Math.PI / 2);
    return mesh(geo, material);
  }

  // Every part is handed to the viewer as one mesh per kind of material (same colour and
  // finish), baked into car coordinates. Same look, far fewer objects to draw and tint.
  function compact(root) {
    root.updateMatrixWorld(true);
    const buckets = new Map();
    root.traverse((m) => {
      if (!m.isMesh) return;
      const mt = m.material;
      const key = [mt.color.getHex(), mt.roughness, mt.metalness, mt.emissive.getHex(), mt.emissiveIntensity, mt.side].join('|');
      let b = buckets.get(key);
      if (!b) buckets.set(key, b = { material: mt, pos: [], nor: [], count: 0 });
      const geo = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrixWorld);
      b.pos.push(geo.attributes.position.array); b.nor.push(geo.attributes.normal.array);
      b.count += geo.attributes.position.array.length;
      geo.dispose(); m.geometry.dispose();
    });
    const out = new T.Group();
    out.name = root.name;
    for (const b of buckets.values()) {
      const pos = new Float32Array(b.count), nor = new Float32Array(b.count);
      let o = 0;
      for (let i = 0; i < b.pos.length; i++) { pos.set(b.pos[i], o); nor.set(b.nor[i], o); o += b.pos[i].length; }
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new T.BufferAttribute(nor, 3));
      out.add(new T.Mesh(geo, b.material));
    }
    return out;
  }
  const part = (id, obj, opts) => ctx.part(id, compact(obj), opts);
  const trim = (obj, opts) => ctx.trim(compact(obj), opts);

  // ------------------------------------------------------------------ wheels
  // Built in a local frame with the axle along Z and the outboard face at +Z,
  // then turned to face outboard on either side of the car.
  function makeWheel(spec, offset) {
    const R = spec.tyreRadius, W = spec.tyreWidth, rr = spec.rimRadius;
    const g = new T.Group();

    // Tyre: bead -> sidewall -> shoulder -> tread with grooves -> shoulder -> sidewall -> bead.
    const hw = W / 2, sh = 0.022, p = [];
    const side = (sgn) => {
      const pts = [[rr - 0.004, sgn * (hw - 0.030)], [rr + 0.004, sgn * (hw - 0.010)], [rr + 0.018, sgn * (hw - 0.006)]];
      const n = 7;
      for (let i = 1; i < n; i++) {
        const t = i / n, rad = rr + 0.018 + t * (R - sh - rr - 0.018);
        pts.push([rad, sgn * (hw - 0.006 + 0.006 * Math.sin(t * Math.PI))]);
      }
      for (let i = 0; i <= 6; i++) {
        const a = (i / 6) * Math.PI / 2;
        pts.push([R - sh + sh * Math.sin(a), sgn * (hw - 0.006 - sh + sh * Math.cos(a))]);
      }
      return pts;
    };
    side(-1).forEach((q) => p.push(q));
    const flat = hw - 0.006 - sh, grooves = [-0.62, -0.22, 0.22, 0.62];
    grooves.forEach((f) => {
      const z = f * flat;
      p.push([R, z - 0.008], [R - 0.007, z - 0.0055], [R - 0.007, z + 0.0055], [R, z + 0.008]);
    });
    side(1).reverse().forEach((q) => p.push(q));
    g.add(latheZ(p, M.rubber(), 56));

    // Rim barrel with flanges and drop centre.
    const rw = W / 2 - 0.012;
    g.add(latheZ([
      [rr + 0.014, -rw - 0.004], [rr + 0.012, -rw + 0.004], [rr, -rw + 0.010], [rr - 0.004, -rw + 0.030],
      [rr - 0.022, -rw + 0.050], [rr - 0.024, 0.010], [rr - 0.012, rw - 0.045], [rr - 0.004, rw - 0.022],
      [rr, rw - 0.010], [rr + 0.012, rw - 0.004], [rr + 0.014, rw + 0.004], [rr + 0.004, rw + 0.006],
      [rr - 0.012, rw + 0.002], [rr - 0.020, rw - 0.014],
    ], M.alloyDark(), 56));
    // Bright outer lip.
    const lip = mesh(new T.TorusGeometry(rr + 0.003, 0.0055, 8, 56), M.alloyBright());
    lip.position.z = rw + 0.004; g.add(lip);

    // Hub centre: boss, five bolts, plain cap.
    const zFace = rw - 0.034;                       // outer face of the hub boss (dished in from the lip)
    g.add(at(cylZ(0.080, zFace - offset, M.alloyDark(), 30, 0.072), 0, 0, (zFace + offset) / 2));
    g.add(at(cylZ(0.034, 0.010, M.alloyDark(), 24, 0.030), 0, 0, zFace + 0.004));
    g.add(at(cylZ(0.029, 0.004, M.plasticGrey(), 24), 0, 0, zFace + 0.010));

    // Ten slim double spokes: each is a pair of
    // thin bars that start close together at the hub and open out towards the rim.
    const up = V(0, 0, 1);
    for (let i = 0; i < 10; i++) {
      const th = Math.PI / 2 + i * TAU / 10;
      for (const sgn of [-1, 1]) {
        const a0 = th + sgn * 0.045, a1 = th + sgn * 0.085;
        const a = V(Math.cos(a0) * 0.072, Math.sin(a0) * 0.072, zFace - 0.008);
        const b = V(Math.cos(a1) * (rr - 0.006), Math.sin(a1) * (rr - 0.006), rw - 0.016);
        g.add(bar(a, b, 0.0145, 0.024, up, M.alloyDark(), 0.003));
        const n = b.clone().sub(a).normalize();
        const off = up.clone().addScaledVector(n, -up.dot(n)).normalize().multiplyScalar(0.0122);
        g.add(bar(a.clone().add(off), b.clone().add(off), 0.011, 0.002, up, M.alloyBright()));
      }
      // Wheel bolts sit between every other pair.
      if (i % 2 === 0) {
        const tb = th + TAU / 20;
        g.add(at(cylZ(0.0085, 0.012, M.steel(), 6), Math.cos(tb) * 0.060, Math.sin(tb) * 0.060, zFace + 0.001));
      }
    }
    return g;
  }

  // ET34 front, ET47 rear: distance from the wheel's centre plane out to the hub face.
  // Wheels and brakes are built at this vehicle's own sizes ("fitted"), so they stay round.
  const W = ctx.WHEELS;
  const corners = [
    { tag: 'fl', spec: W.front, s: -1, front: true, et: 0.034 },
    { tag: 'fr', spec: W.front, s: +1, front: true, et: 0.034 },
    { tag: 'rl', spec: W.rear, s: -1, front: false, et: 0.047 },
    { tag: 'rr', spec: W.rear, s: +1, front: false, et: 0.047 },
  ];
  for (const c of corners) {
    const w = makeWheel(c.spec, c.et);
    w.position.set(c.spec.x, c.spec.tyreRadius, c.s * c.spec.z);
    if (c.s < 0) w.rotation.y = Math.PI;
    part('wheel_' + c.tag, w, { fitted: true });
  }

  // ------------------------------------------------------------------ brakes
  // Same local frame as the wheel (outboard = +Z). Calipers sit on the side of
  // the disc that faces the middle of the car: behind the front axle, ahead of the rear.
  function makeBrake(c) {
    const g = new T.Group();
    const th = c.front ? DIM.discThicknessFront : DIM.discThicknessRear;
    const R = DIM.discRadius, zd = c.et - 0.042, plate = 0.007;
    // Vented disc: two friction rings with a dark vane gap, plus the hat that bolts to the hub.
    g.add(at(cylZ(R, plate, M.iron(), 48), 0, 0, zd + th / 2 - plate / 2));
    g.add(at(cylZ(R, plate, M.iron(), 48), 0, 0, zd - th / 2 + plate / 2));
    g.add(at(cylZ(R - 0.004, th - 2 * plate, M.ironDark(), 36), 0, 0, zd));
    for (let i = 0; i < 30; i++) {                                    // cooling vanes
      const a = i * TAU / 30;
      const v = mesh(new T.BoxGeometry(0.05, 0.004, th - 2 * plate), M.iron());
      v.position.set(Math.cos(a) * (R - 0.026), Math.sin(a) * (R - 0.026), zd);
      v.rotation.z = a + 0.35;
      g.add(v);
    }
    g.add(at(cylZ(0.082, c.et - zd, M.ironDark(), 36, 0.076), 0, 0, (c.et + zd) / 2));
    // Dust shield behind the disc, open where the caliper sits.
    const tilt = 0.30, ang = c.front === (c.s > 0) ? Math.PI - tilt : tilt;
    const shieldMat = M.steel(); shieldMat.side = T.DoubleSide;
    const shield = mesh(new T.RingGeometry(0.060, R + 0.010, 44, 1, ang + 0.75, TAU - 1.5), shieldMat);
    shield.position.z = zd - th / 2 - 0.012; g.add(shield);
    // Sliding caliper: piston housing inboard, bridge over the disc, fingers outboard, pads, carrier.
    const k = c.front ? 1 : 0.9, cal = new T.Group();
    cal.rotation.z = ang;
    const zi = zd - th / 2, zo = zd + th / 2;
    cal.add(at(rbox(0.074 * k, 0.140 * k, 0.050, 0.012, M.caliper()), 0.128, 0, zi - 0.034));       // housing
    cal.add(at(cylZ(0.027 * k, 0.020, M.caliper(), 20), 0.126, 0, zi - 0.064));                      // piston bore
    cal.add(at(rbox(0.026, 0.128 * k, th + 0.070, 0.008, M.caliper()), 0.170, 0, zd - 0.006));      // bridge
    cal.add(at(rbox(0.060 * k, 0.110 * k, 0.016, 0.006, M.caliper()), 0.132, 0, zo + 0.021));       // outer fingers
    cal.add(at(rbox(0.050 * k, 0.112 * k, 0.012, 0.002, M.ironDark()), 0.122, 0, zo + 0.0065));     // outer pad
    cal.add(at(rbox(0.050 * k, 0.112 * k, 0.012, 0.002, M.ironDark()), 0.122, 0, zi - 0.0065));     // inner pad
    cal.add(at(rbox(0.024, 0.200 * k, 0.026, 0.006, M.steelBare()), 0.100, 0, zi - 0.030));         // carrier
    for (const sg of [-1, 1]) {
      cal.add(at(rbox(0.070, 0.022, 0.030, 0.006, M.steelBare()), 0.132, sg * 0.090 * k, zi - 0.028)); // carrier arms
      cal.add(at(cylZ(0.010, 0.046, M.rubberBoot(), 12), 0.160, sg * 0.082 * k, zi - 0.040));          // guide pins
    }
    cal.add(rod(V(0.150, 0.045 * k, zi - 0.060), V(0.168, 0.052 * k, zi - 0.074), 0.004, M.steelBare())); // bleed nipple
    g.add(cal);
    return g;
  }
  for (const c of corners) {
    const b = makeBrake(c);
    b.position.set(c.spec.x, c.spec.tyreRadius, c.s * c.spec.z);
    if (c.s < 0) b.rotation.y = Math.PI;
    const k = c.spec.discRadius / DIM.discRadius;
    b.scale.set(k, k, 1);
    part('brake_' + c.tag, b, { fitted: true });
  }

  // ------------------------------------------------------------------ shared suspension bits
  const sphere = (r, material) => mesh(new T.SphereGeometry(r, 14, 10), material);
  // Rubber bush: short sleeve between two points with a bright centre pin.
  function bush(p, axis, r, len) {
    const h = axis.clone().normalize().multiplyScalar(len / 2);
    return group(rod(p.clone().sub(h), p.clone().add(h), r, M.rubberBoot(), undefined, 16),
      rod(p.clone().addScaledVector(h, -1.15), p.clone().addScaledVector(h, 1.15), r * 0.45, M.steelBare(), undefined, 10));
  }
  // Ball joint: small boot and stud at a link end.
  const ballJoint = (p, r) => group(at(sphere(r, M.rubberBoot()), p.x, p.y, p.z), at(sphere(r * 0.55, M.steelBare()), p.x, p.y + r * 0.7, p.z));
  // A suspension link: forged bar with an eye at each end.
  function link(a, b, w, t, material) {
    const up = Math.abs(b.clone().sub(a).normalize().y) > 0.8 ? V(1, 0, 0) : V(0, 1, 0);
    return group(bar(a, b, w, t, up, material, Math.min(w, t) * 0.3));
  }

  // ------------------------------------------------------------------ front axle
  // Double-joint spring-strut axle: per side a strut, a transverse wishbone and a
  // forward-reaching tension strut, all carried by the front subframe.
  const FX = DIM.front.x, FY = DIM.front.tyreRadius, FZ = DIM.front.z;
  // The bonnet falls away from the centreline towards the guards, so the strut tower
  // top is capped a few centimetres under the skin at that spot.
  const strutTopZ = 0.550, strutTopX = FX - 0.040;
  const bonnetAt = profile.deckY(strutTopX) - 0.55 * (profile.deckY(strutTopX) - profile.beltY(strutTopX)) * Math.pow((strutTopZ + 0.06) / 0.71, 2);
  const strutTopY = Math.min(DIM.frontStrutTopY, bonnetAt - 0.030);
  const fp = {                                           // hard points for the right side (z is mirrored by s)
    wishIn: [FX - 0.035, 0.215, 0.375], wishOut: [FX - 0.005, 0.188, 0.705],
    tensIn: [FX + 0.255, 0.238, 0.405], tensOut: [FX + 0.045, 0.196, 0.690],
    strutBot: [FX, 0.365, 0.655], strutTop: [strutTopX, strutTopY - 0.020, strutTopZ],
    tieOut: [FX + 0.140, 0.285, 0.692], rackEnd: [FX + 0.135, 0.225, 0.425],
    arbEnd: [FX + 0.085, 0.325, 0.585], arbLinkTop: [FX + 0.040, 0.560, 0.612],
  };
  const P = (a, s) => V(a[0], a[1], a[2] * s);

  {
    const g = new T.Group();
    const y = 0.222;
    for (const s of [-1, 1]) {
      g.add(at(rbox(0.66, 0.052, 0.062, 0.014, M.steel()), FX - 0.065, y, s * 0.375));               // side members
      g.add(at(rbox(0.105, 0.030, 0.130, 0.008, M.steel()), FX - 0.225, y + 0.009, s * 0.300));       // engine-mount pads
      for (const x of [FX - 0.365, FX + 0.245]) {                                                    // body mounts
        g.add(at(rbox(0.075, 0.030, 0.10, 0.010, M.steel()), x, y + 0.012, s * 0.425));
        g.add(rod(V(x, y + 0.02, s * 0.445), V(x, y + 0.062, s * 0.445), 0.030, M.rubberBoot(), undefined, 18));
        g.add(rod(V(x, y + 0.01, s * 0.445), V(x, y + 0.070, s * 0.445), 0.011, M.steelBare(), undefined, 8));
      }
      g.add(at(rbox(0.060, 0.050, 0.030, 0.008, M.steel()), fp.wishIn[0], fp.wishIn[1], s * 0.395)); // wishbone brackets
    }
    // The main cross member passes under the shallow front half of the sump; the deep rear half hangs behind it.
    g.add(at(rbox(0.085, 0.040, 0.80, 0.012, M.steel()), FX - 0.135, y - 0.022, 0));                  // main cross member
    g.add(at(rbox(0.065, 0.046, 0.80, 0.014, M.steel()), FX + 0.235, y - 0.004, 0));                  // front cross member
    g.add(bar(V(FX - 0.33, y - 0.050, -0.34), V(FX + 0.22, y - 0.050, 0.34), 0.05, 0.008, V(0, 1, 0), M.steel()));  // stiffening cross underneath
    g.add(bar(V(FX - 0.33, y - 0.050, 0.34), V(FX + 0.22, y - 0.050, -0.34), 0.05, 0.008, V(0, 1, 0), M.steel()));
    part('subframe_front', g);
  }

  for (const c of corners.filter((q) => q.front)) {
    const s = c.s;
    // Strut: damper body, piston rod, spring on its perch, dust boot and top mount.
    {
      const g = new T.Group();
      const b = P(fp.strutBot, s), t = P(fp.strutTop, s), ax = t.clone().sub(b);
      const on = (k) => b.clone().addScaledVector(ax, k);
      g.add(rod(on(-0.06), on(0.56), 0.026, M.damper(), undefined, 20));
      g.add(rod(on(0.56), on(0.585), 0.030, M.steel(), undefined, 20));
      g.add(rod(on(0.585), on(0.99), 0.011, M.chrome(), undefined, 12));
      g.add(rod(on(0.575), on(0.60), 0.066, M.steel(), 0.060, 28));                                  // lower spring perch
      g.add(helix(on(0.60), on(0.945), 0.052, 0.0070, 5.5, M.spring()));
      g.add(rod(on(0.70), on(0.93), 0.027, M.rubberBoot(), 0.031, 16));                              // dust boot + bump stop
      g.add(rod(on(0.945), on(0.965), 0.063, M.steel(), 0.058, 28));                                 // upper spring seat
      g.add(rod(on(0.965), on(0.995), 0.056, M.rubberBoot(), 0.046, 28));                            // top mount
      for (let i = 0; i < 3; i++) {
        const a = i * TAU / 3 + 0.5, q = V(t.x + Math.cos(a) * 0.040, t.y, t.z + Math.sin(a) * 0.040);
        g.add(rod(q.clone().setY(t.y - 0.012), q.clone().setY(t.y + 0.019), 0.005, M.steelBare(), undefined, 6));
      }
      g.add(at(rbox(0.016, 0.050, 0.060, 0.005, M.steel()), fp.arbLinkTop[0] - 0.012, fp.arbLinkTop[1], s * (fp.arbLinkTop[2] - 0.004))); // link bracket
      part('strut_' + c.tag, g);
    }
    // Lower links and the hub carrier (swivel bearing).
    {
      const g = new T.Group();
      const wi = P(fp.wishIn, s), wo = P(fp.wishOut, s), ti = P(fp.tensIn, s), to = P(fp.tensOut, s);
      g.add(link(wi, wo, 0.040, 0.022, M.steel()));
      g.add(bush(wi, V(1, 0, 0), 0.027, 0.050));
      g.add(ballJoint(wo, 0.020));
      g.add(tube([ti, V((ti.x + to.x) / 2 + 0.01, (ti.y + to.y) / 2, (ti.z + to.z) / 2 + s * 0.035), to], 0.015, M.steel(), 16));
      g.add(bush(ti, V(0.5, 0, -s).normalize(), 0.034, 0.055));
      g.add(ballJoint(to, 0.018));
      // Hub carrier: bearing housing, upright to the strut clamp, lower lug, steering arm.
      const zc = s * (FZ - 0.062);
      g.add(at(cylZ(0.056, 0.062, M.alloy(), 24), FX, FY, zc));
      g.add(at(cylZ(0.040, 0.030, M.steelBare(), 20), FX, FY, s * (FZ - 0.022)));                     // wheel hub / bearing flange
      const sb = P(fp.strutBot, s);
      g.add(bar(V(FX, FY + 0.02, zc - s * 0.006), V(sb.x, sb.y + 0.085, sb.z), 0.070, 0.050, V(0, 0, 1), M.alloy(), 0.012));  // clamp for the strut
      g.add(bar(V(FX, FY - 0.03, zc), V(FX + 0.018, 0.212, s * 0.698), 0.085, 0.040, V(0, 0, 1), M.alloy(), 0.012));          // lower lug
      g.add(bar(V(FX + 0.03, FY - 0.045, zc), P(fp.tieOut, s).setY(0.298), 0.034, 0.026, V(0, 1, 0), M.alloy(), 0.008));      // steering arm
      part('arms_' + c.tag, g);
    }
  }

  // Anti-roll bar: across the car ahead of the axle, ends swept back, drop links up to the struts.
  {
    const g = new T.Group();
    const xb = FX + 0.330, yb = 0.215, e = fp.arbEnd;       // low, under the coolant and charge-air plumbing
    g.add(tube([V(e[0], e[1], -e[2]), V(e[0] + 0.10, e[1] - 0.012, -e[2] + 0.035), V(xb - 0.02, yb, -0.455), V(xb, yb, -0.36),
      V(xb, yb, 0), V(xb, yb, 0.36), V(xb - 0.02, yb, 0.455), V(e[0] + 0.10, e[1] - 0.012, e[2] - 0.035), V(e[0], e[1], e[2])], 0.0125, M.steel(), 90));
    for (const s of [-1, 1]) {
      g.add(at(rbox(0.040, 0.040, 0.040, 0.010, M.rubberBoot()), xb, yb, s * 0.34));                 // bar bushes
      g.add(at(rbox(0.110, 0.010, 0.050, 0.004, M.steelBare()), xb - 0.040, yb + 0.023, s * 0.34));  // clamps back to the subframe
      const a = P(e, s), b = P(fp.arbLinkTop, s);
      g.add(rod(a, b, 0.006, M.steelBare(), undefined, 8));                                          // drop link
      g.add(at(sphere(0.014, M.rubberBoot()), a.x, a.y, a.z));
      g.add(at(sphere(0.014, M.rubberBoot()), b.x, b.y, b.z));
    }
    part('arb_front', g);
  }

  // Electric power steering rack ahead of the axle, with its assist motor, boots and tie rods.
  {
    const g = new T.Group();
    const rx = fp.rackEnd[0], ry = fp.rackEnd[1], d = LAYOUT.driverSide;
    g.add(at(cylZ(0.026, 0.58, M.alloy(), 20), rx, ry, 0));                                          // rack housing
    g.add(at(cylZ(0.036, 0.060, M.alloy(), 20), rx, ry, -d * 0.135));                                // ball-screw nut
    g.add(at(rbox(0.078, 0.110, 0.045, 0.014, M.alloy()), rx, ry + 0.036, -d * 0.135));              // belt case
    g.add(at(cylZ(0.040, 0.150, M.steel(), 22), rx, ry + 0.070, -d * 0.035));                        // assist motor, piggy-back on the rack
    g.add(at(rbox(0.055, 0.040, 0.070, 0.008, M.plastic()), rx + 0.046, ry + 0.078, -d * 0.020));    // motor control unit
    g.add(rod(V(rx, ry, d * 0.215), V(rx - 0.045, ry + 0.075, d * 0.232), 0.024, M.alloy(), 0.020, 16));        // pinion housing
    g.add(rod(V(rx - 0.045, ry + 0.075, d * 0.232), V(rx - 0.068, ry + 0.118, d * 0.242), 0.010, M.steelBare())); // input shaft
    for (const s of [-1, 1]) {
      g.add(at(rbox(0.110, 0.020, 0.050, 0.006, M.alloy()), rx + 0.050, ry + 0.012, s * 0.17));      // mounting feet onto the cross member
      const boot = [];
      for (let i = 0; i <= 14; i++) {
        const k = i / 14, taper = 0.034 - 0.018 * k;
        boot.push([taper + (i % 2 ? 0.006 : 0), 0.290 + k * 0.125]);
      }
      const bt = latheZ(boot, M.rubberBoot(), 18);
      bt.position.set(rx, ry, 0); if (s < 0) bt.rotation.y = Math.PI;
      g.add(bt);
      const a = P(fp.rackEnd, s), b = P(fp.tieOut, s);
      g.add(rod(a.clone().setZ(s * 0.40), b, 0.008, M.steelBare(), undefined, 10));                  // tie rod
      const m = a.clone().lerp(b, 0.72);
      g.add(rod(m, b, 0.012, M.steel(), undefined, 10));                                             // tie-rod end
      g.add(ballJoint(b, 0.017));
    }
    part('steering_rack', g);
  }

  // ------------------------------------------------------------------ rear axle
  // Five-link axle on its own subframe. The subframe arches over the propshaft at the
  // front and its side rails pass above and below the half-shafts; the differential
  // (not built here) hangs in the middle.
  const RX = DIM.rear.x, RY = DIM.rear.tyreRadius, RZ = DIM.rear.z;
  const rp = {                                           // hard points, right side
    upFrontIn: [RX + 0.070, 0.392, 0.392], upFrontOut: [RX + 0.022, 0.452, 0.662],
    upRearIn: [RX - 0.115, 0.398, 0.390], upRearOut: [RX - 0.042, 0.460, 0.662],
    loFrontIn: [RX + 0.195, 0.252, 0.420], loFrontOut: [RX + 0.032, 0.222, 0.668],
    loRearIn: [RX - 0.155, 0.226, 0.340], loRearOut: [RX - 0.050, 0.214, 0.672],
    toeIn: [RX + 0.200, 0.318, 0.405], toeOut: [RX + 0.098, 0.335, 0.655],
    springBot: [RX - 0.132, 0.240, 0.485], springTop: [RX - 0.132, 0.428, 0.490],
    damperBot: [RX - 0.112, 0.222, 0.602], damperTop: [RX - 0.155, DIM.rearDamperTopY - 0.012, 0.556],
    arbEnd: [RX - 0.232, 0.335, 0.522], arbLinkBot: [RX - 0.205, 0.238, 0.500],
  };

  {
    const g = new T.Group();
    const r = 0.024, xf = RX + 0.215, xr = RX - 0.345;
    // front cross tube: sits just behind the fuel tank and arches over the propshaft joint
    g.add(tube([V(xf - 0.012, 0.345, -0.44), V(xf - 0.004, 0.345, -0.30), V(xf - 0.008, 0.400, -0.11), V(xf - 0.010, 0.410, 0),
      V(xf - 0.008, 0.400, 0.11), V(xf - 0.004, 0.345, 0.30), V(xf - 0.012, 0.345, 0.44)], r, M.steel(), 50));
    // rear cross tube, high enough for the exhaust to pass underneath
    g.add(tube([V(xr, 0.398, -0.44), V(xr, 0.403, -0.25), V(xr, 0.403, 0), V(xr, 0.403, 0.25), V(xr, 0.398, 0.44)], r, M.steel(), 40));
    for (const s of [-1, 1]) {
      // upper rail (over the half-shaft) and lower rail (under it)
      g.add(tube([V(xf - 0.004, 0.345, s * 0.375), V(RX + 0.150, 0.358, s * 0.388), V(RX + 0.060, 0.386, s * 0.392), V(RX, 0.398, s * 0.392), V(RX - 0.155, 0.396, s * 0.390), V(xr, 0.400, s * 0.385)], 0.022, M.steel(), 40));
      g.add(tube([V(xf - 0.004, 0.335, s * 0.400), V(RX + 0.180, 0.252, s * 0.415), V(RX, 0.215, s * 0.370), V(RX - 0.195, 0.226, s * 0.340), V(xr + 0.020, 0.385, s * 0.385)], 0.022, M.steel(), 40));
      // four rubber body mounts
      for (const m of [[xf - 0.012, 0.360, 0.440, 0.042], [xr, 0.395, 0.440, 0.038]]) {
        g.add(rod(V(m[0], m[1] - 0.026, s * m[2]), V(m[0], m[1] + 0.026, s * m[2]), m[3], M.rubberBoot(), undefined, 20));
        g.add(rod(V(m[0], m[1] - 0.030, s * m[2]), V(m[0], m[1] + 0.031, s * m[2]), m[3] * 0.4, M.steelBare(), undefined, 10));
        g.add(rod(V(m[0], m[1] - 0.028, s * m[2]), V(m[0], m[1] - 0.020, s * m[2]), m[3] + 0.006, M.steel(), undefined, 20));
      }
      // link brackets
      for (const k of ['upFrontIn', 'upRearIn', 'loFrontIn', 'loRearIn', 'toeIn']) {
        g.add(at(rbox(0.050, 0.040, 0.030, 0.008, M.steel()), rp[k][0], rp[k][1], s * (rp[k][2] - 0.012)));
      }
    }
    part('subframe_rear', g);
  }

  for (const c of corners.filter((q) => !q.front)) {
    const s = c.s;
    {
      const g = new T.Group();
      const pairs = [['upFrontIn', 'upFrontOut', 0.030, 0.020], ['upRearIn', 'upRearOut', 0.030, 0.020],
        ['loFrontIn', 'loFrontOut', 0.030, 0.022], ['toeIn', 'toeOut', 0.022, 0.018]];
      for (const [i, o, w, t] of pairs) {
        const a = P(rp[i], s), b = P(rp[o], s);
        g.add(link(a, b, w, t, M.steel()));
        g.add(bush(a, V(1, 0, 0), 0.022, 0.044));
        g.add(ballJoint(b, 0.016));
      }
      // wide lower rear arm that carries the spring
      const a = P(rp.loRearIn, s), b = P(rp.loRearOut, s), sbp = P(rp.springBot, s);
      g.add(bar(a, b, 0.090, 0.026, V(0, 1, 0), M.steel(), 0.008));
      g.add(bush(a, V(1, 0, 0), 0.026, 0.060));
      g.add(bush(b, V(1, 0, 0), 0.022, 0.050));
      g.add(rod(V(sbp.x, sbp.y - 0.022, sbp.z), V(sbp.x, sbp.y - 0.004, sbp.z), 0.066, M.steel(), 0.070, 24));  // spring pan
      // Hub carrier: bearing housing with lugs up, down and forward to the link ends.
      const zc = s * (RZ - 0.058);
      g.add(at(cylZ(0.060, 0.060, M.alloy(), 24), RX, RY, zc));
      g.add(at(cylZ(0.040, 0.030, M.steelBare(), 20), RX, RY, s * (RZ - 0.016)));
      g.add(bar(V(RX, RY + 0.03, zc), V(RX - 0.005, 0.462, s * 0.668), 0.110, 0.034, V(0, 0, 1), M.alloy(), 0.010));
      g.add(bar(V(RX, RY - 0.03, zc), V(RX - 0.010, 0.212, s * 0.674), 0.120, 0.034, V(0, 0, 1), M.alloy(), 0.010));
      g.add(bar(V(RX + 0.03, RY, zc - s * 0.008), P(rp.toeOut, s), 0.040, 0.030, V(0, 0, 1), M.alloy(), 0.008));
      part('arms_' + c.tag, g);
    }
    // Separate coil spring (on the lower arm) and damper (hub carrier to body).
    {
      const g = new T.Group();
      const sb = P(rp.springBot, s), st = P(rp.springTop, s);
      g.add(helix(sb, st, 0.050, 0.0075, 5, M.spring()));
      g.add(rod(st, V(st.x, st.y + 0.016, st.z), 0.064, M.rubberBoot(), 0.058, 24));                 // upper spring pad
      const b = P(rp.damperBot, s), t = P(rp.damperTop, s), ax = t.clone().sub(b);
      const on = (k) => b.clone().addScaledVector(ax, k);
      g.add(bush(b, V(1, 0, 0), 0.020, 0.036));
      g.add(rod(on(0.02), on(0.56), 0.024, M.damper(), undefined, 18));
      g.add(rod(on(0.56), on(0.585), 0.027, M.steel(), undefined, 18));
      g.add(rod(on(0.585), on(0.97), 0.0095, M.chrome(), undefined, 10));
      g.add(rod(on(0.62), on(0.93), 0.024, M.rubberBoot(), 0.028, 16));                              // dust boot
      g.add(rod(on(0.93), on(1.0), 0.050, M.rubberBoot(), 0.040, 22));                               // top mount
      g.add(rod(on(0.995), V(t.x, t.y + 0.010, t.z), 0.056, M.steel(), undefined, 22));
      part('damper_' + c.tag, g);
    }
  }

  // Rear anti-roll bar behind the axle, ends swept forward, short links down to the lower arms.
  {
    const g = new T.Group();
    const xb = RX - 0.415, yb = 0.392, e = rp.arbEnd;      // behind the rear cross tube, above the exhaust
    g.add(tube([V(e[0], e[1], -e[2]), V(e[0] - 0.100, e[1] + 0.030, -e[2] + 0.004), V(xb + 0.014, yb, -0.500), V(xb, yb, -0.40),
      V(xb, yb, 0), V(xb, yb, 0.40), V(xb + 0.014, yb, 0.500), V(e[0] - 0.100, e[1] + 0.030, e[2] - 0.004), V(e[0], e[1], e[2])], 0.0095, M.steel(), 90));
    for (const s of [-1, 1]) {
      g.add(at(rbox(0.036, 0.036, 0.036, 0.009, M.rubberBoot()), xb, yb, s * 0.27));
      g.add(at(rbox(0.095, 0.010, 0.044, 0.004, M.steelBare()), xb + 0.036, yb + 0.020, s * 0.27));   // clamps back to the cross tube
      const a = P(e, s), b = P(rp.arbLinkBot, s);
      g.add(rod(a, b, 0.005, M.steelBare(), undefined, 8));
      g.add(at(sphere(0.012, M.rubberBoot()), a.x, a.y, a.z));
      g.add(at(sphere(0.012, M.rubberBoot()), b.x, b.y, b.z));
    }
    part('arb_rear', g);
  }

  // ------------------------------------------------------------------ electrical
  // Row of blade fuses on a face. `origin` is the first fuse, `step` the spacing vector.
  function fuseRow(g, origin, step, n, size, seed) {
    const cols = [M.red, M.blue, M.yellow, M.green, M.white];
    for (let i = 0; i < n; i++) {
      const f = mesh(new T.BoxGeometry(size[0], size[1], size[2]), cols[(i * 7 + seed * 3) % cols.length]());
      f.position.copy(origin).addScaledVector(step, i);
      g.add(f);
    }
  }

  // 12 V battery: in the well beside the boot floor, at the back of the engine bay, or under the seat.
  const BAT = { boot: { x: -1.990, y0: 0.262, h: 0.190, len: 0.350, wid: 0.175, z: LAYOUT.batterySide * 0.560 },
    'engine-bay': { x: 0.925, y0: 0.455, h: 0.180, len: 0.215, wid: 0.165, z: LAYOUT.batterySide * 0.455 },
    'under-seat': { x: -0.10, y0: 0.215, h: 0.150, len: 0.260, wid: 0.175, z: LAYOUT.batterySide * 0.370 } }[LAYOUT.battery];
  {
    const g = new T.Group(), top = BAT.y0 + BAT.h, bs = LAYOUT.batterySide;
    g.add(at(rbox(BAT.len, BAT.h - 0.025, BAT.wid, 0.010, M.plastic()), BAT.x, BAT.y0 + (BAT.h - 0.025) / 2, BAT.z));     // case
    g.add(at(rbox(BAT.len + 0.004, 0.028, BAT.wid + 0.004, 0.008, M.plasticGrey()), BAT.x, top - 0.014, BAT.z));         // lid
    g.add(at(rbox(BAT.len * 0.62, 0.070, 0.002, 0.0008, M.white()), BAT.x, BAT.y0 + 0.085, BAT.z - bs * (BAT.wid / 2 + 0.0005))); // label
    g.add(at(rbox(BAT.len + 0.012, 0.020, BAT.wid + 0.012, 0.006, M.steel()), BAT.x, BAT.y0 + 0.012, BAT.z));            // hold-down tray
    const tz = BAT.z - bs * 0.045, bx = BAT.len / 2 - 0.04;
    for (const [dx, col] of [[bx, M.red], [-bx, M.plastic]]) {
      g.add(rod(V(BAT.x + dx, top - 0.004, tz), V(BAT.x + dx, top + 0.016, tz), 0.010, M.lead(), 0.009, 12));           // posts
      g.add(at(rbox(0.036, 0.012, 0.030, 0.004, M.lead()), BAT.x + dx, top + 0.008, tz));                                // clamps
      if (dx > 0) g.add(at(rbox(0.060, 0.022, 0.050, 0.008, col()), BAT.x + dx - 0.006, top + 0.014, tz));               // positive cover
    }
    // intelligent battery sensor on the negative clamp, with its earth strap
    g.add(at(rbox(0.050, 0.020, 0.034, 0.005, M.plastic()), BAT.x - bx + 0.036, top + 0.012, tz));
    g.add(at(rbox(0.012, 0.010, 0.016, 0.002, M.blue()), BAT.x - bx + 0.052, top + 0.024, tz));
    g.add(tube([V(BAT.x - bx, top + 0.010, tz), V(BAT.x - bx - 0.045, top + 0.004, tz - bs * 0.02), V(BAT.x - bx - 0.065, top - 0.060, tz - bs * 0.055),
      V(BAT.x - bx - 0.065, BAT.y0 + 0.02, tz - bs * 0.07)], 0.007, M.steel(), 16));
    // positive cable up to the power-distribution box
    g.add(tube([V(BAT.x + bx, top + 0.016, tz), V(BAT.x + bx + 0.015, top + 0.050, tz + bs * 0.03), V(BAT.x + bx - 0.015, top + 0.085, BAT.z + bs * 0.055)], 0.008, M.red(), 14));
    g.add(rod(V(BAT.x - 0.02, top - 0.03, BAT.z + bs * 0.088), V(BAT.x - 0.02, top - 0.03, BAT.z + bs * 0.102), 0.006, M.plasticGrey()));  // vent elbow
    part('battery', g);
  }

  // Rear power-distribution / fuse box on the boot side wall above the battery.
  {
    const g = new T.Group(), rs = LAYOUT.rearFuseBoxSide;
    const x = -1.945, y = 0.575, z = rs * 0.650;
    g.add(at(rbox(0.250, 0.130, 0.042, 0.008, M.plastic()), x, y, z));
    g.add(at(rbox(0.230, 0.110, 0.006, 0.002, M.plasticGrey()), x, y, z - rs * 0.022));
    for (let r = 0; r < 4; r++) fuseRow(g, V(x - 0.098, y + 0.040 - r * 0.024, z - rs * 0.027), V(0.0165, 0, 0), r < 3 ? 13 : 7, [0.010, 0.016, 0.008], r);
    for (let i = 0; i < 3; i++) g.add(at(rbox(0.026, 0.024, 0.022, 0.003, M.plasticGrey()), x + 0.030 + i * 0.032, y - 0.036, z - rs * 0.030)); // relays
    g.add(at(rbox(0.030, 0.020, 0.018, 0.004, M.red()), x + 0.115, y + 0.070, z - rs * 0.008));                           // B+ stud cover
    part('fusebox_rear', g);
  }

  // Front fuse carrier behind the glovebox.
  {
    const g = new T.Group(), fs = LAYOUT.frontFuseBoxSide;
    const x = 0.615, y = 0.585, z = fs * 0.525;
    g.add(at(rbox(0.045, 0.120, 0.210, 0.008, M.plastic()), x, y, z));
    g.add(at(rbox(0.006, 0.104, 0.194, 0.002, M.plasticGrey()), x - 0.023, y, z));
    for (let r = 0; r < 4; r++) fuseRow(g, V(x - 0.028, y + 0.038 - r * 0.024, z - 0.082), V(0, 0, 0.0165), r < 3 ? 11 : 6, [0.008, 0.016, 0.010], r + 1);
    for (let i = 0; i < 2; i++) g.add(at(rbox(0.022, 0.024, 0.026, 0.003, M.plasticGrey()), x - 0.032, y - 0.034, z + 0.030 + i * 0.034));
    g.add(tube([V(x + 0.02, y + 0.055, z), V(x + 0.05, y + 0.10, z + fs * 0.03), V(x + 0.09, y + 0.11, z + fs * 0.05)], 0.010, M.plastic(), 12)); // loom
    part('fusebox_front', g);
  }

  // OBD-II diagnostic socket under the dash in the driver's footwell, by the door.
  {
    const g = new T.Group(), os = LAYOUT.obdPortSide;
    const x = 0.520, y = 0.500, z = os * 0.690;
    const sock = new T.Group();
    sock.add(rbox(0.052, 0.024, 0.026, 0.004, M.plastic()));                                      // 16-pin D-shaped shell
    sock.add(at(rbox(0.044, 0.004, 0.018, 0.001, M.blue()), 0, -0.011, 0));
    for (let r = 0; r < 2; r++) for (let i = 0; i < 8; i++) {
      sock.add(at(mesh(new T.BoxGeometry(0.0026, 0.006, 0.0016), M.chrome()), -0.0175 + i * 0.005, -0.012, (r - 0.5) * 0.008));
    }
    sock.add(at(rbox(0.070, 0.006, 0.040, 0.002, M.plasticGrey()), 0, 0.014, 0));                 // mounting flange
    sock.add(at(rbox(0.058, 0.010, 0.034, 0.003, M.plasticGrey()), 0.004, -0.019, 0.004));        // hinged cover, open
    sock.children[sock.children.length - 1].rotation.z = 0.9;
    sock.children[sock.children.length - 1].position.set(0.040, -0.030, 0);
    sock.position.set(x, y, z); sock.rotation.z = -0.35;                                          // faces down and slightly back
    g.add(sock);
    g.add(tube([V(x + 0.005, y + 0.014, z), V(x + 0.04, y + 0.06, z - os * 0.01), V(x + 0.10, y + 0.08, z - os * 0.03)], 0.006, M.plastic(), 10));
    part('obd_port', g);
  }

  // ------------------------------------------------------------------ cabin: seats
  const FLOOR = DIM.cabinFloorY, DS = LAYOUT.driverSide;
  const SEAT_Z = 0.370, HIP_X = -0.120;

  // Front sport seat: cushion with thigh bolsters, reclined backrest with side bolsters, headrest.
  function frontSeat(z) {
    const g = new T.Group();
    for (const s of [-1, 1]) g.add(at(rbox(0.50, 0.025, 0.035, 0.006, M.steel()), HIP_X + 0.11, FLOOR + 0.020, z + s * 0.150));  // rails
    g.add(at(rbox(0.46, 0.115, 0.33, 0.030, M.plastic()), HIP_X + 0.105, FLOOR + 0.105, z));                                     // base shell
    const cush = new T.Group();
    cush.add(at(rbox(0.50, 0.105, 0.36, 0.040, M.leather()), 0.24, 0.0, 0));
    cush.add(at(rbox(0.13, 0.085, 0.34, 0.035, M.leather()), 0.475, -0.012, 0));                                                 // thigh extension
    for (const s of [-1, 1]) cush.add(at(rbox(0.47, 0.105, 0.090, 0.040, M.cloth()), 0.24, 0.028, s * 0.205));                   // bolsters
    cush.position.set(HIP_X - 0.135, FLOOR + 0.215, z); cush.rotation.z = 0.10;
    g.add(cush);
    const back = new T.Group();
    back.add(at(rbox(0.095, 0.60, 0.36, 0.040, M.leather()), 0, 0.31, 0));
    back.add(at(rbox(0.060, 0.50, 0.40, 0.028, M.plastic()), -0.040, 0.30, 0));                                                  // back shell
    for (const s of [-1, 1]) {
      back.add(at(rbox(0.150, 0.44, 0.085, 0.040, M.cloth()), 0.040, 0.27, s * 0.205));                                          // side bolsters
      back.add(at(rbox(0.110, 0.16, 0.085, 0.038, M.cloth()), 0.020, 0.53, s * 0.185));                                          // shoulder wings
      back.add(rod(V(0.0, 0.60, s * 0.060), V(0.004, 0.68, s * 0.060), 0.006, M.chrome(), undefined, 8));                        // headrest posts
    }
    back.add(at(rbox(0.095, 0.165, 0.250, 0.042, M.leather()), 0.016, 0.725, 0));                                                // headrest
    back.position.set(HIP_X - 0.130, FLOOR + 0.245, z); back.rotation.z = 0.36;
    g.add(back);
    g.add(at(cylZ(0.035, 0.030, M.plastic(), 16), HIP_X - 0.125, FLOOR + 0.215, z + Math.sign(z) * 0.235));                      // recline hinge cover
    // belt buckle on the tunnel side
    g.add(at(rbox(0.030, 0.090, 0.022, 0.006, M.plastic()), HIP_X - 0.06, FLOOR + 0.24, z - Math.sign(z) * 0.240));
    g.add(at(rbox(0.032, 0.022, 0.024, 0.004, M.red()), HIP_X - 0.052, FLOOR + 0.292, z - Math.sign(z) * 0.240));
    return g;
  }
  part('seat_driver', frontSeat(DS * SEAT_Z));
  part('seat_passenger', frontSeat(-DS * SEAT_Z));

  // Rear bench: two outer seats and a narrower centre section, backrest and three headrests.
  {
    const g = new T.Group();
    // The cushion is thin: the fuel tank sits right under it, and the rear third steps up over the axle.
    const cx = -0.995, cy = 0.4975;
    for (const s of [-1, 1]) {
      g.add(at(rbox(0.350, 0.095, 0.435, 0.040, M.leather()), cx, cy, s * 0.395));
      g.add(at(rbox(0.320, 0.085, 0.060, 0.030, M.cloth()), cx, cy + 0.010, s * 0.165));
    }
    g.add(at(rbox(0.340, 0.085, 0.300, 0.036, M.leather()), cx - 0.005, cy + 0.010, 0));
    g.add(at(rbox(0.215, 0.040, 1.230, 0.016, M.leather()), -1.243, 0.535, 0));
    const back = new T.Group();
    for (const s of [-1, 1]) {
      back.add(at(rbox(0.110, 0.580, 0.435, 0.045, M.leather()), 0, 0.29, s * 0.395));
      back.add(at(rbox(0.085, 0.125, 0.215, 0.036, M.leather()), 0.012, 0.618, s * 0.395));                                      // outer headrests
    }
    back.add(at(rbox(0.105, 0.560, 0.330, 0.040, M.leather()), 0.006, 0.285, 0));                                                // centre / armrest
    back.add(at(rbox(0.020, 0.300, 0.300, 0.008, M.cloth()), 0.060, 0.230, 0));
    back.add(at(rbox(0.075, 0.095, 0.190, 0.030, M.leather()), 0.008, 0.605, 0));                                                // centre headrest
    back.position.set(-1.315, 0.500, 0); back.rotation.z = 0.42;
    g.add(back);
    if (ctx.shape.rearSeat) g.position.set(...ctx.shape.rearSeat, 0);      // a short cab: move the bench forward
    part('seat_rear', g);
  }

  // ------------------------------------------------------------------ cabin: controls
  // A group whose local axes face the driver: x = car's right, y = up the wheel face,
  // z = toward the driver, tilted back by `tilt` radians from vertical.
  function facingDriver(pos, tilt) {
    const g = new T.Group(), c = Math.cos(tilt), s = Math.sin(tilt);
    g.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(V(0, 0, 1), V(s, c, 0), V(-c, s, 0)));
    g.position.copy(pos);
    return g;
  }
  const COL_TILT = 0.40;
  const WHEEL_C = V(0.365, 0.735, DS * SEAT_Z);
  const CT = 0.455;                                      // top of the centre console

  // Three-spoke sport steering wheel on its column.
  {
    const g = new T.Group(), w = facingDriver(WHEEL_C, COL_TILT), fwd = V(0, 0, 1);
    w.add(mesh(new T.TorusGeometry(0.183, 0.0165, 12, 56), M.leather()));
    for (const s of [-1, 1]) {
      w.add(bar(V(s * 0.050, -0.004, -0.034), V(s * 0.172, -0.010, -0.004), 0.040, 0.016, fwd, M.plastic(), 0.005));           // side spokes
      w.add(at(rbox(0.050, 0.028, 0.006, 0.002, M.plasticGrey()), s * 0.098, -0.006, -0.012));                                 // button pads
      w.add(rod(V(s * 0.055, 0.0, -0.125), V(s * 0.185, 0.018, -0.090), 0.008, M.plastic(), undefined, 8));                    // column stalks
    }
    w.add(bar(V(0, -0.045, -0.034), V(0, -0.172, -0.004), 0.044, 0.016, fwd, M.plastic(), 0.005));                             // lower spoke
    w.add(at(rbox(0.030, 0.050, 0.004, 0.0015, M.chrome()), 0, -0.125, -0.006));
    w.add(at(rbox(0.130, 0.110, 0.050, 0.020, M.plastic()), 0, -0.004, -0.045));                                               // hub
    w.add(at(rbox(0.120, 0.095, 0.130, 0.020, M.plastic()), 0, -0.004, -0.125));                                               // column shroud
    g.add(w);
    const a = V(Math.cos(COL_TILT), -Math.sin(COL_TILT), 0);
    g.add(rod(WHEEL_C.clone().addScaledVector(a, 0.17), WHEEL_C.clone().addScaledVector(a, 0.385), 0.024, M.steel(), undefined, 14));  // column tube
    part('steering_wheel', g);
  }

  // Instrument cluster: hooded binnacle with two round dials and a small display between them.
  {
    const g = new T.Group(), k = facingDriver(V(0.565, 0.800, DS * SEAT_Z), 0.25);
    k.add(at(rbox(0.335, 0.135, 0.100, 0.030, M.plastic()), 0, 0, -0.052));
    k.add(at(rbox(0.365, 0.022, 0.150, 0.010, M.plastic()), 0, 0.078, -0.030));                                                // hood
    for (const s of [-1, 1]) {
      const face = mesh(new T.CircleGeometry(0.056, 36), M.screen()); face.position.set(s * 0.083, -0.004, 0.0005); k.add(face);
      k.add(at(mesh(new T.TorusGeometry(0.057, 0.004, 8, 40), M.chrome()), s * 0.083, -0.004, 0.002));
      for (let i = 0; i <= 8; i++) {                                                                                           // scale marks
        const an = Math.PI * 1.25 - i * Math.PI * 1.5 / 8;
        const t = mesh(new T.BoxGeometry(0.010, 0.002, 0.001), M.white());
        t.position.set(s * 0.083 + Math.cos(an) * 0.046, -0.004 + Math.sin(an) * 0.046, 0.0012); t.rotation.z = an; k.add(t);
      }
      const an = s < 0 ? 2.3 : 3.5, needle = mesh(new T.BoxGeometry(0.044, 0.003, 0.002), M.red());
      needle.position.set(s * 0.083 + Math.cos(an) * 0.020, -0.004 + Math.sin(an) * 0.020, 0.003); needle.rotation.z = an; k.add(needle);
      k.add(at(cylZ(0.007, 0.006, M.plastic(), 12), s * 0.083, -0.004, 0.003));
    }
    k.add(at(rbox(0.046, 0.070, 0.002, 0.0008, M.screen()), 0, -0.010, 0.001));
    g.add(k);
    part('cluster', g);
  }

  // Infotainment: freestanding screen on the dash and the rotary controller on the console.
  {
    const g = new T.Group();
    const scr = new T.Group();
    scr.add(rbox(0.016, 0.100, 0.250, 0.005, M.plastic()));
    scr.add(at(rbox(0.002, 0.082, 0.226, 0.0008, M.screen()), -0.0085, 0, 0));
    scr.add(at(rbox(0.030, 0.034, 0.120, 0.008, M.plastic()), 0.010, -0.058, 0));                                              // foot
    scr.position.set(0.478, 0.936, 0); scr.rotation.z = 0.16;
    g.add(scr);
    const cx = -0.105, cz = DS * 0.046;
    g.add(at(rbox(0.110, 0.010, 0.088, 0.004, M.plasticGrey()), cx, CT + 0.004, cz));
    g.add(rod(V(cx, CT + 0.008, cz), V(cx, CT + 0.032, cz), 0.027, M.plastic(), 0.025, 28));                                   // knob
    g.add(rod(V(cx, CT + 0.008, cz), V(cx, CT + 0.014, cz), 0.030, M.chrome(), undefined, 28));
    g.add(rod(V(cx, CT + 0.032, cz), V(cx, CT + 0.034, cz), 0.021, M.plasticGrey(), undefined, 24));                           // touch pad
    for (const [dx, dz] of [[0.040, -0.026], [0.040, 0.026], [-0.040, -0.026], [-0.040, 0.026], [0.046, 0]]) {
      g.add(at(rbox(0.018, 0.005, 0.022, 0.002, M.plastic()), cx + dx, CT + 0.010, cz + dz));                                  // menu buttons
    }
    part('infotainment', g);
  }

  // Gear selector.
  {
    const g = new T.Group(), x = 0.125, z = -DS * 0.015;
    g.add(at(rbox(0.175, 0.008, 0.090, 0.003, M.plasticGrey()), x, CT + 0.003, z));
    g.add(rod(V(x, CT + 0.004, z), V(x - 0.006, CT + 0.060, z), 0.030, M.leather(), 0.016, 18));                               // gaiter
    const knob = new T.Group();
    knob.add(rbox(0.118, 0.046, 0.050, 0.019, M.plastic()));
    knob.add(at(rbox(0.090, 0.004, 0.030, 0.0015, M.chrome()), 0.004, 0.0235, 0));
    knob.add(at(rbox(0.020, 0.008, 0.022, 0.003, M.plasticGrey()), -0.046, 0.022, 0));                                         // P button
    knob.add(at(rbox(0.024, 0.016, 0.006, 0.002, M.plasticGrey()), 0.020, 0.0, DS * 0.026));                                   // unlock button, driver's side
    knob.position.set(x - 0.004, CT + 0.084, z); knob.rotation.z = 0.22;
    g.add(knob);
    for (let i = 0; i < 3; i++) g.add(at(rbox(0.022, 0.004, 0.014, 0.001, M.plastic()), x - 0.045 + i * 0.030, CT + 0.008, z - DS * 0.036));  // drive-mode keys
    part('gear_selector', g);
  }

  // Manual handbrake lever on the console (works the rear drum-in-hat brakes by cable).
  {
    const g = new T.Group(), z = -DS * 0.062;
    const a = V(-0.275, CT + 0.012, z), b = V(-0.020, CT + 0.062, z), d = b.clone().sub(a);
    g.add(rod(a, a.clone().addScaledVector(d, 0.50), 0.011, M.steel(), undefined, 12));
    g.add(rod(a.clone().addScaledVector(d, 0.42), a.clone().addScaledVector(d, 0.95), 0.0175, M.leather(), 0.016, 16));        // grip
    g.add(rod(a.clone().addScaledVector(d, 0.95), a.clone().addScaledVector(d, 1.0), 0.010, M.chrome(), undefined, 12));       // release button
    g.add(at(rbox(0.090, 0.030, 0.044, 0.010, M.leather()), a.x + 0.020, CT + 0.012, z));                                      // gaiter
    g.add(tube([V(a.x - 0.01, CT - 0.02, z), V(a.x - 0.12, CT - 0.045, z * 0.8), V(a.x - 0.28, 0.405, z * 0.5)], 0.004, M.steelBare(), 12)); // cable
    part('handbrake', g);
  }

  // Heater / air-conditioning unit inside the dash centre, with the blower on the passenger side.
  const CS = LAYOUT.cabinFilterSide;
  {
    const g = new T.Group();
    g.add(at(rbox(0.215, 0.270, 0.350, 0.030, M.plasticGrey()), 0.605, 0.645, 0));                                             // air-mix case
    g.add(at(rbox(0.060, 0.210, 0.300, 0.010, M.alloy()), 0.690, 0.655, 0));                                                   // evaporator / heater core
    for (let i = 0; i < 9; i++) g.add(at(mesh(new T.BoxGeometry(0.004, 0.19, 0.28), M.steelBare()), 0.662 + i * 0.007, 0.655, 0)); // fins
    g.add(at(rbox(0.080, 0.070, 0.260, 0.020, M.plasticGrey()), 0.545, 0.800, 0));                                             // face-vent duct
    for (const s of [-1, 1]) {
      g.add(at(rbox(0.110, 0.085, 0.090, 0.020, M.plasticGrey()), 0.555, 0.470, s * 0.240));                                   // footwell outlets
      g.add(at(rbox(0.070, 0.100, 0.060, 0.020, M.plasticGrey()), 0.565, 0.530, s * 0.200));
      g.add(rod(V(0.700, 0.600 + s * 0.02, -CS * (0.10 + s * 0.022)), V(0.745, 0.600 + s * 0.02, -CS * (0.10 + s * 0.022)), 0.008, M.alloy())); // pipes to the bulkhead
    }
    g.add(rod(V(0.615, 0.465, CS * 0.300), V(0.615, 0.560, CS * 0.300), 0.095, M.plastic(), undefined, 28));                   // blower scroll
    g.add(rod(V(0.615, 0.405, CS * 0.300), V(0.615, 0.465, CS * 0.300), 0.042, M.steel(), undefined, 18));                     // blower motor
    g.add(at(rbox(0.190, 0.100, 0.215, 0.018, M.plasticGrey()), 0.615, 0.610, CS * 0.305));                                    // intake housing
    g.add(at(rbox(0.050, 0.050, 0.022, 0.005, M.plastic()), 0.540, 0.620, -CS * 0.186));                                       // flap motor
    part('hvac', g);
  }

  // Cabin microfilter: flat pleated cartridge on top of the blower intake.
  {
    const g = new T.Group(), f = new T.Group();
    f.add(rbox(0.200, 0.030, 0.245, 0.004, M.plastic()));
    f.add(at(mesh(new T.BoxGeometry(0.186, 0.004, 0.231), M.filter()), 0, 0.014, 0));
    for (let i = 0; i < 15; i++) f.add(at(mesh(new T.BoxGeometry(0.184, 0.007, 0.006), M.filter()), 0, 0.018, -0.108 + i * 0.0154));  // pleats
    f.position.set(0.612, 0.682, CS * 0.312); f.rotation.z = -0.10;
    g.add(f);
    part('cabin_filter', g);
  }

  // Airbags, shown as markers: driver (wheel hub), passenger (dash top), two head curtains.
  {
    const g = new T.Group();
    const pad = facingDriver(WHEEL_C, COL_TILT);
    pad.add(at(rbox(0.118, 0.092, 0.024, 0.011, M.airbag()), 0, -0.004, -0.012));
    g.add(pad);
    const pas = new T.Group();
    pas.add(rbox(0.170, 0.008, 0.300, 0.003, M.airbag()));
    pas.add(at(rbox(0.110, 0.060, 0.250, 0.015, M.airbag()), 0.005, -0.036, 0));                                               // inflator module
    pas.position.set(0.615, 0.894, -DS * SEAT_Z); pas.rotation.z = 0.10;
    g.add(pas);
    for (const s of [-1, 1]) {
      const pts = [];
      for (let i = 0; i <= 12; i++) {
        const x = 0.06 - i * (1.44 / 12);
        pts.push(V(x, profile.roofY(x) - 0.092 + 0.022 * Math.sin(Math.PI * i / 12), s * (0.515 - 0.02 * Math.abs(x + 0.6))));
      }
      g.add(tube(pts, 0.013, M.airbag(), 48));
      const e = pts[pts.length - 1];
      g.add(rod(V(e.x - 0.01, e.y - 0.005, e.z), V(e.x - 0.11, e.y - 0.065, e.z), 0.017, M.steelBare(), undefined, 12));       // gas generator
    }
    part('airbags', g);
  }

  // ------------------------------------------------------------------ cabin: plain trim (not clickable)
  // Kept thin and open on purpose: trim stays solid in x-ray mode, so it must not
  // box in the parts that live behind the dash, in the tunnel or under the boot.
  const interior = { system: 'interior' };
  const UP = V(0, 1, 0);

  // Dashboard: a top pad, a short fascia lip (cut away in front of the instruments) and a centre strip.
  {
    const g = new T.Group(); g.name = 'dashboard';
    // d = distance toward the driver's side; the top pad is notched around the instrument binnacle
    for (const [d0, d1, x0, x1] of [[-0.710, 0.170, 0.440, 0.790], [0.570, 0.710, 0.440, 0.790], [0.170, 0.570, 0.690, 0.790]]) {
      const top = rbox(x1 - x0, 0.020, d1 - d0, 0.008, M.plastic());
      top.position.set((x0 + x1) / 2, 0.873 + ((x0 + x1) / 2 - 0.615) * 0.10, DS * (d0 + d1) / 2); top.rotation.z = 0.10; g.add(top);
    }
    for (const [d0, d1] of [[-0.710, 0.165], [0.575, 0.710]]) {
      g.add(at(rbox(0.024, 0.085, d1 - d0, 0.009, M.plastic()), 0.448, 0.818, DS * (d0 + d1) / 2));
    }
    g.add(at(rbox(0.020, 0.135, 0.240, 0.006, M.plasticGrey()), 0.452, 0.712, 0));    // centre vents / radio strip
    for (const d of [-0.620, -0.115, 0.115, 0.640]) g.add(at(rbox(0.006, 0.045, 0.090, 0.002, M.steel()), 0.436, 0.822 - (Math.abs(d) < 0.2 ? 0.075 : 0), DS * d));  // air vents
    g.add(at(rbox(0.020, 0.012, 0.700, 0.004, M.alloy()), 0.440, 0.776, -DS * 0.300));  // trim strip
    trim(g, interior);
  }

  // Centre console: just the top surface and armrest, open underneath for the tunnel.
  {
    const g = new T.Group(); g.name = 'console';
    const line = [[0.455, 0.640], [0.400, 0.500], [0.290, CT], [-0.240, CT], [-0.265, 0.540], [-0.630, 0.540], [-0.690, 0.430]];
    for (let i = 0; i < line.length - 1; i++) {
      const a = V(line[i][0], line[i][1] - 0.004, 0), b = V(line[i + 1][0], line[i + 1][1] - 0.004, 0);
      g.add(bar(a, b, 0.215, 0.008, UP, M.plastic()));
    }
    for (const s of [-1, 1]) {                                                         // short side skirts
      g.add(bar(V(0.400, 0.470, s * 0.106), V(-0.250, CT - 0.030, s * 0.106), 0.006, 0.060, UP, M.plastic()));
      g.add(bar(V(-0.250, 0.495, s * 0.106), V(-0.660, 0.495, s * 0.106), 0.006, 0.090, UP, M.plastic()));
    }
    g.add(at(rbox(0.340, 0.034, 0.200, 0.014, M.leather()), -0.450, 0.556, 0));         // armrest lid
    for (const s of [-1, 1]) g.add(rod(V(0.335, CT + 0.012, s * 0.045), V(0.335, CT + 0.022, s * 0.045), 0.037, M.plasticGrey(), undefined, 20));  // cup holders
    trim(g, interior);
  }

  // Cabin floor pan either side of the tunnel, with the toe boards.
  {
    const g = new T.Group(); g.name = 'floor';
    for (const s of [-1, 1]) {
      g.add(at(mesh(new T.BoxGeometry(1.20, 0.010, 0.495), M.carpet()), 0.000, FLOOR - 0.005, s * 0.4875));
      g.add(bar(V(0.600, FLOOR - 0.005, s * 0.505), V(0.735, 0.370, s * 0.505), 0.460, 0.010, UP, M.carpet()));
    }
    trim(g, interior);
  }

  // Parcel shelf under the rear window.
  {
    const g = new T.Group(); g.name = 'parcel_shelf';
    g.add(at(rbox(0.400, 0.014, 1.160, 0.005, M.cloth()), -1.745, 0.984, 0));
    for (const s of [-1, 1]) g.add(rod(V(-1.76, 0.991, s * 0.40), V(-1.76, 0.994, s * 0.40), 0.060, M.plastic(), undefined, 20));   // speaker grilles
    if (ctx.shape.parcelShelf) trim(g, interior);
  }

  // Boot floor panel. The wells either side stay open (battery on one side).
  {
    const g = new T.Group(); g.name = 'boot_floor';
    g.add(at(rbox(0.730, 0.006, 0.840, 0.002, M.carpet()), -1.925, DIM.bootFloorY + 0.005, 0));
    g.add(at(rbox(0.060, 0.006, 0.120, 0.002, M.plastic()), -2.230, DIM.bootFloorY + 0.009, 0));   // lift handle
    trim(g, interior);
  }

  // Pedals (automatic: wide brake pedal and floor-hinged accelerator) and the footrest.
  {
    const g = new T.Group(); g.name = 'pedals';
    const bz = DS * 0.385, az = DS * 0.530, rz = DS * 0.285;
    g.add(bar(V(0.585, 0.335, bz), V(0.610, 0.385, bz), 0.105, 0.012, V(-1, 0.4, 0), M.rubberBoot(), 0.004));     // brake pad
    g.add(rod(V(0.600, 0.360, bz), V(0.690, 0.560, bz), 0.008, M.steel(), undefined, 8));
    g.add(bar(V(0.600, FLOOR + 0.010, az), V(0.665, 0.370, az), 0.050, 0.012, V(-1, 0.3, 0), M.plastic(), 0.004)); // accelerator
    g.add(bar(V(0.610, FLOOR + 0.020, rz), V(0.690, 0.330, rz), 0.085, 0.010, V(-1, 0.3, 0), M.plastic(), 0.004)); // footrest
    trim(g, interior);
  }
}
