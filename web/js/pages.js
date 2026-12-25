// The list-style pages: issues, history, fuel, schedule, documents, knowledge.
import { calendarDialog } from './finance.js';
import { U } from './units.js';
import { renderMarkdown } from './markdown.js';
import { h, $, fmt, api, at, toast, chip, icon, confirmModal, formModal, LABELS, SEVERITY_STATUS, emptyState, pageHead, tile, fill } from './ui.js';
import { S, reload, partName, go, link, showAt } from './state.js';
import { issueForm, issueDetail, resolveForm, recordForm, fuelForm, meterForm, reminderForm, docPreview, uploadFiles, guessCategory } from './forms.js';
import { fuelChart, spendChart } from './charts.js';

const FRESH = { issueFilter: 'open', recordType: '', docCategory: '', kb: null, kbQuery: '', kbResults: null, kbArticle: null };
const P = { ...FRESH };
/** Another vehicle: filters, searches and articles start again. */
export const resetPages = () => Object.assign(P, FRESH);

const partLink = (id) => (id ? h('button', { class: 'link', type: 'button', onclick: (e) => { e.stopPropagation(); go('garage', id); } }, partName(id)) : h('span', { class: 'muted' }, '—'));

// ---------------------------------------------------------------- issues

export function issuesPage(root) {
  const all = S.data.issues;
  const shown = all.filter((i) => P.issueFilter === 'all' || i.status === 'open' || i.status === 'monitoring')
    .sort((a, b) => {
      const act = (i) => (i.status === 'open' || i.status === 'monitoring' ? 0 : 1);
      return act(a) - act(b) || 'high medium low'.split(' ').indexOf(a.severity) - 'high medium low'.split(' ').indexOf(b.severity) || b.found_date.localeCompare(a.found_date);
    });
  const open = all.filter((i) => i.status === 'open' || i.status === 'monitoring');
  fill(root, 
    pageHead('Issues', 'Everything that is wrong, or being watched.',
      h('div', { class: 'seg' },
        h('button', { type: 'button', class: P.issueFilter === 'open' ? 'on' : '', onclick: () => { P.issueFilter = 'open'; issuesPage(root); } }, `Open (${open.length})`),
        h('button', { type: 'button', class: P.issueFilter === 'all' ? 'on' : '', onclick: () => { P.issueFilter = 'all'; issuesPage(root); } }, `All (${all.length})`)),
      h('button', { class: 'btn primary', type: 'button', onclick: () => issueForm() }, icon('plus'), 'New issue')),
    h('div', { class: 'tiles' },
      tile(S.data.summary.by_severity.high, [h('i', { class: 'dot dot-critical' }), 'Urgent']),
      tile(S.data.summary.by_severity.medium, [h('i', { class: 'dot dot-attention' }), 'Fix soon']),
      tile(S.data.summary.by_severity.low, [h('i', { class: 'dot dot-advisory' }), 'Advisory']),
      tile(fmt.money(S.data.summary.estimate_total), 'Estimated to fix')),
    shown.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, ['Severity', 'Issue', 'Part', 'Found', 'Estimate', 'Status', ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, shown.map((i) => {
        const active = i.status === 'open' || i.status === 'monitoring';
        return h('tr', { class: `click ${active ? '' : 'faded'}`, tabIndex: 0, onclick: () => issueDetail(i.id), onkeydown: (e) => { if (e.key === 'Enter') issueDetail(i.id); } },
          h('td', {}, chip(SEVERITY_STATUS[i.severity], LABELS.severity[i.severity])),
          h('td', {}, h('strong', {}, i.title), h('span', { class: 'sub' }, i.id + (i.log.length ? ` · ${i.log.length} note${i.log.length > 1 ? 's' : ''}` : ''))),
          h('td', {}, partLink(i.part)),
          h('td', { class: 'nowrap' }, fmt.date(i.found_date)),
          h('td', { class: 'num' }, i.estimate ? fmt.money(i.estimate) : '—'),
          h('td', {}, chip(active ? 'neutral' : 'ok', LABELS.issue[i.status])),
          h('td', { class: 'row-actions' }, active ? h('button', { class: 'btn small', type: 'button', onclick: (e) => { e.stopPropagation(); resolveForm(i); } }, 'Resolve') : null));
      }))))
      : emptyState(all.length ? 'No open issues' : 'No issues logged',
        all.length ? 'Everything logged has been resolved.' : 'Log what an inspection or mechanic found, and it will be marked on the part.',
        h('button', { class: 'btn primary', type: 'button', onclick: () => issueForm() }, 'Log an issue')));
}

// ---------------------------------------------------------------- history

export function historyPage(root, focusId) {
  const d = S.data;
  const year = d.today.slice(0, 4);
  const records = [...d.records].filter((r) => !P.recordType || r.type === P.recordType).reverse();
  const types = [...new Set(d.records.map((r) => r.type))];
  const chartHost = h('div', {});
  const docsOf = (r) => (r.attachments || []).map((id) => d.documents.find((x) => x.id === id)).filter(Boolean);
  fill(root, 
    pageHead('History', 'Services, repairs, inspections and everything else that was done.',
      types.length > 1 ? h('select', { class: 'ghost-select', 'aria-label': 'Filter by type', onchange: (e) => { P.recordType = e.target.value; historyPage(root); } },
        h('option', { value: '' }, 'All types'), types.map((t) => h('option', { value: t, selected: P.recordType === t }, LABELS.type[t]))) : null,
      h('button', { class: 'btn primary', type: 'button', onclick: () => recordForm() }, icon('plus'), 'New record')),
    h('div', { class: 'tiles' },
      tile(fmt.money(d.spend.mine.total), 'Your spend', d.spend.since ? `since ${fmt.date(d.spend.since)}, incl. fuel` : 'incl. fuel'),
      d.spend.before.count ? tile(fmt.money(d.spend.before.total), 'Previous owner', `${d.spend.before.count} invoices on record (partial)`) : null,
      tile(fmt.money(d.spend.mine.by_year[year] || 0), `You spent in ${year}`),
      tile(d.records.length, 'Records'),
      tile(fmt.use(d.meter.value), U.meterName)),
    Object.keys(d.spend.by_month).length ? h('section', { class: 'card' }, h('h3', {}, 'Spend by month'), chartHost) : null,
    records.length ? h('ol', { class: 'timeline' }, records.map((r) => h('li', { id: `rec-${r.id}`, class: r.id === focusId ? 'flash' : '' },
      h('div', { class: 'tl-date' }, h('strong', {}, fmt.date(r.date)), r.reading != null ? h('span', {}, fmt.use(r.reading)) : null),
      h('article', { class: 'card' },
        h('header', {},
          h('div', {}, h('span', { class: `type type-${r.type}` }, LABELS.type[r.type]), h('h3', {}, r.title),
            r.vendor ? h('span', { class: 'muted' }, r.vendor) : null),
          h('div', { class: 'card-side' }, r.cost ? h('strong', { class: 'cost' }, fmt.money(r.cost, true)) : null,
            h('div', { class: 'row-actions' },
              h('button', { class: 'icon-btn', type: 'button', title: 'Edit', 'aria-label': `Edit ${r.title}`, onclick: () => recordForm(r) }, icon('edit')),
              h('button', { class: 'icon-btn', type: 'button', title: 'Delete', 'aria-label': `Delete ${r.title}`, onclick: async () => {
                if (await confirmModal(`Delete ${r.id}?`, `"${r.title}" will be removed. Attached files stay in Documents.`)) {
                  try { await api('DELETE', `/api/records/${r.id}`); await reload(); toast('Record deleted'); } catch (err) { toast(err.message, 'error'); }
                } } }, icon('trash'))))),
        r.description ? h('p', { class: 'prose' }, r.description) : null,
        r.items.length ? h('div', { class: 'tags' }, r.items.map((id) => h('span', { class: 'tag' }, (S.schedule.find((s) => s.id === id) || {}).name || id))) : null,
        r.parts.length ? h('div', { class: 'tags' }, r.parts.map((id) => h('button', { class: 'tag link', type: 'button', onclick: () => go('garage', id) }, icon('target'), partName(id)))) : null,
        (r.resolves || []).length ? h('p', { class: 'muted' }, 'Resolved ', r.resolves.map((id, n) => [n ? ', ' : '', h('button', { class: 'link', type: 'button', onclick: () => issueDetail(id) }, id)])) : null,
        docsOf(r).length ? h('div', { class: 'attachments' }, docsOf(r).map((doc) => h('button', { class: 'link', type: 'button', onclick: () => docPreview(doc) }, icon('file'), doc.name))) : null))))
      : emptyState(d.records.length ? 'Nothing of that type' : 'No history yet',
        'Log services, repairs and inspections here. Past work counts too: it sets the service due dates.',
        h('button', { class: 'btn primary', type: 'button', onclick: () => recordForm() }, 'Add the first record')));
  if (chartHost.isConnected) spendChart(chartHost, d.spend.by_month);
  if (focusId) $(`#rec-${focusId}`)?.scrollIntoView({ block: 'center' });
}

// ---------------------------------------------------------------- fuel

export function fuelPage(root) {
  const fs = S.data.fuel_stats;
  const e = U.electric;
  const fills = [...S.data.fuel].reverse();
  const byId = Object.fromEntries(fs.points.map((p) => [p.id, p]));
  const last = fs.points[fs.points.length - 1];
  const chartHost = h('div', {});
  const unit = U.economy(1)[1];
  const econ = (v) => (v == null ? '—' : fmt.num(U.economy(v)[0]));
  fill(root, 
    pageHead(e ? 'Charging' : 'Fuel', `Consumption is measured between full ${e ? 'charges' : 'fills'}.`,
      h('button', { class: 'btn primary', type: 'button', onclick: fuelForm }, icon('plus'), e ? 'Add charge' : 'Add fill')),
    h('div', { class: 'tiles' },
      tile(econ(fs.avg_per_100), `Average ${unit}`, fs.measured_use ? `over ${fmt.use(fs.measured_use)}` : null),
      tile(last ? econ(last.per_100) : '—', `Last ${e ? 'charge' : 'tank'}, ${unit}`),
      tile(fs.avg_price != null ? fmt.currency + fmt.num(U.price(fs.avg_price), 2) : '—', `Average price per ${U.volumeLabel}`),
      tile(fmt.money(fs.cost), e ? 'Spent on charging' : 'Spent on fuel', fmt.vol(fs.litres, 0))),
    fs.points.length >= 2 ? h('section', { class: 'card' }, h('h3', {}, `Consumption (${unit})`), chartHost)
      : fills.length ? h('p', { class: 'muted note' }, `The consumption chart appears after three full ${e ? 'charges' : 'fills'} in a row.`) : null,
    fills.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, ['Date', U.meterName, U.volumeWord, 'Cost', `Per ${U.volumeLabel}`, unit, 'Full?', 'Station', ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, fills.map((f) => h('tr', {},
        h('td', { class: 'nowrap' }, fmt.date(f.date)), h('td', { class: 'num' }, fmt.use(f.reading)), h('td', { class: 'num' }, fmt.num(U.fromVol(f.litres), 2)),
        h('td', { class: 'num' }, f.cost ? fmt.money(f.cost, true) : '—'),
        h('td', { class: 'num' }, f.cost ? fmt.num(U.price(f.cost / f.litres), 3) : '—'),
        h('td', { class: 'num' }, byId[f.id] ? econ(byId[f.id].per_100) : '—'),
        h('td', {}, f.full ? 'Full' : 'Partial'), h('td', {}, [f.station, f.ron ? `${f.ron} RON` : ''].filter(Boolean).join(' · ') || '—'),
        h('td', { class: 'row-actions' }, h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Delete this entry', onclick: async () => {
          if (await confirmModal('Delete this entry?', `${fmt.vol(f.litres)} on ${fmt.date(f.date)}.`)) {
            try { await api('DELETE', `/api/fuel/${f.id}`); await reload(); } catch (err) { toast(err.message, 'error'); }
          } } }, icon('trash'))))))))
      : emptyState('Nothing logged yet', `Add each ${e ? 'charge' : 'fill'} with the ${U.meterName.toLowerCase()} reading to track real consumption.`,
        h('button', { class: 'btn primary', type: 'button', onclick: fuelForm }, e ? 'Add a charge' : 'Add a fill')));
  if (chartHost.isConnected) fuelChart(chartHost, fs.points, fs.avg_per_100);
}

// ---------------------------------------------------------------- schedule

const DUE_CHIP = { overdue: 'critical', soon: 'advisory', ok: 'ok', unknown: 'neutral', condition: 'neutral', done: 'neutral' };

function renewalForm(x) {
  const r = x.reminder;
  formModal({
    title: r ? `Renewed ${x.label.toLowerCase()}?` : `${x.label} expiry`,
    submitLabel: 'Save',
    intro: r ? `Enter the new expiry date from the renewed ${x.label.toLowerCase()} (or correct the current one).` : x.tip,
    values: { expires: r?.due_date || '', provider: r?.provider || '', ref: r?.ref || '' },
    fields: [
      { name: 'expires', label: 'Expires on', type: 'date', required: true },
      { name: 'provider', label: x.provider_label },
      { name: 'ref', label: x.ref_label, span: true },
    ],
    async onSubmit(v) {
      await api('POST', `/api/renewals/${x.kind}`, v);
      await reload();
      toast(`${x.label} expiry saved`);
    },
  });
}

function renewalsSection(d) {
  const rows = d.renewals || [];
  if (!rows.length) return null;
  return h('section', {}, h('h2', {}, 'Renewals'),
    h('div', { class: 'renewals' }, rows.map((x) => {
      const r = x.reminder;
      return h('div', { class: `card renewal state-${x.state}` },
        h('div', { class: 'renewal-top' },
          h('h3', {}, x.label),
          r ? chip(DUE_CHIP[r.state], r.state === 'ok' ? 'Valid' : LABELS.due[r.state]) : chip('attention', 'Date not set')),
        r ? h('p', { class: 'renewal-date' }, h('strong', {}, fmt.date(r.due_date)), h('span', { class: 'muted' }, r.days_left < 0 ? ` · expired ${-r.days_left} days ago` : r.days_left === 0 ? ' · expires today' : ` · ${r.days_left} days left`))
          : h('p', { class: 'muted small' }, 'Add the expiry date from the certificate to get reminders 45, 30, 14, 7, 3 and 1 days before.'),
        r && (r.provider || r.ref) ? h('p', { class: 'muted small' }, [r.provider, r.ref].filter(Boolean).join(' · ')) : null,
        h('p', { class: 'muted small renewal-tip' }, x.tip),
        h('div', { class: 'row-actions' },
          h('button', { class: `btn small${r ? '' : ' primary'}`, type: 'button', onclick: () => renewalForm(x) }, r ? 'Renewed / edit' : 'Set expiry date')));
    })));
}

export function schedulePage(root) {
  const d = S.data;
  const reminders = d.reminders.filter((r) => !r.done && !r.renewal);
  const interval = (r) => [r.interval_use ? fmt.use(r.interval_use) : null, r.interval_months ? `${r.interval_months} months` : null].filter(Boolean).join(' or ') || 'On condition';
  const editInterval = (r) => {
    const shown = r.interval_use ? Math.round(U.fromUse(r.interval_use)) : '';
    const close = formModal({
      title: r.name, submitLabel: 'Save',
      intro: [r.note, 'Your changes are kept in your garage, so a pack update never overwrites them.'].filter(Boolean).join(' '),
      values: { use: shown, months: r.interval_months ?? '' },
      fields: [{ name: 'use', label: `Every (${U.distance})`, type: 'number' }, { name: 'months', label: 'Every (months)', type: 'number' }],
      async onSubmit(v) {
        await api('PUT', `/api/schedule/${r.id}`, { interval_use: String(v.use) === String(shown) ? r.interval_use || 0 : U.toUse(v.use) || 0, interval_months: v.months || 0 });
        await reload();
      },
    });
    if (r.edited && !r.custom) {
      document.querySelector('.modal-foot')?.prepend(h('button', { class: 'btn ghost', type: 'button', onclick: async () => {
        try { await api('DELETE', `/api/schedule/${r.id}`); close(); await reload(); toast('Back to the pack\'s interval'); } catch (err) { toast(err.message, 'error'); }
      } }, 'Use the pack\'s'));
    }
  };
  const addItem = () => formModal({
    title: 'Add a service item', submitLabel: 'Add',
    fields: [{ name: 'name', label: 'What needs doing', required: true, span: true, placeholder: 'e.g. Timing belt' },
      { name: 'use', label: `Every (${U.distance})`, type: 'number' }, { name: 'months', label: 'Every (months)', type: 'number' },
      { name: 'note', label: 'Note', type: 'textarea', span: true }],
    async onSubmit(v) {
      const id = v.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^[^a-z]+|_+$/g, '').slice(0, 40);
      if (id.length < 2) throw new Error('Give it a name with letters.');
      if (S.schedule.some((x) => x.id === id)) throw new Error('There is already an item with that name.');
      await api('PUT', `/api/schedule/${id}`, { name: v.name, note: v.note, interval_use: U.toUse(v.use) || 0, interval_months: v.months || 0 });
      await loadCatalog(); await reload();
    },
  });
  fill(root, 
    pageHead('Schedule', 'Service items and your own reminders. The owner\'s handbook, and any service display on the vehicle, come first.',
      h('button', { class: 'btn', type: 'button', onclick: () => calendarDialog() }, icon('calendar'), 'Add to calendar'),
      h('button', { class: 'btn', type: 'button', onclick: meterForm }, `Update ${U.meterName.toLowerCase()}`),
      h('button', { class: 'btn primary', type: 'button', onclick: () => reminderForm() }, icon('plus'), 'New reminder')),
    renewalsSection(d),
    h('section', {}, h('h2', {}, 'Reminders'),
      reminders.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
        h('thead', {}, h('tr', {}, ['Status', 'Reminder', 'Due', 'Repeats', ''].map((t) => h('th', {}, t)))),
        h('tbody', {}, reminders.map((r) => h('tr', {},
          h('td', {}, chip(DUE_CHIP[r.state], LABELS.due[r.state])),
          h('td', {}, h('strong', {}, r.title), r.notes ? h('span', { class: 'sub' }, r.notes) : null),
          h('td', {}, [r.due_date ? fmt.date(r.due_date) : null, r.due_reading != null ? fmt.use(r.due_reading) : null].filter(Boolean).join(' or '),
            h('span', { class: 'sub' }, fmt.due(r))),
          h('td', {}, [r.repeat_months ? `${r.repeat_months} months` : null, r.repeat_use ? fmt.use(r.repeat_use) : null].filter(Boolean).join(' / ') || '—'),
          h('td', { class: 'row-actions' },
            h('button', { class: 'btn small', type: 'button', onclick: async () => { try { await api('POST', `/api/reminders/${r.id}/done`, {}); await reload(); toast('Marked done'); } catch (err) { toast(err.message, 'error'); } } }, 'Done'),
            h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Edit reminder', onclick: () => reminderForm(r) }, icon('edit')),
            h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Delete reminder', onclick: async () => {
              if (await confirmModal('Delete this reminder?', r.title)) { await api('DELETE', `/api/reminders/${r.id}`); await reload(); } } }, icon('trash'))))))))
        : h('p', { class: 'muted note' }, 'No other reminders. Add anything else with a date or a reading.')),
    h('section', {}, h('h2', {}, 'Service schedule', h('button', { class: 'link small', type: 'button', onclick: addItem }, 'Add your own item')),
      S.scheduleNote ? h('p', { class: 'muted note' }, S.scheduleNote) : null,
      h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
        h('thead', {}, h('tr', {}, ['Status', 'Item', 'Interval', 'Last done', 'Next due', ''].map((t) => h('th', {}, t)))),
        h('tbody', {}, d.schedule.map((r) => h('tr', {},
          h('td', {}, chip(DUE_CHIP[r.state], LABELS.due[r.state])),
          h('td', {}, h('strong', {}, r.name), h('span', { class: 'sub' }, r.note, r.edited ? ' · your setting' : '')),
          h('td', {}, h('button', { class: 'link', type: 'button', title: 'Change interval', onclick: () => editInterval(r) }, interval(r))),
          h('td', {}, r.last_date ? [fmt.date(r.last_date), r.last_reading != null ? h('span', { class: 'sub' }, fmt.use(r.last_reading)) : null] : h('span', { class: 'muted' }, 'Not logged')),
          h('td', {}, r.last_date && (r.due_date || r.due_reading) ? [[r.due_reading != null ? fmt.use(r.due_reading) : null, r.due_date ? fmt.date(r.due_date) : null].filter(Boolean).join(' or '), h('span', { class: 'sub' }, fmt.due(r))] : h('span', { class: 'muted' }, '—')),
          h('td', { class: 'row-actions' }, h('button', { class: 'btn small', type: 'button', onclick: () => recordForm(null, { title: r.name, items: [r.id], parts: r.part ? [r.part] : [] }) }, 'Log done')))))))));
}

// ---------------------------------------------------------------- documents

export function documentsPage(root) {
  const docs = [...S.data.documents].filter((x) => !P.docCategory || x.category === P.docCategory)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  const cats = [...new Set(S.data.documents.map((x) => x.category))];
  const input = h('input', { type: 'file', multiple: true, hidden: true, onchange: (e) => take([...e.target.files]) });
  const drop = h('button', { class: 'drop', type: 'button', onclick: () => input.click() },
    icon('upload'), h('strong', {}, 'Drop files here or click to choose'),
    h('span', { class: 'muted' }, 'Inspection reports, invoices, registration papers, photos. They stay in your own garage and are never part of a vehicle pack.'));
  async function take(files) {
    if (!files.length) return;
    drop.classList.add('busy');
    try {
      for (const f of files) await uploadFiles([f], { category: guessCategory(f.name) });
      await reload();
      toast(`${files.length} file${files.length > 1 ? 's' : ''} uploaded`);
    } catch (err) { toast(err.message, 'error'); drop.classList.remove('busy'); }
  }
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); take([...e.dataTransfer.files]); });
  fill(root, 
    pageHead('Documents', 'Upload a report, then log what it found, or ask a connected AI assistant to do it.',
      cats.length > 1 ? h('select', { class: 'ghost-select', 'aria-label': 'Filter by category', onchange: (e) => { P.docCategory = e.target.value; documentsPage(root); } },
        h('option', { value: '' }, 'All categories'), cats.map((c) => h('option', { value: c, selected: P.docCategory === c }, LABELS.category[c]))) : null),
    drop, input,
    docs.length ? h('div', { class: 'docs' }, docs.map((x) => h('button', { class: 'doc', type: 'button', onclick: () => docPreview(x) },
      x.mime.startsWith('image/') && x.mime !== 'image/svg+xml'
        ? h('span', { class: 'thumb', style: { backgroundImage: `url("${at(`/files/${encodeURIComponent(x.stored)}`)}")` } })
        : h('span', { class: 'thumb ext' }, (x.name.split('.').pop() || 'file').slice(0, 4).toUpperCase()),
      h('span', { class: 'doc-main' }, h('strong', {}, x.name),
        h('span', { class: 'muted' }, `${LABELS.category[x.category]} · ${fmt.date(x.date)} · ${fmt.size(x.size)}`),
        x.link ? h('span', { class: 'muted' }, `Linked to ${x.link}`) : null))))
      : S.data.documents.length ? h('p', { class: 'muted note' }, 'Nothing in that category.') : null);
}

// ---------------------------------------------------------------- knowledge

const CATEGORY = { specs: 'Specifications', maintenance: 'Maintenance', systems: 'How it works', troubleshooting: 'Troubleshooting',
                   ownership: 'Ownership', diy: 'Do it yourself', general: 'General' };
const CATEGORY_ORDER = ['ownership', 'specs', 'systems', 'maintenance', 'diy', 'troubleshooting', 'general'];

function linkifySlugs(root, slugs) {
  if (!slugs.length) return;
  const re = new RegExp(`\\b(${slugs.map((s) => s.replace(/[-]/g, '\\-')).join('|')})\\.md\\b`, 'g');
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) if (!walker.currentNode.parentElement.closest('a, code, pre')) nodes.push(walker.currentNode);
  for (const node of nodes) {
    if (!re.test(node.nodeValue)) continue;
    re.lastIndex = 0;
    const frag = document.createDocumentFragment();
    let last = 0, m;
    while ((m = re.exec(node.nodeValue))) {
      frag.append(node.nodeValue.slice(last, m.index), h('a', { href: link('knowledge', m[1]) }, m[1].replace(/-/g, ' ')));
      last = m.index + m[0].length;
    }
    frag.append(node.nodeValue.slice(last));
    node.replaceWith(frag);
  }
}

export async function knowledgePage(root, slug) {
  if (!P.kb || !root.querySelector('.kb')) {
    const vid = S.vid;
    try {
      const kb = await api('GET', '/api/kb');
      if (vid !== S.vid) return;                       // another vehicle was opened meanwhile
      P.kb = kb;
    } catch (err) { fill(root, emptyState('Knowledge base unavailable', err.message)); return; }
    const search = h('input', { type: 'search', placeholder: 'Search the knowledge base…', value: P.kbQuery, 'aria-label': 'Search the knowledge base' });
    let timer;
    search.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        if (!search.isConnected) return;
        P.kbQuery = search.value.trim();
        const vid = S.vid, found = P.kbQuery.length > 1 ? (await api('GET', '/api/kb/search?n=14&q=' + encodeURIComponent(P.kbQuery))).results : null;
        if (vid !== S.vid) return;
        P.kbResults = found;
        drawList();
      }, 180);
    });
    fill(root, h('div', { class: 'kb' },
      h('aside', { class: 'kb-side panel' }, h('div', { class: 'panel-head' }, h('h2', {}, 'Knowledge'), h('label', { class: 'search' }, icon('search'), search)),
        h('div', { class: 'kb-list', id: 'kb-list' })),
      h('article', { class: 'kb-article', id: 'kb-article' })));
  }
  drawList();
  const first = CATEGORY_ORDER.map((c) => P.kb.articles.find((a) => a.category === c)).find(Boolean) || P.kb.articles[0];
  if (P.kbArticle && !P.kb.articles.some((a) => a.slug === P.kbArticle)) P.kbArticle = null;       // the vehicle was changed
  const want = slug || P.kbArticle || (first && first.slug);
  if (want) await openArticle(want);
  else fill($('#kb-article'), emptyState('The knowledge base is empty', 'This vehicle\'s pack has no articles yet.'));

  function drawList() {
    const list = $('#kb-list');
    if (!list) return;
    if (P.kbResults) {
      fill(list, P.kbResults.length ? h('ul', { class: 'kb-results' }, P.kbResults.map((r) => h('li', {},
        h('button', { type: 'button', onclick: () => (r.kind === 'part' ? go('garage', r.slug) : r.kind === 'manual' ? window.open(at(`/manuals/${encodeURIComponent(r.slug)}.pdf`), '_blank', 'noopener') : openArticle(r.slug, r.heading)) },
          h('strong', {}, r.title), h('span', { class: 'eyebrow' }, r.kind === 'part' ? 'Part' : r.heading || 'Introduction'),
          h('span', { class: 'muted' }, r.snippet.replace(/[#*|`>_-]{2,}|\s+/g, ' ').slice(0, 150))))))
        : h('p', { class: 'muted pad' }, 'No matches.'));
      return;
    }
    const groups = CATEGORY_ORDER.filter((c) => P.kb.articles.some((a) => a.category === c));
    for (const a of P.kb.articles) if (!CATEGORY_ORDER.includes(a.category) && !groups.includes(a.category)) groups.push(a.category);
    fill(list, 
      ...groups.map((c) => h('section', {}, h('h3', {}, CATEGORY[c] || c),
        h('ul', {}, P.kb.articles.filter((a) => a.category === c).map((a) => h('li', {},
          h('button', { type: 'button', class: P.kbArticle === a.slug ? 'on' : '', onclick: () => go('knowledge', a.slug) }, a.title)))))),
      h('section', {}, h('h3', {}, 'Your manuals'),
        P.kb.manuals.length ? h('ul', {}, P.kb.manuals.map((m) => h('li', {}, h('a', { href: at(`/manuals/${encodeURIComponent(m.name)}`), target: '_blank', rel: 'noopener' }, m.name))))
          : h('p', { class: 'muted pad' }, `Run ${S.data.app.cli} doc add file.pdf --manual to keep the owner's manual here and make it searchable.`)));
  }

  async function openArticle(s, heading) {
    const host = $('#kb-article');
    if (!host) return;
    const vid = S.vid;
    let art;
    try { art = await api('GET', `/api/kb/doc/${encodeURIComponent(s)}`); } catch (err) { fill(host, emptyState('Article not found', err.message)); return; }
    if (vid !== S.vid || !host.isConnected) return;
    P.kbArticle = s;
    showAt('knowledge', s);
    const body = h('div', { class: 'md' });
    renderMarkdown(body, art.body, { articles: true });
    linkifySlugs(body, P.kb.articles.map((a) => a.slug));
    for (const table of body.querySelectorAll('table')) { const wrap = h('div', { class: 'table-wrap' }); table.replaceWith(wrap); wrap.append(table); }
    const parts = (art.parts || []).filter((id) => S.partsById[id]);
    fill(host, 
      h('div', { class: 'kb-meta' }, h('span', { class: 'eyebrow' }, CATEGORY[art.category] || art.category),
        art.verified ? h('span', { class: 'muted' }, `Checked ${fmt.date(art.verified)}`) : null),
      body,
      parts.length ? h('div', { class: 'kb-parts' }, h('h3', {}, 'Related parts'),
        h('div', { class: 'tags' }, parts.map((id) => h('button', { class: 'tag link', type: 'button', onclick: () => go('garage', id) }, icon('target'), partName(id))))) : null);
    host.scrollTop = 0;
    if (heading) {
      const target = [...body.querySelectorAll('h2, h3')].find((el) => el.textContent.trim() === heading);
      if (target) target.scrollIntoView({ block: 'start' });
    }
    if (!P.kbResults) drawList();
  }
}
