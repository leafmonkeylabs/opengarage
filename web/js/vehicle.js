// The Vehicle page: the owner's details, units, the vehicle pack behind the garage, publishing it, and sign-in.
import { clearSavedData, forgetVehicle, installHint, install } from './pwa.js';
import { h, fmt, api, at, toast, chip, icon, confirmModal, formModal, openModal, pageHead, tile, fill } from './ui.js';
import { U } from './units.js';
import { S, reload, loadGarage, go } from './state.js';
import { meterForm } from './forms.js';
import { vehicleFormModal } from './setup.js';
import { settingsFields, settingsRows } from './settings.js';

const STATUS = {
  full: ['ok', 'Full guide'], starter: ['advisory', 'Starter: check it against the handbook'],
  draft: ['neutral', 'Your draft'], template: ['neutral', 'Template'],
};
const LICENCE = { 'CC-BY-4.0': 'CC BY 4.0', 'CC-BY-SA-4.0': 'CC BY-SA 4.0', 'CC0-1.0': 'CC0' };
const webLink = (url, text) => (/^https?:\/\//i.test(url || '') ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer nofollow' }, text) : text);

function detailFields() {
  const wheeled = !['boat'].includes(S.info.type);
  const paperwork = (S.data.renewals.find((x) => x.kind === 'licence') || {}).label || 'Registration';
  return [
    ['Identity', [['nickname', 'Nickname'], ['year', 'Model year'], ['variant', 'Version or trim'],
      ['vin', S.info.type === 'boat' ? 'Hull number' : S.shape === 'car' ? 'VIN' : 'VIN or frame number'],
      ['build_date', 'Built (month and year)'], ['colour', 'Colour'], S.shape === 'car' ? ['upholstery', 'Upholstery'] : null]],
    ['Registration & insurance', [['rego', wheeled ? 'Number plate' : 'Registration number'], ['rego_state', 'Region'],
      ['rego_expiry', `${paperwork} expiry`, 'date'], ['insurer', 'Insurer'], ['insurance_expiry', 'Insurance expiry', 'date']]],
    ['Purchase', [['purchase_date', 'Bought on', 'date'], ['purchase_price', `Price${U.currency ? ` (${U.currency.trim()})` : ''}`], ['purchase_reading', `${U.meterName} when bought (${U.distance})`]]],
    wheeled ? ['Wheels & tyres', [['wheels', 'Wheels'], ['tyres_front', 'Front tyres'], ['tyres_rear', 'Rear tyres']]] : null,
  ].filter(Boolean).map(([t, list]) => [t, list.filter(Boolean)]);
}

function specTiles() {
  const i = S.info, v = S.data.vehicle, d = i.dimensions || {}, bat = i.battery || {};
  return [
    v.engine ? tile(v.engine, U.electric ? 'Drive' : 'Engine') : null,
    v.power_kw ? tile(`${v.power_kw} kW`, 'Power', v.torque_nm ? `${v.torque_nm} Nm` : null) : null,
    v.transmission ? tile(v.transmission, 'Gearbox', v.drive || null) : v.drive ? tile(v.drive, 'Drive') : null,
    bat.range_km ? tile(fmt.use(bat.range_km), 'Stated range') : null,
    d.length ? tile(`${fmt.num(d.length, 0)} mm`, 'Length', d.wheelbase ? `wheelbase ${fmt.num(d.wheelbase, 0)} mm` : null) : null,
    d.seat_height ? tile(`${fmt.num(d.seat_height, 0)} mm`, 'Seat height') : null,
  ].filter(Boolean).slice(0, 5);
}

export function vehiclePage(root) {
  const v = S.data.vehicle;
  const inputs = {};
  const shown = (key) => (key === 'purchase_reading' && v[key] != null ? Math.round(U.fromUse(v[key])) : v[key] ?? '');
  const save = async () => {
    const body = {};
    for (const [key, el] of Object.entries(inputs)) {
      if ((el.value ?? '') !== String(shown(key))) body[key] = key === 'purchase_reading' ? U.toUse(el.value) : el.value.trim();
    }
    if (!Object.keys(body).length) return toast('Nothing changed');
    try { await api('PUT', '/api/vehicle', body); await reload(); toast('Details saved'); } catch (err) { toast(err.message, 'error'); }
  };
  const colours = S.info.colours || [];
  const setPaint = async (hex, name) => {
    try { await api('PUT', '/api/vehicle', { paint_hex: hex, ...(!v.colour || colours.some((c) => c.name === v.colour) ? { colour: name } : {}) }); await reload(); } catch (err) { toast(err.message, 'error'); }
  };
  const log = [...S.data.meter_log].reverse().slice(0, 12);
  fill(root, 
    pageHead([v.year, v.make, v.model, v.variant].filter(Boolean).join(' '), [v.chassis, v.body, S.data.pack.name].filter(Boolean).join(' · '),
      h('a', { class: 'btn', href: at('/api/state').replace(/state$/, 'export'), target: '_blank', rel: 'noopener' }, 'Export its data'),
      h('button', { class: 'btn primary', type: 'button', onclick: save }, 'Save changes')),
    h('div', { class: 'tiles' }, specTiles()),
    h('div', { class: 'vehicle-grid' },
      detailFields().map(([title, fields]) => h('section', { class: 'card' }, h('h3', {}, title),
        h('div', { class: 'form-grid' }, fields.map(([key, label, type]) => {
          inputs[key] = h('input', { id: `v-${key}`, type: type || 'text', value: shown(key), autocomplete: 'off', spellcheck: 'false' });
          return h('label', { class: 'field', for: `v-${key}` }, h('span', { class: 'field-label' }, label), inputs[key]);
        })))),
      S.shape && colours.length ? h('section', { class: 'card' }, h('h3', {}, 'Colour of the 3D model'),
        h('div', { class: 'swatches' }, colours.map(({ name, hex }) => h('button', {
          type: 'button', class: `swatch ${(v.paint_hex || '').toLowerCase() === hex.toLowerCase() ? 'on' : ''}`, title: name, 'aria-label': name,
          onclick: () => setPaint(hex, name) }, h('i', { style: { background: hex } }), h('span', {}, name)))),
        h('p', { class: 'muted' }, 'Approximate screen colours.')) : null,
      h('section', { class: 'card' }, h('h3', {}, 'Notes'),
        (inputs.notes = h('textarea', { rows: 5, value: v.notes || '', 'aria-label': 'Notes', placeholder: 'Options fitted, quirks, things to remember…' }))),
      h('section', { class: 'card' }, h('h3', {}, `${U.meterName} log`, h('button', { class: 'link small', type: 'button', onclick: meterForm }, 'Add reading')),
        log.length ? h('table', { class: 'table compact' }, h('tbody', {}, log.map((e) => h('tr', {},
          h('td', {}, fmt.date(e.date)), h('td', { class: 'num' }, fmt.use(e.value)), h('td', { class: 'muted' }, e.source === 'manual' ? 'Typed in' : e.source)))))
          : h('p', { class: 'muted' }, 'No readings yet.')),
      packCard(),
      settingsCard(),
      ownCard(),
      accessCard()));
}

// ---------------------------------------------------------------- the pack

function packCard() {
  const p = S.data.pack, i = S.info;
  const [kind, label] = STATUS[p.status] || ['neutral', p.status];
  const mine = p.source === 'created';
  const n = (p.edits?.schedule || 0) + (p.edits?.parts || 0);
  const act = (fn) => async () => { try { await fn(); } catch (err) { toast(err.message, 'error'); } };
  const news = h('div', {});
  return h('section', { class: 'card pack' }, h('h3', {}, 'Vehicle pack'),
    h('p', {}, h('strong', {}, i.name), ' ', chip(kind, label)),
    h('p', { class: 'muted' }, `${i.id} · version ${p.version} · ${mine ? 'made by you' : p.source === 'bundled' ? 'comes with the app' : 'installed'} · ${LICENCE[i.licence] || i.licence}`),
    i.notes ? h('p', { class: 'prose' }, i.notes) : null,
    i.sources?.length || i.verify?.length ? h('details', {}, h('summary', {}, 'Where the figures come from'),
      i.sources?.length ? h('ul', { class: 'plain' }, i.sources.map((s) => h('li', {}, webLink(s.url, s.title), s.for ? h('span', { class: 'muted' }, `: ${s.for}`) : null))) : null,
      i.verify?.length ? h('p', { class: 'muted' }, `Not checked yet: ${i.verify.join(', ')}.`) : null,
      i.model_file ? h('p', { class: 'muted' }, '3D model: ', webLink(i.model_file.url, i.model_file.credit), ` (${i.model_file.licence})`) : null) : null,
    h('p', { class: 'muted' }, n ? `You have changed ${n} thing${n === 1 ? '' : 's'} (${p.edits.schedule} service items, ${p.edits.parts} parts). They are kept in your garage and survive pack updates.`
      : 'Your own changes to intervals and part texts are kept in your garage, apart from the pack.'),
    news,
    h('div', { class: 'row-actions wrap' },
      mine ? h('button', { class: 'btn small', type: 'button', onclick: () => vehicleFormModal() }, icon('edit'), 'Edit basics & size') : null,
      mine ? h('button', { class: 'btn small', type: 'button', onclick: articleForm }, icon('book'), 'Add an article') : null,
      mine ? h('button', { class: 'btn small', type: 'button', onclick: partForm }, icon('plus'), 'Add a part') : null,
      mine ? null : h('button', { class: 'btn small', type: 'button', onclick: act(checkUpdate) }, 'Check for an update'),
      mine ? null : h('button', { class: 'btn small', type: 'button', onclick: act(async () => {
        if (!(await confirmModal('Make your own copy?', 'You can then change anything in it and publish it. It no longer gets updates from the original.', 'Make a copy'))) return;
        await api('POST', '/api/pack/copy', {}); await reload(); toast('This is your own copy now');
      }) }, 'Make my own copy'),
      h('a', { class: 'btn small', href: at('/api/pack/export?edits=1') }, icon('file'), 'Download as a zip'),
      h('button', { class: 'btn small', type: 'button', onclick: act(publishDialog) }, icon('upload'), 'Publish…'),
      h('button', { class: 'btn small', type: 'button', onclick: () => go('setup') }, 'Use another pack')));

  async function checkUpdate() {
    const u = await api('GET', '/api/pack/update');
    if (!u.from) return fill(news, h('p', { class: 'muted' }, u.note || `Version ${u.using} is the newest.`));
    const c = u.changes;
    fill(news, h('div', { class: 'card' }, h('p', {}, h('strong', {}, `Version ${u.latest} is available`), ` (you have ${u.using}).`),
      c ? h('ul', { class: 'plain' },
        c.intervals.map((x) => h('li', {}, `${x.id}: ${interval(x.before)} → ${interval(x.after)}`, x.yours ? h('span', { class: 'muted' }, ' (you keep your own setting)') : null)),
        c.items_removed.length ? h('li', {}, `Service items removed: ${c.items_removed.join(', ')}`) : null,
        c.parts_added.length ? h('li', {}, `Parts added: ${c.parts_added.join(', ')}`) : null,
        c.parts_removed.length ? h('li', {}, `Parts removed: ${c.parts_removed.join(', ')}`) : null) : null,
      h('button', { class: 'btn primary small', type: 'button', onclick: act(async () => { await api('POST', '/api/pack/update', {}); await reload(); toast('Updated'); }) }, 'Update')));
  }
}

const interval = (pair) => (pair ? [pair[0] ? fmt.use(pair[0]) : null, pair[1] ? `${pair[1]} months` : null].filter(Boolean).join(' or ') || 'on condition' : 'new');

function articleForm() {
  formModal({
    title: 'Add an article', submitLabel: 'Save', wide: true,
    intro: 'Plain text or markdown, in your own words. It becomes part of your vehicle pack, so keep your own plate, VIN and contacts out of it.',
    fields: [{ name: 'title', label: 'Title', required: true, span: true }, { name: 'text', label: 'Text', type: 'textarea', span: true, rows: 12, required: true }],
    async onSubmit(v) {
      const text = v.text.startsWith('---') || v.text.startsWith('# ') ? v.text : `# ${v.title}\n\n${v.text}`;
      const out = await api('POST', '/api/pack/article', { slug: v.title, text });
      await reload(); toast('Article saved'); go('knowledge', out.slug);
    },
  });
}

function partForm() {
  formModal({
    title: 'Add a part', submitLabel: 'Add', wide: true,
    fields: [{ name: 'name', label: 'Name', required: true }, { name: 'system', label: 'Group', type: 'select', required: true, options: S.catalog.systems.map((s) => ({ value: s.id, label: s.name })) },
      { name: 'summary', label: 'What it is', type: 'textarea', span: true, required: true }, { name: 'watch', label: 'Watch for', type: 'textarea', span: true },
      { name: 'service', label: 'Looking after it', type: 'textarea', span: true }],
    async onSubmit(v) {
      const id = v.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^[^a-z]+|_+$/g, '').slice(0, 40);
      await api('POST', '/api/pack/part', { ...v, id });
      await reload(); toast('Part added'); go('garage', id);
    },
  });
}

// ---------------------------------------------------------------- publish

async function publishDialog() {
  const name = h('input', { type: 'text', placeholder: 'Your name or handle', 'aria-label': 'Contributor name', autocomplete: 'off' });
  const edits = h('input', { type: 'checkbox', checked: true });
  const host = h('div', { class: 'publish' });
  const query = () => new URLSearchParams({ contributor: name.value.trim(), edits: edits.checked ? '1' : '0' });
  const draw = async () => {
    fill(host, h('p', { class: 'muted' }, 'Checking…'));
    let r;
    try { r = await api('GET', `/api/pack/review?${query()}`); } catch (err) { return fill(host, h('p', { class: 'form-error' }, err.message)); }
    fill(host, 
      r.errors.length ? h('div', { class: 'card alert-card' }, h('h4', {}, 'Fix these first'), h('ul', { class: 'plain' }, r.errors.map((x) => h('li', {}, x)))) : null,
      r.private.length ? h('div', { class: 'card alert-card' }, h('h4', {}, r.blocked ? 'Personal details found' : 'Check these'),
        h('ul', { class: 'plain' }, r.private.map((x) => h('li', {}, `${x.file}${x.line ? `, line ${x.line}` : ''}: ${x.kind} `, h('code', {}, x.text), x.sure ? ' (this is in your garage: take it out)' : ' (is this yours?)'))))
        : h('p', {}, chip('ok', 'Nothing that looks personal was found'), ' Read the files yourself too.'),
      r.warnings.length ? h('details', { open: true }, h('summary', {}, `${r.warnings.length} note${r.warnings.length > 1 ? 's' : ''}`), h('ul', { class: 'plain' }, r.warnings.map((x) => h('li', {}, x)))) : null,
      h('h4', {}, `These ${r.files.length} files, and nothing else`),
      h('div', { class: 'file-list' }, r.files.map((f) => h('details', {}, h('summary', {}, h('code', {}, f.name), h('span', { class: 'muted' }, ` ${fmt.size(f.size)}`)),
        r.texts[f.name] != null ? h('pre', { class: 'code' }, r.texts[f.name]) : h('p', { class: 'muted' }, 'A 3D model file.')))),
      r.blocked ? h('p', { class: 'form-error' }, 'The download is off until the points above are fixed.')
        : h('a', { class: 'btn primary', href: at(`/api/pack/download?${query()}`) }, icon('file'), 'Download the pack'),
      h('h4', {}, 'Then send it in'),
      h('ol', {}, r.steps.map((s) => h('li', {}, s.replace(/^\d+\.\s*/, '')))));
  };
  name.addEventListener('change', draw);
  edits.addEventListener('change', draw);
  openModal({
    title: 'Publish this vehicle', wide: true,
    body: h('div', {}, h('p', {}, 'This prepares the vehicle definition so others with the same vehicle can use it. It never includes your records, costs, documents, plate or VIN. Nothing is sent anywhere: you download a file and open a pull request yourself.'),
      h('div', { class: 'form-grid' }, h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Credit to'), name),
        h('label', { class: 'field check' }, h('span', { class: 'field-label' }, 'Include my changes to intervals and part texts'), edits)), host),
  });
  await draw();
}

// ---------------------------------------------------------------- units and country

function settingsCard() {
  const s = S.data.settings, own = S.data.own_settings;
  // A garage with one vehicle has one set of units; with several, this one can differ from the rest.
  const alone = S.garage.vehicles.length + S.garage.archived.length === 1 && !Object.keys(own).length;
  const rows = settingsRows(s, { car: S.shape === 'car', fuel: !U.electric });
  return h('section', { class: 'card' }, h('h3', {}, 'Units & country', h('button', { class: 'link small', type: 'button', onclick: async () => {
    const { countries } = await api('GET', '/api/setup');
    const before = alone ? s : own;
    formModal({
      title: 'Units & country', values: before, fields: settingsFields(countries, S.shape, alone ? null : S.garage.settings),
      intro: 'This changes how figures are shown and typed. What is already logged is converted, not changed.' + (alone ? '' : ' It holds for this vehicle only.'),
      async onSubmit(v) {
        const changed = Object.fromEntries(Object.entries(v).filter(([k, x]) => x !== (before[k] || '')));
        if (alone) await api('PUT', '/api/settings', changed);
        else await api('PUT', `/api/v/${S.vid}/settings`, changed);
        await loadGarage(); await reload(); toast('Saved');
      },
    });
  } }, 'Change')), h('dl', { class: 'facts' }, rows.map(([k, x]) => [h('dt', {}, k), h('dd', {}, x)])),
  alone ? null : h('p', { class: 'muted' }, Object.keys(own).length ? 'Some of these are this vehicle\'s own; the rest come from the garage.' : 'The same as the rest of the garage.'));
}

// ---------------------------------------------------------------- this vehicle in the garage

function ownCard() {
  const vid = S.vid, name = S.data.name;
  const act = async (what, done) => {
    try { await api('POST', `/api/vehicles/${vid}/${what}`, {}); await loadGarage(); toast(done); await reload(); } catch (err) { toast(err.message, 'error'); }
  };
  const archived = S.garage.archived.some((c) => c.id === vid);
  return h('section', { class: 'card' }, h('h3', {}, 'In your garage'),
    h('p', { class: 'muted' }, 'Its short id is ', h('code', {}, vid), ', for the command line and assistants.'),
    h('div', { class: 'row-actions wrap' },
      h('a', { class: 'btn small', href: '#/add' }, icon('plus'), 'Add another vehicle'),
      archived ? h('button', { class: 'btn small', type: 'button', onclick: () => act('restore', `${name} is back in use`) }, 'Restore')
        : h('button', { class: 'btn small', type: 'button', onclick: async () => {
          if (await confirmModal(`Archive ${name}?`, 'For a vehicle you sold or put away. Everything stays readable, nothing can be changed, and it sends no alerts. You can restore it at any time.', 'Archive')) await act('archive', `${name} is archived`);
        } }, 'Archive…'),
      h('button', { class: 'btn small danger ghost', type: 'button', onclick: () => removeForm(vid, name) }, 'Remove…')));
}

function removeForm(vid, name) {
  formModal({
    title: `Remove ${name}?`, submitLabel: 'Remove', submitKind: 'danger',
    intro: `This takes the vehicle and all its records and documents out of the garage. The data goes to a trash folder. If you may want to look something up, archive it instead. To go ahead, type its id: ${vid}`,
    fields: [{ name: 'confirm', label: 'Vehicle id', required: true, span: true }],
    async onSubmit(v) {
      if (v.confirm !== vid) throw new Error(`Type ${vid} to confirm.`);
      await api('POST', `/api/vehicles/${vid}/remove`, { confirm: v.confirm });
      await forgetVehicle(vid);
      await loadGarage();
      toast(`${name} was removed`);
      location.hash = S.garage.vehicles.length === 1 ? '#/' : '#/all';
    },
  });
}

// Sign-in, AI agents (MCP) and API tokens.
function accessCard() {
  const me = S.me || {};
  const card = h('section', { class: 'card access' }, h('h3', {}, 'Sign-in & AI agents'));
  const base = me.base_url || location.origin;
  if (!me.login) {
    card.append(h('p', { class: 'muted' }, 'Sign-in is off, so this garage only answers on this computer. Run ',
      h('code', {}, `${S.data.app.cli} auth init`), ' to set a user name and password before hosting it.'),
      h('p', { class: 'muted' }, 'To use an AI app on this computer with your garage, run ', h('code', {}, `${S.data.app.cli} connect`), ' and choose the app.'));
    return card;
  }
  const list = h('div', { class: 'access-list' });
  const draw = async () => {
    let data;
    try { data = await api('GET', '/api/access'); } catch (err) { return fill(list, h('p', { class: 'muted' }, err.message)); }
    const row = (item, kind) => h('div', { class: 'access-row' },
      h('div', {}, h('strong', {}, item.name), h('span', { class: 'muted' }, ` ${kind} · since ${fmt.date(item.created.slice(0, 10))}`
        + (item.last_used ? ` · last used ${fmt.date(item.last_used.slice(0, 10))}` : ''))),
      h('button', { class: 'link small danger', type: 'button', onclick: async () => {
        try { await api('DELETE', `/api/access/${item.id}`); toast(`Revoked ${item.name}`); draw(); } catch (err) { toast(err.message, 'error'); }
      } }, 'Revoke'));
    const rows = [...data.grants.map((g) => row(g, 'connected app')), ...data.tokens.map((t) => row(t, 'token'))];
    fill(list, ...(rows.length ? rows : [h('p', { class: 'muted' }, 'No apps or tokens yet.')]));
  };
  const newToken = async () => {
    const name = prompt('Name for the token (e.g. "assistant on my laptop")');
    if (!name) return;
    try {
      const t = await api('POST', '/api/access', { name });
      await navigator.clipboard.writeText(t.token).catch(() => {});
      prompt('Copy the token now: it is not shown again. (Already copied to the clipboard.)', t.token);
      draw();
    } catch (err) { toast(err.message, 'error'); }
  };
  card.append(
    h('p', {}, 'Signed in as ', h('strong', {}, me.user), '. ',
      h('button', { class: 'link', type: 'button', onclick: async () => { await fetch('/auth/logout', { method: 'POST' }); await clearSavedData(); location.replace('/login.html'); } }, 'Sign out')),
    (() => { const hint = installHint(); return h('p', { class: 'muted' }, 'App on this device: ',
      hint === null ? 'installed.' : hint === 'prompt'
        ? h('button', { class: 'link', type: 'button', onclick: async () => { await install(); draw(); } }, 'Install the garage app')
        : hint); })(),
    h('p', { class: 'muted' }, 'Connect an AI agent with this MCP address (it signs in with your user name and password):'),
    h('pre', { class: 'code' }, `${base}/mcp`),
    h('p', { class: 'muted' }, 'Command line on another computer: ', h('code', {}, `${S.data.app.cli} login ${base}`)),
    h('h4', {}, 'Connected apps and tokens', h('button', { class: 'link small', type: 'button', onclick: newToken }, 'New token')),
    list);
  draw();
  return card;
}
