// Modifications on the 3D view: turns a list of { slot, look, colour } into shapes and materials, and takes them
// off again. A look is plain data, checked by garage/mods.py (`mod guide` explains it):
//
//   colour + finish      recolours the slot's own pieces (paint, grille, mirror caps, calipers …)
//   generator + numbers  a built-in shape: wheel, spoiler, splitter, skirts, diffuser, tips; silencer, screen, guards, luggage
//   drop_front, _rear    lowers the body, in millimetres          vlt   window film, percent of light let through
//   shapes               a model written as data                  model an uploaded .glb file
//
// Nothing here is measured for one model. Body parts are found by sending rays at whatever body is on screen, and sizes come
// from `place`, which car3d.js and moto3d.js fill in for this vehicle:
//   wheels   [{ part, x, z, side, front, tyreRadius, tyreWidth, rimRadius }]     bike  true for two wheels in line
//   nose, tail, floor, width, height, style                                      anchors  points set by moto3d/build.js
import { tyre as tyreSize } from './car3d/fit.js';

const TAU = Math.PI * 2;
const HOST = { front_lip: ['bumper_front'], side_skirts: ['underbody'], rear_spoiler: ['boot'], rear_diffuser: ['bumper_rear'], exhaust: ['exhaust_rear', 'exhaust'],
  grille: ['grille'], roof: ['roof'], bonnet: ['bonnet'], screen: ['bodywork', 'headlight'], seat: ['seat'], handlebar: ['handlebar'], guards: ['frame'], luggage: ['fender_rear', 'frame'] };
const FINISH = {
  gloss: [0.05, 0.22, 1, 0.04], metallic: [0.45, 0.32, 1, 0.035], satin: [0.35, 0.42, 0.3, 0.45], matte: [0.05, 0.8, 0, 0], carbon: [0.25, 0.4, 1, 0.05],
  chrome: [1, 0.08, 0, 0], machined: [0.9, 0.28, 0.4, 0.1], plastic: [0, 0.75, 0, 0], rubber: [0, 0.95, 0, 0], glow: [0, 0.3, 0, 0],
};
const KEPT = ['metalness', 'roughness', 'clearcoat', 'clearcoatRoughness', 'opacity', 'emissiveIntensity', 'onBeforeCompile', 'customProgramCacheKey'];

export function createMods({ THREE: T, car, body, parts, trims, materials, paintMats, adopt, paint, place }) {
  const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
  const move = (x, y, z) => new T.Matrix4().makeTranslation(x, y, z);
  const smooth = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
  const lerp = (a, b, t) => a + (b - a) * t;
  const list = (x) => (Array.isArray(x) ? x : [x]);
  const rad = (d) => ((d || 0) * Math.PI) / 180;
  let added = [], hidden = [], saved = new Map(), token = 0;
  let pipes = null;                                             // how far from the middle the fitted exhaust tips start

  // ------------------------------------------------------------ materials
  // Carbon: a twill drawn from the position on the part, since the shapes have no texture coordinates.
  const weave = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWeave;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWeave = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWeave;').replace('#include <color_fragment>', `#include <color_fragment>
      { vec2 q = vec2(vWeave.x + vWeave.y, vWeave.z + vWeave.y * 0.5) * 190.0; float t = mod(floor(q.x) + floor(q.y), 4.0);
        float far = smoothstep(0.35, 1.2, max(fwidth(q.x), fwidth(q.y))); diffuseColor.rgb *= mix(t < 2.0 ? 0.55 : 1.9, 1.15, far); }`);
  };
  const weaveKey = () => 'weave';
  function applyFinish(mat, finish) {
    const f = FINISH[finish] || FINISH.gloss;
    ['metalness', 'roughness', 'clearcoat', 'clearcoatRoughness'].forEach((k, i) => { if (k in mat) mat[k] = f[i]; });
    if (finish === 'carbon') { mat.onBeforeCompile = weave; mat.customProgramCacheKey = weaveKey; } else { delete mat.onBeforeCompile; delete mat.customProgramCacheKey; }
    mat.needsUpdate = true;
  }
  function make(colour, finish) {
    if (colour === 'body' && finish === 'carbon') colour = '#15171a';
    if (colour === 'body') return materials.paint;             // follows the paint, whatever it is
    const m = new T.MeshPhysicalMaterial({ color: colour || '#111316', side: T.DoubleSide });
    m.userData.finish = finish || 'gloss';
    if (finish === 'glow') { m.emissive = new T.Color(colour || '#ffffff'); m.emissiveIntensity = 1.6; m.color.multiplyScalar(0.15); }
    return m;
  }

  // ------------------------------------------------------------ geometry
  // Collects triangles per material and gives back one mesh for each: few objects to draw.
  class Kit {
    constructor() { this.slots = new Map(); }
    add(mat, geo, matrix) {
      const g = geo.index ? geo.toNonIndexed() : geo.clone();
      if (matrix) { g.applyMatrix4(matrix); if (matrix.determinant() < 0) flip(g); }
      if (!g.attributes.normal) g.computeVertexNormals();
      let s = this.slots.get(mat);
      if (!s) this.slots.set(mat, s = { pos: [], nor: [], n: 0 });
      s.pos.push(g.attributes.position.array); s.nor.push(g.attributes.normal.array); s.n += g.attributes.position.array.length;
      geo.dispose();
      return this;
    }
    group() {
      const out = new T.Group();
      for (const [mat, s] of this.slots) {
        const pos = new Float32Array(s.n), nor = new Float32Array(s.n);
        let o = 0;
        s.pos.forEach((p, i) => { pos.set(p, o); nor.set(s.nor[i], o); o += p.length; });
        const geo = new T.BufferGeometry();
        geo.setAttribute('position', new T.BufferAttribute(pos, 3));
        geo.setAttribute('normal', new T.BufferAttribute(nor, 3));
        out.add(new T.Mesh(geo, mat));
      }
      return out;
    }
  }
  function flip(g) {                                            // a mirrored copy needs its winding turned round
    for (const a of [g.attributes.position?.array, g.attributes.normal?.array]) {
      if (a) for (let i = 0; i < a.length; i += 9) for (let k = 0; k < 3; k++) { const t = a[i + 3 + k]; a[i + 3 + k] = a[i + 6 + k]; a[i + 6 + k] = t; }
    }
  }
  // A skin over rows of points: rows[i][j]. Without `soft`, each edge of the section keeps a crisp corner.
  function loft(rows, { closed = false, caps = false, soft = false } = {}) {
    const P = [], I = [], n = rows[0].length, last = closed ? n : n - 1;
    if (soft) {
      for (const r of rows) for (const p of r) P.push(p.x, p.y, p.z);
      for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < last; j++) { const a = i * n + j, b = i * n + (j + 1) % n; I.push(a, a + n, b, b, a + n, b + n); }
    } else for (let j = 0; j < last; j++) {
      const base = P.length / 3;
      for (const r of rows) { const a = r[j], b = r[(j + 1) % n]; P.push(a.x, a.y, a.z, b.x, b.y, b.z); }
      for (let i = 0; i < rows.length - 1; i++) { const a = base + i * 2; I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    if (caps) for (const r of [rows[0], rows[rows.length - 1]]) {
      const base = P.length / 3, c = V();
      r.forEach((p) => { P.push(p.x, p.y, p.z); c.add(p); });
      c.divideScalar(n); P.push(c.x, c.y, c.z);
      for (let j = 0; j < n; j++) I.push(base + j, base + (j + 1) % n, base + n);
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals();
    return g;
  }
  const latheZ = (pts, seg = 72) => { const g = new T.LatheGeometry(pts.map((p) => new T.Vector2(p[0], p[1])), seg); g.rotateX(Math.PI / 2); return g; };
  const tube = (pts, r, seg = 10) => new T.TubeGeometry(new T.CatmullRomCurve3(pts), pts.length * 10, r, seg);
  // A turned shape along the line from a to b: profile is [[distance, radius], …].
  function turned(a, b, profile, seg = 40) {
    const g = new T.LatheGeometry(profile.map(([d, r]) => new T.Vector2(r, d)), seg);
    return g.applyQuaternion(new T.Quaternion().setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize())).translate(a.x, a.y, a.z);
  }
  function rounded(x, y, z, r) {                                // a box with soft edges
    r = Math.min(r, x * 0.3, y * 0.3, z * 0.3);
    const b = r * 0.45, w = x / 2 - b, h = y / 2 - b, s = new T.Shape();
    s.moveTo(-w + r, -h); s.lineTo(w - r, -h); s.quadraticCurveTo(w, -h, w, -h + r); s.lineTo(w, h - r); s.quadraticCurveTo(w, h, w - r, h);
    s.lineTo(-w + r, h); s.quadraticCurveTo(-w, h, -w, h - r); s.lineTo(-w, -h + r); s.quadraticCurveTo(-w, -h, -w + r, -h);
    const g = new T.ExtrudeGeometry(s, { depth: z - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 4, curveSegments: 8 });
    return g.translate(0, 0, -z / 2 + b);
  }

  // ------------------------------------------------------------ measuring the body on screen
  const rc = new T.Raycaster();
  // The meshes of these parts, or the whole outer body when the model does not tell them apart.
  function skin(ids) {
    const roots = ids.filter((id) => parts.has(id)).map((id) => parts.get(id).group), out = [];
    for (const r of roots.length ? roots : trims.filter((t) => t.shell).map((t) => t.obj)) r.traverse((m) => { if (m.isMesh && !m.userData.mod) out.push(m); });
    return out;
  }
  function hit(meshes, from, dir, far = 6) {
    rc.set(from, dir.clone().normalize()); rc.near = 0; rc.far = far;
    return rc.intersectObjects(meshes, false)[0]?.point || null;
  }
  function even(pts, passes = 3) {                              // takes the stair-steps out of a measured line
    for (let pass = 0; pass < passes; pass++) {
      const p = pts.map((o) => o.p.clone()), y = pts.map((o) => o.y);
      for (let i = 1; i < pts.length - 1; i++) { pts[i].p.copy(p[i]).multiplyScalar(2).add(p[i - 1]).add(p[i + 1]).divideScalar(4); pts[i].y = (y[i] * 2 + y[i - 1] + y[i + 1]) / 4; }
    }
    return pts;
  }

  // ------------------------------------------------------------ wheels: axle along Z, outboard at +Z, origin mid-rim
  function buildWheel(look, w) {
    const size = tyreSize(look[w.front ? 'tyre_front' : 'tyre_rear'] || look.tyre_front) || w, kit = new Kit(), bike = place.bike;
    const rr = size.rimRadius, r = size.tyreRadius, tw = size.tyreWidth, rw = (tw * (bike ? 0.72 : 0.9)) / 2;
    const main = make(look.colour || '#9b9fa5', look.finish || 'metallic'), face = look.face ? make(look.face, look.face_finish || 'machined') : main;
    const lip = look.lip ? make(look.lip, look.lip_finish || 'machined') : face, dark = make('#17181a', 'satin'), steel = make('#8b8f94', 'machined'), rubber = make('#0c0c0d', 'rubber');
    const h = tw / 2, side = r - rr, crown = bike ? [[r - tw * 0.20, h * 0.86], [r - tw * 0.06, h * 0.5]] : [[r - side * 0.12, h * 0.97], [r - 0.006, h * 0.84], [r - 0.001, h * 0.6]];
    const half = [[rr + 0.002, rw - 0.004], [rr + side * 0.12, rw + 0.002], [rr + side * 0.45, h * 1.02], ...crown];
    kit.add(rubber, latheZ([...half.map(([a, z]) => [a, -z]), [r, 0], ...half.slice().reverse()], 90));
    if (!bike) for (const z of [-0.55, -0.18, 0.18, 0.55]) kit.add(dark, latheZ([[r - 0.0005, z * h - 0.004], [r + 0.0006, z * h], [r - 0.0005, z * h + 0.004]], 90));
    // Barrel with its drop centre, then the outer edge.
    kit.add(main, latheZ([[rr + 0.012, -rw - 0.004], [rr, -rw + 0.006], [rr - 0.004, -rw + 0.03], [rr - 0.022, -rw * 0.45], [rr - 0.022, rw * 0.25], [rr - 0.010, rw - 0.03], [rr - 0.010, rw - 0.012]], 90));
    for (const s of bike ? [-1, 1] : [1]) kit.add(lip, latheZ([[rr - 0.0105, s * (rw - 0.012)], [rr - 0.007, s * (rw + 0.001)], [rr + 0.004, s * (rw + 0.005)], [rr + 0.013, s * (rw + 0.004)], [rr + 0.012, s * (rw - 0.004)]], 90));
    const rimZ = bike ? 0.010 : rw - 0.006, hubZ = bike ? 0.014 : Math.max(0.03, rimZ - (look.concave ?? 30) / 1000), hub = bike ? 0.036 : 0.074;
    const spin = (sub) => { if (look.shapes) buildShapes(sub, look); else spokes(sub, look, { rr, rimZ, hubZ, hub, main, face }); };
    spin(kit);
    if (bike) {                                                 // the same from the other side, round a plain hub
      const twin = new Kit(); if (!look.shapes) spin(twin);
      for (const [mat, s] of twin.slots) s.pos.forEach((p, i) => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(p, 3)); g.setAttribute('normal', new T.BufferAttribute(s.nor[i], 3)); kit.add(mat, g, new T.Matrix4().makeScale(1, 1, -1)); });
      kit.add(main, latheZ([[0.0001, -h * 0.9], [0.030, -h * 0.9], [0.038, -h * 0.5], [0.040, 0], [0.038, h * 0.5], [0.030, h * 0.9], [0.0001, h * 0.9]], 40));
      kit.add(steel, latheZ([[0.0001, -h - 0.05], [0.009, -h - 0.05], [0.009, h + 0.05], [0.0001, h + 0.05]], 16));
    } else {
      kit.add(main, latheZ([[hub + 0.004, 0.0], [hub + 0.006, hubZ - 0.012], [hub, hubZ], [0.034, hubZ], [0.034, hubZ - 0.01]], 60));
      for (let i = 0; i < 5; i++) { const a = Math.PI / 2 + ((i + 0.5) * TAU) / 5; kit.add(steel, new T.CylinderGeometry(0.0085, 0.0095, 0.008, 6).rotateX(Math.PI / 2), move(Math.cos(a) * 0.055, Math.sin(a) * 0.055, hubZ + 0.002)); }
      kit.add(dark, latheZ([[0.034, hubZ - 0.002], [0.0325, hubZ + 0.004], [0.027, hubZ + 0.0055], [0.0001, hubZ + 0.006]], 40));
    }
    return { group: kit.group(), radius: r };
  }
  // One spoke: rounded edges, wider at both ends, hollow behind.
  function spoke(kit, o, a, b, wa, wb, t0 = 0, t1 = 1) {
    const N = 16, front = [], left = [], right = [], back = [], dir = V(b.x - a.x, b.y - a.y, 0), len = dir.length(), across = V(-dir.y / len, dir.x / len, 0);
    for (let i = 0; i <= N; i++) {
      const u = i / N, t = t0 + (t1 - t0) * u, flare = 0.007 * (Math.exp((-u * len) / 0.011) + 1.2 * Math.exp((-(1 - u) * len) / 0.010));
      const w = ((wa + (wb - wa) * u) * (1 - o.waist * Math.sin(Math.PI * u))) / 2 + flare, th = o.depth * (1 - 0.38 * t), c = Math.min(0.004, w * 0.5);
      const z = o.hubZ + (o.rimZ - o.hubZ) * t ** 1.7, x = a.x + (b.x - a.x) * u, y = a.y + (b.y - a.y) * u, at = (q, dz) => V(x + across.x * q, y + across.y * q, z + dz), f = w - c;
      front.push([at(-f, 0), at(0, Math.min(0.0012, w * 0.05)), at(f, 0)]);
      const wall = (g) => [at(g * f, 0), at(g * (f + c * 0.75), -c * 0.35), at(g * w, -c * 1.1), at(g * w * 0.9, -th)];
      right.push(wall(1)); left.push(wall(-1).reverse()); back.push([at(w * 0.9, -th), at(w * 0.45, -th * 0.6), at(-w * 0.45, -th * 0.6), at(-w * 0.9, -th)]);
    }
    kit.add(o.face, loft(front, { soft: true })); for (const r of [left, right]) kit.add(o.main, loft(r, { soft: true })); kit.add(o.main, loft(back));
  }
  function spokes(kit, look, f) {
    const n = Math.round(look.spokes || 5), o = { ...f, depth: (look.depth || (place.bike ? 11 : 28)) / 1000, waist: look.waist || 0 }, spread = rad(look.spread ?? 24);
    const w0 = (look.spoke_hub || 34) / 1000, w1 = (look.spoke_rim || 24) / 1000, r0 = f.hub - 0.004, r1 = f.rr - 0.009, pt = (r, a) => V(Math.cos(a) * r, Math.sin(a) * r, 0);
    for (let i = 0; i < n; i++) {
      const th = Math.PI / 2 + (i * TAU) / n;
      if (look.style === 'twin') for (const s of [-1, 1]) spoke(kit, o, pt(r0, th + s * spread), pt(r1, th + (s * spread) / 2), w0, w1);
      else if (look.style === 'v') for (const s of [-1, 1]) spoke(kit, o, pt(r0, th + s * spread * 0.12), pt(r1, th + (s * spread) / 2), w0, w1);
      else if (look.style === 'mesh') for (const s of [-1, 1]) spoke(kit, o, pt(r0, th - (s * spread) / 2), pt(r1, th + (s * spread) / 2), w0, w1);
      else if (look.style === 'y') {
        const k = look.split || 0.5, rm = r0 + (r1 - r0) * k;
        spoke(kit, o, pt(r0, th), pt(rm + 0.006, th), w0, w0, 0, k);
        for (const s of [-1, 1]) spoke(kit, o, pt(rm - 0.010, th + s * 0.03), pt(r1, th + (s * spread) / 2), w1 * 1.1, w1, k - 0.03, 1);
      } else spoke(kit, o, pt(r0, th), pt(r1, th), w0, w1);
    }
  }
  function onWheels(plan, get) {
    const made = {};
    for (const w of place.wheels) {
      const { group, radius, poke = 0 } = (made[w.front] ||= get(w)), g = new T.Group();
      g.add(group.clone(true));
      g.position.set(w.x, radius, w.side * (w.z + (place.bike ? 0 : poke))); if (w.side < 0) g.rotation.y = Math.PI;
      plan.push({ part: w.part, obj: g, shell: false, alone: true });
    }
  }

  // ------------------------------------------------------------ car body add-ons, shaped to the skin
  const boxy = () => ['hatch', 'wagon', 'suv', 'mpv', 'van'].includes(place.style);

  function spoiler(look) {
    const H = place.height, high = boxy(), lid = skin([high ? 'roof' : 'boot']);
    let floor = H * (high ? 0.86 : place.style === 'pickup' ? 0.45 : 0.6);
    const hw = (look.width || place.width * (high ? 580 : 640)) / 2000, h = (look.height || 18) / 1000, depth = (look.depth || 70) / 1000, over = (look.overhang ?? (high ? 45 : 8)) / 1000, thick = (look.thickness || 6) / 1000, kick = look.kick ?? 0.5;
    const top = (x, z) => { const p = hit(lid, V(x, H + 0.3, z), V(0, -1, 0), H); return p && p.y > floor ? p.y : null; };
    const edge = (z) => {                                       // the rear edge: where rays from above start to miss
      let x = place.tail - 0.04; const end = place.tail + place.length * 0.45;
      while (x < end && top(x, z) == null) x += 0.03;
      if (x >= end) return null;
      let lo = x - 0.03; for (let k = 0; k < 7; k++) { const m = (lo + x) / 2; if (top(m, z) == null) lo = m; else x = m; }
      return x;
    };
    // The lid's own height near its rear: anything well below that is the face of the tailgate, not its edge.
    let deck = -Infinity; for (let x = place.tail; x < place.tail + 0.4; x += 0.02) deck = Math.max(deck, top(x, 0.001) ?? -Infinity);
    if (deck === -Infinity) return null;
    floor = Math.max(floor, deck - 0.06);
    const mid = edge(0.001), N = 40, line = [];
    if (mid == null) return null;
    for (let i = 0; i <= N; i++) { const z = -hw + (2 * hw * i) / N, xe = edge(z); if (xe != null && Math.abs(xe - mid) < 0.16) line.push({ z, xe }); }
    if (line.length < 8) return null;
    const wide = Math.max(-line[0].z, line[line.length - 1].z); for (const o of line) o.k = 0.12 + 0.88 * smooth((wide - Math.abs(o.z)) / (wide * 0.28));
    for (let pass = 0; pass < 4; pass++) for (let i = 1; i < line.length - 1; i++) line[i].xe = (line[i - 1].xe + 2 * line[i].xe + line[i + 1].xe) / 4;
    const Q = [0, 0.25, 0.5, 0.75, 1];
    let before = null;
    for (const o of line) { o.ys = Q.map((q, j) => { for (let d = 0.004; d < 0.03; d += 0.005) { const y = top(o.xe + depth * o.k * q + d, o.z); if (y != null) return y; } return before?.[j] ?? null; }); const any = o.ys.find((y) => y != null); o.ys = o.ys.map((y) => y ?? any); if (any != null) before = o.ys; }
    const good = line.filter((o) => o.ys[0] != null); if (good.length < 8) return null;
    for (let pass = 0; pass < 3; pass++) for (let i = 1; i < good.length - 1; i++) good[i].ys = good[i].ys.map((y, j) => Math.max(y, (good[i - 1].ys[j] + 2 * y + good[i + 1].ys[j]) / 4));
    return new Kit().add(make(look.colour || 'body', look.finish), loft(good.map(({ z, xe, k, ys }) => {
      const tall = h * k, crest = ys[0] + tall, xb = xe - over * k, y = (j) => Math.max(ys[j] + 0.0035, ys[j] + tall * (1 - Q[j]) ** (1 + 1.4 * kick));
      return [V(xe + depth * k, ys[4] - 0.002, z), V(xe + depth * k * 0.98, ys[4] + 0.0028, z), V(xe + depth * k * 0.75, y(3), z), V(xe + depth * k * 0.5, y(2), z), V(xe + depth * k * 0.25, y(1), z),
        V(xe + 0.002, crest - 0.0006, z), V(xb + 0.002, crest, z), V(xb, crest - 0.0014, z), V(xb + 0.002, crest - thick * k - 0.002, z), V(xe + 0.003, ys[0] - 0.004, z)];
    }), { closed: true, caps: true })).group();
  }

  // Where a bumper starts to curl under: the lowest point still within `tuck` of its furthest one. `at(y)` measures it, `far` says how far out a point is.
  function lowEdge(at, far, tuck) {
    let best = -Infinity;
    const good = (y) => { const p = at(y); return p && far(p) > best - tuck ? p : null; };
    for (let y = place.floor; y < place.floor + 0.34; y += 0.02) { const p = at(y); if (p) best = Math.max(best, far(p)); }
    if (best === -Infinity) return null;
    let y = 0.05, p; while (!(p = good(y))) if ((y += 0.015) > place.floor + 0.4) return null;
    let lo = y - 0.015; for (let k = 0; k < 5; k++) { const m = (lo + y) / 2, q = good(m); if (q) { y = m; p = q; } else lo = m; }
    return { p, y };
  }

  // A flat blade that follows a measured line and tapers towards its ends.
  function blade(pts, { reach, thick, drop = 0, ends = 0.18, wings = 0 }) {
    const n = pts.length - 1;
    return loft(pts.map((o, i) => {
      const t = i / n, k = ends ? 0.15 + 0.85 * smooth(Math.min(t, 1 - t) / ends) : 1, y = o.y, q = (r, yy) => V(o.p.x + o.out.x * r, yy, o.p.z + o.out.z * r);
      const lift = wings * smooth((Math.abs(t - 0.5) * 2 - 0.66) / 0.22), yo = y - drop * k + lift, r = reach * k, e = Math.min(0.0025, thick * 0.35);
      return [q(-0.03, y + 0.004), q(r * 0.2, y + 0.003), q(r * 0.7, yo + 0.0012 + (y - yo + lift) * 0.12), q(r - e, yo), q(r, yo - e), q(r - e, yo - thick), q(-0.03, y - thick)];
    }), { closed: true, caps: true });
  }
  function splitter(look) {
    const front = skin(['bumper_front']), C = V(place.nose - 0.5 * place.width, 0, 0), arc = rad(look.arc || 72), N = 60, pts = [];
    for (let i = 0; i <= N; i++) {
      const a = -arc + (2 * arc * i) / N, d = V(Math.cos(a), 0, Math.sin(a)), at = (y) => hit(front, V(C.x + d.x * 3, y, d.z * 3), d.clone().negate(), 3);
      const low = lowEdge(at, (p) => p.clone().sub(C).dot(d), 0.03);
      if (low) pts.push({ ...low, out: d });
    }
    if (pts.length < 12) return null;
    even(pts, 30);
    const least = Math.min(...pts.map((o) => o.y)); for (const o of pts) o.y = lerp(least, o.y, 0.55);        // nearly level: openings in the bumper make waves
    return new Kit().add(make(look.colour || '#0b0c0e', look.finish || 'satin'), blade(pts, { reach: (look.reach || 28) / 1000, thick: (look.thickness || 9) / 1000, drop: (look.lower || 4) / 1000, ends: look.ends ?? 0.12, wings: (look.wings || 0) / 1000 })).group();
  }
  function skirts(look) {
    const kit = new Kit(), mat = make(look.colour || '#0b0c0e', look.finish || 'satin'), sills = skin(['underbody', 'door_fl', 'door_fr', 'door_rl', 'door_rr', 'fender_l', 'fender_r', 'quarter_l', 'quarter_r']);
    const [f, r] = [true, false].map((q) => place.wheels.find((w) => w.front === q)), x0 = f.x - f.tyreRadius - 0.075, x1 = r.x + r.tyreRadius + 0.075, reach = (look.reach || 24) / 1000;
    for (const s of [-1, 1]) {
      const pts = [];
      for (let i = 0; i <= 40; i++) {
        const x = lerp(x0, x1, i / 40);
        for (let y = 0.05; y < place.floor + 0.18; y += 0.012) { const p = hit(sills, V(x, y, s * 2.5), V(0, 0, -s), 2.4); if (p && Math.abs(p.z) > place.width * 0.38) { pts.push({ p, out: V(0, 0, s), y }); break; } }
      }
      if (pts.length < 12) continue;
      even(pts, 6);
      kit.add(mat, blade(pts, { reach, thick: (look.thickness || 9) / 1000, drop: (look.lower || 5) / 1000, ends: 0.08 }));
      if (look.winglet) {                                       // a small upright fin at the back
        const o = pts[Math.round(pts.length * 0.92)], h = look.winglet / 1000, g = new T.ExtrudeGeometry(new T.Shape([[0, 0], [h * 1.7, 0], [h * 0.3, h], [0, h]].map((p) => new T.Vector2(...p))), { depth: 0.004, bevelEnabled: false });
        kit.add(mat, g, move(o.p.x, o.y - 0.006, o.p.z + s * reach - 0.002));
      }
    }
    return kit.slots.size ? kit.group() : null;
  }
  function diffuser(look) {
    const rear = skin(['bumper_rear']), free = pipes ?? (trims.some((t) => named(t.obj, 'tailpipe')) ? place.width * 0.2 : Infinity);
    const hw = Math.max(0.15, Math.min((look.width || place.width * 580) / 2000, free - 0.012)), NZ = 60, NY = 10, rows = [], at = (z, y) => hit(rear, V(place.tail - 0.6, y, z), V(1, 0, 0), 1.4);
    const low = [], tall = (look.height || 150) / 1000;
    for (let i = 0; i <= NZ; i++) { const z = -hw + (2 * hw * i) / NZ, o = lowEdge((y) => at(z, y), (p) => -p.x, 0.05); if (!o) return null; low.push({ z, y: o.y }); }
    const base = Math.min(...low.map((o) => o.y)) + (look.lift || 0) / 1000;
    let last = place.tail + 0.05;
    for (let j = 0; j <= NY; j++) rows.push(low.map((o) => { const y = lerp(Math.max(base, o.y + 0.002), base + tall, j / NY), p = at(o.z, y); last = p ? p.x : last; return V(last, y, o.z); }));
    for (let pass = 0; pass < 6; pass++) for (const q of rows) for (let i = 1; i < NZ; i++) q[i].x = (q[i - 1].x + 2 * q[i].x + q[i + 1].x) / 4;
    const mat = make(look.colour || '#0b0c0e', look.finish || 'satin'), kit = new Kit(), y0 = rows[0][NZ >> 1].y, y1 = base + tall;
    rows.forEach((q) => q.forEach((p) => { const d = Math.min(p.y - rows[0][0].y, y1 - p.y, hw - Math.abs(p.z)); p.x -= 0.002 + 0.016 * smooth(d / 0.008) - 0.010 * smooth((d - 0.016) / 0.012); }));   // a raised frame round a hollow
    kit.add(mat, loft(rows, { soft: true }));
    kit.add(mat, loft([rows[0].map((p) => V(p.x + 0.09, p.y + 0.004, p.z)), rows[0].map((p) => p.clone())], { soft: true }));
    const fins = look.fins ?? 4, span = Math.min((look.fin_span || hw * 1500) / 1000, hw * 1.9), reach = (look.fin_reach || 34) / 1000;
    for (let k = 0; k < fins; k++) {
      const z = fins === 1 ? 0 : -span / 2 + (span * k) / (fins - 1), i = Math.max(0, Math.min(NZ, Math.round(((z + hw) / (2 * hw)) * NZ))), a = rows[NY - 1][i], b = rows[0][i], m = rows[NY >> 1][i], s = new T.Shape();
      s.moveTo(a.x + 0.012, a.y); s.lineTo(a.x - 0.006, a.y); s.quadraticCurveTo(m.x - reach * 0.5, m.y, b.x - reach, y0 - 0.008); s.lineTo(b.x + 0.07, y0 - 0.004); s.closePath();
      kit.add(mat, new T.ExtrudeGeometry(s, { depth: 0.0045, bevelEnabled: true, bevelSize: 0.0016, bevelThickness: 0.0016, bevelSegments: 2 }), move(0, 0, z - 0.0022));
    }
    return kit.group();
  }
  function tips(look) {
    const side = place.pipeSide || 1, mid = (look.centre || place.width * 237) / 1000, gap = (look.spacing || (look.diameter || 80) + 12) / 2000, r = (look.diameter || 80) / 2000, len = (look.length || 130) / 1000;
    const row = { single: [side * mid], dual: [-mid, mid], pair: [side * (mid - gap), side * (mid + gap)], quad: [-mid - gap, -mid + gap, mid - gap, mid + gap] }[look.layout || 'dual'];
    const y = look.height ? look.height / 1000 : place.wheels.find((w) => !w.front).tyreRadius + 0.012, end = place.tail - 0.006 - (look.stickout || 0) / 1000, kit = new Kit(), mat = make(look.colour || '#c9ccd0', look.finish || 'chrome'), soot = make('#070707', 'matte');
    for (const z of row) {
      const g = new T.LatheGeometry([[r * 0.8, 0], [r * 0.98, len * 0.12], [r, len * 0.5], [r, len - 0.004], [r - 0.002, len], [r - 0.006, len - 0.002], [r - 0.007, len * 0.3], [r * 0.6, len * 0.28]].map((p) => new T.Vector2(...p)), 40).rotateZ(Math.PI / 2);
      if (look.slash) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const t = -p.getX(i) / len; if (t > 0.4) p.setX(i, p.getX(i) - p.getY(i) * Math.tan(rad(look.slash)) * ((t - 0.4) / 0.6)); } g.computeVertexNormals(); }
      kit.add(mat, g, move(end + len, y, z));
      kit.add(soot, new T.CircleGeometry(r * 0.92, 28).rotateY(-Math.PI / 2), move(end + len * 0.62, y, z));
    }
    for (const t of trims) if (named(t.obj, 'tailpipe')) hideMeshes(t.obj);
    pipes = Math.min(...row.map(Math.abs)) - r;
    return kit.group();
  }

  // ------------------------------------------------------------ motorcycle add-ons, at the points moto3d/build.js left
  function silencer(look) {
    const at = place.anchors?.silencer; if (!at) return null;
    const [a, b] = at, L = (look.length || 340) / 1000, r = (look.diameter || 105) / 2000, dir = b.clone().sub(a).normalize(), kit = new Kit();
    if (look.angle != null) dir.set(-Math.cos(rad(look.angle)), Math.sin(rad(look.angle)), dir.z);
    const mat = make(look.colour || '#1a1b1d', look.finish || 'carbon'), steel = make('#a9adb2', 'machined'), soot = make('#070707', 'matte');
    for (const s of { left: [-1], right: [1], both: [1, -1] }[look.side || 'right']) {
      const m = s < 0 ? new T.Matrix4().makeScale(1, 1, -1) : null, from = a.clone(), to = a.clone().addScaledVector(dir, L);
      kit.add(steel, turned(from, to, [[0, 0.022], [0.03, r * 0.8], [0.045, r * 1.01], [0.06, r * 1.01]]), m);
      kit.add(mat, turned(from, to, [[0.055, r * 0.99], [0.075, r], [L - 0.05, r], [L - 0.04, r * 0.99]]), m);
      kit.add(steel, turned(from, to, [[L - 0.045, r * 1.01], [L - 0.03, r * 1.01], [L, r * 0.72], [L + 0.006, r * 0.5], [L - 0.02, r * 0.46]]), m);
      kit.add(soot, turned(from, to, [[L - 0.021, r * 0.47], [L - 0.021, 0.0001]]), m);
      if (s < 0) kit.add(steel, tube([a.clone().add(V(0.22, -0.06, -0.10)), a.clone().add(V(0.12, -0.03, -0.02)), a], 0.02), m);
    }
    for (const id of ['exhaust']) parts.get(id)?.group.traverse((o) => { if (o.isMesh && o.material.name === 'silencer' && look.side !== 'left') hide(o); });
    return kit.group();
  }
  function screen(look) {
    const c = place.anchors?.nose; if (!c) return null;
    const h = (look.height || 260) / 1000, w = (look.width || 320) / 2000, lean = rad(90 - (look.angle ?? 55)), rows = [], glass = materials.glass.clone();
    glass.color.set(look.colour || '#1a1d21'); glass.opacity = 0.62; glass.side = T.DoubleSide;
    for (let i = 0; i <= 14; i++) {
      const t = i / 14, half = w * (0.72 + 0.4 * Math.sin(Math.PI * Math.min(1, t * 0.8 + 0.05))) * (t > 0.8 ? 1 - 0.55 * ((t - 0.8) / 0.2) ** 2 : 1), x = c.x + 0.07 - Math.sin(lean) * h * t - 0.05 * t * t, y = c.y + 0.075 + Math.cos(lean) * h * t;
      rows.push(Array.from({ length: 13 }, (_, j) => { const k = (j / 12) * 2 - 1; return V(x - 0.085 * k * k * (w / 0.16), y - 0.012 * k * k, half * k); }));
    }
    parts.get('bodywork')?.group.traverse((o) => { if (o.isMesh && o.material.userData.c3d?.role === 'glass') hide(o); });
    const kit = new Kit().add(glass, loft(rows, { soft: true })), dark = make('#101113', 'satin');
    for (const s of [-1, 1]) kit.add(dark, tube([V(c.x - 0.01, c.y + 0.01, s * 0.06), V(c.x + 0.01, c.y + 0.07, s * w * 0.5), rows[2][s < 0 ? 3 : 9]], 0.006));
    return kit.group();
  }
  function guards(look) {
    const g = place.anchors?.guards; if (!g) return null;
    const kit = new Kit(), mat = make(look.colour || '#17181a', look.finish || 'satin'), r = (look.diameter || 25) / 2000, out = g.half + 0.06 + (look.reach || 0) / 1000;
    for (const s of [-1, 1]) {
      const P = (x, y, z) => V(x, y, s * z);
      kit.add(mat, tube([P(g.x0, g.y1, 0.05), P(g.x0 + 0.02, g.y1 - 0.06, out * 0.75), P(g.x0, lerp(g.y0, g.y1, 0.55), out), P(g.x0 - 0.04, g.y0 + 0.08, out * 0.9), P(g.x0 - 0.14, g.y0, g.half * 0.6)], r, 14));
      kit.add(mat, tube([P(g.x0 + 0.005, lerp(g.y0, g.y1, 0.6), out), P(g.x0 - 0.07, lerp(g.y0, g.y1, 0.6), out * 0.98), P(g.x0 - 0.13, lerp(g.y0, g.y1, 0.35), out * 0.9), P(g.x0 - 0.05, g.y0 + 0.07, out * 0.88)], r * 0.9, 14));
    }
    return kit.group();
  }
  function luggage(look) {
    const g = place.anchors?.luggage; if (!g) return null;
    const kit = new Kit(), mat = make(look.colour || '#17181a', look.finish || 'plastic'), dark = make('#0f1012', 'plastic'), steel = make('#2a2c30', 'satin'), layout = look.layout || 'top', mm = (k, other) => (look[k] || other) / 1000;
    if (layout !== 'side') {
      const w = mm('width', 420), h = mm('height', 300), l = mm('length', 390), x = g.x + 0.02, y = g.y + 0.035;
      kit.add(mat, rounded(l, h * 0.62, w, 0.035), move(x, y + h * 0.31, 0)); kit.add(mat, rounded(l * 0.985, h * 0.42, w * 0.985, 0.03), move(x, y + h * 0.80, 0));
      kit.add(dark, rounded(l * 0.9, h * 0.06, w * 1.005, 0.006), move(x, y + h * 0.615, 0)); kit.add(steel, rounded(l * 0.8, 0.012, w * 0.6, 0.004), move(x, y - 0.012, 0));
      for (const s of [-1, 1]) kit.add(steel, tube([V(x + 0.10, y - 0.015, s * 0.09), V(x + 0.14, y - 0.04, s * 0.08), V(x + 0.18, g.y - 0.03, s * 0.07)], 0.008));
    }
    if (layout !== 'top') {
      parts.get('bodywork')?.group.traverse((o) => { if (o.name === 'pannier') hide(o); });
      const w = layout === 'side' ? mm('width', 220) : 0.22, h = layout === 'side' ? mm('height', 340) : 0.34, l = layout === 'side' ? mm('length', 440) : 0.44, y = Math.max(g.y - 0.06 - h / 2, g.wheel + 0.16 + h / 2), x = g.x + 0.12;
      for (const s of [-1, 1]) {
        const z = s * (g.side + w / 2);
        kit.add(mat, rounded(l, h, w, 0.035), move(x, y, z)); kit.add(dark, rounded(l * 1.004, 0.012, w * 1.004, 0.004), move(x, y + h * 0.28, z));
        for (const q of [-0.3, 0.3]) kit.add(steel, tube([V(x + l * q, y + h * 0.2, z - s * w * 0.5), V(x + l * q * 0.7, y + h * 0.3, s * g.side * 0.7), V(x + l * q * 0.4, y + h * 0.35, s * 0.08)], 0.008));
      }
    }
    return kit.group();
  }

  // ------------------------------------------------------------ shapes written as data
  function geometry(s) {
    const v2 = (pts) => pts.map((p) => new T.Vector2(p[0], p[1])), v3 = (pts) => pts.map((p) => V(...p));
    switch (s.type) {
      case 'box': return new T.BoxGeometry(...s.size);
      case 'cylinder': return new T.CylinderGeometry(s.r2 ?? s.r, s.r, s.length, s.segments || 28, 1, !!s.open);
      case 'sphere': return new T.SphereGeometry(s.r, 24, 16);
      case 'torus': return new T.TorusGeometry(s.r, s.tube, 12, 56, rad(s.arc || 360));
      case 'lathe': return new T.LatheGeometry(v2(s.points), s.segments || 48);
      case 'tube': return new T.TubeGeometry(new T.CatmullRomCurve3(v3(s.path), !!s.closed), Math.min(200, s.path.length * 10), s.r, 12, !!s.closed);
      case 'extrude': {
        const shape = new T.Shape(v2(s.points)), b = s.bevel || 0;
        for (const hole of s.holes || []) shape.holes.push(new T.Path(v2(hole)));
        return new T.ExtrudeGeometry(shape, { depth: s.depth, bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelSegments: 2, curveSegments: 16 }).translate(0, 0, -s.depth / 2);
      }
      case 'sweep': {                                           // section [across, up] carried along the path; "up" stays near +Y
        const curve = new T.CatmullRomCurve3(v3(s.path)), n = Math.min(160, s.path.length * 8), rows = [];
        for (let i = 0; i <= n; i++) {
          const t = i / n, c = curve.getPoint(t), tan = curve.getTangent(t), across = V(0, 1, 0).cross(tan);
          if (across.lengthSq() < 1e-6) across.set(1, 0, 0);
          across.normalize();
          const up = tan.clone().cross(across).normalize(), e = s.taper ? 1 - s.taper * (1 - smooth(Math.min(t, 1 - t) / 0.18)) : 1;
          rows.push(s.section.map((q) => c.clone().addScaledVector(across, q[0] * e).addScaledVector(up, q[1] * e)));
        }
        return loft(rows, { closed: true, caps: true });
      }
      case 'mesh': {
        const g = new T.BufferGeometry();
        g.setAttribute('position', new T.Float32BufferAttribute(s.vertices.flat(), 3));
        g.setIndex(s.faces.flatMap((f) => (f.length === 4 ? [f[0], f[1], f[2], f[0], f[2], f[3]] : f)));
        const out = s.smooth ? g : g.toNonIndexed();
        out.computeVertexNormals();
        return out;
      }
      default: return null;
    }
  }
  // A shape without a colour or finish of its own takes the part's.
  function buildShapes(kit, look) {
    const mats = new Map();
    for (const one of look.shapes) {
      const s = { ...one, colour: one.colour || look.colour || '#15171a', finish: one.finish || look.finish || 'gloss' };
      const key = `${s.colour}|${s.finish}`;
      if (!mats.has(key)) mats.set(key, make(s.colour, s.finish));
      const mat = mats.get(key), k = Array.isArray(s.scale) ? s.scale : [s.scale || 1, s.scale || 1, s.scale || 1], rep = s.repeat || { count: 1 };
      const base = new T.Matrix4().compose(V(...(s.at || [0, 0, 0])), new T.Quaternion().setFromEuler(new T.Euler(...(s.rotate || [0, 0, 0]).map(rad))), V(...k));
      for (let i = 0; i < rep.count; i++) {
        const m = base.clone(), g = geometry(s); if (!g) continue;
        if (rep.around) m.premultiply(new T.Matrix4().makeRotationAxis(V(...{ x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[rep.around]), rad(rep.angle ?? 360 / rep.count) * i));
        else if (rep.step) m.premultiply(move(...rep.step.map((v) => v * i)));
        if (s.mirror) kit.add(mat, g.clone(), new T.Matrix4().makeScale(1, 1, -1).multiply(m));
        kit.add(mat, g, m);
      }
    }
    return kit;
  }
  async function loadModel(look) {
    if (!look.model_url) throw new Error('its 3D file is missing');
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const { scene } = await new GLTFLoader().loadAsync(look.model_url), root = new T.Group(), k = list(look.scale ?? 1);
    root.add(scene);
    scene.scale.set(k[0], k[1] ?? k[0], k[2] ?? k[0]); scene.rotation.set(...(look.rotate || [0, 0, 0]).map(rad)); scene.position.set(...(look.at || [0, 0, 0]));
    const own = look.colour ? make(look.colour, look.finish) : null;
    root.traverse((m) => { if (m.isLight || m.isCamera) m.visible = false; if (m.isMesh) { for (const mat of list(m.material)) mat.side = T.DoubleSide; if (own) m.material = own; } });
    if (!look.mirror) return root;
    const both = new T.Group(), twin = root.clone(true); twin.scale.z = -1; both.add(root, twin);
    return both;
  }

  // ------------------------------------------------------------ changing what is already there
  const named = (obj, name) => { let found = false; obj.traverse((m) => { if (m.isMesh && list(m.material).some((x) => x.name === name)) found = true; }); return found; };
  const hide = (o) => { if (o.visible) { o.visible = false; hidden.push(o); } };
  const hideMeshes = (obj) => obj.traverse((m) => { if (m.isMesh) hide(m); });     // the viewer shows and hides whole trims itself
  function eachMat(ids, test, fn) {
    const roots = ids ? ids.filter((id) => parts.has(id)).map((id) => parts.get(id).group) : [...[...parts.values()].map((p) => p.group), ...trims.map((t) => t.obj)];
    for (const r of roots) r.traverse((m) => { if (m.isMesh && m.userData.c3d && !m.userData.mod) for (const mat of list(m.material)) if (mat.userData.c3d && test(mat.userData.c3d, mat)) { keep(mat); fn(mat, mat.userData.c3d); } });
  }
  function keep(mat) {
    if (saved.has(mat)) return;
    const was = { c3d: { ...mat.userData.c3d } };
    for (const k of KEPT) was[k] = typeof mat[k] !== 'function' || Object.hasOwn(mat, k) ? mat[k] : undefined;
    saved.set(mat, was);
  }
  function recolour(ids, test, colour, finish) {
    eachMat(ids, test, (mat, c) => {
      if (c.role === 'paint') c.role = 'other';                 // no longer follows the paint
      if (colour) c.color = new T.Color(colour);
      if (c.color) mat.color.copy(c.color);
      if (finish) applyFinish(mat, finish);
    });
  }
  const isPaint = (c) => c.role === 'paint', isMetal = (c, mat) => mat.metalness > 0.5, isLit = (c) => c.emissive && c.emissive.getHex() !== 0;
  const RECOLOUR = {
    wheels: (l) => recolour(place.wheels.map((w) => w.part), (c, m) => m.name !== 'spoke' && isMetal(c, m), l.colour, l.finish || 'metallic'),
    roof: (l) => recolour(['roof'], isPaint, l.colour, l.finish || 'gloss'),
    bonnet: (l) => recolour(['bonnet'], isPaint, l.colour, l.finish || 'gloss'),
    mirror_caps: (l) => recolour(['mirror_l', 'mirror_r'], isPaint, l.colour, l.finish || 'gloss'),
    grille: (l) => recolour(['grille'], () => true, l.colour, l.finish || 'gloss'),
    seat: (l) => recolour(['seat'], () => true, l.colour, l.finish || 'matte'),
    handlebar: (l) => recolour(['handlebar'], isMetal, l.colour, l.finish || 'satin'),
    exhaust: (l) => recolour(place.bike ? ['exhaust'] : null, (c, m) => (place.bike ? isMetal(c, m) : m.name === 'tailpipe'), l.colour, l.finish || 'chrome'),
    brakes: (l) => recolour(null, (c, m) => m.name === 'caliper', l.colour, l.finish || 'gloss'),
    screen: (l) => eachMat(['bodywork'], (c) => c.role === 'glass', (m, c) => { c.color = new T.Color(l.colour); m.color.copy(c.color); }),
    headlights: (l) => eachMat(['headlight_l', 'headlight_r', 'headlight'], isLit, (m, c) => { c.emissive = new T.Color(l.colour); c.color = c.emissive.clone(); m.emissive.copy(c.emissive); m.color.copy(c.color); }),
    tail_lights: (l) => eachMat(['taillight_l', 'taillight_r', 'taillight'], isLit, (m, c) => { c.color = new T.Color(l.colour); m.color.copy(c.color); c.emissiveIntensity *= 0.45; m.emissiveIntensity = c.emissiveIntensity; }),
  };

  function restore() {
    paint(null);
    for (const [mat, was] of saved) {
      Object.assign(mat.userData.c3d, was.c3d);
      for (const k of KEPT) if (was[k] !== undefined) mat[k] = was[k]; else delete mat[k];
      if (was.c3d.color) mat.color.copy(was.c3d.role === 'paint' ? materials.paint.color : was.c3d.color);
      if (was.c3d.emissive) mat.emissive.copy(was.c3d.emissive);
      mat.needsUpdate = true;
    }
    saved = new Map();
    for (let i = paintMats.length - 1; i >= 0; i--) if (paintMats[i].userData.mod) paintMats.splice(i, 1);
    for (const obj of added) {
      obj.removeFromParent();
      obj.traverse((o) => { o.geometry?.dispose(); for (const m of list(o.material || [])) { m.map?.dispose(); m.dispose(); } });
    }
    for (const o of hidden) o.visible = true;
    added = []; hidden = []; pipes = null;
    body.position.y = 0; body.rotation.z = 0;
    car.updateMatrixWorld(true);
  }
  function mount({ part, obj, shell, alone }) {
    const rec = part && parts.get(part);
    if (alone && rec) rec.group.children.forEach(hide);
    adopt(obj, rec ? part : null, shell);
    obj.traverse((m) => {
      m.userData.mod = true;
      if (m.isMesh) for (const mat of list(m.material)) { mat.userData.mod = true; if (mat.userData.finish) applyFinish(mat, mat.userData.finish); }
    });
    (rec ? rec.group : body).add(obj);
    added.push(obj);
  }

  const GENERATORS = { spoiler, splitter, skirts, diffuser, tips, silencer, screen, guards, luggage };

  /** Shows these parts in place of whatever was shown. Resolves to the reasons some could not be, or null when a newer call won. */
  async function apply(items) {
    const mine = ++token, failed = [], loaded = new Map();
    await Promise.all(items.filter((it) => it.look?.model).map(async (it) => {
      try { loaded.set(it, await loadModel(it.look)); } catch (err) { failed.push(`${it.name}: ${err.message || err}`); }
    }));
    if (mine !== token) return null;
    restore();
    const plan = [];
    let drop = null, finish = null;
    // The exhaust comes first: a diffuser keeps clear of the pipes.
    for (const it of [...items].sort((a, b) => (b.slot === 'exhaust') - (a.slot === 'exhaust'))) {
      const { slot } = it, look = { ...(it.look || {}), ...(it.colour ? { colour: it.colour.colour, finish: it.colour.finish || it.look?.finish } : {}) };
      if (it.colour && slot === 'wheels') delete look.face;
      const host = look.on || (HOST[slot] || []).find((id) => parts.has(id)) || null;
      try {
        if (look.drop_front != null || look.drop_rear != null) drop = look;
        for (const id of look.hide || []) parts.get(id)?.group.children.forEach(hide);
        const drawn = look.generator || look.shapes || look.model;
        if (loaded.has(it)) {
          if (look.per_wheel) onWheels(plan, (w) => ({ group: loaded.get(it), radius: w.tyreRadius })); else plan.push({ part: host, obj: loaded.get(it), shell: true });
        }
        if (look.generator === 'wheel') onWheels(plan, (w) => ({ ...buildWheel(look, w), poke: (look[w.front ? 'poke_front' : 'poke_rear'] || 0) / 1000 }));
        else {
          if (GENERATORS[look.generator]) {
            const obj = GENERATORS[look.generator](look);
            if (!obj) throw new Error('there is no place for it on this shape');
            plan.push({ part: host, obj, shell: !['tips', 'silencer', 'guards'].includes(look.generator) });
          }
          if (look.shapes) plan.push({ part: host, obj: buildShapes(new Kit(), look).group(), shell: true });
        }
        if (slot === 'paint' && look.colour) {
          paint(look.colour);
          finish = look.finish;
          if (finish) eachMat(null, isPaint, (mat) => applyFinish(mat, finish));
        } else if (slot === 'window_tint' && look.vlt != null) {
          eachMat(null, (c) => c.role === 'glass', () => {});     // remember them all, then darken all but the windscreen
          const front = new Set(); parts.get('windscreen')?.group.traverse((m) => { if (m.isMesh) list(m.material).forEach((x) => front.add(x)); });
          for (const mat of saved.keys()) if (mat.userData.c3d.role === 'glass' && !front.has(mat)) { mat.userData.c3d.color = new T.Color('#05070a'); mat.color.set('#05070a'); mat.opacity = mat.userData.c3d.opacity = Math.min(0.97, 1 - look.vlt * 0.0062); }
        } else if (!drawn && look.colour && look.colour !== 'body') RECOLOUR[slot]?.(look);
      } catch (err) {
        console.warn('[mods3d] not shown:', it.name, err);
        failed.push(`${it.name}: ${err.message || err}`);
      }
    }
    plan.forEach(mount);
    if (finish) for (const m of paintMats) if (m.userData.mod && m.userData.c3d.role === 'paint') applyFinish(m, finish);
    if (drop) {
      const f = (drop.drop_front || 0) / 1000, r = (drop.drop_rear || 0) / 1000, [a, b] = [true, false].map((q) => place.wheels.find((w) => w.front === q).x);
      body.position.y = -(f + r) / 2; body.rotation.z = Math.atan2(r - f, a - b);
    }
    car.updateMatrixWorld(true);
    return failed;
  }

  return { apply };
}
