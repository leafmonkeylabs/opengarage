// The car's skin: panels, glass, lights and trim, for every body style in spec.js.
//
// One smooth body surface P(x, s) is built from the envelope curves in spec.js.
// For every station x there is a closed cross-section ring, s = 0..8:
//   0 bottom centre, 1 sill bottom, 1.15 sill corner done, 1.6 flank crease,
//   2 belt / shoulder, 3 bonnet edge - A-pillar - roof rail - boot edge line,
//   4 top centre, then 4..8 mirrors back down the car's left side.
// The surface is sampled once on a dense grid. Every panel is then cut out of
// that grid by a few "field" functions (a field is roughly a signed distance in
// metres, positive inside the panel), so shut lines are exact curves and
// neighbouring panels always agree with each other.

import { curve } from './spec.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- surface --

function makeSurface(DIM, shape) {
  const { profile } = shape;
  const X0 = DIM.tailX, X1 = DIM.noseX;
  const topC = (x) => {
    x = clamp(x, X0, X1);
    const d = profile.deckY(x), r = profile.roofY(x);
    return r == null ? d : Math.max(d, r);
  };
  // Plan-view curvature of the top surfaces: height at (x, z) is the centreline
  // height at x + k z^2 (screens and deck edges sweep back towards the sides).
  const kk = shape.sweep;
  // Height of the swage line along the car.
  const swageY = curve([[X0, 0.875], [-1.405, 0.838], [-0.42, 0.80], [0.62, 0.765], [1.405, 0.742], [X1, 0.70]]);
  // Wheel-arch lips: the skin swells out a little around each opening.
  const R_ARCH = DIM.archRadius, WY_ARCH = DIM.front.tyreRadius;
  const flare = (x, y) => {
    let f = 0;
    for (const ax of [DIM.frontAxleX, DIM.rearAxleX]) {
      const d = Math.hypot(x - ax, y - WY_ARCH) - R_ARCH;
      if (d > -0.02 && d < 0.16) f = Math.max(f, 0.013 * Math.exp(-(d * d) / (2 * 0.045 * 0.045)));
    }
    return f;
  };
  // Half-width of the s = 3 line.
  const z3c = shape.half;

  function sec(x) {
    x = clamp(x, X0, X1);
    const hw = profile.halfWidth(x), bot = profile.bottomY(x), top = topC(x);
    let belt = Math.min(profile.beltY(x), top - 0.004);
    belt = Math.max(belt, bot + 0.02);
    const H = belt - bot;
    const r = Math.min(0.085, 0.3 * hw, 0.3 * H);
    const tuck = Math.min(0.048, 0.1 * hw);
    // The swage line: a crisp crease from behind the front arch, through the door handles, to the tail lamp.
    const sw = (1 - smooth(1.0, 1.8, x)) * smooth(X0 + 0.03, X0 + 0.22, x);
    const inTop = Math.min(0.052 + 0.03 * sw, 0.15 * hw);
    const yC = clamp(swageY(x), bot + r + 0.05, belt - Math.min(0.03 + 0.1 * (1 - sw), 0.4 * H));
    const hollow = 0.017 * sw, skirt = 0.011 * (1 - smooth(0.85, 1.05, x)) * smooth(-1.05, -0.85, x);
    const zA = hw - tuck, zSill = zA - r, zS = hw - inTop;
    const z3r = z3c(x), z3 = Math.min(z3r, 0.9 * zS);
    const crown = clamp(0.62 * (top - belt), 0.004, 0.062);
    const k = kk(x);
    // Bonnet creases: a soft break running from the grille back to the A-pillars.
    const bon = smooth(0.84, 1.0, x) * (1 - smooth(1.9, 2.08, x));
    // Two pairs of lines in a V: the outer creases run from the windscreen corners to the outer
    // edges of the grille, the inner ones frame the raised centre.
    const zcr = lerp(0.60, 0.34, clamp((x - 0.85) / 1.2, 0, 1));
    const zin = lerp(0.25, 0.05, clamp((x - 0.85) / 1.2, 0, 1));
    const soft = (u, w) => w * Math.log1p(Math.exp(u / w));   // a crease rounded over about 1 cm
    const cr = crown * (1 - 0.6 * bon);
    const T = (z) => Math.max(topC(x + k * z * z) - cr * (z / z3r) * (z / z3r)
      - bon * (0.16 * soft(z - zcr, 0.007) + 0.05 * soft(z - zin, 0.01)), belt + 0.003);
    const y3 = T(z3);
    // Control point of the shoulder curve (zone 2..3).
    // Blend gently from deck-style shoulder to glass-style shoulder, so the C- and A-pillar bases flow without an S-bend.
    const gh = smooth(0.015, 0.30, y3 - belt);
    const leg = clamp(0.5 * (y3 - belt) + 0.012, 0.012, 0.03);
    const dz = z3 - zS, dy = y3 - belt, L = Math.hypot(dz, dy) || 1e-6;
    const cz = lerp(zS - 0.2 * leg, (zS + z3) / 2 + (dy / L) * 0.15 * L, gh);
    const cy = lerp(belt + Math.min(leg, 0.9 * dy), (belt + y3) / 2 + (-dz / L) * 0.15 * L, gh);
    return { x, hw, bot, top, belt, H, r, tuck, inTop, yC, zA, zSill, zS, z3, y3, T, cz, cy, L23: L, gh, sw, hollow, skirt };
  }

  // Point of the half ring, s in 0..4 -> [z, y].
  function pt(S, s) {
    if (s <= 1) return [S.zSill * s, S.bot];
    if (s <= 1.15) {
      const a = ((s - 1) / 0.15) * Math.PI / 2;
      return [S.zSill + S.r * Math.sin(a), S.bot + S.r * (1 - Math.cos(a))];
    }
    if (s <= 1.6) {
      // Lower flank: sill skirt edge low down, a full door surface, then a hollow tucked under the swage line.
      const t = (s - 1.15) / 0.45, y0 = S.bot + S.r;
      const q = Math.max(0, 1 - t), y = y0 + t * (S.yC - y0);
      const under = Math.sin(Math.PI * clamp((t - 0.38) / 0.62, 0, 1));
      const edge = smooth(0, 0.07, t) * (1 - smooth(0.15, 0.22, t));
      // The flank sits 12 mm inside the overall width; only the arch lips reach it.
      return [S.hw - S.tuck * Math.pow(q, 1.45) - S.hollow * under + S.skirt * edge - (0.012 - flare(S.x, y)) * smooth(0, 0.1, t), y];
    }
    if (s <= 2) {
      // Shoulder above the swage line: breaks inwards at the crease, then rolls into the window line.
      const t = (s - 1.6) / 0.4, y = S.yC + t * (S.belt - S.yC);
      const lean = lerp(1.3 * t - 0.3 * t * t, 0.6 * t + 0.4 * t * t, S.sw);
      return [S.hw - S.inTop * lean - (0.012 - flare(S.x, y)) * (1 - t), y];
    }
    if (s <= 3) {
      const t = s - 2, u = 1 - t;
      return [u * u * S.zS + 2 * u * t * S.cz + t * t * S.z3, u * u * S.belt + 2 * u * t * S.cy + t * t * S.y3];
    }
    const z = S.z3 * (4 - s);
    return [z, S.T(z)];
  }

  // Rear apron: below a fold line that wraps round the rear bumper under the sensors,
  // the skin leans forward (tucks under) towards the diffuser.
  const Y_CREASE = 0.56;
  const apron = (x, y) => {
    const w = 1 - smooth(-2.22, -1.92, x);
    if (w <= 0 || y >= Y_CREASE) return 0;
    return w * 0.15 * Math.max(0, Y_CREASE - y);
  };
  function P(x, s, S) {
    S = S || sec(x);
    const right = s <= 4, q = pt(S, right ? s : 8 - s);
    let px = S.x, pz = q[0];
    const d = apron(S.x, q[1]);
    if (d > 0) {
      // Push along the inward plan normal of the outline: forwards on the tail face, inwards on the corners.
      const e = 0.002, dh = (profile.halfWidth(Math.min(X1, S.x + e)) - profile.halfWidth(Math.max(X0, S.x - e))) / (2 * e);
      const N = Math.hypot(1, dh);
      px += (d * dh) / N;
      pz -= (d / N) * clamp(q[0] / Math.max(S.hw, 1e-3), 0, 1);
    }
    return [px, q[1], right ? pz : -pz];
  }

  return { X0, X1, sec, pt, P, topC, kk, z3c };
}

// ------------------------------------------------------------------- grid --

function makeGrid(surf, shape) {
  const { X0, X1 } = surf;
  // Stations: packed tightly at both ends where the body closes, ~18 mm elsewhere.
  const ends = [];
  for (let k = 0; ; k++) { const d = 0.00015 * k * k; ends.push(d); if (0.00015 * (2 * k + 1) > 0.018) break; }
  const dEnd = ends[ends.length - 1];
  const xs = ends.map((d) => X0 + d);
  const nMid = Math.ceil((X1 - X0 - 2 * dEnd) / 0.018);
  for (let i = 1; i < nMid; i++) xs.push(X0 + dEnd + (i * (X1 - X0 - 2 * dEnd)) / nMid);
  for (let i = ends.length - 1; i >= 0; i--) xs.push(X1 - ends[i]);

  // Columns of s for one half, with extra lines hugging the crease lines.
  const half = [];
  const seg = (a, b, n) => { for (let i = 0; i < n; i++) half.push(a + ((b - a) * i) / n); };
  seg(0, 1, 12); seg(1, 1.15, 5); seg(1.15, 1.27, 9); seg(1.27, 1.4, 5); seg(1.4, 1.57, 9); seg(1.57, 1.6, 1); seg(1.6, 1.63, 1); seg(1.63, 1.97, 6);
  seg(1.97, 2, 1); seg(2, 2.03, 1); seg(2.03, 2.96, 19); seg(2.96, 3, 1); seg(3, 3.03, 1); seg(3.03, 4, 25);
  const ss = half.concat([4], half.map((s) => 8 - s).reverse());
  const NX = xs.length, NS = ss.length;
  const pos = new Float32Array(NX * NS * 3), nor = new Float32Array(NX * NS * 3);
  for (let i = 0; i < NX; i++) {
    const S = surf.sec(xs[i]);
    for (let j = 0; j < NS; j++) {
      const p = surf.P(xs[i], ss[j], S), o = (i * NS + j) * 3;
      pos[o] = p[0]; pos[o + 1] = p[1]; pos[o + 2] = p[2];
    }
  }
  // Fair the pillar bases along the car: where the glasshouse grows out of the deck (C-pillar)
  // and the scuttle (A-pillar), average the shoulder and pillar rows over nearby stations so
  // the reflections run through without an S-bend.
  {
    const zones = [...(shape.fair ? [[-2.3, -1.15]] : []), [0.45, 1.25]];
    const wOf = (x) => Math.max(...zones.map(([a, b]) => smooth(a, a + 0.12, x) * (1 - smooth(b - 0.12, b, x))));
    const sig = 0.06, src = pos.slice();
    for (let j = 0; j < NS; j++) {
      const sf = ss[j] <= 4 ? ss[j] : 8 - ss[j];
      const ws = smooth(1.75, 2.0, sf) * (1 - smooth(3.3, 3.8, sf));
      if (ws <= 0) continue;
      for (let i = 1; i < NX - 1; i++) {
        const w = ws * wOf(xs[i]);
        if (w <= 0) continue;
        let sy = 0, sz = 0, sw = 0;
        for (let k = i - 12; k <= i + 12; k++) {
          if (k < 0 || k >= NX) continue;
          const g = Math.exp(-((xs[k] - xs[i]) ** 2) / (2 * sig * sig)), q = (k * NS + j) * 3;
          sy += g * src[q + 1]; sz += g * src[q + 2]; sw += g;
        }
        const o = (i * NS + j) * 3;
        pos[o + 1] = lerp(src[o + 1], sy / sw, w); pos[o + 2] = lerp(src[o + 2], sz / sw, w);
      }
    }
  }
  // Normals from the grid itself (dP/dx cross dP/ds), independent of how panels are cut.
  for (let i = 0; i < NX; i++) {
    for (let j = 0; j < NS; j++) {
      const o = (i * NS + j) * 3;
      if (i === 0 || i === NX - 1) continue;
      const a = ((i - 1) * NS + j) * 3, b = ((i + 1) * NS + j) * 3;
      const jm = j === 0 ? NS - 2 : j - 1, jp = j === NS - 1 ? 1 : j + 1;
      const c = (i * NS + jm) * 3, d = (i * NS + jp) * 3;
      const ax = pos[b] - pos[a], ay = pos[b + 1] - pos[a + 1], az = pos[b + 2] - pos[a + 2];
      const bx = pos[d] - pos[c], by = pos[d + 1] - pos[c + 1], bz = pos[d + 2] - pos[c + 2];
      const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      const l = Math.hypot(nx, ny, nz) || 1;
      nor[o] = nx / l; nor[o + 1] = ny / l; nor[o + 2] = nz / l;
    }
  }
  // The end stations close to a line: they take the normals of the next station in,
  // so the nose and tail faces shade evenly instead of showing a seam down the middle.
  for (const [i, k] of [[0, 1], [NX - 1, NX - 2]]) {
    for (let j = 0; j < NS; j++) {
      const o = (i * NS + j) * 3, q = (k * NS + j) * 3;
      nor[o] = nor[q]; nor[o + 1] = nor[q + 1]; nor[o + 2] = nor[q + 2];
    }
  }
  return { xs, ss, NX, NS, pos, nor };
}

// ----------------------------------------------------------------- cutter --

function makeCutter(THREE, surf, grid) {
  const { xs, ss, NX, NS, pos, nor } = grid;

  // A vertex as the fields see it.
  function vert(x, s, p, n, id) {
    return { x, s, sf: s <= 4 ? s : 8 - s, side: s <= 4 ? 1 : -1, y: p[1], z: p[2], az: Math.abs(p[2]), p, n, id };
  }
  function gridVert(i, j) {
    const id = i * NS + j, o = id * 3;
    return vert(xs[i], ss[j], [pos[o], pos[o + 1], pos[o + 2]], [nor[o], nor[o + 1], nor[o + 2]], id);
  }
  function between(a, b, t) {
    const x = lerp(a.x, b.x, t), s = lerp(a.s, b.s, t);
    const n = [lerp(a.n[0], b.n[0], t), lerp(a.n[1], b.n[1], t), lerp(a.n[2], b.n[2], t)];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    n[0] /= l; n[1] /= l; n[2] /= l;
    return vert(x, s, surf.P(x, s), n, -1);
  }
  function crossing(a, b, f, g) {   // a inside, b outside
    let lo = 0, hi = 1;
    for (let k = 0; k < 11; k++) { const m = (lo + hi) / 2; if (f(between(a, b, m)) >= g) lo = m; else hi = m; }
    return between(a, b, lo);
  }
  function clip(poly, f, g) {
    const vals = poly.map((v) => f(v));
    if (vals.every((v) => v >= g)) return poly;
    if (vals.every((v) => v < g)) return [];
    const out = [];
    for (let k = 0; k < poly.length; k++) {
      const a = poly[k], b = poly[(k + 1) % poly.length], fa = vals[k], fb = vals[(k + 1) % poly.length];
      if (fa >= g) { out.push(a); if (fb < g) out.push(crossing(a, b, f, g)); }
      else if (fb >= g) out.push(crossing(b, a, f, g));
    }
    return out;
  }

  // Cut one panel. o: { x0, x1, s0, s1, fields, gap, offset }
  //   gap     metres to pull every field boundary inwards (half of a shut-line gap)
  //   offset  metres to push the surface along its normal (+ outwards)
  function cut(o) {
    const g = o.gap || 0, off = o.offset || 0, fields = o.fields || [];
    const x0 = o.x0 == null ? -Infinity : o.x0, x1 = o.x1 == null ? Infinity : o.x1;
    const s0 = o.s0 == null ? 0 : o.s0, s1 = o.s1 == null ? 8 : o.s1;
    let i0 = 0, i1 = NX - 1, j0 = 0, j1 = NS - 1;
    while (i0 < NX - 2 && xs[i0 + 1] <= x0) i0++;
    while (i1 > 1 && xs[i1 - 1] >= x1) i1--;
    while (j0 < NS - 2 && ss[j0 + 1] <= s0) j0++;
    while (j1 > 1 && ss[j1 - 1] >= s1) j1--;
    const all = fields.slice();
    if (xs[i0] < x0) all.push((v) => v.x - x0);
    if (xs[i1] > x1) all.push((v) => x1 - v.x);
    if (ss[j0] < s0) all.push((v) => (v.s - s0) * 0.3);
    if (ss[j1] > s1) all.push((v) => (s1 - v.s) * 0.3);
    const P = [], N = [], I = [], map = new Map();
    const emit = (v) => {
      if (v.id >= 0 && map.has(v.id)) return map.get(v.id);
      const k = P.length / 3;
      P.push(v.p[0] + v.n[0] * off, v.p[1] + v.n[1] * off, v.p[2] + v.n[2] * off);
      N.push(v.n[0], v.n[1], v.n[2]);
      if (v.id >= 0) map.set(v.id, k);
      return k;
    };
    const cache = new Map();
    const gv = (i, j) => { const id = i * NS + j; let v = cache.get(id); if (!v) { v = gridVert(i, j); cache.set(id, v); } return v; };
    for (let i = i0; i < i1; i++) {
      for (let j = j0; j < j1; j++) {
        const q = [gv(i, j), gv(i + 1, j), gv(i + 1, j + 1), gv(i, j + 1)];
        let full = true, none = false;
        for (const f of all) {
          let inside = 0;
          for (const v of q) if (f(v) >= g) inside++;
          if (inside < 4) full = false;
          if (inside === 0) { none = true; break; }
        }
        if (none) continue;
        if (full) {
          const a = emit(q[0]), b = emit(q[1]), c = emit(q[2]), d = emit(q[3]);
          I.push(a, b, c, a, c, d);
          continue;
        }
        for (const tri of [[q[0], q[1], q[2]], [q[0], q[2], q[3]]]) {
          let poly = tri;
          for (const f of all) { poly = clip(poly, f, g); if (poly.length < 3) break; }
          if (poly.length < 3) continue;
          const k = poly.map(emit);
          for (let m = 1; m < k.length - 1; m++) I.push(k[0], k[m], k[m + 1]);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    geo.setIndex(I);
    return geo;
  }
  return { cut };
}

// ------------------------------------------------------------------ build --

export function build(ctx) {
  const { THREE, DIM, LAYOUT, shape, materials } = ctx;
  const surf = makeSurface(DIM, shape);
  const grid = makeGrid(surf, shape);
  const TOP = shape.top, FOOT = shape.foot;          // rear screen: x of its top and bottom edges
  const { cut } = makeCutter(THREE, surf, grid);

  const mesh = (geo, mat) => new THREE.Mesh(geo, mat);
  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.1, ...o });
  const G = 0.0018;   // half a shut-line gap

  // Section data per x, memoised (fields ask for it constantly).
  const secMemo = new Map();
  const sec = (x) => { let S = secMemo.get(x); if (!S) { S = surf.sec(x); if (secMemo.size < 200000) secMemo.set(x, S); } return S; };

  // ---- shut lines, as fields (positive inside, metres) ----
  const R = DIM.archRadius, WY = DIM.front.tyreRadius, ZWELL = 0.52;
  const AXF = DIM.frontAxleX, AXR = DIM.rearAxleX;
  // Wheel arches: outside the wheel well.
  const arch = (v) => {
    const a = Math.min(R - Math.hypot(v.x - AXF, v.y - WY), v.az - ZWELL);
    const b = Math.min(R - Math.hypot(v.x - AXR, v.y - WY), v.az - ZWELL);
    return -Math.max(a, b);
  };
  const xe = (v) => v.x + surf.kk(v.x) * v.az * v.az;          // x measured along the plan-curved screens
  const sillY = (v) => { const S = sec(v.x); return S.bot + S.r + 0.035; };
  const d3 = (v) => { const S = sec(v.x); return Math.hypot(v.az - S.z3, v.y - S.y3); };   // distance from the s=3 line
  const dA = (v) => (v.sf >= 3 ? sec(v.x).z3 - v.az : -d3(v));                           // signed: + onto the top, - down the side
  const pw = (pts) => curve(pts);
  // Front bumper seam: up the flank from the arch to the headlamp, then the bonnet's leading edge.
  const xbSide = pw([[0, 1.745], [0.40, 1.745], [0.64, 1.875], [0.77, 1.93], [2, 1.93]]);
  const xLead = (z) => 2.085 - 0.26 * z * z;
  const xbf = (v) => (v.sf <= 2 ? xbSide(v.y) : v.sf >= 3 ? xLead(v.az) : lerp(1.93, 1.988, v.sf - 2));
  // Rear bumper seam: from the arch up and back to the tail lamp, then level under lamp and boot lid.
  const YBT = 0.79;
  const xbr = pw([[0, -1.745], [0.42, -1.745], [YBT, -2.12], [2, -2.12]]);
  const inRearBumper = (v) => Math.min(xbr(v.y) - v.x, YBT - v.y);
  // Edge of rear window and boot lid (half width).
  const zEdgeR = shape.lid;
  // Rear edge of the rear door: round the arch low down, then up and back to the belt.
  const xRD = (y) => (y < 0.66 ? AXR + Math.sqrt(Math.max(0, (R + 0.05) ** 2 - (y - WY) ** 2))
    : lerp(AXR + Math.sqrt((R + 0.05) ** 2 - (0.66 - WY) ** 2), DIM.rearDoorRearX, clamp((y - 0.66) / 0.34, 0, 1.2)));
  // Rear edge of the side glass, by height fraction between belt and roof rail.
  const xKink = pw([[0, -1.22], [0.16, -1.31], [0.5, -1.19], [1, -0.94]]);
  const BP = DIM.bPillarX, FD = DIM.frontDoorFrontX;

  // ---- regions cut out of the painted panels (lamps, grille, intakes) ----
  const hlLoF = pw([[0.30, 0.690], [0.40, 0.688], [0.45, 0.638], [0.75, 0.635], [1, 0.635]]);
  const hlLoS = pw([[1.80, 0.708], [1.95, 0.65], [2.03, 0.635], [2.2, 0.635]]);
  const hlHiS = pw([[1.80, 0.713], [1.87, 0.752], [1.93, 0.773], [2.2, 0.80]]);
  // The lamp stops where the skin turns to face upwards: the top of the nose above it stays body colour.
  const inHL = (v) => Math.min(v.az - 0.315, v.x - 1.80, v.y - Math.max(hlLoF(v.az), hlLoS(v.x)),
    v.sf <= 2 ? hlHiS(v.x) - v.y : v.x - xbf(v), 0.1 * (0.5 - v.n[1]));
  const twin = shape.grille === 'twin';
  const GR = twin ? { z: 0.181, y: 0.645, a: 0.153, b: 0.091 } : { z: 0, y: 0.640, a: 0.285, b: 0.062 };
  const inGrille = (v) => (v.x < 1.9 ? -1
    : 0.1 * (1 - Math.pow(Math.pow(Math.abs(v.az - GR.z) / GR.a, 4) + Math.pow(Math.abs(v.y - GR.y) / GR.b, 4), 0.25)));
  const inCentreIntake = (v) => Math.min(v.y - 0.232, 0.39 - v.y, 0.355 + (0.39 - v.y) * 0.32 - v.az, v.x - 2.0);
  const inSideIntake = (v) => Math.min(v.y - 0.24 - Math.max(0, v.az - 0.66) * 0.35, 0.385 + (v.az - 0.47) * 0.3 - v.y, v.az - 0.47 - (v.y - 0.24) * 0.12, 0.80 - v.az, v.x - 1.9);
  const inLip = (v) => Math.min(0.218 - v.y, v.x - 1.80);
  const frontHoles = (v) => -Math.max(inHL(v), shape.grille === 'closed' ? -1 : inGrille(v), inCentreIntake(v), inSideIntake(v));

  // Tail lamps: L-shaped, tall on the corner, slimmer across the boot lid, tapering along the flank.
  const tlLoR = pw([[0, 0.885], [0.585, 0.885], [0.625, 0.83], [1, 0.83]]);
  const tlLoS = pw([[-2.5, 0.825], [-2.36, 0.835], [-2.15, 0.93]]);
  const tlHiS = pw([[-2.5, 0.998], [-2.33, 0.993], [-2.15, 0.95]]);
  const tlLo = (v) => Math.max(tlLoR(v.az), tlLoS(v.x));
  const inTL = (v) => Math.min(v.az - 0.33, v.y - tlLo(v), Math.min(0.99, tlHiS(v.x)) - v.y, -2.15 - v.x);
  const inPlateR = (v) => Math.min(0.28 - v.az, v.y - 0.808, 0.94 - v.y, -2.3 - v.x);
  const hasTip = ctx.has('exhaust_rear');
  const inTip = (v) => (hasTip && v.side === LAYOUT.tailpipeSide && v.x < -2.3 ? 0.058 - Math.hypot(v.az - 0.43, v.y - 0.345) : -1);
  const inDiff = (v) => Math.min(0.415 - v.y, 0.60 + (0.415 - v.y) * 0.3 - v.az, -2.23 - v.x);
  // Fuel filler flap (rounded square on one rear quarter).
  const FLAP = { x: -1.80, y: 0.86, r: 0.07 };
  const hasFlap = ctx.has('fuel_filler');
  const inFlap = (v) => (!hasFlap || v.sf < 1.2 || v.sf > 2 ? -1 : FLAP.r - Math.pow(Math.pow(v.x - FLAP.x, 4) + Math.pow(v.y - FLAP.y, 4), 0.25));

  // z of the flank at (x, y).
  const sideZ = (x, y) => {
    const S = sec(x); let lo = 1, hi = 2;
    for (let k = 0; k < 20; k++) { const m = (lo + hi) / 2; if (surf.pt(S, m)[1] < y) lo = m; else hi = m; }
    return surf.pt(S, lo)[0];
  };

  // ---- projecting details onto the nose / tail: x of the skin at a given (z, y) ----
  const ringPoly = (x) => {
    const S = sec(x), pts = [];
    for (let k = 0; k <= 64; k++) pts.push(surf.pt(S, (k / 64) * 4));
    return pts;
  };
  const inRing = (x, az, y) => {
    const p = ringPoly(x); let inside = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      if ((p[i][1] > y) !== (p[j][1] > y) && az < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) inside = !inside;
    }
    return inside;
  };
  const xSkin = (front, az, y) => {
    let lo = front ? 1.7 : -1.9, hi = front ? surf.X1 : surf.X0;
    for (let k = 0; k < 22; k++) { const m = (lo + hi) / 2; if (inRing(m, az, y)) lo = m; else hi = m; }
    return lo;
  };
  // Point and outward normal on the nose (front = true) or tail, pushed out by `off`.
  const proj = (front, z, y, off = 0) => {
    const az = Math.abs(z), h = 0.004, x = xSkin(front, az, y);
    const fz = (xSkin(front, az + h, y) - xSkin(front, Math.max(0, az - h), y)) / (az < h ? az + h : 2 * h);
    const fy = (xSkin(front, az, y + h) - xSkin(front, az, y - h)) / (2 * h);
    const sg = front ? 1 : -1, sz = z < 0 ? -1 : 1;
    const n = new THREE.Vector3(sg, -sg * fy, -sg * fz * sz).normalize();
    return { p: new THREE.Vector3(x, y, z).addScaledVector(n, off), n };
  };
  // A small patch of skin through a (z, y) lattice.
  const projGrid = (front, zs, ysOf, off, mat) => {
    const P = [], I = [];
    let ny = 0;
    zs.forEach((z) => { const ys = ysOf(z); ny = ys.length; ys.forEach((y) => { const q = proj(front, z, y, off).p; P.push(q.x, q.y, q.z); }); });
    for (let i = 0; i < zs.length - 1; i++) for (let j = 0; j < ny - 1; j++) {
      const a = i * ny + j, b = a + ny;
      I.push(a, b, b + 1, a, b + 1, a + 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setIndex(I); geo.computeVertexNormals();
    mat.side = THREE.DoubleSide;
    return mesh(geo, mat);
  };
  // Put an object (modelled facing +Z) on the nose / tail at (z, y).
  const place = (obj, front, z, y, off = 0) => {
    const q = proj(front, z, y, off);
    obj.position.copy(q.p);
    obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), q.n);
    return obj;
  };
  // Honeycomb grille mesh, drawn once into a canvas and tiled across the intakes.
  let honeyTex = null;
  const honeycomb = () => {
    if (honeyTex || typeof document === 'undefined') return honeyTex;
    const c = document.createElement('canvas'); c.width = 64; c.height = 112;
    const g = c.getContext('2d');
    g.fillStyle = '#2b2e33'; g.fillRect(0, 0, 64, 112);
    const hex = (cx, cy, r) => {
      g.beginPath();
      for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + (k * Math.PI) / 3; g.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a)); }
      g.closePath(); g.fill();
    };
    g.fillStyle = '#030304';
    for (const [cx, cy] of [[0, 0], [64, 0], [32, 56], [0, 112], [64, 112]]) hex(cx, cy, 30);
    honeyTex = new THREE.CanvasTexture(c);
    honeyTex.wrapS = honeyTex.wrapT = THREE.RepeatWrapping;
    honeyTex.colorSpace = THREE.SRGBColorSpace;
    honeyTex.anisotropy = 4;
    return honeyTex;
  };
  // Flat (z, y) texture coordinates for a patch on the nose or tail: `per` metres per texture tile.
  const planarUV = (geo, per) => {
    const a = geo.attributes.position.array, uv = new Float32Array((a.length / 3) * 2);
    for (let i = 0, j = 0; i < a.length; i += 3, j += 2) { uv[j] = a[i + 2] / per; uv[j + 1] = a[i + 1] / (per * 1.75); }
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    return geo;
  };
  const meshMat = () => { const t = honeycomb(); return std(t ? 0xffffff : 0x141518, { roughness: 0.7, metalness: 0.1, map: t }); };
  const glow = (color, intensity = 1.2) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.3 });
  const chrome = () => std(0xc9ced4, { roughness: 0.18, metalness: 1 });

  const paintMesh = (o) => mesh(cut({ gap: G, ...o }), materials.paint);
  const part = (id, obj) => ctx.part(id, obj, { shell: true });
  const group = (...kids) => { const g = new THREE.Group(); for (const k of kids) g.add(k); return g; };
  const black = () => new THREE.MeshPhysicalMaterial({ color: 0x08090a, roughness: 0.12, metalness: 0.2, clearcoat: 1 });
  const plastic = () => std(0x15171a, { roughness: 0.8, metalness: 0 });

  // ---- centre panels ----
  part('bonnet', paintMesh({ x0: 0.5, x1: 2.1, s0: 2.9, s1: 5.1,
    fields: [(v) => (v.sf - 3) * 0.6, (v) => xLead(v.az) - v.x, (v) => xe(v) - 0.86] }));
  part('windscreen', mesh(cut({ gap: G, x0: -0.2, x1: 0.85, s0: 2.9, s1: 5.1,
    fields: [(v) => dA(v) - 0.032, (v) => xe(v) - 0.05, (v) => 0.80 - xe(v)] }), materials.glass));
  part('roof', paintMesh({ x0: TOP - 0.15, x1: 0.1, s0: 2.5, s1: 5.5, fields: [(v) => dA(v) + 0.028, (v) => xe(v) - TOP, (v) => 0.05 - xe(v)] }));
  part('rear_window', mesh(cut({ gap: G, x0: FOOT - 0.06, x1: TOP + 0.25, s0: 2.9, s1: 5.1,
    fields: [(v) => (v.sf - 3) * 0.6, (v) => zEdgeR(v.x) - v.az, (v) => xe(v) - FOOT, (v) => TOP - xe(v)] }), materials.glass));
  part('boot', group(
    paintMesh({ x1: Math.max(-2.0, FOOT + 0.08), fields: [(v) => zEdgeR(v.x) - v.az, (v) => FOOT - xe(v), (v) => v.y - YBT,
      (v) => -Math.max(inTL(v), inPlateR(v))] }),
    mesh(cut({ gap: -0.03, x1: -2.2, fields: [inPlateR], offset: -0.006 }), materials.paint),   // number-plate recess
  ));
  // Front bumper: skin with openings, dark intake fills behind them.
  const intakeFill = (f) => mesh(planarUV(cut({ gap: -0.03, x0: 1.85, fields: [f], offset: -0.014 }), 0.026), meshMat());
  part('bumper_front', group(
    paintMesh({ x0: 1.7, fields: [(v) => v.x - xbf(v), arch, frontHoles] }),
    intakeFill(inCentreIntake), intakeFill(inSideIntake),
    mesh(cut({ x0: 1.78, fields: [inLip, arch], offset: 0.0025 }), plastic()),                       // lower lip
    ...[1, -1].map((sd) => projGrid(true, [0.50, 0.56, 0.62, 0.68, 0.74, 0.785].map((z) => sd * z),
      (z) => { const y = 0.318 + (Math.abs(z) - 0.47) * 0.1; return [y, y + 0.012]; }, -0.004, std(0x2a2d31, { roughness: 0.35, metalness: 0.6 }))),   // blades across the outer intakes
  ));

  // Grille: bright surround, dark recess and slats. Upright slats in a twin grille, level ones in a single.
  if (shape.grille === 'closed') {
    part('grille', group(
      mesh(cut({ x0: 1.9, fields: [inGrille, (v) => 0.003 - inGrille(v)], offset: 0.003 }), black()),        // a blank panel: only its edge shows
      mesh(cut({ x0: 1.9, fields: [(v) => inGrille(v) - 0.003], offset: 0.003 }), materials.paint),
    ));
  } else {
    const g = group(
      mesh(cut({ x0: 1.9, fields: [inGrille, (v) => (twin ? 0.012 : 0.006) - inGrille(v)], offset: 0.004 }), twin ? chrome() : black()),
      mesh(cut({ gap: -0.03, x0: 1.9, fields: [inGrille], offset: -0.022 }), std(0x050607, { roughness: 0.9 })),
    );
    const slat = () => std(0x1b1d21, { roughness: 0.25, metalness: 0.8 });
    if (twin) {
      for (const sd of [1, -1]) for (let k = 0; k < 8; k++) {
        const u = -0.78 + (k * 1.56) / 7, zc = GR.z + u * GR.a;
        const hb = GR.b * Math.pow(1 - Math.pow(Math.abs(u), 4), 0.25) * 0.93;
        const ys = []; for (let j = 0; j <= 6; j++) ys.push(GR.y - hb + (2 * hb * j) / 6);
        g.add(projGrid(true, [sd * (zc - 0.0045), sd * (zc + 0.0045)], () => ys, -0.006, slat()));
      }
    } else {
      for (const u of [-0.45, 0, 0.45]) {
        const y = GR.y + u * GR.b, w = GR.a * Math.pow(1 - Math.pow(Math.abs(u), 4), 0.25) * 0.95, zs = [];
        for (let j = 0; j <= 16; j++) zs.push(-w + (2 * w * j) / 16);
        g.add(projGrid(true, zs, () => [y - 0.005, y + 0.005], -0.006, slat()));
      }
    }
    part('grille', g);
  }

  // Headlamps with projector lenses; fog lamps in the outer intakes.
  for (const [sfx, sd, s0, s1] of [['r', 1, 0, 4], ['l', -1, 4, 8]]) {
    const hl = group(mesh(cut({ x0: 1.78, s0, s1, fields: [inHL] }),
      new THREE.MeshPhysicalMaterial({ color: 0xaab2bc, roughness: 0.24, metalness: 0.9, clearcoat: 1, clearcoatRoughness: 0.02 })));
    // Black inner bezel round the edge, then the LED eyebrow running along the top of the lamp.
    hl.add(mesh(cut({ x0: 1.78, s0, s1, fields: [inHL, (v) => 0.011 - inHL(v)], offset: 0.0008 }), std(0x0b0c0e, { roughness: 0.35 })));
    hl.add(mesh(cut({ x0: 1.78, s0, s1, fields: [(v) => inHL(v) - 0.013, (v) => 0.019 - inHL(v), (v) => v.y - 0.728, (v) => 0.80 - v.az] , offset: 0.0016 }), glow(0xf2f7ff, 1.5)));
    for (const zc of [0.515, 0.655]) {
      hl.add(place(mesh(new THREE.CircleGeometry(0.028, 24), std(0x2a2f36, { roughness: 0.08, metalness: 1 })), true, sd * zc, 0.693, 0.0015));
      hl.add(place(mesh(new THREE.CircleGeometry(0.012, 16), std(0xd5dbe2, { roughness: 0.05, metalness: 1 })), true, sd * zc, 0.693, 0.002));
    }
    part('headlight_' + sfx, hl);
    const fog = group();
    const lens = mesh(new THREE.CylinderGeometry(0.027, 0.03, 0.012, 20), glow(0xfff6dc, 0.9));
    lens.geometry.rotateX(Math.PI / 2);
    fog.add(place(lens, true, sd * 0.575, 0.372, -0.006));
    const bezel = mesh(new THREE.TorusGeometry(0.031, 0.005, 8, 24), std(0x0c0d0f, { roughness: 0.4 }));
    fog.add(place(bezel, true, sd * 0.575, 0.372, -0.002));
    ctx.part('foglight_' + sfx, fog);
  }
  // Rear bumper with the dark diffuser-style insert.
  part('bumper_rear', group(
    paintMesh({ x1: -1.7, fields: [inRearBumper, arch, (v) => -inDiff(v)] }),
    mesh(cut({ x1: -2.2, fields: [inDiff, inRearBumper, (v) => -inTip(v)] }), plastic()),
    mesh(cut({ x1: -2.2, fields: [(v) => Math.min(v.y - 0.452, 0.474 - v.y, v.az - 0.58, 0.78 - v.az)], offset: 0.0012 }),
      std(0x7d0a0f, { roughness: 0.25 })),   // reflectors
  ));

  // Roof aerial fin.
  {
    const fin = mesh(new THREE.SphereGeometry(1, 20, 12), materials.paint);
    fin.geometry.applyMatrix4(new THREE.Matrix4().makeShear(0, 0, -0.9, 0, 0, 0));
    fin.scale.set(0.075, 0.042, 0.022);
    fin.position.set(TOP + 0.13, surf.topC(TOP + 0.13) - 0.002, 0);
    ctx.trim(fin, { shell: true });
  }

  // Tail lamps.
  for (const [sfx, s0, s1] of [['r', 0, 4], ['l', 4, 8]]) {
    const lens = new THREE.MeshPhysicalMaterial({ color: 0x8a0c12, emissive: 0x3a0206, emissiveIntensity: 0.6, roughness: 0.12, clearcoat: 1 });
    const bar = (f) => mesh(cut({ x1: -2.1, s0, s1, fields: [(v) => inTL(v) - 0.01, f], offset: 0.0015 }), glow(0xff0d12, 0.9));
    part('taillight_' + sfx, group(
      mesh(cut({ x1: -2.1, s0, s1, fields: [inTL] }), lens),
      bar((v) => 0.014 - Math.abs(v.y - tlLo(v) - 0.032)),
      bar((v) => Math.min(0.011 - Math.abs(v.y - tlLo(v) - 0.085), v.az - 0.64)),
    ));
  }

  // Single exhaust tip.
  if (hasTip) {
    const sd = LAYOUT.tailpipeSide, tip = group();
    const tube = mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.16, 28, 1, true), chrome());
    tube.material.side = THREE.DoubleSide; tube.material.name = 'tailpipe'; tube.rotation.z = Math.PI / 2;
    const inner = mesh(new THREE.CircleGeometry(0.039, 24), std(0x050505, { roughness: 1 }));
    inner.rotation.y = -Math.PI / 2; inner.position.x = 0.05;
    tube.scale.y = 0.85; tip.add(tube, inner); tip.position.set(-2.378, 0.345, sd * 0.43);
    ctx.trim(tip, { shell: true });
  }

  // Wheel-arch liners: a dark tub behind each arch so the wells are closed.
  for (const ax of [AXF, AXR]) for (const sd of [1, -1]) {
    const Pp = [], I = [], N = 44, RL = R + G, zi = ZWELL - 0.004;
    for (let i = 0; i <= N; i++) {
      const a = lerp(-0.52, Math.PI + 0.52, i / N), x = ax + RL * Math.cos(a);
      const y = Math.max(WY + RL * Math.sin(a), sec(x).bot);
      Pp.push(x, y, sd * (sideZ(x, y) - 0.001), x, y, sd * zi, x, y, sd * zi);
    }
    const c = (N + 1) * 3; Pp.push(ax, WY, sd * zi);
    for (let i = 0; i < N; i++) { const a = i * 3; I.push(a, a + 1, a + 4, a, a + 4, a + 3, c, a + 2, a + 5); }
    I.push(c, N * 3 + 2, 2);   // close the wall below the hub
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(Pp, 3));
    geo.setIndex(I); geo.computeVertexNormals();
    const m = std(0x0b0c0e, { roughness: 0.95, metalness: 0 }); m.side = THREE.DoubleSide;
    ctx.trim(mesh(geo, m), { shell: true });
  }

  // Wipers parked along the base of the windscreen, and the black cowl panel under them.
  {
    const wm = () => std(0x0a0b0c, { roughness: 0.7 });
    const onScreen = (z, xeT, lift) => {
      const az = Math.abs(z); let x = xeT - 0.25 * az * az;
      x = xeT - surf.kk(x) * az * az;
      return new THREE.Vector3(x, sec(x).T(az) + lift, z);
    };
    const g = group();
    for (const [za, zb, zp] of [[0.60, 0.06, 0.50], [-0.02, -0.56, -0.10]]) {
      const pts = []; for (let k = 0; k <= 12; k++) pts.push(onScreen(lerp(za, zb, k / 12), 0.755, 0.012));
      g.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.007, 6), wm()));
      const arm = [onScreen(zp, 0.835, 0.016), onScreen(lerp(zp, (za + zb) / 2, 0.5), 0.80, 0.03), onScreen((za + zb) / 2, 0.757, 0.022)];
      g.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(arm), 16, 0.005, 6), wm()));
    }
    part('wipers', g);
    ctx.trim(mesh(cut({ x0: 0.5, x1: 0.95, s0: 2.9, s1: 5.1,
      fields: [(v) => (v.sf - 3) * 0.6, (v) => xe(v) - 0.80, (v) => 0.86 - xe(v)] }), plastic()), { shell: true });
  }

  // Blank number plates, parking sensors and the reversing camera.
  {
    const plate = (front, y, off) => {
      const p = mesh(new THREE.BoxGeometry(0.372, 0.118, 0.004), std(0xd9dcdf, { roughness: 0.5 }));
      const rim = mesh(new THREE.BoxGeometry(0.39, 0.136, 0.003), std(0x0d0e10, { roughness: 0.6 })); rim.position.z = -0.001; p.add(rim);
      const q = proj(front, 0, y, off);
      p.position.copy(q.p); p.rotation.y = front ? Math.PI / 2 : -Math.PI / 2;
      p.rotation.reorder('YXZ'); p.rotation.x = -Math.asin(clamp(q.n.y, -1, 1));
      return p;
    };
    ctx.trim(plate(true, 0.478, -0.0005), { shell: true });
    {
      const rp = mesh(new THREE.BoxGeometry(0.372, 0.118, 0.004), std(0xd9dcdf, { roughness: 0.5 }));
      const rim = mesh(new THREE.BoxGeometry(0.39, 0.136, 0.003), std(0x0d0e10, { roughness: 0.6 })); rim.position.z = -0.001; rp.add(rim);
      rp.position.set(xSkin(false, 0.1, 0.874) - 0.003, 0.874, 0); rp.rotation.y = -Math.PI / 2;
      ctx.trim(rp, { shell: true });
    }
    const g = group();
    const dot = (front, z, y) => g.add(place(mesh(new THREE.CircleGeometry(0.0115, 16), std(0x6d737b, { roughness: 0.35 })), front, z, y, 0.0012));
    for (const sd of [1, -1]) {
      dot(true, sd * 0.30, 0.50); dot(true, sd * 0.69, 0.50);
      dot(false, sd * 0.27, 0.62); dot(false, sd * 0.70, 0.63);
    }
    const cam = mesh(new THREE.BoxGeometry(0.034, 0.014, 0.012), std(0x0a0a0b, { roughness: 0.4 }));
    g.add(place(cam, false, 0, 0.957, 0.004));
    part('parking_sensors', g);
  }

  // ---- underbody: dark floor, body-colour sills ----
  const notBumper = [(v) => xbSide(v.y) - v.x, (v) => -inRearBumper(v), arch];
  part('underbody', group(
    mesh(cut({ gap: G, x0: -2.2, x1: 1.8, fields: [(v) => (1 - v.sf) * 0.3, ...notBumper] }), plastic()),
    paintMesh({ x0: -2.2, x1: 1.8, fields: [(v) => (v.sf - 1) * 0.3, (v) => sillY(v) - v.y, ...notBumper] }),
  ));

  // ---- sides ----
  for (const [sfx, s0, s1] of [['r', 0, 4], ['l', 4, 8]]) {
    const aboveSill = (v) => v.y - sillY(v);
    const belowBelt = (v) => (2 - v.sf) * 0.3;
    const tau = (v) => v.sf - 2;

    part('fender_' + sfx, paintMesh({ x0: 0.6, x1: 2.0, s0, s1, fields: [
      aboveSill, (v) => (3 - v.sf) * 0.3, (v) => v.x - FD, (v) => xbf(v) - v.x, arch, (v) => -inHL(v),
      (v) => (v.sf < 2 ? 1 : Math.max(xe(v) - 0.80, d3(v) - 0.028))] }));

    // Doors: painted skin up to the belt, then frame and glass above it.
    const door = (xFront, xRear, glassFront, glassRear) => {
      const upper = [(v) => (v.sf - 2) * 0.3, (v) => -dA(v) - 0.028, xFront, xRear];
      const inGlass = (v) => Math.min(v.y - sec(v.x).belt - 0.03, d3(v) - 0.052, glassFront(v), glassRear(v));
      return group(
        paintMesh({ x0: -1.5, x1: 0.7, s0, s1, fields: [aboveSill, belowBelt, xFront, xRear] }),
        mesh(cut({ gap: G, x0: -1.5, x1: 0.7, s0, s1, fields: [...upper, (v) => -inGlass(v)] }), black()),
        mesh(cut({ x0: -1.5, x1: 0.7, s0, s1, fields: [...upper, inGlass] }), materials.glass),
      );
    };
    const sd = s0 === 0 ? 1 : -1;
    // Door handle: a body-colour bar sitting on the flank crease.
    const handle = (xc) => {
      const h = mesh(new THREE.CapsuleGeometry(0.0125, 0.15, 6, 14), materials.paint);
      h.geometry.rotateZ(Math.PI / 2);
      const p0 = surf.P(xc - 0.08, 1.63), p1 = surf.P(xc + 0.08, 1.63);
      h.scale.set(1, 1, 0.7);
      h.position.set(xc, (p0[1] + p1[1]) / 2 + 0.004, sd * Math.min((p0[2] + p1[2]) / 2 + 0.003, DIM.width / 2 - 0.0095));
      h.rotation.z = Math.atan2(p1[1] - p0[1], 0.16);
      return h;
    };
    const dF = door((v) => FD - v.x, (v) => v.x - BP, (v) => 0.57 - v.x, (v) => v.x - (BP + 0.045));
    dF.add(handle(BP + 0.14));
    part('door_f' + sfx, dF);
    const dR = door((v) => BP - v.x,
      (v) => v.x - (v.sf <= 2 ? xRD(v.y) : xKink(tau(v)) - 0.035),
      (v) => BP - 0.045 - v.x, (v) => v.x - xKink(tau(v)));
    if (ctx.has('door_r' + sfx)) dR.add(handle(-1.09));
    part('door_r' + sfx, dR);

    // Door mirror: body-colour cap on a black foot, mirror glass facing back.
    {
      const S = sec(0.56), g = group();
      const cap = mesh(new THREE.SphereGeometry(1, 28, 18), materials.paint);
      {
        const a = cap.geometry.attributes.position.array;   // squarer than a ball, fuller towards the front
        for (let i = 0; i < a.length; i += 3) {
          for (let c = 0; c < 3; c++) a[i + c] = Math.sign(a[i + c]) * Math.pow(Math.abs(a[i + c]), 0.74);
          if (a[i] > 0) { a[i + 1] *= 1 - 0.28 * a[i]; a[i + 2] *= 1 - 0.22 * a[i]; }   // taper towards the front
        }
        cap.geometry.computeVertexNormals();
      }
      cap.scale.set(0.062, 0.056, 0.098);
      const glassM = mesh(new THREE.CircleGeometry(1, 24), std(0xaeb8c2, { roughness: 0.05, metalness: 1 }));
      glassM.scale.set(0.08, 0.044, 1); glassM.rotation.y = -Math.PI / 2; glassM.position.x = -0.0345;
      const back = mesh(new THREE.CylinderGeometry(1, 1, 1, 24), std(0x0c0d0f, { roughness: 0.5 }));
      back.geometry.rotateZ(Math.PI / 2); back.scale.set(0.044, 0.05, 0.088); back.position.x = -0.012;
      const head = group(cap, back, glassM);
      head.position.set(0.555, S.belt + 0.078, sd * (S.zS + 0.072));
      head.rotation.y = sd * -0.12;
      const foot = mesh(new THREE.BoxGeometry(0.075, 0.03, 0.075), std(0x0c0d0f, { roughness: 0.5 }));
      foot.position.set(0.565, S.belt + 0.034, sd * (S.zS - 0.012));
      foot.rotation.x = sd * -0.5;
      g.add(head, foot);
      part('mirror_' + sfx, g);
    }

    // Fuel filler: flap in the quarter panel plus the neck behind it.
    if (hasFlap && sd === LAYOUT.fuelFillerSide) {
      const zf = sideZ(FLAP.x, FLAP.y), g = group(mesh(cut({ gap: G * 0.7, x0: -1.95, x1: -1.65, s0, s1, fields: [inFlap] }), materials.paint));
      const a = new THREE.Vector3(FLAP.x, FLAP.y, sd * (zf - 0.03)), b = new THREE.Vector3(FLAP.x + 0.07, FLAP.y - 0.24, sd * (zf - 0.27));
      const neck = mesh(new THREE.CylinderGeometry(0.024, 0.024, a.distanceTo(b), 14), std(0x3a3d42, { roughness: 0.5, metalness: 0.7 }));
      neck.position.copy(a).add(b).multiplyScalar(0.5);
      neck.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      const cap = mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.03, 20), std(0x0a0a0b, { roughness: 0.6 }));
      cap.geometry.rotateX(Math.PI / 2); cap.position.set(FLAP.x, FLAP.y, sd * (zf - 0.022));
      g.add(neck, cap);
      ctx.part('fuel_filler', g);
    }

    const quarter = [aboveSill, arch, (v) => -inRearBumper(v), (v) => -inTL(v),
      (v) => (v.side === LAYOUT.fuelFillerSide ? -inFlap(v) : 1),
      (v) => (v.sf <= 2 ? xRD(v.y) : xKink(tau(v)) - 0.035) - v.x,
      (v) => v.az - zEdgeR(v.x),
      (v) => (v.sf < 2 ? 1 : Math.max(TOP - xe(v), -0.028 - dA(v)))];
    if (shape.quarterGlass) {
      const [qa, qb] = shape.quarterGlass;
      const inQ = (v) => (v.sf < 2 || v.sf > 3 ? -1 : Math.min(v.y - sec(v.x).belt - 0.035, d3(v) - 0.055, qa - v.x - 0.25 * (v.y - 1.0), v.x - qb - 0.35 * (v.y - 1.0)));
      const o = { gap: G, x1: -0.8, s0, s1 };
      part('quarter_' + sfx, group(paintMesh({ x1: -0.8, s0, s1, fields: [...quarter, (v) => -inQ(v) - 0.012] }),
        mesh(cut({ ...o, gap: 0, fields: [(v) => inQ(v) + 0.012, (v) => -inQ(v)], offset: -0.001 }), black()),
        mesh(cut({ ...o, gap: 0, fields: [inQ], offset: -0.001 }), materials.glass)));
    } else {
      part('quarter_' + sfx, paintMesh({ x1: -0.8, s0, s1, fields: quarter }));
    }

    // A-pillar (body colour, trim).
    ctx.trim(paintMesh({ x0: -0.2, x1: 0.85, s0, s1, fields: [
      (v) => (v.sf - 2) * 0.3, (v) => dA(v) + 0.028, (v) => 0.032 - dA(v), (v) => xe(v) - 0.05, (v) => 0.80 - xe(v)] }), { shell: true });
  }

  // Charge port flap, laid on the skin where the pack says it is.
  if (ctx.has('charge_port')) {
    const at = LAYOUT.chargePort, sd = at.endsWith('right') ? 1 : -1;
    const seal = () => std(0x0b0c0e, { roughness: 0.7 });
    let field;
    if (at === 'front') field = { x0: 1.9, f: (v) => 0.05 - Math.pow(Math.pow(v.z, 4) + Math.pow(v.y - 0.70, 4), 0.25) };
    else {
      const x = at.startsWith('front') ? 0.93 : FLAP.x, y = at.startsWith('front') ? 0.80 : FLAP.y;
      field = { x0: x - 0.2, x1: x + 0.2, f: (v) => (v.side !== sd || v.sf < 1.2 || v.sf > 2 ? -1 : 0.062 - Math.pow(Math.pow(v.x - x, 4) + Math.pow(v.y - y, 4), 0.25)) };
    }
    part('charge_port', group(
      mesh(cut({ x0: field.x0, x1: field.x1, fields: [field.f], offset: 0.0012 }), seal()),
      mesh(cut({ x0: field.x0, x1: field.x1, fields: [(v) => field.f(v) - 0.005], offset: 0.0024 }), materials.paint)));
  }
}
