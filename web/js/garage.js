// The Garage view: the 3D vehicle (or a plain parts list when there is no 3D shape for this type) in the middle,
// the parts tree on the left, and the health summary or the selected part on the right.
import { h, $, fmt, api, at, toast, chip, icon, LABELS, SEVERITY_STATUS, emptyState, fill } from './ui.js';
import { S, reload, partName, go, showAt, openIssues, dueItems } from './state.js';
import { U } from './units.js';
import { renderMods, setModding, modding, modsReady, syncMods, pickSlot, dropMods } from './mods.js';
import { issueForm, recordForm, fuelForm, meterForm, issueDetail, partTextForm, uploadFiles, guessCategory } from './forms.js';

// The status colours and dots on the 3D view can be switched off. Kept in this browser; the parts list and the issues always show theirs.
const WARNINGS = 'show-warnings';

const G = {
  warnings: (() => { try { return localStorage.getItem(WARNINGS) !== 'off'; } catch { return true; } })(),
  root: null, car: null, carError: null, selected: null, filter: '',
  hiddenSystems: new Set(), tour: null, mode: 'exterior', openGroups: new Set(),
};

const PRESETS = {
  car: [['three_quarter', 'Three-quarter'], ['front', 'Front'], ['rear', 'Rear'], ['left', 'Left side'], ['right', 'Right side'],
    ['top', 'Top'], ['engine_bay', 'Under the bonnet'], ['underbody', 'Underbody'], ['cabin', 'Cabin']],
  motorcycle: [['three_quarter', 'Three-quarter'], ['front', 'Front'], ['rear', 'Rear'], ['left', 'Left side'], ['right', 'Right side'], ['top', 'Top']],
};

// ---------------------------------------------------------------- build

export function buildGarage(root) {
  G.car?.dispose?.();
  dropMods();
  Object.assign(G, { root, car: null, ready: false, carError: null, selected: null, filter: '', tour: null, pendingTour: null, paint: null, mode: 'exterior',
    hiddenSystems: new Set(), openGroups: new Set(), escape: G.escape });
  const flat = !S.shape;
  root.classList.toggle('flat', flat);
  fill(root, 
    h('div', { class: 'g-left panel' },
      h('div', { class: 'panel-head' },
        h('h2', {}, 'Parts'),
        h('label', { class: 'search' }, icon('search'),
          h('input', { type: 'search', placeholder: 'Find a part…', 'aria-label': 'Find a part', oninput: (e) => { G.filter = e.target.value.toLowerCase(); renderTree(); } }))),
      h('div', { class: 'tree', id: 'g-tree' })),
    h('div', { class: 'g-stage' },
      flat ? h('div', { class: 'board', id: 'g-board' }) : h('div', { class: 'stage', id: 'stage' }),
      h('div', { class: 'stage-top' },
        flat ? null : h('div', { class: 'seg', role: 'group', 'aria-label': 'View mode', id: 'g-mode' },
          h('button', { type: 'button', dataset: { mode: 'exterior' }, onclick: () => setMode('exterior') }, 'Exterior'),
          h('button', { type: 'button', dataset: { mode: 'xray' }, onclick: () => setMode('xray') }, 'X-ray')),
        flat ? null : h('select', { class: 'ghost-select', 'aria-label': 'Camera view', id: 'g-preset', onchange: (e) => { if (G.car && e.target.value) G.car.preset(e.target.value); e.target.value = ''; } },
          h('option', { value: '' }, 'Camera view…'), (PRESETS[S.shape] || []).map(([v, l]) => h('option', { value: v }, l))),
        h('select', { class: 'ghost-select', 'aria-label': 'Guided tours', id: 'g-tours', onchange: (e) => { startBuiltInTour(e.target.value); e.target.value = ''; } })),
      flat ? null : h('p', { class: 'stage-note', id: 'g-note' }),
      flat ? null : h('button', { class: 'stage-legend', type: 'button', role: 'switch', id: 'g-warnings', 'aria-label': 'Warning colours on the 3D view', onclick: () => setWarnings(!G.warnings) }),
      h('div', { class: 'hud', id: 'g-hud', hidden: true }),
      h('div', { class: 'dock', id: 'g-dock', hidden: true }),
      h('div', { class: 'tour', id: 'g-tour', hidden: true })),
    h('div', { class: 'g-right panel', id: 'g-detail' }));
  if (!flat) { syncWarnings(); initModel(); }
  if (G.escape) return;
  G.escape = true;
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !G.root || root.hidden || document.querySelector('.modal-wrap')) return;
    if (G.tour) endTour(); else if (G.selected) go('garage');
  });
}

/** Let go of the 3D view, its memory and its listeners: another vehicle, or none, is on screen now. */
export function dropGarage() {
  G.car?.dispose?.();
  dropMods();
  Object.assign(G, { car: null, ready: false, selected: null, tour: null, pendingTour: null });
  if (G.root) fill(G.root);
  G.root = null;
}

async function initModel() {
  const stage = $('#stage');
  const id = S.data.pack.id, vid = S.vid;
  try {
    const mod = await import(S.shape === 'motorcycle' ? './moto3d.js' : './car3d.js');
    if (S.vid !== vid || S.data.pack?.id !== id || !stage.isConnected) return;          // the vehicle was changed while this loaded
    G.car = mod.createView(stage, {
      info: S.info, model: S.model, modelUrl: at('/pack/model.glb'), steering: S.data.settings.steering,
      paint: S.data.vehicle.paint_hex || '#e9ebee',
      parts: S.catalog.parts.map((p) => ({ id: p.id, name: p.name, system: p.system })),
      mode: 'exterior',
    });
    $('#g-note').textContent = G.car.note || '';
    G.car.on('select', (id) => { if (modding()) return pickSlot(id); if (G.tour) endTour(false); go('garage', id || undefined); });
    G.car.on('mode', (mode) => { G.mode = mode; syncMode(); });
    G.car.on('ready', () => { G.ready = true; if (!modding()) renderDetail(); modsReady(G.car); });
    G.mode = G.car.getMode();
    syncMode();
    G.car.setWarnings(G.warnings);
    pushStates();
    if (G.selected) G.car.select(G.selected, { fly: true });
    if (G.pendingTour) { const t = G.pendingTour; G.pendingTour = null; startTour(t.title, t.steps, t.pointed); }
  } catch (err) {
    if (S.vid !== vid || !stage.isConnected) return;
    console.error(err);
    G.carError = err;
    fill(stage, emptyState('The 3D view could not load', `${err.message || err}. The parts list on the left still works.`));
  }
}

function syncMode() {
  for (const b of document.querySelectorAll('#g-mode button')) b.classList.toggle('on', b.dataset.mode === G.mode);
}

function setMode(mode) {
  G.mode = mode;
  if (G.car) G.car.setMode(mode);
  syncMode();
}

function setWarnings(on) {
  G.warnings = on;
  try { localStorage.setItem(WARNINGS, on ? 'on' : 'off'); } catch { /* private window */ }
  if (G.car) G.car.setWarnings(on);
  syncWarnings();
}

function syncWarnings() {
  const b = $('#g-warnings');
  if (!b) return;                                                                        // no 3D view for this vehicle
  b.setAttribute('aria-checked', String(G.warnings));
  b.title = `${G.warnings ? 'Hide' : 'Show'} the warning colours on the 3D view`;
  fill(b, icon(G.warnings ? 'eye' : 'eyeoff'), G.warnings
    ? ['critical', 'attention', 'advisory'].map((s) => h('span', {}, h('i', { class: `dot dot-${s}` }), LABELS.status[s]))
    : h('span', {}, 'Warning colours off'));
}

function pushStates() {
  if (!G.car || !S.data) return;
  const map = {};
  for (const [id, st] of Object.entries(S.data.part_states)) map[id] = st.status;
  G.car.setPartStates(map);
  const paint = S.data.vehicle.paint_hex;
  if (paint && paint !== G.paint) { G.paint = paint; G.car.setPaint(paint); }
}

// ---------------------------------------------------------------- render

export function renderGarage() {
  if (!G.root) return;
  pushStates();
  syncMods(G.car);
  if (modding()) return renderMods();
  renderTree();
  renderBoard();
  renderDetail();
  renderTourMenu();
}

function renderTourMenu() {
  const sel = $('#g-tours');
  const issues = openIssues().filter((i) => i.part);
  fill(sel, h('option', { value: '' }, 'Guided tours…'),
    issues.length ? h('option', { value: 'issues' }, `What needs attention (${issues.length})`) : null,
    S.tours.map((t, i) => h('option', { value: String(i) }, t.title)));
}

/** The plain parts list, for vehicles without a 3D shape. */
function renderBoard() {
  const board = $('#g-board');
  if (!board) return;
  const states = S.data.part_states;
  fill(board, 
    h('p', { class: 'muted' }, `There is no 3D view for this kind of vehicle yet, so its parts are listed here.`),
    ...S.catalog.systems.map((sys) => {
      const parts = S.catalog.parts.filter((p) => p.system === sys.id);
      return parts.length ? h('section', {}, h('h3', {}, sys.name), h('div', { class: 'board-parts' }, parts.map((p) => {
        const st = states[p.id]?.status;
        return h('button', { type: 'button', class: `board-part ${G.selected === p.id ? 'on' : ''}`, onclick: () => go('garage', p.id) },
          h('i', { class: `dot dot-${st || 'none'}` }), h('span', {}, h('strong', {}, p.name), h('span', { class: 'muted' }, st ? LABELS.status[st] : p.summary)));
      }))) : null;
    }).filter(Boolean));
}

function renderTree() {
  const tree = $('#g-tree');
  const states = S.data.part_states;
  const groups = [];
  for (const sys of S.catalog.systems) {
    const parts = S.catalog.parts.filter((p) => p.system === sys.id && (!G.filter || p.name.toLowerCase().includes(G.filter) || p.id.includes(G.filter)));
    if (!parts.length) continue;
    const flagged = parts.filter((p) => states[p.id] && states[p.id].status && states[p.id].status !== 'ok');
    const worst = ['critical', 'attention', 'advisory'].find((s) => flagged.some((p) => states[p.id].status === s));
    const hidden = G.hiddenSystems.has(sys.id);
    const open = !!G.filter || G.openGroups.has(sys.id) || (G.selected && S.partsById[G.selected]?.system === sys.id);
    groups.push(h('details', { class: 'group', open, ontoggle: (e) => { if (e.target.open) G.openGroups.add(sys.id); else G.openGroups.delete(sys.id); } },
      h('summary', {},
        h('span', { class: 'chev' }, icon('chevron')),
        h('span', { class: 'group-name' }, sys.name),
        worst ? h('span', { class: `count count-${worst}`, title: `${flagged.length} flagged` }, flagged.length) : null,
        S.shape ? h('button', { class: `icon-btn eye ${hidden ? 'off' : ''}`, type: 'button', title: hidden ? 'Show on the model' : 'Hide on the model',
          'aria-label': `${hidden ? 'Show' : 'Hide'} ${sys.name}`,
          onclick: (e) => { e.preventDefault(); e.stopPropagation(); toggleSystem(sys.id); } }, icon(hidden ? 'eyeoff' : 'eye')) : null),
      h('ul', {}, parts.map((p) => {
        const st = states[p.id]?.status;
        return h('li', {}, h('button', { type: 'button', class: `part ${G.selected === p.id ? 'on' : ''}`, onclick: () => go('garage', p.id) },
          h('i', { class: `dot dot-${st || 'none'}` }), h('span', {}, p.name),
          st && st !== 'ok' ? h('span', { class: 'sr' }, LABELS.status[st]) : null));
      }))));
  }
  fill(tree, ...(groups.length ? groups : [h('p', { class: 'muted pad' }, 'No parts match.')]));
}

function toggleSystem(id) {
  const hide = !G.hiddenSystems.has(id);
  if (hide) G.hiddenSystems.add(id); else G.hiddenSystems.delete(id);
  if (G.car) G.car.setLayerVisible(id, !hide);
  renderTree();
}

function renderDetail() {
  const host = $('#g-detail');
  fill(host, G.selected && S.partsById[G.selected] ? partDetail(G.selected) : healthSummary());
  host.scrollTop = 0;
}

function quickActions() {
  const file = h('input', { type: 'file', multiple: true, hidden: true, onchange: async (e) => {
    try {
      const files = [...e.target.files];
      if (!files.length) return;
      for (const f of files) await uploadFiles([f], { category: guessCategory(f.name) });
      await reload();
      toast(`${files.length} file${files.length > 1 ? 's' : ''} uploaded`);
      go('documents');
    } catch (err) { toast(err.message, 'error'); }
  } });
  return h('div', { class: 'quick' },
    h('button', { class: 'btn', type: 'button', onclick: () => issueForm() }, icon('alert'), 'Issue'),
    h('button', { class: 'btn', type: 'button', onclick: () => recordForm() }, icon('wrench'), 'Record'),
    h('button', { class: 'btn', type: 'button', onclick: () => fuelForm() }, icon(U.electric ? 'bolt' : 'fuel'), U.electric ? 'Charge' : 'Fuel'),
    h('button', { class: 'btn', type: 'button', onclick: () => file.click() }, icon('upload'), 'Upload'), file);
}

function healthSummary() {
  const d = S.data;
  const issues = openIssues().sort((a, b) => 'low medium high'.split(' ').indexOf(b.severity) - 'low medium high'.split(' ').indexOf(a.severity));
  const due = dueItems();
  const fresh = d.meter.value == null && !d.records.length && !d.issues.length && !d.documents.length;
  const sev = d.summary.by_severity;
  return h('div', { class: 'detail-body' },
    h('div', { class: 'panel-head' }, h('h2', {}, 'Health')),
    h('div', { class: 'tiles three' },
      h('div', { class: 'tile' }, h('span', { class: 'tile-value' }, sev.high), h('span', { class: 'tile-label' }, h('i', { class: 'dot dot-critical' }), 'Urgent')),
      h('div', { class: 'tile' }, h('span', { class: 'tile-value' }, sev.medium), h('span', { class: 'tile-label' }, h('i', { class: 'dot dot-attention' }), 'Fix soon')),
      h('div', { class: 'tile' }, h('span', { class: 'tile-value' }, sev.low), h('span', { class: 'tile-label' }, h('i', { class: 'dot dot-advisory' }), 'Advisory'))),
    quickActions(),
    fresh ? h('div', { class: 'card start' },
      h('h3', {}, 'Start here'),
      h('ol', {},
        h('li', {}, h('button', { class: 'link', type: 'button', onclick: meterForm }, `Set the ${U.meterName.toLowerCase()}`), ' so service due dates can be worked out.'),
        h('li', {}, h('button', { class: 'link', type: 'button', onclick: () => go('vehicle') }, 'Add your vehicle\'s details'), '.'),
        h('li', {}, h('button', { class: 'link', type: 'button', onclick: () => go('documents') }, 'Upload an inspection report'), ' and log what it found.'),
        h('li', {}, h('button', { class: 'link', type: 'button', onclick: () => go('schedule') }, 'Log your last service'), '.')),
      h('p', { class: 'muted' }, 'Click any part to learn what it is and how to look after it.')) : null,
    h('section', {},
      h('h3', {}, 'What needs attention', issues.filter((i) => i.part).length > 1
        ? h('button', { class: 'link small', type: 'button', onclick: () => startBuiltInTour('issues') }, icon('play'), 'Walk through') : null),
      issues.length ? h('ul', { class: 'rows' }, issues.map((i) => h('li', {},
        h('button', { type: 'button', class: 'row', onclick: () => (i.part ? go('garage', i.part) : issueDetail(i.id)) },
          h('i', { class: `dot dot-${SEVERITY_STATUS[i.severity]}` }),
          h('span', { class: 'row-main' }, h('strong', {}, i.title),
            h('span', { class: 'muted' }, `${LABELS.severity[i.severity]}${i.part ? ' · ' + partName(i.part) : ''}${i.estimate ? ' · est. ' + fmt.money(i.estimate) : ''}`))))))
        : h('p', { class: 'muted' }, fresh ? 'Nothing logged yet.' : 'No open issues.')),
    h('section', {},
      h('h3', {}, 'Due'),
      due.length ? h('ul', { class: 'rows' }, due.map((r) => h('li', {},
        h('button', { type: 'button', class: 'row', onclick: () => go(r.kind === 'finance' ? 'finance' : 'schedule') },
          h('i', { class: `dot dot-${r.state === 'overdue' ? 'critical' : 'advisory'}` }),
          h('span', { class: 'row-main' }, h('strong', {}, r.title), h('span', { class: 'muted' }, r.subtitle || `${LABELS.due[r.state]} · ${fmt.due(r)}`))))))
        : h('p', { class: 'muted' }, d.schedule.every((r) => r.state === 'unknown' || r.state === 'condition')
          ? 'No service history logged yet, so nothing can be worked out.' : 'Nothing due soon.')),
    d.spend.total || d.spend.since ? h('section', {}, h('h3', {}, 'Your running costs'),
      h('p', { class: 'big' }, fmt.money(d.spend.mine.total)),
      h('p', { class: 'muted' }, d.spend.since ? `Since you bought it on ${fmt.date(d.spend.since)}`
        + (d.spend.mine.per_month ? ` · about ${fmt.money(d.spend.mine.per_month)} a month` : '') : 'Everything recorded'),
      d.spend.finance_costs.total ? h('p', { class: 'muted' }, `Plus finance interest and charges: ${fmt.money(d.spend.finance_costs.total)}`) : null,
      d.spend.before.count ? h('p', { class: 'muted' }, `Previous owner's recorded work: ${fmt.money(d.spend.before.total)} (${d.spend.before.count} invoices the seller passed on)`) : null,
      d.fuel_stats.avg_per_100 ? h('p', { class: 'muted' }, `Average use ${fmt.economy(d.fuel_stats.avg_per_100)}`) : null) : null);
}

function partDetail(id) {
  const p = S.partsById[id];
  const st = S.data.part_states[id] || { status: null, issues: [] };
  const issues = st.issues.map((iid) => S.data.issues.find((i) => i.id === iid)).filter(Boolean);
  const pastIssues = S.data.issues.filter((i) => i.part === id && !st.issues.includes(i.id));
  const history = S.data.records.filter((r) => r.parts.includes(id)).reverse();
  const sched = S.data.schedule.filter((r) => (p.schedule || []).includes(r.id));
  const built = S.shape && !G.carError && (!G.ready || G.car.partIds().includes(id));
  const kbLinks = (p.kb || []).filter((slug) => S.kbTitles[slug]);
  const setStatus = async (status) => {
    try { await api('PUT', `/api/parts/${id}`, { status }); await reload(); } catch (err) { toast(err.message, 'error'); }
  };
  return h('div', { class: 'detail-body' },
    h('div', { class: 'panel-head' },
      h('div', {}, h('span', { class: 'eyebrow' }, S.systemsById[p.system].name), h('h2', {}, p.name)),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close part', onclick: () => go('garage') }, icon('close'))),
    h('div', { class: 'detail-meta' },
      st.status ? chip(st.status, LABELS.status[st.status]) : chip('neutral', 'No issues recorded'),
      st.checked && st.status === 'ok' ? h('span', { class: 'muted' }, `Checked ${fmt.date(st.checked)}`) : null,
      built ? h('button', { class: 'link', type: 'button', onclick: () => G.car && G.car.focus(id, { note: p.summary }) }, icon('target'), 'Point to it') : S.shape ? h('span', { class: 'muted' }, 'Not shown in 3D') : null),
    issues.length ? h('section', {}, h('h3', {}, 'Open issues'),
      h('ul', { class: 'rows' }, issues.map((i) => h('li', {}, h('button', { type: 'button', class: 'row', onclick: () => issueDetail(i.id) },
        h('i', { class: `dot dot-${SEVERITY_STATUS[i.severity]}` }),
        h('span', { class: 'row-main' }, h('strong', {}, i.title),
          h('span', { class: 'muted' }, `${LABELS.severity[i.severity]} · found ${fmt.date(i.found_date)}${i.estimate ? ' · est. ' + fmt.money(i.estimate) : ''}`))))))) : null,
    h('section', { class: 'learn' },
      [['What it is', p.summary], ['How it works', p.learn], ['Watch for', p.watch], ['Looking after it', p.service]]
        .filter(([, text]) => text).map(([title, text]) => [h('h3', {}, title), h('p', {}, text)]),
      h('button', { class: 'link small', type: 'button', onclick: () => partTextForm(p) }, icon('edit'), p.edited ? 'Edit your notes on this part' : 'Edit this text')),
    sched.length ? h('section', {}, h('h3', {}, 'Service schedule'),
      h('ul', { class: 'rows' }, sched.map((r) => h('li', {}, h('button', { type: 'button', class: 'row', onclick: () => go('schedule') },
        h('i', { class: `dot dot-${{ overdue: 'critical', soon: 'advisory', ok: 'ok' }[r.state] || 'none'}` }),
        h('span', { class: 'row-main' }, h('strong', {}, r.name),
          h('span', { class: 'muted' }, r.last_date ? `Last ${fmt.date(r.last_date)}${fmt.due(r) ? ' · ' + fmt.due(r) : ''}` : LABELS.due[r.state]))))))) : null,
    history.length || pastIssues.length ? h('section', {}, h('h3', {}, 'History'),
      h('ul', { class: 'rows' },
        history.map((r) => h('li', {}, h('button', { type: 'button', class: 'row', onclick: () => go('history', r.id) },
          h('i', { class: 'dot dot-none' }), h('span', { class: 'row-main' }, h('strong', {}, r.title),
            h('span', { class: 'muted' }, `${LABELS.type[r.type]} · ${fmt.date(r.date)}${r.cost ? ' · ' + fmt.money(r.cost) : ''}`))))),
        pastIssues.map((i) => h('li', {}, h('button', { type: 'button', class: 'row', onclick: () => issueDetail(i.id) },
          h('i', { class: 'dot dot-ok' }), h('span', { class: 'row-main' }, h('strong', {}, i.title),
            h('span', { class: 'muted' }, `${LABELS.issue[i.status]}${i.resolved_date ? ' ' + fmt.date(i.resolved_date) : ''}`))))))) : null,
    kbLinks.length ? h('section', {}, h('h3', {}, 'Read more'),
      h('div', { class: 'kb-links' }, kbLinks.map((slug) => h('button', { class: 'link', type: 'button', onclick: () => go('knowledge', slug) }, icon('book'), S.kbTitles[slug].split(/ [-–—] /)[0])))) : null,
    h('div', { class: 'quick' },
      h('button', { class: 'btn', type: 'button', onclick: () => issueForm(null, { part: id }) }, icon('alert'), 'Log an issue'),
      h('button', { class: 'btn', type: 'button', onclick: () => recordForm(null, { parts: [id] }) }, icon('wrench'), 'Log work'),
      st.status === 'ok' && !issues.length
        ? h('button', { class: 'btn', type: 'button', onclick: () => setStatus('clear') }, 'Clear check')
        : !issues.length ? h('button', { class: 'btn', type: 'button', onclick: () => setStatus('ok') }, icon('check'), 'Mark checked OK') : null));
}

// ---------------------------------------------------------------- selection & tours

/** The Mods page shares this view: `on` turns it on, `slot` says what is being changed. */
export function showMods(on, slot) {
  if (on && !modding()) { if (G.tour) endTour(); G.selected = null; }
  const was = modding();
  setModding(on, slot);
  if (was && !on) $('#g-detail').dataset.slot = '';
}

export function showPart(id) {
  const valid = id && S.partsById[id] ? id : null;
  if (valid === G.selected) return;
  G.selected = valid;
  if (G.car && !(G.tour && G.tour.steps[G.tour.index].part === valid)) G.car.select(valid, { fly: true });
  renderTree();
  renderBoard();
  renderDetail();
}

function startBuiltInTour(key) {
  if (key === '') return;
  if (key === 'issues') {
    const steps = openIssues().filter((i) => i.part)
      .sort((a, b) => 'low medium high'.split(' ').indexOf(b.severity) - 'low medium high'.split(' ').indexOf(a.severity))
      .map((i) => ({ part: i.part, note: `${LABELS.severity[i.severity]}: ${i.title}${i.description ? ' — ' + i.description : ''}` }));
    return startTour('What needs attention', steps);
  }
  const t = S.tours[Number(key)];
  if (t) startTour(t.title, t.steps);
}

export function startTour(title, steps, pointed = false) {
  steps = steps.filter((s) => S.partsById[s.part]);
  if (!steps.length) return;
  if (!G.car && S.shape && !G.carError) { G.pendingTour = { title, steps, pointed }; return; }
  G.tour = { title, steps, index: 0, pointed };
  showStep();
}

function showStep() {
  const t = G.tour;
  const step = t.steps[t.index];
  G.selected = step.part;
  renderTree();
  renderBoard();
  renderDetail();
  showAt('garage', step.part);
  if (G.car) G.car.focus(step.part, { note: step.note });
  const many = t.steps.length > 1;
  const bar = $('#g-tour');
  bar.hidden = false;
  fill(bar, 
    h('div', { class: 'tour-text' },
      h('span', { class: 'eyebrow' }, t.pointed ? 'Pointed out to you' : 'Guided tour', t.title ? ` · ${t.title}` : '', many ? ` · ${t.index + 1} of ${t.steps.length}` : ''),
      h('strong', {}, partName(step.part)),
      step.note ? h('p', {}, step.note) : null),
    h('div', { class: 'tour-nav' },
      many ? h('button', { class: 'btn', type: 'button', disabled: t.index === 0, onclick: () => { t.index--; showStep(); } }, 'Back') : null,
      many && t.index < t.steps.length - 1 ? h('button', { class: 'btn primary', type: 'button', onclick: () => { t.index++; showStep(); } }, 'Next') : null,
      h('button', { class: 'btn', type: 'button', onclick: () => endTour() }, many && t.index < t.steps.length - 1 ? 'End' : 'Done')));
}

function endTour(clear = true) {
  G.tour = null;
  $('#g-tour').hidden = true;
  if (clear && G.car) G.car.clearFocus();
}

export function onShow() {
  if (G.car) G.car.resize();
}
