// The same sum as garage/perf.py, so the page can answer at once. Change both together; tests/test_mods.py compares them.
export const SCALES = ['acceleration', 'speed', 'handling', 'braking', 'stamina'];

/** Round like Python does: a half goes to the even neighbour. */
function round(v, digits = 0) {
  const k = 10 ** digits, x = v * k, f = Math.floor(x), rest = x - f;
  return (Math.abs(rest - 0.5) < 1e-9 ? f + (f % 2 ? 1 : 0) : Math.round(x)) / k;
}

function time(kw, mass, drive, push, target) {
  const drag = 0.6 * drive.cda, roll = 0.012 * mass * 9.81, limit = drive.share * push * mass * 9.81;
  let v = 0, t = 0;
  while (v < target && t < 60) {
    const force = Math.min(limit, (kw * 750) / Math.max(v, 1));
    v += ((force - drag * v * v - roll) / (mass * 1.05)) * 0.01;
    t += 0.01;
    if (v <= 0) return 60;
  }
  return t;
}

/** The figures with these parts; `st` is the standard vehicle. What can't be worked out is null. */
export function estimate(st, parts) {
  const total = (k) => parts.reduce((sum, p) => sum + (p.perf?.[k] || 0), 0);
  const kw0 = st.power_kw, nm0 = st.torque_nm, kg0 = st.weight_kg;
  const kw = kw0 ? Math.max(0.1, kw0 + total('power_kw')) : null, nm = nm0 ? Math.max(0.1, nm0 + total('torque_nm')) : null, kg = kg0 ? Math.max(10, kg0 + total('weight_kg')) : null;
  const out = { power_kw: kw && round(kw, 1), torque_nm: nm && round(nm), weight_kg: kg && round(kg), kw_per_tonne: kw && kg ? round((kw / kg) * 1000, 1) : null, zero_to_100: null, top_speed: null };
  const scale = Object.fromEntries(SCALES.map((k) => [k, null]));
  if (st.moves) {
    if (kw && kg) {
      const pull = kw0 * ((kw / kw0) * (nm ? nm / nm0 : kw / kw0)) ** 0.5;
      let target = 100 / 3.6, t0 = time(kw0, kg0 + 75, st, 1, target);
      if (t0 >= 60) { target = 40 / 3.6; t0 = time(kw0, kg0 + 75, st, 1, target); }
      scale.acceleration = (100 * t0) / time(pull, kg + 75, st, 1 + total('traction') / 100, target);
    } else if (!['power_kw', 'torque_nm', 'weight_kg', 'traction'].some(total)) scale.acceleration = 100;
    if (kw) scale.speed = 100 * (kw / kw0) ** (1 / 3);
    else if (!total('power_kw')) scale.speed = 100;
    scale.handling = 100 * (1 + total('grip') / 100) * (kg ? (kg0 / kg) ** 0.1 : 1);
    scale.braking = 100 + total('brake');
    scale.stamina = 100 + total('fade');
    if (st.zero_to_100 && scale.acceleration) out.zero_to_100 = round((st.zero_to_100 * 100) / scale.acceleration, 1);
    if (st.top_speed && scale.speed) out.top_speed = round((st.top_speed * scale.speed) / 100);
  }
  const known = SCALES.map((k) => scale[k]).filter((v) => v != null);
  out.scales = Object.fromEntries(SCALES.map((k) => [k, scale[k] == null ? null : round(scale[k])]));
  out.rating = known.length ? round(known.reduce((a, b) => a + b, 0) / known.length) : null;
  return out;
}
