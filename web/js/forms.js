// Every add/edit dialog. Each one writes through the API, then reloads the snapshot.
import { h, fmt, api, at, working, toast, openModal, confirmModal, formModal, chip, icon, LABELS, SEVERITY_STATUS, fill } from './ui.js';
import { S, reload, loadCatalog, partName, partOptions, itemOptions, go } from './state.js';
import { U } from './units.js';
import { renderMarkdown } from './markdown.js';

const today = () => S.data.today;
const meterLabel = () => `${U.meterName} (${U.distance})`;
const cur = () => U.currency.trim() || 'your currency';
/** The last reading in the owner's unit, to start a form from. */
const reading = (v = S.data.meter.value) => (v == null ? '' : Math.round(U.fromUse(v)));
// Forms show the owner's unit; an untouched reading goes back exactly as it was stored.
const readingBack = (typed, before) => (String(typed) === String(reading(before)) && before != null ? before : U.toUse(typed));
const opts = (map) => Object.entries(map).map(([value, label]) => ({ value, label }));

// Small files go through the app; big ones (over 4 MB) go straight to the blob store with a signed link
// when the garage is hosted on Vercel, whose functions only take 4.5 MB per request.
const INLINE_MAX = 4 * 1024 * 1024;

export const uploadFiles = (files, about) => working(sendFiles(files, about));

async function sendFiles(files, { category = 'other', link = '', date = '' } = {}) {
  const done = [], vid = S.vid;              // all of them go to the vehicle that was on screen at the start
  for (const file of files) {
    if (file.size > INLINE_MAX) {
      const slot = await api('POST', '/api/upload-url', { name: file.name, size: file.size }, vid);
      if (slot.upload) {
        const res = await fetch(slot.upload.url, { method: 'PUT', headers: slot.upload.headers, body: file });
        if (!res.ok) throw new Error(`Upload of ${file.name} failed (${res.status}).`);
        done.push(await api('POST', '/api/upload-complete', { stored: slot.stored, name: file.name, size: file.size, category, link, date }, vid));
        continue;
      }
    }
    const q = new URLSearchParams({ name: file.name, category, link, date });
    done.push(await api('POST', '/api/upload?' + q, file, vid));
  }
  return done;
}

export function guessCategory(name) {
  const n = name.toLowerCase();
  if (/inspect|ppi|roadworthy|rwc|report|condition/.test(n)) return 'inspection';
  if (/invoice|receipt|tax/.test(n)) return 'invoice';
  if (/rego|registration|licen[cs]e|v5c/.test(n)) return 'registration';
  if (/insur|policy/.test(n)) return 'insurance';
  if (/manual|guide|handbook/.test(n)) return 'manual';
  if (/\.(jpe?g|png|heic|webp|gif)$/.test(n)) return 'photo';
  return 'other';
}

// ---------------------------------------------------------------- issues

export function issueForm(issue, defaults = {}) {
  const editing = !!issue;
  formModal({
    title: editing ? `Edit ${issue.id}` : 'New issue',
    submitLabel: editing ? 'Save' : 'Add issue',
    wide: true,
    values: editing ? { ...issue, found_reading: reading(issue.found_reading) } : { severity: 'medium', found_date: today(), found_reading: reading(), ...defaults },
    fields: [
      { name: 'title', label: 'What is wrong', required: true, span: true, placeholder: 'e.g. Front pads at 3 mm' },
      { name: 'part', label: 'Part', type: 'select', options: partOptions(), placeholder: 'Not linked to a part' },
      { name: 'severity', label: 'How serious', type: 'select', required: true, options: opts(LABELS.severity) },
      { name: 'found_date', label: 'Found on', type: 'date' },
      { name: 'found_reading', label: meterLabel(), type: 'number' },
      { name: 'estimate', label: `Estimated cost (${cur()})`, type: 'number' },
      editing ? { name: 'status', label: 'Status', type: 'select', required: true, options: opts(LABELS.issue) }
              : { name: 'monitoring', label: 'Just monitoring for now', type: 'checkbox' },
      { name: 'description', label: 'Details', type: 'textarea', span: true, rows: 4,
        placeholder: 'What the inspector or mechanic said, measurements, symptoms…' },
    ],
    async onSubmit(v) {
      v.found_reading = readingBack(v.found_reading, editing ? issue.found_reading : S.data.meter.value);
      if (editing) {
        await api('PATCH', `/api/issues/${issue.id}`, { ...v, part: v.part || 'none' });
      } else {
        await api('POST', '/api/issues', { ...v, status: v.monitoring ? 'monitoring' : 'open' });
      }
      await reload();
      toast(editing ? 'Issue saved' : 'Issue added');
    },
  });
}

export function resolveForm(issue) {
  const records = [...S.data.records].reverse().map((r) => ({ value: r.id, label: `${fmt.date(r.date)} · ${r.title}` }));
  formModal({
    title: `Resolve ${issue.id}`,
    intro: issue.title,
    submitLabel: 'Mark resolved',
    values: { date: today(), status: 'fixed' },
    fields: [
      { name: 'status', label: 'Outcome', type: 'select', required: true, options: [{ value: 'fixed', label: 'Fixed' }, { value: 'wontfix', label: "Won't fix" }] },
      { name: 'date', label: 'Date', type: 'date' },
      { name: 'record', label: 'Fixed by record', type: 'select', options: records, placeholder: 'No linked record', span: true,
        hint: 'Link the repair or service that fixed it, if you have logged one.' },
      { name: 'note', label: 'Note', type: 'textarea', span: true },
    ],
    async onSubmit(v) {
      await api('POST', `/api/issues/${issue.id}/resolve`, v);
      await reload();
      toast(`${issue.id} resolved`);
    },
  });
}

export function issueDetail(issueId) {
  const issue = S.data.issues.find((i) => i.id === issueId);
  if (!issue) return;
  const docs = (issue.attachments || []).map((id) => S.data.documents.find((d) => d.id === id)).filter(Boolean);
  const active = issue.status === 'open' || issue.status === 'monitoring';
  const noteInput = h('input', { type: 'text', placeholder: 'Add a note (what changed, what the mechanic said)…', 'aria-label': 'New note' });
  let close;
  const addNote = async () => {
    if (!noteInput.value.trim()) return;
    try {
      await api('POST', `/api/issues/${issue.id}/note`, { text: noteInput.value });
      await reload(); close(); issueDetail(issueId);
    } catch (err) { toast(err.message, 'error'); }
  };
  const body = h('div', { class: 'detail' },
    h('div', { class: 'detail-meta' },
      chip(SEVERITY_STATUS[issue.severity], LABELS.severity[issue.severity]),
      chip(active ? 'neutral' : 'ok', LABELS.issue[issue.status]),
      issue.part ? h('button', { class: 'link', type: 'button', onclick: () => { close(); go('garage', issue.part); } }, icon('target'), partName(issue.part)) : null),
    h('dl', { class: 'facts' },
      h('dt', {}, 'Found'), h('dd', {}, fmt.date(issue.found_date) + (issue.found_reading != null ? ` · ${fmt.use(issue.found_reading)}` : '')),
      issue.estimate ? [h('dt', {}, 'Estimate'), h('dd', {}, fmt.money(issue.estimate))] : null,
      issue.source ? [h('dt', {}, 'Source'), h('dd', {}, issue.source)] : null,
      issue.resolved_date ? [h('dt', {}, 'Resolved'), h('dd', {}, fmt.date(issue.resolved_date) + (issue.resolved_by ? ` · ${issue.resolved_by}` : ''))] : null),
    issue.description ? h('p', { class: 'prose' }, issue.description) : null,
    docs.length ? h('div', { class: 'attachments' }, docs.map((d) => h('a', { href: at(`/files/${d.stored}`), target: '_blank', rel: 'noopener' }, icon('file'), d.name))) : null,
    h('h3', {}, 'Notes'),
    issue.log.length ? h('ul', { class: 'log' }, issue.log.map((e) => h('li', {}, h('time', {}, fmt.date(e.date)), e.text))) : h('p', { class: 'muted' }, 'No notes yet.'),
    h('form', { class: 'inline-form', onsubmit: (e) => { e.preventDefault(); addNote(); } }, noteInput, h('button', { class: 'btn', type: 'submit' }, 'Add note')));
  close = openModal({
    title: `${issue.id} · ${issue.title}`, body, wide: true,
    actions: [
      { label: 'Delete', kind: 'danger ghost', onClick: async (c) => {
        if (await confirmModal(`Delete ${issue.id}?`, 'This removes the issue and its notes. Attached files stay in Documents.')) {
          await api('DELETE', `/api/issues/${issue.id}`); await reload(); c(); toast('Issue deleted');
        } } },
      { label: 'Edit', onClick: (c) => { c(); issueForm(issue); } },
      active ? { label: 'Resolve…', kind: 'primary', onClick: (c) => { c(); resolveForm(issue); } }
             : { label: 'Reopen', onClick: async (c) => { await api('PATCH', `/api/issues/${issue.id}`, { status: 'open' }); await reload(); c(); } },
    ],
  });
}

// ---------------------------------------------------------------- records

export function recordForm(record, defaults = {}) {
  const editing = !!record;
  const open = S.data.issues.filter((i) => i.status === 'open' || i.status === 'monitoring')
    .map((i) => ({ value: i.id, label: `${i.id} · ${i.title}` }));
  formModal({
    title: editing ? `Edit ${record.id}` : 'New record',
    submitLabel: editing ? 'Save' : 'Add record',
    wide: true,
    values: editing ? { ...record, reading: reading(record.reading) } : { type: 'service', date: today(), reading: reading(), ...defaults },
    fields: [
      { name: 'title', label: 'Title', required: true, span: true, placeholder: 'e.g. Annual service, Front pads and discs' },
      { name: 'type', label: 'Type', type: 'select', required: true, options: opts(LABELS.type) },
      { name: 'date', label: 'Date', type: 'date' },
      { name: 'reading', label: meterLabel(), type: 'number' },
      { name: 'cost', label: `Cost (${cur()})`, type: 'number' },
      { name: 'vendor', label: 'Workshop / vendor', span: true },
      { name: 'items', label: 'Service items done', type: 'multi', options: itemOptions(), placeholder: 'Add a service item…', span: true,
        hint: 'These reset the due dates in the service schedule.' },
      { name: 'parts', label: 'Parts involved', type: 'multi', options: partOptions(), placeholder: 'Add a part…', span: true },
      open.length ? { name: 'resolves', label: 'Issues this fixed', type: 'multi', options: open, placeholder: 'Add an issue…', span: true } : null,
      { name: 'description', label: 'Notes', type: 'textarea', span: true, rows: 3 },
      { name: 'files', label: 'Attach invoice or report', type: 'files', span: true },
    ].filter(Boolean),
    async onSubmit(v) {
      const { files, ...body } = v;
      body.reading = readingBack(body.reading, editing ? record.reading : S.data.meter.value);
      const rec = editing ? await api('PATCH', `/api/records/${record.id}`, body) : await api('POST', '/api/records', body);
      if (files && files.length) {
        await uploadFiles(files, { link: rec.id, date: rec.date, category: rec.type === 'inspection' ? 'inspection' : 'invoice' });
      }
      await reload();
      toast(editing ? 'Record saved' : 'Record added');
    },
  });
}

// ---------------------------------------------------------------- fuel, readings, reminders

export function fuelForm() {
  const e = U.electric;
  formModal({
    title: e ? 'Add a charge' : 'Add a fill',
    submitLabel: 'Add',
    values: { date: today(), full: true, ron: '' },
    fields: [
      { name: 'date', label: 'Date', type: 'date' },
      { name: 'reading', label: meterLabel(), type: 'number', required: true },
      { name: 'litres', label: U.volumeWord, type: 'number', required: true },
      { name: 'cost', label: `Total cost (${cur()})`, type: 'number' },
      e || S.info?.fuel === 'diesel' ? null : { name: 'ron', label: 'Octane on the pump', placeholder: 'e.g. 95' },
      { name: 'station', label: e ? 'Where' : 'Station' },
      { name: 'full', label: e ? 'Charged to your usual full level' : 'Filled to the top', type: 'checkbox', span: true,
        hint: e ? 'Consumption is worked out between full charges, so untick this for a part charge.'
          : 'Consumption is worked out between full fills, so untick this for a part fill.' },
    ].filter(Boolean),
    async onSubmit(v) {
      await api('POST', '/api/fuel', { ...v, reading: U.toUse(v.reading), litres: U.toVol(v.litres) });
      await reload();
      toast('Added');
    },
  });
}

export function meterForm() {
  const m = S.data.meter;
  formModal({
    title: `Update ${U.meterName.toLowerCase()}`,
    submitLabel: 'Save',
    values: { date: today(), value: '' },
    intro: m.value != null ? `Last reading: ${fmt.use(m.value)} on ${fmt.date(m.date)}.` : 'No reading yet.',
    fields: [
      { name: 'value', label: meterLabel(), type: 'number', required: true },
      { name: 'date', label: 'Date', type: 'date' },
    ],
    async onSubmit(v) {
      await api('POST', '/api/reading', { value: U.toUse(v.value), date: v.date });
      await reload();
      toast('Reading saved');
    },
  });
}

export function reminderForm(reminder) {
  const editing = !!reminder;
  formModal({
    title: editing ? `Edit ${reminder.id}` : 'New reminder',
    submitLabel: editing ? 'Save' : 'Add reminder',
    values: editing ? { ...reminder, due_reading: reading(reminder.due_reading ?? null), repeat_use: reading(reminder.repeat_use ?? null) } : {},
    fields: [
      { name: 'title', label: 'Reminder', required: true, span: true, placeholder: 'e.g. Registration renewal' },
      { name: 'due_date', label: 'Due date', type: 'date' },
      { name: 'due_reading', label: `Or due at (${U.distance})`, type: 'number' },
      { name: 'repeat_months', label: 'Repeat every (months)', type: 'number' },
      { name: 'repeat_use', label: `Repeat every (${U.distance})`, type: 'number' },
      { name: 'part', label: 'Part', type: 'select', options: partOptions(), placeholder: 'None', span: true },
      { name: 'notes', label: 'Notes', type: 'textarea', span: true },
    ],
    async onSubmit(v) {
      v.due_reading = readingBack(v.due_reading, reminder?.due_reading);
      v.repeat_use = readingBack(v.repeat_use, reminder?.repeat_use);
      if (editing) await api('PATCH', `/api/reminders/${reminder.id}`, v);
      else await api('POST', '/api/reminders', v);
      await reload();
      toast(editing ? 'Reminder saved' : 'Reminder added');
    },
  });
}

/** The owner's own wording for a part, kept apart from the pack so an update never wipes it. */
export function partTextForm(p) {
  formModal({
    title: p.name, submitLabel: 'Save', wide: true,
    intro: 'Your wording is saved in your garage, on top of the vehicle pack. Clear a box to go back to the pack\'s text.',
    values: p,
    fields: [
      { name: 'name', label: 'Name', span: true },
      { name: 'summary', label: 'What it is', type: 'textarea', span: true, rows: 2 },
      { name: 'learn', label: 'How it works', type: 'textarea', span: true, rows: 4 },
      { name: 'watch', label: 'Watch for', type: 'textarea', span: true, rows: 3 },
      { name: 'service', label: 'Looking after it', type: 'textarea', span: true, rows: 3 },
    ],
    async onSubmit(v) {
      const changed = Object.fromEntries(Object.entries(v).filter(([k, text]) => text !== (p[k] || '')));
      if (!Object.keys(changed).length) return;
      await api('PUT', `/api/parts/${p.id}/text`, changed);
      await loadCatalog();
      await reload();
      toast('Saved');
    },
  });
}

// ---------------------------------------------------------------- documents

export function docForm(doc) {
  const links = [
    ...[...S.data.records].reverse().map((r) => ({ value: r.id, label: `${r.id} · ${r.title}`, group: 'Records' })),
    ...S.data.issues.map((i) => ({ value: i.id, label: `${i.id} · ${i.title}`, group: 'Issues' })),
  ];
  formModal({
    title: `Edit ${doc.id}`,
    values: { ...doc, link: doc.link || '' },
    fields: [
      { name: 'name', label: 'Name', required: true, span: true },
      { name: 'category', label: 'Category', type: 'select', required: true, options: opts(LABELS.category) },
      { name: 'date', label: 'Document date', type: 'date' },
      { name: 'link', label: 'Linked to', type: 'select', options: links, placeholder: 'Not linked', span: true },
      { name: 'notes', label: 'Notes', type: 'textarea', span: true },
    ],
    async onSubmit(v) {
      await api('PATCH', `/api/documents/${doc.id}`, v);
      await reload();
      toast('Document saved');
    },
  });
}

export function docPreview(doc) {
  const url = at(`/files/${doc.stored}`);
  let view;
  if (doc.mime.startsWith('image/') && doc.mime !== 'image/svg+xml') view = h('img', { src: url, alt: doc.name, class: 'preview-img' });
  else if (doc.mime === 'application/pdf') view = h('iframe', { src: url, class: 'preview-frame', title: doc.name });
  else if (doc.mime.startsWith('text/markdown') || /\.md$/i.test(doc.name)) {
    view = h('div', { class: 'preview-md md' }, h('p', { class: 'muted' }, 'Loading…'));
    fetch(url, { credentials: 'same-origin' })
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.text(); })
      .then((text) => { renderMarkdown(view, text); })
      .catch((err) => { fill(view, h('p', { class: 'muted' }, `Could not load it (${err.message}). Use Open in new tab.`)); });
  } else if (doc.mime.startsWith('text/plain')) view = h('iframe', { src: url, class: 'preview-frame text', title: doc.name });
  else view = h('p', { class: 'muted' }, 'No preview for this file type. Open it to view.');
  openModal({
    title: doc.name, wide: true,
    body: h('div', { class: 'preview' },
      h('div', { class: 'detail-meta' }, chip('neutral', LABELS.category[doc.category]),
        h('span', { class: 'muted' }, `${fmt.date(doc.date)} · ${fmt.size(doc.size)}`),
        doc.link ? h('span', { class: 'muted' }, `Linked to ${doc.link}`) : null),
      doc.notes ? h('p', { class: 'prose' }, doc.notes) : null, view),
    actions: [
      { label: 'Delete', kind: 'danger ghost', onClick: async (c) => {
        if (await confirmModal(`Remove ${doc.name}?`, 'The entry is removed and the file is moved to the trash folder in the garage’s data.', 'Remove')) {
          await api('DELETE', `/api/documents/${doc.id}`); await reload(); c(); toast('Document removed');
        } } },
      { label: 'Edit details', onClick: (c) => { c(); docForm(doc); } },
      { label: 'Open in new tab', kind: 'primary', onClick: () => window.open(url, '_blank', 'noopener') },
    ],
  });
}
