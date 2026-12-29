// Shared state: the latest snapshot from the server and the parts catalogue.
import { api, fmt, scope } from './ui.js';
import { U } from './units.js';

const fmtMoney = (v) => fmt.money(v);

export const S = {
  vid: null,         // the vehicle on screen; null on the overview and while adding one
  garage: null,      // /api/garage: every vehicle in a few lines, what is due, costs, the garage's own settings
  data: null,        // that vehicle's /api/state snapshot
  catalog: null,     // parts.json
  info: null,        // the pack's vehicle.json
  shape: null,       // which 3D builder fits: 'car', 'motorcycle' or null for a plain parts list
  modding: null,     // what can be changed on it: slots, sample parts, finishes
  tours: [],
  scheduleNote: '',  // what the pack says about where its intervals come from
  schedule: [],      // service items of this vehicle
  partsById: {},
  systemsById: {},
  online: true,
  kbTitles: {},     // slug -> article title
  me: null,         // /auth/me: signed-in user, base URL, hosted or local
};

const listeners = new Set();
export const onData = (fn) => listeners.add(fn);

/** The parts list, service items and article titles. Fetched first and put in place in one go, so a page drawn
    meanwhile never mixes two vehicles. */
async function readCatalog(vid) {
  const [res, kb] = await Promise.all([api('GET', '/api/catalog', undefined, vid),
    api('GET', '/api/kb', undefined, vid).catch(() => ({ articles: [] }))]);        // the knowledge page reports its own errors
  return () => {
    S.info = res.info;
    S.shape = res.shape;
    S.model = res.model;
    S.modding = res.modding;
    S.tours = res.tours || [];
    S.catalog = res.parts;
    S.schedule = res.schedule;
    S.scheduleNote = res.schedule_note || '';
    S.partsById = Object.fromEntries(res.parts.parts.map((p) => [p.id, p]));
    S.systemsById = Object.fromEntries(res.parts.systems.map((s) => [s.id, s]));
    S.kbTitles = Object.fromEntries(kb.articles.map((a) => [a.slug, a.title]));
  };
}

export async function loadCatalog() {
  const vid = S.vid, put = await readCatalog(vid);
  if (S.vid === vid) put();
}

const packKey = (d) => (d?.pack ? `${d.id}/${d.pack.id}@${d.pack.version}/${d.pack.edits?.parts}` : '');
const usable = (d) => d.pack && !d.pack.error;
let turn = 0;

/** Read one vehicle and show it from now on. False when another one was asked for before this one arrived. */
export async function openVehicle(vid) {
  const mine = ++turn;
  const data = await api('GET', '/api/state', undefined, vid);
  const put = usable(data) ? await readCatalog(vid) : null;
  if (mine !== turn) return false;
  S.vid = scope.vid = vid;
  adopt(data, put);
  return true;
}

/** The vehicle on screen stays: forget one that is still being read. */
export const stay = () => { turn++; };

function adopt(data, put) {
  S.data = data;
  scope.archived = !!S.garage?.archived.some((c) => c.id === data.id);
  U.set({ settings: data.settings, pack: data.pack, currency: data.settings.currency });
  if (put) put();
}

export function closeVehicle() {
  turn++;
  S.vid = scope.vid = S.data = null;
  scope.archived = false;
}

/** Read the vehicle on screen again: units follow its settings, and a changed pack means a new parts list. */
export async function reload() {
  const vid = S.vid;
  if (!vid) return null;
  const data = await api('GET', '/api/state', undefined, vid);
  const put = usable(data) && packKey(S.data) !== packKey(data) ? await readCatalog(vid) : null;
  if (S.vid !== vid) return null;                       // another vehicle was opened meanwhile
  adopt(data, put);
  for (const fn of listeners) fn(S.data);
  return S.data;
}

export async function loadGarage() {
  S.garage = await api('GET', '/api/garage');
  if (S.data) scope.archived = S.garage.archived.some((c) => c.id === S.vid);
  return S.garage;
}

export const partName = (id) => (S.partsById[id] ? S.partsById[id].name : id || '—');

export function partOptions() {
  return S.catalog.parts.map((p) => ({ value: p.id, label: p.name, group: S.systemsById[p.system].name }));
}

export function itemOptions() {
  return S.schedule.map((i) => ({ value: i.id, label: i.name }));
}

// Addresses: #/ (the vehicle, or all of them when there are several), #/all, #/add, and #/v/<vehicle>/<page>/<item>.
export const link = (view, arg, vid = S.vid) => `#/v/${vid}/${view}${arg ? '/' + encodeURIComponent(arg) : ''}`;

export function go(view, arg) {
  location.hash = link(view, arg);
}

/** Correct the address without a new step in the browser's history. */
export function showAt(view, arg) {
  if (location.hash !== link(view, arg)) history.replaceState(null, '', link(view, arg));
}

const decode = (text) => { try { return decodeURIComponent(text); } catch { return text; } };

export function route() {
  const [first, ...rest] = location.hash.replace(/^#\/?/, '').split('/').map(decode);
  if (first === 'v' && rest[0]) return { vid: rest[0], view: rest[1] || 'garage', arg: rest[2] || null };
  if (first === 'go') return { vid: null, view: 'go', arg: rest[0] || 'garage' };
  return { vid: null, view: { all: 'all', add: 'add' }[first] || 'home', arg: null };
}

export const openIssues = () => S.data.issues.filter((i) => i.status === 'open' || i.status === 'monitoring');
export const dueItems = () => [
  ...S.data.schedule.filter((r) => r.state === 'overdue' || r.state === 'soon').map((r) => ({ ...r, kind: 'service', title: r.name })),
  ...S.data.reminders.filter((r) => r.state === 'overdue' || r.state === 'soon').map((r) => ({ ...r, kind: 'reminder' })),
  ...(S.data.renewals || []).filter((x) => !x.reminder).map((x) => ({
    kind: 'reminder', id: `renewal-${x.kind}`, title: `${x.label}: add the expiry date`, state: 'unknown', renewal: x.kind,
    subtitle: 'Not set yet, so no reminders · Schedule → Renewals' })),
  ...(S.data.finance?.due || []).map((x) => ({ ...x, title: `${x.title}: ${fmtMoney(x.amount)}` })),
].sort((a, b) => (a.state === b.state ? 0 : a.state === 'overdue' ? -1 : 1));
