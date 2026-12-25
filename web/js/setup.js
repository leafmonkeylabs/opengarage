// Adding a vehicle: what kind, then a ready-made pack or your own from a template, then its name, meter and units.
// The same steps, without the last one, point a vehicle that is there at another pack.
import { h, api, toast, chip, icon, buildInput, openModal, pageHead, fill, working } from './ui.js';
import { S, reload, go, link, loadGarage } from './state.js';
import { settingsFields } from './settings.js';

const BLANK = { step: 'type', type: null, text: '', pack: null, fields: null };
const W = { meta: null, ...BLANK };
export const resetSetup = () => Object.assign(W, BLANK);
const TYPE_ICON = { car: 'car', van: 'car', pickup: 'car', motorcycle: 'bike', scooter: 'bike' };
const FUEL_NAMES = { petrol: 'Petrol', diesel: 'Diesel', hybrid: 'Hybrid', 'plug-in-hybrid': 'Plug-in hybrid', electric: 'Electric', gas: 'Gas (LPG, CNG)', none: 'No fuel' };
const PRETTY = {
  fwd: 'Front wheels', rwd: 'Rear wheels', awd: 'All wheels', transverse: 'Across the vehicle (most front-wheel drive)', longitudinal: 'Along the vehicle',
  natural: 'No turbo', turbo: 'Turbo', supercharged: 'Supercharger', suv: 'SUV', mpv: 'MPV or minivan', cvt: 'Belt drive (CVT)', hub: 'Motor in the wheel',
  single: 'Single', twin: 'Split in two', closed: 'Closed', distance: 'Distance', hours: 'Engine hours', 'engine-bay': 'Under the bonnet', boot: 'In the boot', 'under-seat': 'Under a seat',
};
const pretty = (v) => PRETTY[v] || FUEL_NAMES[v] || String(v).replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());
const options = (list) => list.map((value) => ({ value, label: pretty(value) }));

async function meta() {
  W.meta = W.meta || await api('GET', '/api/setup');
  return W.meta;
}

export async function setupPage(root) {
  try { await meta(); } catch (err) { fill(root, h('p', { class: 'form-error' }, err.message)); return; }
  const draw = () => setupPage(root);
  const step = (name) => { W.step = name; draw(); root.scrollTop = 0; };
  const back = (name) => h('button', { class: 'btn', type: 'button', onclick: () => step(name) }, 'Back');
  const changing = !!S.vid, app = S.garage.app.name;
  const first = !S.garage.vehicles.length && !S.garage.archived.length;
  const broken = S.data?.pack?.error;
  if (W.step === 'about') return aboutStep(root, step);

  /** A pack was picked or described: switch this vehicle to it, or go on to the last step for a new one. */
  const chosen = async (pack, fields = null) => {
    if (!changing) { Object.assign(W, { pack, fields }); return step('about'); }
    await working(fields ? api('POST', '/api/pack/create', { ...fields, use: true }) : api('POST', '/api/pack/use', { id: pack.id }));
    await reload();
    go('garage');
  };

  if (W.step === 'type') {
    fill(root, 
      changing ? pageHead(`Another pack for ${S.data.name}`, 'Its records, costs and documents stay. The parts, service items and articles come from the new pack.',
        broken ? null : h('button', { class: 'btn', type: 'button', onclick: () => go('vehicle') }, 'Cancel'))
        : pageHead(first ? `Welcome to ${app}` : 'Add a vehicle', 'Keep the history, costs and service schedule of your vehicles, and learn where their parts are.',
          first ? null : h('a', { class: 'btn', href: '#/' }, 'Cancel')),
      broken ? h('p', { class: 'form-error' }, `The vehicle pack could not be read: ${broken}`) : null,
      h('section', {}, h('h2', {}, 'What kind of vehicle is it?'),
        h('div', { class: 'choices' }, W.meta.types.map((t) => h('button', { class: 'choice', type: 'button', onclick: () => { W.type = t; W.text = ''; step('find'); } },
          icon(TYPE_ICON[t.id] || 'box'), h('strong', {}, t.label), h('span', { class: 'muted' }, t.shape ? '3D view and parts list' : 'Parts list'))))));
    return;
  }
  const t = W.type;
  if (W.step === 'find') {
    const list = h('div', { class: 'pack-list' }, h('p', { class: 'muted' }, 'Looking…'));
    const input = h('input', { type: 'search', placeholder: 'Make, model, year or engine', value: W.text, 'aria-label': 'Search for your vehicle' });
    let timer, turn = 0;
    const search = async () => {
      const mine = ++turn;
      W.text = input.value.trim();
      let found;
      try { found = await api('GET', `/api/packs?${new URLSearchParams({ text: W.text, type: t.id === 'other' ? '' : t.id })}`); } catch (err) { return fill(list, h('p', { class: 'form-error' }, err.message)); }
      if (mine !== turn) return;
      const rows = found.packs.filter((p) => p.status !== 'template');
      fill(list, ...rows.map((p) => packRow(p, async () => {
        try { await chosen(p); } catch (err) { toast(err.message, 'error'); }
      })),
      rows.length ? '' : h('p', { class: 'muted' }, W.text ? 'Nothing matches that.' : `There is no ready-made ${t.id === 'other' ? 'vehicle' : t.label.toLowerCase()} yet.`),
      found.registry.error ? h('p', { class: 'muted' }, `The online registry could not be read (${found.registry.error}). These are the packs on this server.`)
        : found.registry.url ? '' : h('p', { class: 'muted' }, 'These are the packs that come with the app or that you installed.'));
    };
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(search, 200); });
    const file = h('input', { type: 'file', accept: '.zip', hidden: true, onchange: async (e) => {
      const f = e.target.files[0];
      e.target.value = '';
      if (!f) return;
      try {
        const got = await api('POST', '/api/pack/install', new Blob([f], { type: 'application/zip' }));
        await chosen({ id: got.id, name: got.name || got.id });
      } catch (err) { toast([err.message, ...(err.problems || []).slice(0, 4)].join(' '), 'error'); }
    } });
    fill(root, 
      pageHead(t.id === 'other' ? 'Find your vehicle' : `Find your ${t.label.toLowerCase()}`, 'Pick a ready-made pack if there is one for your model and year.', back('type')),
      h('label', { class: 'search big' }, icon('search'), input), list,
      h('section', { class: 'card' }, h('h3', {}, 'Not there?'),
        h('p', { class: 'muted' }, 'Make your own from a template. It takes a few minutes, and you can publish it later so others can use it.'),
        h('div', { class: 'row-actions wrap' }, h('button', { class: 'btn primary', type: 'button', onclick: () => step('create') }, 'Create my own'),
          h('button', { class: 'btn', type: 'button', onclick: () => file.click() }, 'Install from a zip'), file)));
    search();
    return;
  }
  // create
  const form = vehicleForm({ type: t, values: W.fields || {}, submitLabel: changing ? 'Create' : 'Next', onSubmit: (v) => chosen(null, v) });
  fill(root, pageHead(t.id === 'other' ? 'Your vehicle' : `Your ${t.label.toLowerCase()}`, 'Fill in what you know. You can change it later. Figures in millimetres are in the handbook or on the maker\'s site.', back('find')), form);
}

function packRow(p, use) {
  const years = p.years?.from ? (p.years.to ? `${p.years.from}–${p.years.to}` : `${p.years.from} on`) : '';
  return h('div', { class: 'card pack-row' },
    h('div', {}, h('strong', {}, p.name), ' ', p.status === 'full' ? chip('ok', 'Full guide') : p.status === 'starter' ? chip('advisory', 'Starter') : chip('neutral', 'Draft'),
      h('p', { class: 'muted' }, [years, p.engine, p.battery_kwh && !String(p.engine).includes('kWh') ? `${p.battery_kwh} kWh` : null, (p.markets || []).slice(0, 3).join(', '), p.source === 'registry' ? 'online registry' : null].filter(Boolean).join(' · '))),
    h('button', { class: 'btn primary', type: 'button', onclick: use }, 'Use this'));
}

/** The last step for a new vehicle. Nothing is saved before this. */
function aboutStep(root, step) {
  const first = !S.garage.vehicles.length && !S.garage.archived.length;
  const s = S.garage.settings, shape = W.type.shape;
  const name = W.pack ? W.pack.name : [W.fields.make, W.fields.model].join(' ');
  const inputs = {};
  const field = (f, value) => {
    inputs[f.name] = buildInput(f, value ?? '');
    return h('label', { class: 'field' }, h('span', { class: 'field-label' }, f.label), inputs[f.name], f.hint ? h('span', { class: 'field-hint' }, f.hint) : null);
  };
  const hours = (W.fields?.meter || W.pack?.meter || W.type.meter) === 'hours';
  const about = [
    field({ name: 'nickname', label: 'What you call it', placeholder: 'e.g. Red bike' }),
    field({ name: 'reading', label: hours ? 'Engine hours now' : 'Odometer now', type: 'number', hint: 'Used to work out what is due.' }),
    first ? null : field({ name: 'id', label: 'Short id', placeholder: 'made from the name', hint: 'For links, the command line and assistants. It can\'t be changed later.' }),
  ];
  const how = settingsFields(W.meta.countries, shape).map((f) => field(f, s[f.name]));
  inputs.country.addEventListener('change', () => {
    const c = W.meta.countries.find((x) => x.country === inputs.country.value);
    if (!c) return;
    for (const key of ['currency', 'distance', 'volume', 'economy', 'steering']) if (inputs[key]) inputs[key].value = c[key];
  });
  const error = h('div', { class: 'form-error', role: 'alert', hidden: true });
  let busy = false;
  fill(root, pageHead(name, 'Last step. You can change all of this later, except the short id.', h('button', { class: 'btn', type: 'button', onclick: () => step(W.fields ? 'create' : 'find') }, 'Back')),
    h('form', { onsubmit: async (e) => {
      e.preventDefault();
      if (busy) return;
      busy = true;
      try {
        const v = Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.value.trim()]).filter(([, x]) => x));
        const made = await working(api('POST', '/api/vehicles', { ...v, ...(W.fields ? { new: W.fields } : { pack: W.pack.id }) }));
        await loadGarage();
        location.hash = link('garage', null, made.id);
      } catch (err) {
        fill(error, h('strong', {}, err.message), err.problems?.length ? h('ul', {}, err.problems.map((p) => h('li', {}, p))) : '');
        error.hidden = false;
        error.scrollIntoView({ block: 'nearest' });
      } finally { busy = false; }
    } }, h('section', { class: 'card' }, h('h3', {}, 'Yours'), h('div', { class: 'form-grid' }, about)),
    h('section', { class: 'card' }, h('h3', {}, 'Units & country'), h('p', { class: 'muted' }, first ? 'Pick your country and the rest fills in. Vehicles you add later start from this.'
      : 'Taken from your garage. What you change here holds for this vehicle only.'), h('div', { class: 'form-grid' }, how)),
    error, h('div', { class: 'row-actions' }, h('button', { class: 'btn primary', type: 'submit' }, first ? 'Open the garage' : 'Add the vehicle'))));
}

// ---------------------------------------------------------------- the form for your own vehicle

function fieldsFor(type, c) {
  const car = type.shape === 'car', bike = type.shape === 'motorcycle', plain = !type.shape;
  const electric = (v) => v.fuel === 'electric';
  const burns = (v) => v.fuel !== 'electric' && v.fuel !== 'none';
  const mm = (name, label, required, hint) => ({ name, label: `${label} (mm)`, type: 'number', required, hint });
  return [
    { title: 'What it is', fields: [
      type.known === false || type.id === 'other' ? { name: 'type', label: 'Kind of vehicle, in a word', placeholder: 'e.g. quad, hovercraft', hint: 'Letters, digits and hyphens.' } : null,
      { name: 'make', label: 'Make', required: true }, { name: 'model', label: 'Model', required: true },
      { name: 'generation', label: 'Generation or series', placeholder: 'if it has a name or code' },
      { name: 'year_from', label: 'Sold from (year)', type: 'number', required: true }, { name: 'year_to', label: 'Until (year)', type: 'number', placeholder: 'blank if still sold' },
      type.bodies.length > 1 ? { name: 'body', label: 'Body', type: 'select', required: true, options: options(type.bodies) } : null,
      car ? { name: 'doors', label: 'Doors', type: 'number' } : null, { name: 'seats', label: 'Seats', type: 'number' },
      plain ? { name: 'meter', label: 'Service intervals count', type: 'select', required: true, options: options(c.meter), default: type.meter } : null] },
    { title: 'Power', fields: [
      { name: 'fuel', label: 'Runs on', type: 'select', required: true, options: options(c.fuel.filter((x) => plain || x !== 'none')), default: 'petrol' },
      car ? { name: 'drive', label: 'Driven wheels', type: 'select', required: true, options: options(c.drive), default: 'fwd' } : null,
      car ? { name: 'engine_layout', label: 'Engine sits', type: 'select', options: options(c.engine_layout), when: burns, placeholder: 'Not sure' } : null,
      { name: 'arrangement', label: 'Cylinders are', type: 'select', options: options(c.arrangement), when: burns, placeholder: 'Not sure' },
      { name: 'cylinders', label: 'Number of cylinders', type: 'number', when: burns },
      { name: 'displacement_cc', label: 'Engine size (cc)', type: 'number', when: burns },
      { name: 'aspiration', label: 'Turbo?', type: 'select', required: true, options: options(c.aspiration), when: burns },
      { name: 'cooling', label: 'Cooled by', type: 'select', options: options(c.cooling), when: (v) => bike && burns(v), placeholder: 'Not sure' },
      bike ? { name: 'final_drive', label: 'Power goes to the wheel by', type: 'select', options: options(c.final_drive.filter((x) => x !== 'propeller')), placeholder: 'Not sure' } : null,
      { name: 'capacity_kwh', label: 'Battery size (kWh)', type: 'number', when: (v) => electric(v) || /hybrid/.test(v.fuel) },
      { name: 'range_km', label: 'Stated range (km)', type: 'number', when: electric },
      { name: 'charge_port', label: 'Charge port', type: 'select', options: options(c.charge_port), when: (v) => car && (electric(v) || v.fuel === 'plug-in-hybrid'), placeholder: 'Not sure' },
      { name: 'power_kw', label: 'Power (kW)', type: 'number', hint: '1 hp is about 0.75 kW.' }, { name: 'torque_nm', label: 'Torque (Nm)', type: 'number' },
      { name: 'transmission', label: 'Gearbox', placeholder: 'e.g. 6-speed manual' }] },
    { title: 'Size', note: car ? 'These four shape the 3D model.' : bike ? 'The wheelbase, seat height and tyres shape the 3D view.' : null, fields: [
      mm('length', 'Length', car), mm('width', car ? 'Width without mirrors' : 'Width', car), mm('height', 'Height', car), plain ? null : mm('wheelbase', 'Wheelbase', car),
      bike ? mm('seat_height', 'Seat height') : null, plain ? null : mm('ground_clearance', 'Ground clearance'),
      plain ? null : { name: 'tyres_front', label: 'Front tyres', placeholder: bike ? 'e.g. 110/70-17' : 'e.g. 205/55 R16' }, plain ? null : { name: 'tyres_rear', label: 'Rear tyres' },
      car ? { name: 'fuel_filler_side', label: 'Fuel filler side', type: 'select', options: options(c.side), when: burns, placeholder: 'Not sure' } : null,
      car ? { name: 'tailpipe_side', label: 'Exhaust side', type: 'select', options: options(c.side), when: burns, placeholder: 'Not sure' } : null,
      car ? { name: 'battery_12v', label: '12-volt battery', type: 'select', options: options(['engine-bay', 'boot', 'under-seat']), placeholder: 'Not sure' } : null,
      car ? { name: 'grille', label: 'Grille', type: 'select', options: options(['single', 'twin', 'closed']), placeholder: 'Not sure' } : null] },
    { title: 'Where the figures come from', note: 'Optional, but needed if you want to publish it.', fields: [
      { name: 'source_title', label: 'Source', placeholder: 'e.g. maker\'s specification page' }, { name: 'source_url', label: 'Its address', placeholder: 'https://…' }] },
  ].map((g) => ({ ...g, fields: g.fields.filter(Boolean) })).filter((g) => g.fields.length);
}

export function vehicleForm({ type, values, submitLabel, onSubmit, editing = false }) {
  const inputs = {}, rows = {};
  const groups = fieldsFor(type, W.meta.choices);
  const all = groups.flatMap((g) => g.fields).filter((f) => !(editing && f.name === 'type'));
  const now = () => Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.value.trim()]));
  const show = () => { const v = now(); for (const f of all) if (f.when) rows[f.name].hidden = !f.when(v); };
  const error = h('div', { class: 'form-error', role: 'alert', hidden: true });
  const fail = (err) => {
    fill(error, h('strong', {}, err.message), err.problems?.length ? h('ul', {}, err.problems.map((p) => h('li', {}, p))) : '');
    error.hidden = false;
    error.scrollIntoView({ block: 'nearest' });
  };
  let busy = false;
  const form = h('form', { class: 'vehicle-form', onsubmit: async (e) => {
    e.preventDefault();
    if (busy) return;
    const v = now();
    const wanted = all.filter((f) => !f.when || f.when(v));
    const missing = wanted.filter((f) => f.required && !v[f.name]).map((f) => f.label);
    if (missing.length) return fail(new Error(`Still needed: ${missing.join(', ')}.`));
    const body = Object.fromEntries(wanted.map((f) => [f.name, v[f.name]]).filter(([, x]) => editing || x !== ''));
    if (!editing) body.type = body.type || type.id;
    busy = true;
    try { await onSubmit(body); } catch (err) { fail(err); } finally { busy = false; }
  } },
  groups.map((g) => h('section', { class: 'card' }, h('h3', {}, g.title), g.note ? h('p', { class: 'muted' }, g.note) : null,
    h('div', { class: 'form-grid' }, g.fields.filter((f) => all.includes(f)).map((f) => {
      const value = values[f.name];
      inputs[f.name] = buildInput(f, Array.isArray(value) ? value.join(', ') : value ?? f.default);
      return (rows[f.name] = h('label', { class: 'field' }, h('span', { class: 'field-label' }, f.label, f.required ? h('em', {}, ' *') : null), inputs[f.name],
        f.hint ? h('span', { class: 'field-hint' }, f.hint) : null));
    })))),
  error, h('div', { class: 'row-actions' }, h('button', { class: 'btn primary', type: 'submit' }, submitLabel)));
  form.addEventListener('input', show);
  show();
  return form;
}

/** Edit the basics and size of a vehicle the owner made. */
export async function vehicleFormModal() {
  try {
    const [m, values] = [await meta(), await api('GET', '/api/pack/form')];
    const type = m.types.find((t) => t.id === values.type) || { id: values.type, known: false, shape: S.shape, bodies: [], meter: S.data.pack.meter };
    const close = openModal({ title: 'Basics & size', wide: true, body: vehicleForm({ type, values, submitLabel: 'Save', editing: true, async onSubmit(v) {
      await api('POST', '/api/pack/edit', v); close(); await reload(); toast('Saved');
    } }) });
  } catch (err) { toast(err.message, 'error'); }
}
