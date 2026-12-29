// Small DOM toolkit shared by every view: element builder, API calls, modals, forms.

import { U } from './units.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value == null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key === 'style' && typeof value === 'object') Object.assign(el.style, value);
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key in el && key !== 'list' && key !== 'form') { try { el[key] = value; } catch { el.setAttribute(key, value); } }
    else el.setAttribute(key, value === true ? '' : value);
  }
  append(el, kids);
  return el;
}

/** Replaces an element's children. Like h(), it takes lists and skips null and false. */
export function fill(el, ...kids) {
  el.replaceChildren(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));
}

function append(el, kids) {
  for (const kid of kids) {
    if (kid == null || kid === false) continue;
    if (Array.isArray(kid)) append(el, kid);
    else el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
}

export function svg(tag, attrs, ...kids) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value == null || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else el.setAttribute(key, value);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

// ---------------------------------------------------------------- formatting

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const nf = (v, min = 0, max = min) => Number(v).toLocaleString(undefined, { minimumFractionDigits: min, maximumFractionDigits: max });

export const fmt = {
  get currency() { return U.currency; },
  money(v, cents = false) { return v == null || v === '' ? '—' : U.currency + nf(v, cents ? 2 : 0); },
  /** A stored distance or hour reading, in the owner's unit. */
  use(v) { return v == null || v === '' ? '—' : `${nf(Math.round(U.fromUse(v)))} ${U.distance}`; },
  /** Stored litres or kWh, in the owner's unit. */
  vol(v, d = 2) { return v == null ? '—' : `${nf(U.fromVol(v), d)} ${U.volumeLabel}`; },
  economy(per100) { const [n, unit] = U.economy(per100); return n == null ? '—' : `${nf(n, 1)} ${unit}`; },
  num(v, d = 1) { return v == null ? '—' : nf(v, d); },
  date(iso) {
    if (!iso) return '—';
    const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
    return `${d} ${MONTHS[m - 1]} ${y}`;
  },
  month(key) { const [y, m] = key.split('-').map(Number); return `${MONTHS[m - 1]} ${String(y).slice(2)}`; },
  size(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1048576) return Math.round(bytes / 1024) + ' KB';
    return (bytes / 1048576).toFixed(1) + ' MB';
  },
  due(row) {
    const bits = [];
    if (row.use_left != null) bits.push(`${fmt.use(Math.abs(row.use_left))} ${row.use_left < 0 ? 'overdue' : 'left'}`);
    if (row.days_left != null) {
      const d = row.days_left;
      if (d < 0) bits.push(`${-d} day${d === -1 ? '' : 's'} overdue`);
      else if (d <= 90) bits.push(d === 0 ? 'due today' : `${d} day${d === 1 ? '' : 's'} left`);
      else bits.push(`due ${fmt.date(row.due_date)}`);
    }
    return bits.join(' · ');
  },
};

export const LABELS = {
  severity: { low: 'Advisory', medium: 'Fix soon', high: 'Urgent' },
  status: { ok: 'OK', advisory: 'Advisory', attention: 'Needs attention', critical: 'Critical' },
  issue: { open: 'Open', monitoring: 'Monitoring', fixed: 'Fixed', wontfix: "Won't fix" },
  due: { overdue: 'Overdue', soon: 'Due soon', ok: 'On track', unknown: 'No history', condition: 'On condition', done: 'Done' },
  type: { service: 'Service', repair: 'Repair', inspection: 'Inspection', tyres: 'Tyres', modification: 'Modification',
          registration: 'Registration', insurance: 'Insurance', purchase: 'Purchase', detailing: 'Detailing', other: 'Other' },
  category: { inspection: 'Inspection report', invoice: 'Invoice', service: 'Service record', registration: 'Registration',
              insurance: 'Insurance', manual: 'Manual', photo: 'Photo', purchase: 'Purchase', finance: 'Finance', model: '3D model', other: 'Other' },
};
export const SEVERITY_STATUS = { low: 'advisory', medium: 'attention', high: 'critical' };

export const pageHead = (title, sub, ...actions) => h('header', { class: 'page-head' },
  h('div', {}, h('h1', {}, title), sub ? h('p', { class: 'muted' }, sub) : null),
  h('div', { class: 'page-actions' }, actions));

export const tile = (value, label, note) => h('div', { class: 'tile' },
  h('span', { class: 'tile-value' }, value), h('span', { class: 'tile-label' }, label), note ? h('span', { class: 'tile-note' }, note) : null);

export function chip(kind, text) {
  return h('span', { class: `chip chip-${kind}` }, h('i'), text);
}

export function icon(name) {
  const paths = {
    grid: 'M4 4h7v7H4V4zm9 0h7v7h-7V4zM4 13h7v7H4v-7zm9 0h7v7h-7v-7z',
    car: 'M3 13l1.6-4.2A2.5 2.5 0 0 1 7 7h10a2.5 2.5 0 0 1 2.4 1.8L21 13v5h-2.2a2 2 0 0 1-3.6 0H8.8a2 2 0 0 1-3.6 0H3v-5zm3-1h12l-.9-2.6a.6.6 0 0 0-.6-.4h-9a.6.6 0 0 0-.6.4L6 12z',
    alert: 'M12 3l10 17H2L12 3zm-1 6v5h2V9h-2zm0 7v2h2v-2h-2z',
    wrench: 'M21 6.5a5 5 0 0 1-6.6 4.7L6.6 19a1.8 1.8 0 0 1-2.6-2.6l7.8-7.8A5 5 0 0 1 17.5 3l-3 3 1 2.5L18 9.5l3-3z',
    fuel: 'M5 3h8a1 1 0 0 1 1 1v6h1.5A2.5 2.5 0 0 1 18 12.5V17a1 1 0 0 0 2 0V9l-2.5-2.5 1-1L21 8v9a3 3 0 0 1-6 0v-4.5a.5.5 0 0 0-.5-.5H14v9H4V4a1 1 0 0 1 1-1zm1 2v5h6V5H6z',
    calendar: 'M7 2v2H4a1 1 0 0 0-1 1v15a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1h-3V2h-2v2H9V2H7zm-2 8h14v9H5v-9z',
    file: 'M6 2h8l5 5v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zm7 1.5V8h4.5L13 3.5zM8 12v2h8v-2H8zm0 4v2h8v-2H8z',
    book: 'M5 3h13a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6a2 2 0 0 1-2-2V4a1 1 0 0 1 1-1zm1 14.2V19h11v-2H6.5a1.5 1.5 0 0 0-.5.2zM8 6v2h8V6H8z',
    bike: 'M5.500 11a4.500 4.500 0 1 1-1 8.900A4.500 4.500 0 0 1 5.500 11zm0 2.500a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM18.500 11a4.500 4.500 0 1 1 0 9 4.500 4.500 0 0 1 0-9zm0 2.500a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM13 5h4v2l2.500 3h-2L16 8.500 13 13H9.500L7 10H4V8h5l2 2 2.500-3H13V5z',
    box: 'M12 2l9 4.500v11L12 22l-9-4.500v-11L12 2zm0 2.300L6.500 7 12 9.800 17.500 7 12 4.300zM5 8.700v7.500l6 3v-7.500l-6-3zm8 10.500l6-3V8.700l-6 3v7.500z',
    bolt: 'M13 2L5 13.500h5.500L10 22l9-12.500h-6L13 2z',
    id: 'M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm4 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm-3 7h6a3 3 0 0 0-6 0zm9-7v2h6V9h-6zm0 4v2h4v-2h-4z',
    mods: 'M4 6h8.200a3 3 0 0 1 5.600 0H20v2h-2.200a3 3 0 0 1-5.600 0H4V6zm11-.500a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3zM4 16h2.200a3 3 0 0 1 5.600 0H20v2h-8.200a3 3 0 0 1-5.600 0H4v-2zm5-.500a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3z',
    plus: 'M11 4h2v7h7v2h-7v7h-2v-7H4v-2h7V4z',
    money: 'M3 6h18a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zm1 2v8h16V8H4zm8 1a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM5.5 10.5h2v3h-2v-3zm11 0h2v3h-2v-3z',
    close: 'M6.4 5l5.6 5.6L17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6 10.6 12 5 6.4 6.4 5z',
    eye: 'M12 5c5 0 9 4.5 10 7-1 2.500-5 7-10 7S3 14.500 2 12c1-2.500 5-7 10-7zm0 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm0 2a2 2 0 1 1 0 4 2 2 0 0 1 0-4z',
    eyeoff: 'M3.300 2l18.700 18.700-1.300 1.300-3.200-3.200A10.500 10.500 0 0 1 12 19C7 19 3 14.500 2 12a13 13 0 0 1 3.600-4.700L2 3.300 3.300 2zm5 7.600a4 4 0 0 0 5.100 5.100l-1.600-1.600a2 2 0 0 1-1.900-1.900L8.300 9.600zM12 5c5 0 9 4.500 10 7a13 13 0 0 1-2.700 3.800l-3.400-3.400A4 4 0 0 0 11.600 8L9.400 5.400A10 10 0 0 1 12 5z',
    target: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 3a7 7 0 1 1 0 14 7 7 0 0 1 0-14zm0 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm0 2.500a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3z',
    upload: 'M11 16V7.800L7.400 11.400 6 10l6-6 6 6-1.400 1.400L13 7.800V16h-2zm-6 2h14v2H5v-2z',
    check: 'M9.500 16.200L4.800 11.500l-1.400 1.400 6.100 6.100L20.600 7.900l-1.400-1.400-9.700 9.700z',
    search: 'M10.500 3a7.500 7.500 0 0 1 5.900 12.100l4.300 4.200-1.400 1.400-4.300-4.200A7.500 7.500 0 1 1 10.500 3zm0 2a5.500 5.500 0 1 0 0 11 5.500 5.500 0 0 0 0-11z',
    play: 'M8 5v14l11-7L8 5z',
    edit: 'M4 16.700V20h3.300l9.800-9.800-3.300-3.300L4 16.700zm15.700-9.300a1 1 0 0 0 0-1.400l-1.700-1.700a1 1 0 0 0-1.400 0l-1.400 1.400 3.300 3.300 1.200-1.600z',
    trash: 'M9 3h6l1 2h4v2H4V5h4l1-2zM6 9h12l-1 12H7L6 9zm4 2v8h1.500v-8H10zm2.500 0v8H14v-8h-1.500z',
    chevron: 'M9 6l6 6-6 6-1.400-1.400L12.200 12 7.600 7.400 9 6z',
    link: 'M10.600 13.400a3 3 0 0 0 4.200 0l3.600-3.600a3 3 0 0 0-4.200-4.200l-1.200 1.100-1.400-1.400 1.200-1.100a5 5 0 0 1 7 7l-3.600 3.600a5 5 0 0 1-7 0l1.400-1.400zm2.800-2.800a3 3 0 0 0-4.200 0l-3.600 3.600a3 3 0 0 0 4.200 4.200l1.200-1.100 1.400 1.400-1.200 1.100a5 5 0 0 1-7-7l3.600-3.600a5 5 0 0 1 7 0l-1.400 1.400z',
  };
  const el = svg('svg', { viewBox: '0 0 24 24', class: 'icon', 'aria-hidden': 'true' });
  el.append(svg('path', { d: paths[name] || paths.file, fill: 'currentColor' }));
  return el;
}

// ---------------------------------------------------------------- API

// Session expired or never signed in: go to the sign-in page and come back here afterwards.
export function signIn() {
  location.replace('/login.html?next=' + encodeURIComponent(location.pathname + location.hash));
  throw new Error('Sign in first.');
}

/** The vehicle this page is showing. Addresses about "the vehicle" are always spelled out with its id. */
export const scope = { vid: null, archived: false };
const WHOLE_GARAGE = /^\/api\/(v|garage|rev|vehicles|settings|setup|packs|access|cli|export|import|calendar)(\/|\?|$)/;

/** The real address of something that belongs to a vehicle: /api/state -> /api/v/leaf/state, /files/x -> /files/leaf/x. */
export function at(path, vid = scope.vid) {
  if (!vid || WHOLE_GARAGE.test(path)) return path;
  return path.replace(/^\/api\//, `/api/v/${vid}/`).replace(/^\/(files|manuals|pack)\//, `/$1/${vid}/`);
}

// Saving in progress. Changing to another vehicle waits for it, so nothing typed for one ends up in another.
const saving = new Set();
export function working(promise) {
  saving.add(promise);
  const done = () => saving.delete(promise);
  promise.then(done, done);
  return promise;
}
export const idle = async () => { while (saving.size) await Promise.allSettled([...saving]); };

export async function api(method, path, body, vid = scope.vid) {
  path = at(path, vid);
  if (method !== 'GET' && scope.archived && path.startsWith(`/api/v/${scope.vid}/`)) throw new Error('This vehicle is archived, so it is read-only. Restore it to change something.');
  const opts = { method, headers: { 'X-Garage': '1' } };
  if (body instanceof Blob || body instanceof ArrayBuffer) {
    opts.body = body;
    opts.headers['Content-Type'] = (body instanceof Blob && body.type) || 'application/octet-stream';
  } else if (body !== undefined) {
    opts.body = JSON.stringify(body);
    opts.headers['Content-Type'] = 'application/json';
  }
  let res;
  try {
    res = await fetch(path, opts);
  } catch {
    throw new Error(navigator.onLine ? 'Cannot reach the garage server.' : 'You are offline: this can be saved once you are back online.');
  }
  if (res.status === 401) signIn();
  if (res.headers.get('X-Garage-Offline')) window.dispatchEvent(new Event('garage-offline'));   // saved copy (sw.js)
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { problems: data.problems || [] });
  return data;
}

export function toast(message, kind = 'info') {
  const el = h('div', { class: `toast toast-${kind}` }, message);
  $('#toast-root').append(el);
  setTimeout(() => el.classList.add('out'), kind === 'error' ? 6000 : 2600);
  setTimeout(() => el.remove(), kind === 'error' ? 6400 : 3000);
}

// ---------------------------------------------------------------- modal

let openCount = 0;
const closers = new Set();
export const modalOpen = () => openCount > 0;
export const closeModals = () => { for (const close of [...closers].reverse()) close(); };

export function openModal({ title, body, actions = [], wide = false, onClose }) {
  const root = $('#modal-root');
  const previous = document.activeElement;
  const close = () => {
    if (!wrap.isConnected) return;
    wrap.remove();
    closers.delete(close);
    openCount--;
    document.removeEventListener('keydown', onKey);
    if (previous && previous.focus) previous.focus();
    if (onClose) onClose();
  };
  const onKey = (e) => { if (e.key === 'Escape' && root.lastElementChild === wrap) close(); };
  const foot = h('div', { class: 'modal-foot' });
  for (const a of actions) {
    foot.append(h('button', { class: `btn ${a.kind || ''}`, type: 'button', onclick: () => a.onClick(close) }, a.label));
  }
  const dialog = h('div', { class: `modal ${wide ? 'wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('header', {}, h('h2', {}, title), h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: close }, icon('close'))),
    h('div', { class: 'modal-body' }, body),
    actions.length ? foot : null);
  const wrap = h('div', { class: 'modal-wrap', onmousedown: (e) => { if (e.target === wrap) close(); } }, dialog);
  root.append(wrap);
  closers.add(close);
  openCount++;
  document.addEventListener('keydown', onKey);
  const first = dialog.querySelector('input, select, textarea, button.primary');
  if (first) setTimeout(() => first.focus(), 30);
  return close;
}

export function confirmModal(title, message, confirmLabel = 'Delete') {
  return new Promise((resolve) => {
    let answered = false;
    openModal({
      title,
      body: h('p', { class: 'confirm-text' }, message),
      onClose: () => { if (!answered) resolve(false); },
      actions: [
        { label: 'Cancel', onClick: (close) => close() },
        { label: confirmLabel, kind: 'danger', onClick: (close) => { answered = true; resolve(true); close(); } },
      ],
    });
  });
}

// ---------------------------------------------------------------- forms

function chipPicker(field, value) {
  const chosen = new Set(value || []);
  const list = h('div', { class: 'picker-chips' });
  const select = h('select', { 'aria-label': field.label });
  const labelOf = (v) => (field.options.find((o) => o.value === v) || {}).label || v;
  const draw = () => {
    list.replaceChildren(...[...chosen].map((v) => h('span', { class: 'pick' }, labelOf(v),
      h('button', { type: 'button', 'aria-label': `Remove ${labelOf(v)}`, onclick: () => { chosen.delete(v); draw(); } }, '×'))));
    select.replaceChildren(h('option', { value: '' }, field.placeholder || 'Add…'));
    const groups = new Map();
    for (const o of field.options) {
      if (chosen.has(o.value)) continue;
      const opt = h('option', { value: o.value }, o.label);
      if (o.group) {
        if (!groups.has(o.group)) { groups.set(o.group, h('optgroup', { label: o.group })); select.append(groups.get(o.group)); }
        groups.get(o.group).append(opt);
      } else select.append(opt);
    }
  };
  select.addEventListener('change', () => { if (select.value) { chosen.add(select.value); draw(); } });
  draw();
  const el = h('div', { class: 'picker' }, list, select);
  el.getValue = () => [...chosen];
  return el;
}

export function buildInput(field, value) {
  const id = `f-${field.name}`;
  if (field.type === 'textarea') return h('textarea', { id, rows: field.rows || 3, value: value ?? '', placeholder: field.placeholder || '' });
  if (field.type === 'select') {
    const sel = h('select', { id });
    if (!field.required) sel.append(h('option', { value: '' }, field.placeholder || '—'));
    const groups = new Map();
    for (const raw of field.options) {
      const o = typeof raw === 'string' ? { value: raw, label: raw } : raw;
      const opt = h('option', { value: o.value }, o.label);
      if (o.group) {
        if (!groups.has(o.group)) { groups.set(o.group, h('optgroup', { label: o.group })); sel.append(groups.get(o.group)); }
        groups.get(o.group).append(opt);
      } else sel.append(opt);
    }
    sel.value = value ?? (field.required ? sel.options[0]?.value : '');
    return sel;
  }
  if (field.type === 'checkbox') return h('input', { id, type: 'checkbox', checked: !!value });
  if (field.type === 'multi') return chipPicker(field, value);
  if (field.type === 'files') return h('input', { id, type: 'file', multiple: true });
  return h('input', {
    id, type: field.type === 'number' ? 'text' : (field.type || 'text'), value: value ?? '',
    inputMode: field.type === 'number' ? 'decimal' : null, placeholder: field.placeholder || '',
    autocomplete: 'off', spellcheck: field.type === 'text' ? 'true' : null,
  });
}

/** Open a modal form. `onSubmit(values)` may throw; the message is shown inline. */
export function formModal({ title, fields, values = {}, submitLabel = 'Save', submitKind = 'primary', onSubmit, wide = false, intro }) {
  const inputs = {};
  const error = h('div', { class: 'form-error', role: 'alert', hidden: true });
  const grid = h('div', { class: 'form-grid' });
  for (const field of fields) {
    const input = buildInput(field, values[field.name] ?? field.default);
    inputs[field.name] = input;
    const row = h('label', { class: `field ${field.span ? 'span' : ''} ${field.type === 'checkbox' ? 'check' : ''}`, for: `f-${field.name}` },
      h('span', { class: 'field-label' }, field.label, field.required ? h('em', {}, ' *') : null),
      input,
      field.hint ? h('span', { class: 'field-hint' }, field.hint) : null);
    grid.append(row);
  }
  const collect = () => {
    const out = {};
    for (const field of fields) {
      const el = inputs[field.name];
      if (field.type === 'checkbox') out[field.name] = el.checked;
      else if (field.type === 'multi') out[field.name] = el.getValue();
      else if (field.type === 'files') out[field.name] = [...el.files];
      else out[field.name] = el.value.trim();
    }
    return out;
  };
  let busy = false;
  const submit = async (close) => {
    if (busy) return;
    const vals = collect();
    const missing = fields.find((f) => f.required && (vals[f.name] === '' || vals[f.name] == null));
    if (missing) { error.textContent = `${missing.label} is required.`; error.hidden = false; return; }
    busy = true;
    try {
      await working(Promise.resolve(onSubmit(vals)));
      close();
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
    } finally { busy = false; }
  };
  let closeRef;
  const form = h('form', { onsubmit: (e) => { e.preventDefault(); submit(closeRef); } },
    intro ? h('p', { class: 'form-intro' }, intro) : null, grid, error,
    h('button', { type: 'submit', hidden: true }));
  closeRef = openModal({
    title, body: form, wide,
    actions: [
      { label: 'Cancel', onClick: (close) => close() },
      { label: submitLabel, kind: submitKind, onClick: (close) => submit(close) },
    ],
  });
  return closeRef;
}

export function emptyState(title, text, action) {
  return h('div', { class: 'empty' }, h('strong', {}, title), h('p', {}, text), action || null);
}
