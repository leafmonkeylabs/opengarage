// The Mods page (#/v/<vehicle>/mods/<slot>): try parts on the vehicle, recolour things, see what they do to its figures, and
// keep the result as a build. It shares the 3D view and the panels of the Garage page; garage.js hands them over.
// A vehicle without a 3D view gets the same page without the picture.
import { h, $, api, toast, chip, icon, scope, fill, openModal, formModal, confirmModal, modalOpen } from './ui.js';
import { S, reload, go, route, link } from './state.js';
import { U, prefixFor } from './units.js';
import { uploadFiles } from './forms.js';
import { estimate, SCALES } from './perf.js';

const FIT = { confirmed: ['ok', 'Fits'], likely: ['advisory', 'Likely fits'], check: ['attention', 'Check the fit'], no: ['critical', 'Does not fit'] };
const FINISH = ['gloss', 'metallic', 'satin', 'matte', 'carbon', 'chrome', 'machined', 'plastic'];
// Slots that hold something added: there is nothing to colour until a part is chosen.
const ADDED = ['front_lip', 'side_skirts', 'rear_spoiler', 'rear_diffuser', 'guards', 'luggage', 'extra'];
const LIGHTS = ['headlights', 'tail_lights', 'screen'];                       // a colour, but no finish

// Where to look for each slot: [parts to look at (the first one there is), direction, step back]. A slot under MARK lights its part up instead.
const LOOK = {
  car: { wheels: [['wheel_fr'], [0.4, 0.22, 1], 1.25], brakes: [['wheel_fr'], [0.3, 0.1, 1], 0.9], tyres: [['wheel_fr'], [0.5, 0.2, 1], 1.1], front_lip: [['bumper_front'], [1, 0.3, 0.7]],
    grille: [['grille', 'bumper_front'], [1, 0.15, 0.3]], headlights: [['headlight_r'], [1, 0.25, 0.45], 1.5], side_skirts: [['door_fr'], [0.35, 0.2, 1], 1.5], mirror_caps: [['mirror_r', 'door_fr'], [0.7, 0.35, 1], 1.4],
    rear_spoiler: [['boot'], [-1, 0.6, 0.75]], rear_diffuser: [['bumper_rear'], [-1, 0.12, 0.5]], exhaust: [['bumper_rear'], [-1, 0.12, 0.5]], tail_lights: [['taillight_r'], [-1, 0.3, 0.5], 1.5],
    window_tint: [['door_rr', 'door_fr'], [-0.35, 0.35, 1], 1.8], roof: [['roof'], [-0.6, 0.85, 0.8], 1.2], bonnet: [['bonnet'], [1, 0.75, 0.6], 1.2], suspension: 'right' },
  motorcycle: { wheels: [['wheel_front'], [0.35, 0.15, 1], 1.5], brakes: [['brake_front', 'brake_rear'], [0.35, 0.1, -1], 1.4], tyres: [['wheel_front'], [0.6, 0.2, 1], 1.5], headlights: [['headlight'], [1, 0.25, 0.5], 1.6],
    screen: [['headlight', 'bodywork'], [0.7, 0.45, 1], 1.9], seat: [['seat'], [-0.5, 0.7, 1], 1.5], handlebar: [['handlebar'], [-0.7, 0.7, 0.8], 1.3], guards: [['engine', 'frame'], [0.8, 0.25, 1], 1.5],
    luggage: [['seat'], [-1, 0.5, 0.9], 2], exhaust: [['exhaust', 'wheel_rear'], [-0.6, 0.15, 1], 1.4], tail_lights: [['taillight'], [-1, 0.35, 0.45], 1.8] },
};
const MARK = {
  engine_tune: ['ecu', 'controller', 'inverter', 'drive_unit', 'drive_unit_front', 'drive_unit_rear', 'hub_motor', 'engine'], intake: ['intake', 'air_filter', 'fuel_system'], turbo: ['turbo', 'charge_cooler'],
  gearing: ['transmission', 'gearbox', 'cvt', 'final_drive', 'differential', 'drive_unit', 'drive_unit_front', 'drive_unit_rear'], brake_pads: ['brake_fr', 'brake_front', 'brake_rl', 'brake_rear'], suspension: ['shock', 'fork'],
};
// What a click on the 3D view means here: the slot that part belongs to.
const PICK = [[/^wheel_/, 'wheels'], [/^brake_/, 'brakes'], [/^(engine|ecu|ignition|controller|inverter|drive_unit|hub_motor)/, 'engine_tune'], [/^(intake|air_filter)/, 'intake'], [/^(turbo|charge_cooler)/, 'turbo'],
  [/^(transmission|gearbox|cvt|final|differential|clutch)/, 'gearing'], [/^(strut|damper|shock|fork|swingarm)/, 'suspension'], [/^grille/, 'grille'], [/^(bumper_front|foglight)/, 'front_lip'], [/^mirror_/, 'mirror_caps'],
  [/^boot$/, 'rear_spoiler'], [/^bumper_rear/, 'rear_diffuser'], [/^exhaust/, 'exhaust'], [/^taillight/, 'tail_lights'], [/^headlight/, 'headlights'], [/^(rear_window|windscreen)/, 'window_tint'],
  [/^roof/, 'roof'], [/^bonnet/, 'bonnet'], [/^underbody/, 'side_skirts'], [/^seat/, 'seat'], [/^handlebar/, 'handlebar'], [/^(door|fender|quarter|fuel|bodywork)/, 'paint']];

const blank = () => ({ vid: null, on: false, car: null, slot: null, mods: {}, colours: {}, build: null, dirty: false, standard: false, last: {}, open: false, was: null, note: '', before: null, shown: '' });
let M = blank();

const all = () => S.modding.slots;
const slotOf = (id) => all().find((s) => s.id === id);
const data = () => S.data.modding;
const every = () => [...data().mods, ...S.modding.samples];
const byId = (id) => every().find((m) => m.id === id);
const inSlot = (slot) => every().filter((m) => m.slot === slot);
const own = (m) => /^MOD-/.test(m.id);
const locked = () => scope.archived;
const titled = (m) => [m.brand, m.name].filter(Boolean).join(' ');
const cash = (currency, v) => `${prefixFor(currency)}${Number(v).toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
const price = (m) => (m.price == null ? 'No price' : cash(m.currency, m.price));
const short = (m) => (own(m) ? [price(m), FIT[m.fit][1]].join(' · ') : m.slot === 'paint' ? 'Colour to try' : 'Shape to try, not a product');
const using = () => Object.keys({ ...M.mods, ...M.colours }).length > 0;
const draftKey = () => `mod-draft:${M.vid}`;
const parts = (mods) => Object.values(mods).map(byId).filter(Boolean);

/** What the owner's own parts cost, per currency: they are never added together. */
function total(mods) {
  const sums = {}; let without = 0;
  for (const m of parts(mods).filter(own)) if (m.price == null) without++; else sums[m.currency] = (sums[m.currency] || 0) + m.price;
  return { text: Object.entries(sums).map(([c, v]) => cash(c, v)).join(' + '), without };
}

// ---------------------------------------------------------------- the 3D view

function items(mods, colours) {
  return all().map((s) => {
    const m = mods[s.id] && byId(mods[s.id]), colour = colours[s.id];
    return m || colour ? { slot: s.id, name: m ? titled(m) : s.name, look: m?.look || null, colour } : null;
  }).filter(Boolean);
}

/** Put the right parts on the vehicle: the build being tried on this page, otherwise what is really fitted. */
export async function syncMods(car = M.car) {
  M.car = car;
  if (!car || !S.data?.modding || !S.modding) return;
  const f = data().fitted, list = M.on && !M.standard ? items(M.mods, M.colours) : items(f.mods, f.colours), key = JSON.stringify(list);
  if (key === M.shown || (!M.shown && !list.length)) return;
  M.shown = key;
  const failed = await car.setMods(list);
  if (failed?.length && M.car === car) toast(`Not shown in 3D: ${failed.join('; ')}`, 'error');
}

function lookAt(slot, ms = 900) {
  const car = M.car, view = LOOK[S.shape]?.[slot];
  if (!car || !car.partIds().length) return;
  const mark = !view && MARK[slot]?.find((id) => car.partIds().includes(id));
  car.select(null);
  if (mark) return car.select(mark, { fly: true, mark: false });
  car.setMode('exterior');
  if (!Array.isArray(view) || !car.lookAt(view[0], view[1], view[2] || 1, ms)) car.preset(typeof view === 'string' ? view : 'three_quarter');
}

/** The part was clicked in 3D. */
export function pickSlot(id) {
  M.car?.select(null);
  const slot = PICK.find(([re, s]) => re.test(id || '') && slotOf(s))?.[1];
  if (slot && slot !== M.slot) go('mods', slot);
}

// ---------------------------------------------------------------- coming and going

export const modding = () => M.on;

/** Another vehicle, or none: forget everything about this one. */
export function dropMods() { M = blank(); }

export function setModding(on, slot) {
  if (M.vid !== S.vid) { const car = M.car; M = Object.assign(blank(), { vid: S.vid, car }); restoreDraft(); }
  const next = slotOf(slot) ? slot : slotOf(M.slot) ? M.slot : all()[0].id, changed = on !== M.on, moved = on && next !== M.slot;
  M.on = on;
  if (on) M.slot = next;
  $('#v-garage').classList.toggle('modding', on);
  $('#g-dock').hidden = $('#g-hud').hidden = !on;
  if (changed) {
    M.car?.setPlain(on);
    if (!on) M.car?.setCovered(0);
    if (!on) { M.standard = false; $('.g-stage').style.removeProperty('--dock'); if (M.car) { M.car.select(null); M.car.setMode('exterior'); M.car.preset('three_quarter'); } }
  }
  if (on && (changed || moved)) lookAt(M.slot);
  syncMods();
}

/** The 3D view finished building. */
export function modsReady(car) {
  M.car = car;
  if (M.on) { car.setPlain(true); car.setCovered($('#g-hud').offsetWidth); lookAt(M.slot, 1); }
  syncMods(car);
}

function restoreDraft() {
  let d = null;
  try { d = JSON.parse(localStorage.getItem(draftKey())); } catch { /* start afresh */ }
  if (d?.mods && d?.colours) Object.assign(M, { mods: d.mods, colours: d.colours, build: d.build || null, dirty: !!d.dirty }); else startFrom(null);
}
function keepDraft() {
  try { localStorage.setItem(draftKey(), JSON.stringify({ mods: M.mods, colours: M.colours, build: M.build, dirty: M.dirty })); } catch { /* private window */ }
}
function startFrom(id) {
  const b = id && data().builds.find((x) => x.id === id), from = b || data().fitted;
  Object.assign(M, { mods: { ...from.mods }, colours: { ...from.colours }, build: b ? b.id : null, dirty: false, standard: false });
  keepDraft();
}
function changed() {
  Object.assign(M, { dirty: true, standard: false });
  keepDraft(); syncMods(); renderMods();
}

/** An assistant or a command asked to show a build. Returns true when this page should open. */
export function takeShowroom(initial) {
  const v = S.data?.modding?.showroom, key = `showroom-seen:${S.vid}`;
  if (!v || String(v.id) === sessionStorage.getItem(key)) return false;
  sessionStorage.setItem(key, String(v.id));
  if (initial && ((Date.now() - Date.parse(v.time)) / 60000 > 10 || !['garage', 'mods'].includes(route().view))) return false;
  if (M.vid !== S.vid) { const car = M.car; M = Object.assign(blank(), { vid: S.vid, car }); restoreDraft(); }
  const before = { mods: M.mods, colours: M.colours, build: M.build, dirty: M.dirty }, b = v.build && data().builds.find((x) => x.id === v.build);
  Object.assign(M, { before, mods: { ...v.mods }, colours: { ...v.colours }, build: b ? b.id : null, dirty: !b, standard: false, note: v.note || (b ? `Showing the build “${b.name}”` : 'Parts picked for you to see') });
  keepDraft();
  const slot = slotOf(v.slot) ? v.slot : Object.keys(v.mods)[0] || Object.keys(v.colours)[0] || M.slot;
  if (M.on && slot === M.slot) { lookAt(slot); syncMods(); renderMods(); } else if (location.hash === link('mods', slot)) return true; else go('mods', slot);
  return true;
}

// ---------------------------------------------------------------- choosing

function choose(id) {
  if (id) M.mods[M.slot] = id; else delete M.mods[M.slot];
  delete M.colours[M.slot];                       // a new part comes in its own colour
  changed();
}
function step(dir) {
  const ids = [null, ...inSlot(M.slot).map((m) => m.id)], at = Math.max(0, ids.indexOf(M.mods[M.slot] || null));
  choose(ids[(at + dir + ids.length) % ids.length]);
}
document.addEventListener('keydown', (e) => {
  if (!M.on || $('#v-garage').hidden || modalOpen() || e.metaKey || e.ctrlKey || e.altKey || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
  const dir = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (dir) { e.preventDefault(); step(dir); }
});

// ---------------------------------------------------------------- the panels

const swatch = (colour, finish) => h('i', { class: `tint ${finish === 'carbon' ? 'carbon' : ''} ${colour ? '' : 'none'}`, style: colour ? { background: colour } : {} });
const swatchOf = (m) => { const c = m.look?.face || m.look?.colour; return swatch(c === 'body' ? S.data.vehicle.paint_hex || '#e9ebee' : c, m.look?.finish); };

export function renderMods() {
  if (!M.on || !S.data) return;
  for (const [slot, id] of Object.entries(M.mods)) if (!byId(id) || !slotOf(slot)) delete M.mods[slot];        // deleted meanwhile
  if (M.build && !data().builds.some((b) => b.id === M.build)) { M.build = null; M.dirty = true; }
  renderDock();
  renderHud();
  const host = $('#g-detail'), top = host.dataset.slot === M.slot ? host.scrollTop : 0, list = $('.options .rows')?.scrollTop || 0;
  fill(host, panel());
  if (host.dataset.slot === M.slot && $('.options .rows')) $('.options .rows').scrollTop = list;
  host.dataset.slot = M.slot;
  host.scrollTop = top;
}

function renderDock() {
  const s = slotOf(M.slot), list = inSlot(M.slot), cur = byId(M.mods[M.slot]), dock = $('#g-dock'), left = $('.slots', dock)?.scrollLeft || 0;
  M.last[s.group] = s.id;
  fill(dock,
    S.shape ? null : h('p', { class: 'dock-flat muted' }, 'There is no 3D view for this type of vehicle. You can still keep parts, colours and builds here, and compare the figures.'),
    M.note ? h('div', { class: 'dock-note' }, h('span', {}, M.note),
      M.before ? h('button', { class: 'link', type: 'button', onclick: () => { Object.assign(M, M.before, { before: null, note: '' }); keepDraft(); syncMods(); renderMods(); } }, 'Back to mine') : null,
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Dismiss', onclick: () => { M.note = ''; M.before = null; renderDock(); } }, icon('close'))) : null,
    h('div', { class: 'stepper' },
      h('button', { class: 'step prev', type: 'button', 'aria-label': `Previous: ${s.name}`, onclick: () => step(-1) }, icon('chevron')),
      h('div', { class: 'step-text', 'aria-live': 'polite' },
        h('span', { class: 'eyebrow' }, `${s.name} · ${cur ? list.indexOf(cur) + 2 : 1} of ${list.length + 1}`),
        h('strong', {}, cur ? titled(cur) : M.colours[M.slot] ? 'Own colour' : 'Standard'), h('span', { class: 'muted' }, cur ? short(cur) : s.stock)),
      h('button', { class: 'step', type: 'button', 'aria-label': `Next: ${s.name}`, onclick: () => step(1) }, icon('chevron'))),
    h('div', { class: 'seg groups', role: 'group', 'aria-label': 'Kind of part' }, Object.entries(S.modding.groups).map(([g, label]) => h('button', { type: 'button', class: s.group === g ? 'on' : '', 'aria-pressed': String(s.group === g),
      onclick: () => { if (s.group !== g) go('mods', M.last[g] || all().find((x) => x.group === g).id); } }, label))),
    h('div', { class: 'slots', role: 'group', 'aria-label': 'What to change' }, all().filter((x) => x.group === s.group).map((x) => h('button', {
      type: 'button', class: `slot ${x.id === M.slot ? 'on' : ''}`, 'aria-pressed': String(x.id === M.slot), onclick: () => go('mods', x.id) },
      M.mods[x.id] || M.colours[x.id] ? h('i', { class: 'dot dot-ok', title: 'Changed' }) : null, x.name))));
  $('.g-stage').style.setProperty('--dock', `${dock.offsetHeight}px`);              // the 3D view ends where the bar begins
  const strip = $('.slots', dock), on = $('.on', strip);
  strip.scrollLeft = left;
  if (on.offsetLeft < left || on.offsetLeft + on.offsetWidth > left + strip.clientWidth) strip.scrollLeft = on.offsetLeft - 40;
}

// ---------------------------------------------------------------- the figures

const SCALE = { acceleration: 'Acceleration', speed: 'Top speed', handling: 'Handling', braking: 'Braking', stamina: 'Brake stamina' };
const hp = (kw) => Math.round(kw / 0.73549875);
const signed = (n, d = 1) => `${n > 0 ? '+' : '−'}${Math.abs(Number(n.toFixed(d))).toLocaleString()}`;
const miles = () => U.distance === 'mi';
const FIGURES = [['power_kw', 'Power', (v) => `${v} kW`, 1, (v) => `${hp(v)} hp`], ['torque_nm', 'Torque', (v) => `${v} Nm`, 1], ['zero_to_100', () => (miles() ? '0–62 mph' : '0–100 km/h'), (v) => `${v} s`, -1],
  ['top_speed', 'Top speed', (v) => `${Math.round(U.fromUse(v))} ${miles() ? 'mph' : 'km/h'}`, 1], ['weight_kg', 'Weight', (v) => `${v.toLocaleString()} kg`, -1], ['kw_per_tonne', 'Power to weight', (v) => `${v} kW/t`, 1]];

function renderHud() {
  const st = data().standard, host = $('#g-hud'), now = estimate(st, parts(data().fitted.mods)), b = M.standard ? now : estimate(st, parts(M.mods)), was = M.was || now;
  M.was = b;
  const known = FIGURES.filter(([k]) => b[k] != null), missing = ['power_kw', 'weight_kg', 'zero_to_100', 'top_speed'].some((k) => st[k] == null);
  host.hidden = !b.rating && !known.length;
  if (host.hidden) return M.car?.setCovered(0);
  const width = (v) => Math.max(0, Math.min(100, v / 1.5));                         // 150 fills the bar; the notch at 100 is the standard vehicle
  const bar = (k) => {
    if (b.scales[k] == null || now.scales[k] == null) return h('div', { class: 'hud-bar' }, h('span', {}, SCALE[k]), h('span', { class: 'unknown' }, st.power_kw ? 'needs the weight' : 'needs the power'));
    const a = now.scales[k], v = b.scales[k], lo = width(Math.min(a, v)), diff = h('i', { class: v >= a ? 'gain' : 'loss', style: { left: `${lo}%`, width: `${Math.abs(width(was.scales[k] ?? a) - width(a))}%` } });
    requestAnimationFrame(() => { diff.style.width = `${width(Math.max(a, v)) - lo}%`; });
    return h('div', { class: 'hud-bar' }, h('span', {}, SCALE[k]), h('div', { class: 'track' }, h('i', { class: 'base', style: { width: `${lo}%` } }), diff, h('b')), h('span', { class: 'n' }, v));
  };
  const d = (b.rating || 0) - (now.rating || 0), bars = SCALES.filter((k) => b.scales[k] != null || now.scales[k] != null);
  fill(host,
    h('button', { class: 'hud-head', type: 'button', 'aria-expanded': String(M.open), 'aria-label': 'Estimated performance: show all figures', onclick: () => { M.open = !M.open; renderHud(); } },
      b.rating ? h('span', { class: 'rating' }, b.rating) : null, h('span', { class: 'hud-title' }, h('strong', {}, 'Estimate'), h('span', {}, 'Standard is 100')),
      d ? h('span', { class: `delta ${d > 0 ? 'up' : 'down'}` }, signed(d, 0)) : null, icon('chevron')),
    bars.length ? h('div', { class: 'hud-bars' }, bars.map(bar)) : null,
    known.length ? h('dl', { class: 'hud-figures' }, known.slice(0, M.open ? 9 : 4).map(([k, label, say, good, also]) => {
      const x = b[k] - (now[k] ?? b[k]);
      return h('div', {}, h('dt', {}, typeof label === 'function' ? label() : label), h('dd', {}, say(b[k]), Math.abs(x) < 1e-9 ? null : h('span', { class: x * good > 0 ? 'up' : 'down' }, signed(k === 'top_speed' ? U.fromUse(x) : x)),
        also ? h('small', {}, also(b[k])) : null));
    })) : null,
    M.open ? h('p', { class: 'hud-more' }, 'Worked out from what you or a seller said each part does. It is a guide for comparing, not a test result.') : null,
    (M.open || missing) && !locked() ? h('button', { class: 'link hud-link', type: 'button', onclick: figuresForm }, missing ? 'Add your vehicle’s own figures' : 'Change the standard figures') : null);
  host.classList.toggle('open', M.open);
  M.car?.setCovered(host.offsetWidth);
}

function figuresForm() {
  const mine = data().own_standard || {}, st = data().standard, num = (v) => (v == null ? '' : String(v)), speed = (v) => (v == null ? '' : String(Math.round(U.fromUse(v))));
  const F = [['power_kw', 'Power (kW)', `1 hp is 0.7355 kW`], ['torque_nm', 'Torque (Nm)'], ['weight_kg', 'Weight, empty (kg)'], ['zero_to_100', '0–100 km/h (seconds)'], ['top_speed', `Top speed (${miles() ? 'mph' : 'km/h'})`]];
  const show = (k, v) => (k === 'top_speed' ? speed(v) : num(v));
  formModal({ title: 'The standard vehicle', submitLabel: 'Save', intro: 'From the handbook or the registration papers. Leave empty what you don’t know: nothing is guessed.',
    values: Object.fromEntries(F.map(([k]) => [k, show(k, mine[k])])),
    fields: F.map(([name, label, hint]) => ({ name, label, type: 'number', hint, placeholder: st[name] && !mine[name] ? `${show(name, st[name])} from the pack` : '' })),
    onSubmit: async (v) => {
      if (v.top_speed && miles()) v.top_speed = U.toUse(v.top_speed);
      await api('PUT', '/api/standard', v); await reload(); toast('Figures saved');
    } });
}

const EFFECT = [['power_kw', 'Power', 'kW'], ['torque_nm', 'Torque', 'Nm'], ['grip', 'Cornering grip', '%'], ['brake', 'Braking', '%'], ['fade', 'Brake stamina', '%'], ['traction', 'Traction', '%'], ['weight_kg', 'Weight', 'kg']];
const BASIS = { maker: 'the maker’s claim', seller: 'the seller’s claim', test: 'an independent test', estimate: 'an estimate' };
function effect(p) {
  if (!p) return null;
  const rows = EFFECT.filter(([k]) => p[k]);
  return h('div', { class: 'effect' }, rows.length ? h('p', {}, rows.map(([k, l, u]) => h('span', { class: 'fx' }, `${l} ${signed(p[k])} ${u}`)), h('span', { class: 'muted' }, ` ${BASIS[p.basis] || ''}`)) : null, p.note ? h('p', { class: 'muted' }, p.note) : null);
}

// ---------------------------------------------------------------- the right-hand panel

function panel() {
  const s = slotOf(M.slot), cur = byId(M.mods[M.slot]), builds = data().builds, build = builds.find((b) => b.id === M.build), chosen = all().filter((x) => M.mods[x.id] || M.colours[x.id]), sum = total(M.mods);
  return h('div', { class: 'detail-body mods' },
    h('div', { class: 'panel-head' }, h('h2', {}, 'Modifications')),
    h('div', { class: 'build-bar' },
      h('select', { 'aria-label': 'Build', onchange: (e) => switchBuild(e.target.value, e.target) },
        h('option', { value: '', selected: !build }, M.dirty ? 'New build' : 'As it is now'), builds.map((b) => h('option', { value: b.id, selected: b.id === M.build }, b.name))),
      locked() ? null : h('button', { class: 'btn primary', type: 'button', disabled: !M.dirty || !chosen.length, onclick: save }, build ? 'Save' : 'Save build')),
    h('div', { class: 'build-tools' },
      h('button', { class: `btn ${M.standard ? 'on' : ''}`, type: 'button', 'aria-pressed': String(M.standard), disabled: !chosen.length, onclick: () => { M.standard = !M.standard; syncMods(); renderMods(); } }, icon('eye'), M.standard ? 'Show the build' : 'Compare with now'),
      h('button', { class: 'btn', type: 'button', onclick: more }, 'More…')),
    h('section', { class: 'options' }, h('h3', {}, s.name),
      h('ul', { class: 'rows' }, h('li', {}, option(null, s, !cur)), inSlot(s.id).map((m) => h('li', {}, option(m, s, cur === m)))),
      locked() ? null : h('button', { class: 'link add', type: 'button', onclick: () => partForm(s) }, icon('plus'), 'Add a real part')),
    s.colours && S.shape ? colourBox(s, cur) : null,
    cur ? partBox(cur, s) : null,
    h('section', {}, h('h3', {}, 'This build'),
      chosen.length ? h('ul', { class: 'rows' }, chosen.map((x) => {
        const m = byId(M.mods[x.id]), c = M.colours[x.id];
        return h('li', { class: 'chosen' }, h('button', { class: 'row', type: 'button', onclick: () => go('mods', x.id) }, c ? swatch(c.colour, c.finish) : swatchOf(m),
          h('span', { class: 'row-main' }, h('strong', {}, m ? titled(m) : 'Own colour'), h('span', { class: 'muted' }, m && own(m) ? `${x.name} · ${price(m)}` : x.name))),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Remove ${x.name}`, onclick: () => { delete M.mods[x.id]; delete M.colours[x.id]; changed(); } }, icon('close')));
      })) : h('p', { class: 'muted' }, S.shape ? 'Nothing changed yet. Pick something to try, or click the area you want to change.' : 'Nothing changed yet. Pick something to try.'),
      sum.text || sum.without ? h('p', { class: 'build-total' }, h('strong', {}, sum.text || 'No prices yet'),
        h('span', { class: 'muted' }, `${sum.without ? `${sum.without} part${sum.without > 1 ? 's have' : ' has'} no price. ` : ''}Listed prices, before delivery, duty and fitting.`)) : null));
}

function option(m, s, on) {
  return h('button', { type: 'button', class: `row ${on ? 'on' : ''}`, 'aria-pressed': String(on), onclick: () => choose(m ? m.id : null) }, m ? swatchOf(m) : swatch(null),
    h('span', { class: 'row-main' }, h('strong', {}, m ? titled(m) : 'Standard'), h('span', { class: 'muted' }, !m ? s.stock : `${short(m)}${m.look || !S.shape || s.group === 'performance' ? '' : ' · no 3D look yet'}`)));
}

function colourBox(s, cur) {
  const c = M.colours[s.id], base = cur?.look?.colour;
  if (!cur && ADDED.includes(s.id)) return null;
  const paint = S.data.vehicle.paint_hex || '#e9ebee', value = c?.colour || (base === 'body' || (!base && ['paint', 'roof', 'bonnet', 'mirror_caps'].includes(s.id)) ? paint : base) || (s.id === 'headlights' ? '#f4f8ff' : s.id === 'tail_lights' ? '#d4141b' : '#1b1c1f');
  const plain = LIGHTS.includes(s.id), finish = c?.finish || cur?.look?.finish || (s.id === 'wheels' ? 'metallic' : 'gloss'), set = (colour, f) => { M.colours[s.id] = plain ? { colour } : { colour, finish: f }; changed(); };
  return h('section', {}, h('h3', {}, 'Colour'),
    h('div', { class: 'colour-row' }, h('input', { type: 'color', value, 'aria-label': 'Colour', onchange: (e) => set(e.target.value, finish) }),
      plain ? null : h('select', { 'aria-label': 'Finish', onchange: (e) => set(value, e.target.value) }, FINISH.map((f) => h('option', { value: f, selected: f === finish }, f[0].toUpperCase() + f.slice(1)))),
      c ? h('button', { class: 'link', type: 'button', onclick: () => { delete M.colours[s.id]; changed(); } }, 'Use the original') : null),
    c && cur && own(cur) ? h('p', { class: 'muted small' }, 'Your own colour. The seller may not offer this part in it.') : null);
}

function partBox(m, s) {
  const fitted = data().fitted.mods[m.slot] === m.id, specs = Object.entries(m.specs || {}).filter(([, v]) => v !== '' && v != null);
  return h('section', { class: 'part-box' }, h('h3', {}, own(m) ? 'About this part' : 'About this sample'),
    h('p', { class: 'part-name' }, titled(m)),
    h('div', { class: 'detail-meta' }, own(m) ? chip(...FIT[m.fit]) : null, fitted ? chip('ok', 'On your vehicle') : null),
    m.fit_note ? h('p', {}, m.fit_note) : null, effect(m.perf),
    own(m) ? h('dl', { class: 'facts' }, m.price != null ? [h('dt', {}, 'Price'), h('dd', {}, price(m))] : null, m.part_number ? [h('dt', {}, 'Part number'), h('dd', {}, m.part_number)] : null,
      specs.map(([k, v]) => [h('dt', {}, (k[0].toUpperCase() + k.slice(1)).replace(/_/g, ' ')), h('dd', {}, String(v))])) : null,
    m.url && /^https?:\/\//.test(m.url) ? h('a', { href: m.url, target: '_blank', rel: 'noopener noreferrer' }, `See it at ${m.supplier || new URL(m.url).hostname}`) : null,
    m.notes ? h('p', { class: 'muted' }, m.notes) : null,
    h('p', { class: 'muted small' }, m.slot === 'paint' ? 'Screen colours are close, not exact. See a real sample before deciding.' : !own(m) ? 'A plain shape to get an idea. Add a real part to keep its price, page and fit.'
      : !S.shape || s.group === 'performance' && !m.look ? null : m.look?.model ? 'Shown with an uploaded 3D model.' : m.look ? 'Drawn from the part’s description, so details will differ.' : 'No 3D look yet. Your AI assistant can draw one.'),
    locked() ? null : h('div', { class: 'build-tools' },
      h('button', { class: 'btn', type: 'button', onclick: () => setFitted(m, !fitted) }, fitted ? 'Not on my vehicle' : 'It is on my vehicle'),
      own(m) ? h('button', { class: 'btn', type: 'button', onclick: () => partForm(s, m) }, icon('edit'), 'Edit') : null,
      own(m) ? h('button', { class: 'btn', type: 'button', onclick: () => remove(m) }, icon('trash'), 'Delete') : null));
}

// ---------------------------------------------------------------- saving

async function guarded(fn) { try { await fn(); } catch (err) { toast(err.message, 'error'); } }

const setFitted = (m, on) => guarded(async () => {
  await api('PUT', `/api/fitted/${m.slot}`, on ? { mod: m.id, colour: M.colours[m.slot] || null } : {});
  await reload();
  toast(on ? 'Saved: the Garage page now shows it on your vehicle' : 'Back to standard on the Garage page');
});

async function remove(m) {
  if (!await confirmModal('Delete this part?', `${titled(m)} will be removed from your parts and from every build that uses it.`)) return;
  await guarded(async () => { await api('DELETE', `/api/mods/${m.id}`); if (M.mods[m.slot] === m.id) { delete M.mods[m.slot]; M.dirty = true; } keepDraft(); await reload(); syncMods(); });
}

function save() {
  if (!M.build) return saveAs();
  guarded(async () => {
    await api('PATCH', `/api/builds/${M.build}`, { mods: M.mods, colours: M.colours });
    M.dirty = false; keepDraft(); await reload(); toast('Build saved');
  });
}
function saveAs() {
  formModal({ title: 'Save this build', submitLabel: 'Save', fields: [{ name: 'name', label: 'Name', required: true, span: true, placeholder: 'Weekend look' }, { name: 'notes', label: 'Notes', type: 'textarea', span: true }],
    onSubmit: async (v) => {
      const b = await api('POST', '/api/builds', { ...v, mods: M.mods, colours: M.colours });
      Object.assign(M, { build: b.id, dirty: false }); keepDraft(); await reload(); toast('Build saved');
    } });
}

async function switchBuild(id, select) {
  if (M.dirty && using() && !await confirmModal('Leave this build?', 'Your unsaved changes to it will be lost.', 'Leave it')) { if (select) select.value = M.build || ''; return; }
  startFrom(id || null);
  Object.assign(M, { note: '', before: null });
  syncMods(); renderMods();
}

function picture() {
  const name = (data().builds.find((b) => b.id === M.build)?.name || S.data.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'build', a = h('a', { href: M.car.picture(), download: `${name}.jpg` });
  document.body.append(a); a.click(); a.remove();
}

function more() {
  const build = data().builds.find((b) => b.id === M.build);
  const row = (label, text, fn, off) => h('li', {}, h('button', { class: 'row', type: 'button', disabled: off, onclick: () => { close(); fn(); } }, h('span', { class: 'row-main' }, h('strong', {}, label), h('span', { class: 'muted' }, text))));
  const close = openModal({ title: 'Build options', body: h('ul', { class: 'rows' },
    locked() ? null : row('Save as a new build', 'Keeps the one you started from', saveAs, !using()),
    row('Start again', 'Back to your vehicle as it is now', () => switchBuild('')),
    M.car ? row('Save a picture', 'What you see now, as an image', picture) : null,
    M.car ? row('See all of it', 'The whole vehicle from the front corner', () => { M.car.select(null); M.car.setMode('exterior'); M.car.preset('three_quarter'); }) : null,
    build && !locked() ? row('Delete this build', build.name, async () => {
      if (await confirmModal('Delete this build?', `“${build.name}” will be deleted. Its parts stay.`)) guarded(async () => { await api('DELETE', `/api/builds/${build.id}`); startFrom(null); await reload(); syncMods(); });
    }) : null) });
}

// ---------------------------------------------------------------- adding a part by hand

const opts = (pairs) => pairs.map(([value, label]) => ({ value, label }));
const mm = (name, label, other, hint) => ({ name, label: `${label} (mm)`, type: 'number', default: other, hint });
const WHEEL = ['wheel', [{ name: 'style', label: 'Spoke style', type: 'select', required: true, options: opts([['single', 'Single spokes'], ['twin', 'Twin spokes'], ['v', 'V spokes'], ['y', 'Y spokes'], ['mesh', 'Mesh']]) },
  { name: 'spokes', label: 'Number of spokes', type: 'number', default: 5, hint: 'Count a pair as one' }, { name: 'tyre_front', label: 'Tyre size, front', hint: 'For example 225/40 R18' }, { name: 'tyre_rear', label: 'Tyre size, rear' }]];
const DRAWN = {        // slot -> [built-in shape, its plain choices]
  car: { wheels: WHEEL, rear_spoiler: ['spoiler', [mm('height', 'Height', 20)]], front_lip: ['splitter', [mm('reach', 'Sticks out by', 40)]], side_skirts: ['skirts', [mm('reach', 'Sticks out by', 25)]],
    rear_diffuser: ['diffuser', [{ name: 'fins', label: 'Number of fins', type: 'number', default: 4 }]],
    exhaust: ['tips', [{ name: 'layout', label: 'Tailpipes', type: 'select', required: true, options: opts([['single', 'One'], ['pair', 'Two on one side'], ['dual', 'One each side'], ['quad', 'Two each side']]) }, mm('diameter', 'Tip diameter', 90)]],
    suspension: [null, [mm('drop_front', 'Lowers front by', 25), mm('drop_rear', 'Lowers rear by', 25)]], window_tint: [null, [{ name: 'vlt', label: 'Light let through (%)', type: 'number', default: 35 }]] },
  motorcycle: { wheels: WHEEL, exhaust: ['silencer', [mm('length', 'Length', 340), mm('diameter', 'Diameter', 105)]], screen: ['screen', [mm('height', 'Height', 300), mm('width', 'Width', 340)]],
    guards: ['guards', [mm('diameter', 'Bar diameter', 25)]], luggage: ['luggage', [{ name: 'layout', label: 'Boxes', type: 'select', required: true, options: opts([['top', 'Top box'], ['side', 'Side cases'], ['full', 'Both']]) }]],
    suspension: [null, [mm('drop_front', 'Lowers front by', 20), mm('drop_rear', 'Lowers rear by', 20)]] },
};
const EFFECTS = { engine_tune: ['power_kw', 'torque_nm'], intake: ['power_kw', 'torque_nm'], turbo: ['power_kw', 'torque_nm'], exhaust: ['power_kw', 'weight_kg'], weight: ['weight_kg'], wheels: ['weight_kg'], tyres: ['grip', 'brake'],
  suspension: ['grip'], brakes: ['brake', 'fade'], brake_pads: ['brake', 'fade'], gearing: ['traction'] };

function partForm(s, m = null) {
  const l = m?.look || {}, [generator, extra] = DRAWN[S.shape]?.[s.id] || [null, []], custom = !!m?.look && !!(l.shapes || l.model || (l.generator || null) !== generator);
  const drawn = custom || !S.shape ? [] : [...extra, ...(s.colours ? [{ name: 'colour', label: 'Colour', type: 'color', default: '#1b1c1f' }, ...(LIGHTS.includes(s.id) ? [] : [{ name: 'finish', label: 'Finish', type: 'select', required: true, options: opts(FINISH.map((f) => [f, f[0].toUpperCase() + f.slice(1)])) }])] : [])];
  const does = EFFECT.filter(([k]) => EFFECTS[s.id]?.includes(k)).map(([name, label, unit]) => ({ name: `p_${name}`, label: `${label}, change (${unit})`, type: 'number', hint: name === 'weight_kg' ? 'Negative is lighter' : null }));
  const values = { currency: S.data.settings.currency, ...m, ...Object.fromEntries(drawn.map((f) => [f.name, l[f.name]])), ...Object.fromEntries(does.map((f) => [f.name, m?.perf?.[f.name.slice(2)]])), basis: m?.perf?.basis };
  if (l.colour === 'body') values.colour = S.data.vehicle.paint_hex || '#e9ebee';
  const main = ['name', 'brand', 'part_number', 'url', 'price', 'currency', 'fit', 'fit_note', 'notes'];
  formModal({
    title: m ? `Edit ${m.name}` : `Add a part: ${s.name}`, wide: true, values, submitLabel: m ? 'Save' : 'Add part',
    intro: m ? null : 'Or ask your AI assistant to find it: it can read the seller’s page, fill this in and draw the part.',
    fields: [
      { name: 'name', label: 'Name', required: true }, { name: 'brand', label: 'Brand' }, { name: 'part_number', label: 'Part number' }, { name: 'url', label: 'Web page', placeholder: 'https://…' },
      { name: 'price', label: 'Price', type: 'number' }, { name: 'currency', label: 'Currency', placeholder: 'EUR' },
      { name: 'fit', label: 'Does it fit?', type: 'select', required: true, options: opts([['check', 'Not checked yet'], ['likely', 'Likely'], ['confirmed', 'Yes, confirmed'], ['no', 'No']]) }, { name: 'fit_note', label: 'About the fit' },
      ...does, ...(does.length ? [{ name: 'basis', label: 'Who says so?', type: 'select', required: true, options: opts([['maker', 'The maker'], ['seller', 'The seller'], ['test', 'An independent test'], ['estimate', 'My estimate']]) }] : []), ...drawn,
      ...(S.shape ? [{ name: 'file', label: '3D model', type: 'files', span: true, hint: custom ? 'This part has its own 3D look. Choose a file only to replace it.' : 'Optional .glb file, up to 4 MB, in metres. Without one the part is drawn from the choices above.' }] : []),
      { name: 'notes', label: 'Notes', type: 'textarea', span: true }],
    onSubmit: async (v) => {
      const body = Object.fromEntries(main.map((k) => [k, v[k]])), number = (f, raw) => { const n = Number(String(raw).replace(',', '.')); if (!Number.isFinite(n)) throw new Error(`${f.label} must be a number.`); return n; };
      if (does.length) {
        const perf = Object.fromEntries(Object.entries(m?.perf || {}).filter(([k]) => !does.some((f) => f.name === `p_${k}`)));
        for (const f of does) if (v[f.name] !== '') perf[f.name.slice(2)] = number(f, v[f.name]);
        body.perf = EFFECT.some(([k]) => perf[k] != null) ? { ...perf, basis: v.basis } : perf.note ? { note: perf.note } : null;
      }
      if (v.file?.length) {
        if (!/\.glb$/i.test(v.file[0].name)) throw new Error('The 3D model must be a .glb file.');
        const [doc] = await uploadFiles([v.file[0]], { category: 'model' });
        body.look = { model: doc.id };
      } else if (drawn.length) {
        const look = { ...l, ...(generator ? { generator } : {}) };
        for (const f of drawn) if (v[f.name] === '' || v[f.name] == null) delete look[f.name]; else look[f.name] = f.type === 'number' ? number(f, v[f.name]) : v[f.name];
        if (l.colour === 'body' && v.colour === values.colour) look.colour = 'body';
        body.look = look;
      }
      const res = m ? await api('PATCH', `/api/mods/${m.id}`, body) : await api('POST', '/api/mods', { ...body, slot: s.id });
      await reload();
      M.shown = ' ';
      if (m) { syncMods(); renderMods(); } else choose(res.id);
      toast(m ? 'Part saved' : 'Part added');
    },
  });
}
