// Small geometry helpers shared by the builders: boxes, cylinders, pipes and their materials.
// Metres. Every material call returns a fresh instance, because the viewer tints parts one by one.

export function kit(THREE) {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const UP = V(0, 1, 0);

  // A fresh material every call: the viewer tints parts through `emissive`.
  const std = (color, metalness, roughness, extra) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
  const M = {
    alu: () => std(0xb9bec4, 0.6, 0.5),
    aluDark: () => std(0x8d9299, 0.6, 0.55),
    castIron: () => std(0x5b5450, 0.55, 0.7),
    steel: () => std(0x9a9189, 0.7, 0.45),        // exhaust: warm grey
    steelBright: () => std(0xd0d0cc, 0.85, 0.25),
    steelDark: () => std(0x4a4c50, 0.7, 0.5),
    plastic: () => std(0x1b1c1f, 0.1, 0.65),
    plasticGrey: () => std(0x34373c, 0.1, 0.7),
    rubber: () => std(0x101012, 0.0, 0.9),
    copper: () => std(0xb5703a, 0.8, 0.4),
    red: () => std(0xc4161c, 0.1, 0.5),
    blue: () => std(0x1c5fd0, 0.1, 0.5),
    yellow: () => std(0xe8c21a, 0.1, 0.5),
    green: () => std(0x2f8f4e, 0.1, 0.5),
    tank: () => std(0xe9e6d8, 0.0, 0.45, { transparent: true, opacity: 0.6 }),
    fluid: (c) => std(c, 0.0, 0.4, { transparent: true, opacity: 0.75 }),
  };

  function add(parent, geo, material) {
    const m = new THREE.Mesh(geo, material);
    parent.add(m);
    return m;
  }

  // Box with every edge rounded, centred at (cx, cy, cz).
  function rboxGeo(w, h, d, r) {
    const b = Math.max(0.0005, Math.min(r, w / 2 - 0.0005, h / 2 - 0.0005, d / 2 - 0.0005));
    const hw = w / 2 - b, hh = h / 2 - b;
    const s = new THREE.Shape();
    s.moveTo(-hw, -hh); s.lineTo(hw, -hh); s.lineTo(hw, hh); s.lineTo(-hw, hh); s.closePath();
    const geo = new THREE.ExtrudeGeometry(s, {
      depth: d - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 3, curveSegments: 4,
    });
    geo.translate(0, 0, -(d - 2 * b) / 2);
    return geo;
  }
  function rbox(parent, material, cx, cy, cz, w, h, d, r = 0.008) {
    const m = add(parent, rboxGeo(w, h, d, r), material);
    m.position.set(cx, cy, cz);
    return m;
  }
  // Box given by its extents: [x0, x1], [y0, y1], [z0, z1].
  function ebox(parent, material, xr, yr, zr, r = 0.008) {
    return rbox(parent, material, (xr[0] + xr[1]) / 2, (yr[0] + yr[1]) / 2, (zr[0] + zr[1]) / 2,
      Math.abs(xr[1] - xr[0]), Math.abs(yr[1] - yr[0]), Math.abs(zr[1] - zr[0]), r);
  }

  // Cylinder (or cone, with r2) from point a to point b.
  function cyl(parent, material, a, b, r, r2 = r, seg = 24) {
    const dir = b.clone().sub(a), len = dir.length();
    const m = add(parent, new THREE.CylinderGeometry(r2, r, len, seg), material);
    m.position.copy(a).addScaledVector(dir, 0.5);
    m.quaternion.setFromUnitVectors(UP, dir.normalize());
    return m;
  }
  // Disc/pulley: a short cylinder centred at c with its axis along `axis`.
  function disc(parent, material, c, axis, r, thick, seg = 28) {
    const h = axis.clone().normalize().multiplyScalar(thick / 2);
    return cyl(parent, material, c.clone().sub(h), c.clone().add(h), r, r, seg);
  }
  // Solid of revolution along a->b. `prof` = [[distance along the axis, radius], ...].
  function revolve(parent, material, a, b, prof, seg = 28) {
    const dir = b.clone().sub(a).normalize();
    const pts = prof.map((p) => new THREE.Vector2(Math.max(p[1], 0.0001), p[0]));
    const m = add(parent, new THREE.LatheGeometry(pts, seg), material);
    m.position.copy(a);
    m.quaternion.setFromUnitVectors(UP, dir);
    return m;
  }
  // Round pipe/hose through a list of points.
  function tube(parent, material, pts, r, seg = 10, tension = 0.5) {
    const c = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', tension);
    return add(parent, new THREE.TubeGeometry(c, Math.max(8, pts.length * 10), r, seg, false), material);
  }
  function sphere(parent, material, c, r, sx = 1, sy = 1, sz = 1) {
    const m = add(parent, new THREE.SphereGeometry(r, 20, 14), material);
    m.position.copy(c); m.scale.set(sx, sy, sz);
    return m;
  }
  function torus(parent, material, c, axis, R, r) {
    const m = add(parent, new THREE.TorusGeometry(R, r, 10, 28), material);
    m.position.copy(c);
    m.quaternion.setFromUnitVectors(V(0, 0, 1), axis.clone().normalize());
    return m;
  }
  const group = (name) => { const g = new THREE.Group(); g.name = name; return g; };

  // Convex hull of 2D points (monotone chain): the path of a belt round its pulleys.
  function hull2(pts) {
    const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
    for (let i = p.length - 1; i >= 0; i--) {
      const q = p[i];
      while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop();
      up.push(q);
    }
    lo.pop(); up.pop();
    return lo.concat(up);
  }

  // Flat plate in the YZ plane from a 2D outline [(-z, y)], extruded forward (+X) from x0.
  function plateYZ(parent, material, shape, x0, depth) {
    const m = add(parent, new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 40 }), material);
    m.rotation.y = Math.PI / 2;
    m.position.x = x0;
    return m;
  }

  return { V, UP, std, M, add, rboxGeo, rbox, ebox, cyl, disc, revolve, tube, sphere, torus, group, hull2, plateYZ };
}
