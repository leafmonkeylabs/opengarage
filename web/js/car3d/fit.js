// Stretches the reference car (spec.js) to the size in a pack.
//
// Three maps, one per axis, pass through matching landmarks: bumpers, axles, wheel arches and
// windscreen base along the car; floor, wheel centre, arch top, window line and roof up it; and a
// plain scale across it. Around each wheel the stretch is even, so the arches stay round.
import { DIM, curve } from './spec.js';

const mm = (v) => (Number.isFinite(v) ? v / 1000 : null);

// "225/45 R18" or "3.50-10" -> radius, width and rim radius in metres.
export function tyre(text) {
  let m = /^(?:LT|P)?(\d{2,3})\/(\d{2,3}) ?(?:Z?R|-|B) ?(\d{2})/i.exec(text || '');
  if (m) {
    const width = m[1] / 1000, rim = (m[3] * 0.0254) / 2;
    return { tyreRadius: rim + (width * m[2]) / 100, tyreWidth: width, rimRadius: rim };
  }
  m = /^(\d(?:\.\d{1,2})?) ?(?:-|R) ?(\d{2})/i.exec(text || '');
  if (!m) return null;
  const width = m[1] * 0.0254, rim = (m[2] * 0.0254) / 2;
  return { tyreRadius: rim + width * 0.9, tyreWidth: width, rimRadius: rim };
}

export function fitFor(info, layout, shape) {
  const d = info.dimensions || {};
  // A pack that doesn't know its size yet gets the reference car's, so there is still something to look at.
  const length = mm(d.length) ?? DIM.length, width = mm(d.width) ?? DIM.width, base = mm(d.wheelbase) ?? length * (DIM.wheelbase / DIM.length);
  const height = mm(d.height) ?? { suv: 1.68, pickup: 1.78, van: 1.9, mpv: 1.68 }[info.body?.style] ?? DIM.height;
  const usual = { tyreRadius: Math.min(0.37, Math.max(0.28, height * 0.222)), tyreWidth: 0.205, rimRadius: 0.2032 };
  const tf = tyre(info.tyres?.front) || usual, tr = tyre(info.tyres?.rear) || tf;
  const a = base / 2, spare = length - base;
  const k = (Math.max(tf.tyreRadius, tr.tyreRadius) + 0.042) / DIM.archRadius;       // arch size against the reference
  const arch = DIM.archRadius * k;
  let nose = mm(d.front_overhang) ?? spare * (layout === 'longitudinal' ? 0.43 : 0.48);
  const least = Math.min(arch + 0.08, spare / 2);
  nose = Math.min(Math.max(nose, least), spare - least);
  const cowl = layout === 'longitudinal' ? 0.605 : 0.52;                              // windscreen base, behind the front axle
  const R0 = DIM.archRadius, F0 = DIM.frontAxleX;
  const xs = [[DIM.tailX, -(a + spare - nose)], [-F0 - R0, -a - arch], [-F0, -a], [-F0 + R0, -a + arch],
    [DIM.cowlX, a - Math.max(cowl, arch + 0.04)], [F0 - R0, a - arch], [F0, a], [F0 + R0, a + arch], [DIM.noseX, a + nose]];
  const floor = Math.min(mm(d.ground_clearance) ?? 0.14 * (tf.tyreRadius / 0.33), tf.tyreRadius * 0.75);
  const top = tf.tyreRadius + arch, belt = Math.max(height * (shape.beltAt || 0.65), top + 0.1);
  const ys = [[0, 0], [DIM.groundClearance, floor], [0.33, tf.tyreRadius], [0.33 + R0, top], [0.929, belt], [DIM.height, height]];
  const wide = width / DIM.width;
  const wheel = (t, track, disc, x) => {
    const z = Math.min((track || width * 0.865) / 2, width / 2 - t.tyreWidth / 2 - 0.012);
    return { ...t, x, z, discRadius: Math.min((disc || 280) / 2000, t.rimRadius - 0.035) };
  };
  const same = [...xs, ...ys].every(([p, q]) => Math.abs(p - q) < 0.004) && Math.abs(wide - 1) < 0.003;
  return {
    length, width, height, nose: a + nose, tail: -(a + spare - nose), floor, belt,
    wheels: { front: wheel(tf, mm(d.track_front), d.front_disc, a), rear: wheel(tr, mm(d.track_rear), d.rear_disc, -a) },
    apply: same ? null : stretch(curve(xs), curve(ys), wide),
  };
}

// Bakes the object's transforms into its geometry, then moves every vertex through the maps.
function stretch(fx, fy, sz) {
  const h = 1e-3, dx = (x) => Math.max(0.05, (fx(x + h) - fx(x - h)) / (2 * h)), dy = (y) => Math.max(0.05, (fy(y + h) - fy(y - h)) / (2 * h));
  // The maps are flat beyond the bumpers and roof; carry on at the same offset there.
  const outside = (f, lo, hi) => (v) => (v < lo ? f(lo) + v - lo : v > hi ? f(hi) + v - hi : f(v));
  const mx = outside(fx, DIM.tailX, DIM.noseX), my = outside(fy, 0, DIM.height);
  return (THREE, obj) => {
    obj.updateMatrixWorld(true);
    const out = new THREE.Group();
    obj.traverse((m) => {
      if (!m.isMesh) return;
      const geo = m.geometry.clone().applyMatrix4(m.matrixWorld), p = geo.attributes.position.array, n = geo.attributes.normal?.array;
      for (let i = 0; i < p.length; i += 3) {
        if (n) {
          const nx = n[i] / dx(Math.min(DIM.noseX - h, Math.max(DIM.tailX + h, p[i]))), ny = n[i + 1] / dy(Math.min(DIM.height - h, Math.max(h, p[i + 1]))), nz = n[i + 2] / sz;
          const l = Math.hypot(nx, ny, nz) || 1;
          n[i] = nx / l; n[i + 1] = ny / l; n[i + 2] = nz / l;
        }
        p[i] = mx(p[i]); p[i + 1] = my(p[i + 1]); p[i + 2] *= sz;
      }
      if (m.matrixWorld.determinant() < 0) flip(geo);
      const copy = new THREE.Mesh(geo, m.material);
      copy.renderOrder = m.renderOrder;
      out.add(copy);
      m.geometry.dispose();
    });
    return out;
  };
}

// A mirrored mesh has its triangles inside out once the mirror is baked in.
function flip(geo) {
  if (!geo.index) return;
  const a = geo.index.array;
  for (let i = 0; i < a.length; i += 3) { const t = a[i]; a[i] = a[i + 1]; a[i + 1] = t; }
}
