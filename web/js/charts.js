// Two small SVG charts: fuel consumption over time (line) and spend by month (stacked columns).
import { h, svg, fmt, fill } from './ui.js';
import { U } from './units.js';

// Category colours are fixed to the entity, never to rank (validated for the dark surface).
export const SPEND_SERIES = [
  { key: 'service', label: 'Service', color: '#338ced' },
  { key: 'repair', label: 'Repair', color: '#e76624' },
  { key: 'tyres', label: 'Tyres', color: '#00a888' },
  { key: 'fuel', label: 'Fuel', color: '#d28e05' },
  { key: 'paperwork', label: 'Registration & insurance', color: '#e24d8b' },
  { key: 'other', label: 'Other', color: '#0aac23' },
];
const FOLD = { registration: 'paperwork', insurance: 'paperwork', inspection: 'service', modification: 'other', detailing: 'other', purchase: 'other' };
const SURFACE = '#13161b';

function niceStep(range, target) {
  const raw = range / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  return (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
}

function tooltip(host) {
  const tip = h('div', { class: 'chart-tip', hidden: true });
  host.append(tip);
  return {
    show(x, y, nodes) {
      fill(tip, ...nodes);
      tip.hidden = false;
      const w = tip.offsetWidth, hostW = host.clientWidth;
      tip.style.left = Math.max(4, Math.min(hostW - w - 4, x - w / 2)) + 'px';
      tip.style.top = Math.max(0, y - tip.offsetHeight - 12) + 'px';
    },
    hide() { tip.hidden = true; },
  };
}

function frame(host, height) {
  fill(host);
  host.classList.add('chart');
  const width = Math.max(320, host.clientWidth || 640);
  const el = svg('svg', { viewBox: `0 0 ${width} ${height}`, width: '100%', height, role: 'img' });
  host.append(el);
  return { el, width, height };
}

/** points: [{date, per_100, use, litres}] in stored units */
export function fuelChart(host, points, average) {
  const unit = U.economy(1)[1];
  const econ = (v) => U.economy(v)[0];
  if (average != null) average = econ(average);
  const { el, width, height } = frame(host, 220);
  el.setAttribute('aria-label', `Consumption between full fills, in ${unit}`);
  const m = { l: 40, r: 64, t: 14, b: 26 };
  const pw = width - m.l - m.r, ph = height - m.t - m.b;
  const times = points.map((p) => Date.parse(p.date));
  const t0 = Math.min(...times), t1 = Math.max(...times);
  const vals = points.map((p) => econ(p.per_100));
  let lo = Math.min(...vals, average ?? Infinity), hi = Math.max(...vals, average ?? -Infinity);
  const step = niceStep(Math.max(hi - lo, 1), 4);
  lo = Math.floor((lo - step * 0.25) / step) * step;
  hi = Math.ceil((hi + step * 0.25) / step) * step;
  const x = (t) => m.l + (t1 === t0 ? pw / 2 : ((t - t0) / (t1 - t0)) * pw);
  const y = (v) => m.t + ph - ((v - lo) / (hi - lo)) * ph;

  for (let v = lo; v <= hi + 1e-9; v += step) {
    el.append(svg('line', { x1: m.l, x2: m.l + pw, y1: y(v), y2: y(v), class: 'grid' }),
      svg('text', { x: m.l - 8, y: y(v) + 4, class: 'tick', 'text-anchor': 'end' }, fmt.num(v, step < 1 ? 1 : 0)));
  }
  const ticks = points.length === 1 ? [0] : [0, Math.floor((points.length - 1) / 2), points.length - 1];
  [...new Set(ticks)].forEach((i, n, all) => el.append(svg('text', {
    x: x(times[i]), y: height - 6, class: 'tick',
    'text-anchor': n === 0 ? 'start' : n === all.length - 1 ? 'end' : 'middle',
  }, fmt.date(points[i].date))));

  if (average != null) {
    el.append(svg('line', { x1: m.l, x2: m.l + pw, y1: y(average), y2: y(average), class: 'ref' }),
      svg('text', { x: m.l + pw + 8, y: y(average) + 4, class: 'ref-label' }, `avg ${fmt.num(average)}`));
  }
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(times[i]).toFixed(1)},${y(econ(p.per_100)).toFixed(1)}`).join(' ');
  el.append(svg('path', { d: path, class: 'line', stroke: '#338ced' }));
  const dots = points.map((p, i) => svg('circle', {
    cx: x(times[i]), cy: y(econ(p.per_100)), r: 4, fill: '#338ced', stroke: SURFACE, 'stroke-width': 2,
  }));
  el.append(...dots);
  const cross = svg('line', { y1: m.t, y2: m.t + ph, class: 'cross', visibility: 'hidden' });
  el.append(cross);

  const tip = tooltip(host);
  const move = (evt) => {
    const box = el.getBoundingClientRect();
    const px = (evt.clientX - box.left) * (width / box.width);
    let best = 0;
    points.forEach((_, i) => { if (Math.abs(x(times[i]) - px) < Math.abs(x(times[best]) - px)) best = i; });
    const p = points[best];
    const cx = x(times[best]);
    cross.setAttribute('x1', cx); cross.setAttribute('x2', cx); cross.setAttribute('visibility', 'visible');
    dots.forEach((d, i) => d.setAttribute('r', i === best ? 6 : 4));
    tip.show(cx * (box.width / width), y(econ(p.per_100)), [
      h('strong', {}, fmt.economy(p.per_100)),
      h('span', {}, fmt.date(p.date)),
      h('span', {}, `${fmt.vol(p.litres, 1)} over ${fmt.use(p.use)}`),
    ]);
  };
  const leave = () => { cross.setAttribute('visibility', 'hidden'); dots.forEach((d) => d.setAttribute('r', 4)); tip.hide(); };
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerleave', leave);
}

/** byMonth: {"2026-06": {service: 420, fuel: 90}} */
export function spendChart(host, byMonth) {
  const keys = Object.keys(byMonth).sort();
  if (!keys.length) return;
  // Continuous month axis from first to last month, capped at the latest 18.
  const months = [];
  let [yy, mm] = keys[0].split('-').map(Number);
  const [ey, em] = keys[keys.length - 1].split('-').map(Number);
  while (yy < ey || (yy === ey && mm <= em)) {
    months.push(`${yy}-${String(mm).padStart(2, '0')}`);
    mm++; if (mm > 12) { mm = 1; yy++; }
  }
  const shown = months.slice(-18);
  const rows = shown.map((key) => {
    const folded = {};
    for (const [type, value] of Object.entries(byMonth[key] || {})) {
      const k = SPEND_SERIES.some((s) => s.key === type) ? type : (FOLD[type] || 'other');
      folded[k] = (folded[k] || 0) + value;
    }
    return { key, parts: folded, total: Object.values(folded).reduce((a, b) => a + b, 0) };
  });
  const used = SPEND_SERIES.filter((s) => rows.some((r) => r.parts[s.key]));

  fill(host);
  host.classList.add('chart');
  const legend = h('div', { class: 'chart-legend' }, used.map((s) => h('span', {}, h('i', { style: { background: s.color } }), s.label)));
  const plot = h('div', { class: 'chart-plot' });
  host.append(legend, plot);

  const width = Math.max(320, plot.clientWidth || host.clientWidth || 640), height = 220;
  const el = svg('svg', { viewBox: `0 0 ${width} ${height}`, width: '100%', height, role: 'img', 'aria-label': 'Spend by month, stacked by category' });
  plot.append(el);
  const m = { l: 52, r: 12, t: 12, b: 26 };
  const pw = width - m.l - m.r, ph = height - m.t - m.b;
  const max = Math.max(...rows.map((r) => r.total), 1);
  const step = niceStep(max, 4);
  const top = Math.ceil(max / step) * step;
  const y = (v) => m.t + ph - (v / top) * ph;
  const band = pw / rows.length;
  const bw = Math.min(24, band * 0.7);
  const compact = top >= 10000;
  for (let v = 0; v <= top + 1e-9; v += step) {
    el.append(svg('line', { x1: m.l, x2: m.l + pw, y1: y(v), y2: y(v), class: 'grid' }),
      svg('text', { x: m.l - 8, y: y(v) + 4, class: 'tick', 'text-anchor': 'end' },
        compact ? (top >= 1e6 ? `${fmt.currency}${(v / 1e6).toLocaleString(undefined)}M` : `${fmt.currency}${(v / 1000).toLocaleString(undefined)}K`) : fmt.money(v)));
  }
  const labelEvery = Math.ceil(rows.length / Math.max(2, Math.floor(pw / 56)));
  const tip = tooltip(plot);
  rows.forEach((row, i) => {
    const cx = m.l + band * i + band / 2;
    if (i % labelEvery === 0 || i === rows.length - 1) {
      el.append(svg('text', { x: cx, y: height - 6, class: 'tick', 'text-anchor': 'middle' }, fmt.month(row.key)));
    }
    const group = svg('g', { class: 'bar' });
    let acc = 0;
    const segs = used.filter((s) => row.parts[s.key]);
    segs.forEach((s, n) => {
      const y0 = y(acc), y1 = y(acc + row.parts[s.key]);
      acc += row.parts[s.key];
      const isTop = n === segs.length - 1;
      const gap = n === 0 ? 0 : 2;
      const hgt = Math.max(1, y0 - y1 - gap);
      const r = isTop ? Math.min(4, hgt) : 0;
      const xl = cx - bw / 2, yt = y1, yb = y1 + hgt;
      group.append(svg('path', {
        d: `M${xl},${yb} V${yt + r} Q${xl},${yt} ${xl + r},${yt} H${xl + bw - r} Q${xl + bw},${yt} ${xl + bw},${yt + r} V${yb} Z`,
        fill: s.color,
      }));
    });
    // Hit target is the whole column slot, larger than the bar itself.
    const hit = svg('rect', { x: cx - band / 2, y: m.t, width: band, height: ph, fill: 'transparent' });
    hit.addEventListener('pointerenter', () => {
      group.classList.add('hover');
      const box = el.getBoundingClientRect();
      tip.show(cx * (box.width / width), y(row.total), [
        h('strong', {}, `${fmt.month(row.key)} · ${fmt.money(row.total)}`),
        ...segs.map((s) => h('span', { class: 'tip-row' }, h('i', { style: { background: s.color } }), `${s.label} ${fmt.money(row.parts[s.key])}`)),
        segs.length ? null : h('span', {}, 'Nothing recorded'),
      ].filter(Boolean));
    });
    hit.addEventListener('pointerleave', () => { group.classList.remove('hover'); tip.hide(); });
    el.append(group, hit);
  });
}

/**
 * Capital left over time for the pay-off plans. series: [{label, color, points: [{date, balance}]}];
 * ref: an optional dashed reference line (same shape); marker: {date, label} for the facility end.
 */
export function planChart(host, series, { ref, marker } = {}) {
  const { el, width, height } = frame(host, 240);
  el.setAttribute('aria-label', 'Capital left to repay over time for each plan');
  const m = { l: 58, r: 96, t: 14, b: 26 };
  const pw = width - m.l - m.r, ph = height - m.t - m.b;
  const all = [...series, ...(ref ? [ref] : [])].flatMap((s) => s.points);
  const times = all.map((p) => Date.parse(p.date));
  const t0 = Math.min(...times), t1 = Math.max(...times, marker ? Date.parse(marker.date) : -Infinity);
  const hi0 = Math.max(...all.map((p) => p.balance), 1);
  const step = niceStep(hi0, 4);
  const hi = Math.ceil(hi0 / step) * step;
  const x = (t) => m.l + (t1 === t0 ? 0 : ((t - t0) / (t1 - t0)) * pw);
  const y = (v) => m.t + ph - (v / hi) * ph;
  const compact = (v) => (v >= 1e6 ? `${fmt.currency}${(v / 1e6).toFixed(v % 1e6 ? 1 : 0)}M` : `${fmt.currency}${Math.round(v / 1e3)}K`);
  for (let v = 0; v <= hi + 1e-9; v += step) {
    el.append(svg('line', { x1: m.l, x2: m.l + pw, y1: y(v), y2: y(v), class: 'grid' }),
      svg('text', { x: m.l - 8, y: y(v) + 4, class: 'tick', 'text-anchor': 'end' }, v ? compact(v) : '0'));
  }
  [t0, (t0 + t1) / 2, t1].forEach((t, i) => el.append(svg('text', {
    x: x(t), y: height - 6, class: 'tick', 'text-anchor': ['start', 'middle', 'end'][i],
  }, fmt.date(new Date(t).toISOString().slice(0, 10)))));
  if (marker) {
    const mx = x(Date.parse(marker.date));
    el.append(svg('line', { x1: mx, x2: mx, y1: m.t, y2: m.t + ph, class: 'ref' }),
      svg('text', { x: mx + 6, y: m.t + 10, class: 'ref-label' }, marker.label));
  }
  const pathOf = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${x(Date.parse(p.date)).toFixed(1)},${y(p.balance).toFixed(1)}`).join(' ');
  if (ref) {
    el.append(svg('path', { d: pathOf(ref.points), class: 'ref' }));
  }
  // direct labels at the line ends, nudged apart when they would collide
  const ends = series.map((s) => ({ s, x: x(Date.parse(s.points.at(-1).date)), y: y(s.points.at(-1).balance) }));
  ends.sort((a, b) => a.x - b.x);
  const dots = [];
  for (const s of series) {
    el.append(svg('path', { d: pathOf(s.points), class: 'line', stroke: s.color }));
    const d = s.points.map((p) => svg('circle', { cx: x(Date.parse(p.date)), cy: y(p.balance), r: 0, fill: s.color, stroke: SURFACE, 'stroke-width': 2 }));
    dots.push(d);
    el.append(...d);
  }
  let lastY = -Infinity;
  for (const e of ends.sort((a, b) => a.y - b.y)) {
    const ly = Math.max(e.y - 6, lastY + 14);
    lastY = ly;
    el.append(svg('text', { x: e.x + 6, y: ly, class: 'ref-label', fill: '#c3c9d2' }, e.s.short || e.s.label));
  }
  const cross = svg('line', { y1: m.t, y2: m.t + ph, class: 'cross', visibility: 'hidden' });
  el.append(cross);
  const tip = tooltip(host);
  const dates = [...new Set(series.flatMap((s) => s.points.map((p) => p.date)))].sort();
  const at = (s, date) => {
    let v = s.points[0].balance;
    for (const p of s.points) { if (p.date <= date) v = p.balance; }
    return v;
  };
  el.addEventListener('pointermove', (evt) => {
    const box = el.getBoundingClientRect();
    const px = (evt.clientX - box.left) * (width / box.width);
    let best = dates[0];
    for (const d of dates) { if (Math.abs(x(Date.parse(d)) - px) < Math.abs(x(Date.parse(best)) - px)) best = d; }
    const cx = x(Date.parse(best));
    cross.setAttribute('x1', cx); cross.setAttribute('x2', cx); cross.setAttribute('visibility', 'visible');
    series.forEach((s, i) => s.points.forEach((p, j) => dots[i][j].setAttribute('r', p.date === best ? 5 : 0)));
    tip.show(cx * (box.width / width), m.t + 10, [h('strong', {}, fmt.date(best)),
      ...series.map((s) => h('span', { class: 'tip-row' }, h('i', { style: { background: s.color } }), `${s.label}: ${fmt.money(at(s, best))} left`))]);
  });
  el.addEventListener('pointerleave', () => { cross.setAttribute('visibility', 'hidden'); dots.flat().forEach((d) => d.setAttribute('r', 0)); tip.hide(); });
}
