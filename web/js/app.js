// App shell: navigation, routing, and live sync with changes made from the CLI.
import { h, $, fmt, api, toast, icon, fill, idle, closeModals } from './ui.js';
import { U } from './units.js';
import { S, openVehicle, closeVehicle, stay, loadGarage, reload, onData, route, link, go, openIssues, dueItems } from './state.js';
import { buildGarage, dropGarage, renderGarage, showPart, showMods, startTour, onShow } from './garage.js';
import { takeShowroom } from './mods.js';
import { issuesPage, historyPage, fuelPage, schedulePage, documentsPage, knowledgePage, resetPages } from './pages.js';
import { vehiclePage } from './vehicle.js';
import { setupPage, resetSetup } from './setup.js';
import { overviewPage, vehicleIcon } from './overview.js';
import { meterForm } from './forms.js';
import { financePage, resetFinance } from './finance.js';
import { watchCollapsibles } from './collapse.js';
import { initPwa } from './pwa.js';

const NAV = () => [
  ['garage', 'Garage', { car: 'car', motorcycle: 'bike' }[S.shape] || 'box'], ['issues', 'Issues', 'alert'], ['history', 'History', 'wrench'], U.electric ? ['fuel', 'Charging', 'bolt'] : ['fuel', 'Fuel', 'fuel'],
  ['schedule', 'Schedule', 'calendar'], ['mods', 'Mods', 'mods'], ['finance', 'Finance', 'money'], ['documents', 'Documents', 'file'], ['knowledge', 'Knowledge', 'book'], ['vehicle', 'Vehicle', 'id'],
];
const PAGES = { issues: issuesPage, history: historyPage, fuel: fuelPage, schedule: schedulePage, documents: documentsPage, knowledge: knowledgePage, vehicle: vehiclePage, finance: financePage, setup: setupPage };
const isPage = (view) => !!PAGES[view] || view === 'mods';      // Mods is drawn on the 3D view, so it has no page of its own
let current = { view: null, arg: null };
let built = null;                // the vehicle and pack the garage view was built for
const ready = () => !!S.data?.pack && !S.data.pack.error;
const everyone = () => [...S.garage.vehicles, ...S.garage.archived];
const manyVehicles = () => everyone().length + S.garage.removed.length > 1;

const navLink = (href, on, ico, label, badge) => h('a', { href, class: on ? 'on' : '', 'aria-current': on ? 'page' : null },
  icon(ico), h('span', {}, label), badge ? h('b', { class: 'badge' }, badge) : null);

function renderNav(r) {
  const app = S.garage.app.name;
  let title = app;
  if (S.vid) {
    const v = S.data.vehicle;
    title = `${S.data.name} · ${app}`;
    const due = ready() ? dueItems() : [];
    const badges = {
      issues: openIssues().length || null,
      schedule: due.filter((x) => x.kind !== 'finance').length || null,
      finance: due.filter((x) => x.kind === 'finance').length || null,
    };
    fill($('#nav'), (ready() ? NAV() : []).map(([id, label, ico]) => navLink(link(id), r.view === id, ico, label, badges[id])));
    $('#brand-name').textContent = v.nickname || v.model || S.data.name;
    $('#brand-sub').textContent = [v.variant, v.rego || v.chassis].filter(Boolean).join(' · ');
    $('#meter-label').textContent = U.meterName;
    $('#meter-value').textContent = S.data.meter.value != null ? fmt.use(S.data.meter.value) : 'Set reading';
  } else {
    fill($('#nav'), navLink('#/all', r.view === 'home' || r.view === 'all', 'grid', 'All vehicles'),
      S.garage.vehicles.map((c) => navLink(link('garage', null, c.id), false, vehicleIcon(c), c.name, c.due.length || null)),
      navLink('#/add', r.view === 'add', 'plus', 'Add vehicle'));
    $('#brand-name').textContent = app;
    $('#brand-sub').textContent = 'All vehicles';
  }
  $('#nav a.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });   // phones: keep the current tab in the bar
  document.body.classList.toggle('no-vehicle', !everyone().length);
  document.body.classList.toggle('read-only', !!S.vid && S.garage.archived.some((c) => c.id === S.vid));
  $('#meter-btn').hidden = !ready();
  const brand = $('#brand'), phone = $('#phone-brand');
  brand.disabled = !manyVehicles();
  brand.title = manyVehicles() ? 'Change vehicle' : '';
  phone.hidden = !manyVehicles();
  const card = everyone().find((c) => c.id === S.vid);
  fill(phone, icon(card ? vehicleIcon(card) : 'grid'), h('strong', {}, S.vid ? S.data.name : 'All vehicles'), icon('chevron'));
  document.title = title;
  renderNotice(card);
}

function renderNotice(card) {
  const box = $('#notice');
  box.hidden = !card?.archived;
  if (box.hidden) return;
  fill(box, h('span', {}, `Archived since ${fmt.date(card.archived)}. You can look, but not change anything.`),
    h('button', { class: 'btn small', type: 'button', onclick: async () => {
      try { await api('POST', `/api/vehicles/${card.id}/restore`, {}); await loadGarage(); await reload(); toast(`${card.name} is back in use`); } catch (err) { toast(err.message, 'error'); }
    } }, 'Restore'));
}

// ---------------------------------------------------------------- choosing a vehicle

let closeMenu = null;
function openSwitcher(button) {
  if (closeMenu) return closeMenu();
  const view = S.vid && isPage(route().view) && route().view !== 'setup' ? route().view : 'garage';
  const item = (href, ico, name, note, on) => h('a', { href, class: on ? 'on' : '', 'aria-current': on ? 'true' : null }, icon(ico),
    h('span', { class: 'row-main' }, h('strong', {}, name), note ? h('span', { class: 'muted' }, note) : null));
  const menu = h('nav', { class: 'switch-menu', 'aria-label': 'Vehicles' },
    S.garage.vehicles.map((c) => item(link(view, null, c.id), vehicleIcon(c), c.name, c.title !== c.name ? c.title : c.plate, c.id === S.vid)),
    h('hr'), item('#/all', 'grid', 'All vehicles', S.garage.archived.length ? `${S.garage.archived.length} archived` : null, !S.vid && route().view !== 'add'),
    item('#/add', 'plus', 'Add vehicle'));
  const box = button.getBoundingClientRect();
  Object.assign(menu.style, { left: `${Math.max(8, box.left)}px`, top: `${box.bottom + 4}px` });
  const away = (e) => { if (!menu.contains(e.target) && !button.contains(e.target)) closeMenu?.(); };
  const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeMenu?.(); button.focus(); } };
  closeMenu = () => {
    closeMenu = null;
    menu.remove();
    button.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', away, true);
    document.removeEventListener('keydown', key, true);
  };
  menu.addEventListener('click', (e) => { if (e.target.closest('a')) closeMenu?.(); });
  document.addEventListener('pointerdown', away, true);
  document.addEventListener('keydown', key, true);
  button.setAttribute('aria-expanded', 'true');
  document.body.append(menu);
  menu.querySelector('a.on, a')?.focus();
}

// ---------------------------------------------------------------- going to an address

let trip = 0;
const isId = (vid) => /^[a-z0-9-]{1,32}$/.test(vid);

/** Show what the address says. Opening another vehicle waits for a save that is still going on and closes open forms. */
async function navigate() {
  const mine = ++trip;
  closeMenu?.();
  let r = route();
  if (r.view === 'home' || r.view === 'go') {
    const only = S.garage.vehicles.length === 1 ? S.garage.vehicles[0].id : null;
    const page = isPage(r.arg) ? r.arg : 'garage';
    if (only) history.replaceState(null, '', link(r.view === 'go' ? page : 'garage', null, only));
    else if (!everyone().length && !S.garage.removed.length) history.replaceState(null, '', '#/add');
    r = { ...route(), arg: r.view === 'go' && !only ? page : route().arg };
  }
  if (r.vid === S.vid && r.vid) stay();
  else {
    await idle();
    if (mine !== trip) return;
    closeModals();
    dropOffer();
    let gone = null;
    if (r.vid) {
      $('main').classList.add('busy');
      try {
        if (!isId(r.vid)) throw new Error('That is not a vehicle id.');
        if (!(await openVehicle(r.vid))) return;
      } catch (err) { gone = err; } finally { if (mine === trip) $('main').classList.remove('busy'); }
      if (mine !== trip) return;
    }
    if (!r.vid || gone) closeVehicle();
    dropGarage();
    built = null;
    resetPages();
    resetFinance();
    current = { view: null, arg: null };
    if (gone) return notFound(r.vid, gone);
  }
  if (!r.vid && r.view !== 'add') loadGarage().then(() => { if (mine === trip && !S.vid) render(true); }).catch(() => {});
  render(false, r);
  if (S.vid && !pageFor(true)) maybePlayFocus(true);
}

function notFound(vid, err) {
  const page = $('#v-page');
  $('#v-garage').hidden = true;
  page.hidden = false;
  page.dataset.view = 'missing';
  renderNav({ view: 'missing' });
  fill(page, h('div', { class: 'empty' }, h('strong', {}, `Can't open ${vid}`), h('p', {}, err.message),
    h('a', { class: 'btn primary', href: '#/all' }, 'See all vehicles')));
}

let shown = null;                 // the route on screen; keeps the "which vehicle?" page after a shortcut
function render(force = false, r = null) {
  r = shown = r || (shown && !shown.vid && !route().vid ? shown : route());
  if (r.vid !== S.vid) return;                                 // on its way to another vehicle
  if (S.vid && !ready()) r = { ...r, view: 'setup', arg: null };
  const garage = $('#v-garage'), page = $('#v-page');
  const changed = r.view !== current.view;
  renderNav(r);
  if (S.vid && !PAGES[r.view]) {                               // the 3D view, also for a page name that doesn't exist
    page.hidden = true;
    garage.hidden = false;
    const pack = `${S.vid}/${S.data.pack.id}@${S.data.pack.version}/${S.data.settings.steering}`;
    if (built !== pack) { buildGarage(garage); built = pack; }
    if (changed) onShow();
    const mods = r.view === 'mods';
    showMods(mods, r.arg);
    renderGarage();
    if (!mods) showPart(r.arg);
  } else {
    garage.hidden = true;
    page.hidden = false;
    page.dataset.view = r.view;
    const setup = r.view === 'setup' || r.view === 'add';
    if (setup && !changed) { current = r; return; }           // it draws its own steps
    // The knowledge page keeps its own search state; do not rebuild it on data refreshes.
    if (r.view === 'knowledge' && !changed && !force && r.arg === current.arg) { current = r; return; }
    if (changed) { fill(page); page.scrollTop = 0; $('main').scrollTop = 0; }
    if (setup) { resetSetup(); setupPage(page); } else if (S.vid) PAGES[r.view](page, r.arg);
    else overviewPage(page, r.view === 'go' ? r.arg : null, () => render(true));
  }
  current = r;
}

// ---------------------------------------------------------------- pointer from the CLI or an assistant

/** A build someone asked to see here opens the Mods page. */
const pageFor = (initial = false) => ready() && takeShowroom(initial);

const AGE = 10;                   // minutes a pointer stays worth following
const age = (f) => (Date.now() - Date.parse(f.time)) / 60000;
const seenKey = (vid) => `focus-seen:${vid}`;

function maybePlayFocus(initial = false) {
  const f = S.data?.focus;
  if (!f || !ready()) return;
  if (String(f.id) === sessionStorage.getItem(seenKey(S.vid))) return;
  sessionStorage.setItem(seenKey(S.vid), String(f.id));
  // a page just opened: don't replay an old pointer, and don't pull someone away from the page they asked for
  if (initial && (age(f) > AGE || route().view !== 'garage')) return;
  const vid = S.vid;
  if (route().view !== 'garage') go('garage');
  setTimeout(() => { if (S.vid === vid) startTour(f.title, f.steps, true); }, 60);
}

/** A pointer on a vehicle this page is not showing: the page stays where it is and offers a link. */
const offerKey = (vid) => `focus-offered:${vid}`;
const dropOffer = () => $('.offer')?.remove();
function offerFocus(vehicles) {
  const fresh = Object.entries(vehicles).filter(([vid, { focus: f }]) => f && vid !== S.vid && route().vid !== vid && age(f) <= AGE
    && ![sessionStorage.getItem(seenKey(vid)), sessionStorage.getItem(offerKey(vid))].includes(String(f.id)));
  if (!fresh.length) return;
  for (const [vid, v] of fresh) sessionStorage.setItem(offerKey(vid), String(v.focus.id));
  const [vid, v] = fresh.sort((x, y) => y[1].focus.time.localeCompare(x[1].focus.time))[0];     // the newest one is enough
  dropOffer();
  const el = h('div', { class: 'toast offer' }, h('span', {}, 'Pointed out on ', h('strong', {}, v.name), v.focus.title ? `: ${v.focus.title}` : ''),
    h('a', { class: 'btn small primary', href: link('garage', null, vid) }, 'Show'),
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Dismiss', onclick: () => el.remove() }, icon('close')));
  $('#toast-root').append(el);
  setTimeout(() => el.remove(), 60000);
}

// ---------------------------------------------------------------- live sync

async function poll() {
  try {
    if (document.hidden) return;
    const res = await fetch('/api/rev', { cache: 'no-store' });
    if (res.status === 401) return location.replace('/login.html?next=' + encodeURIComponent(location.pathname + location.hash));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { rev, vehicles } = await res.json();
    setOnline(true);
    const stale = S.savedCopy;
    S.savedCopy = false;
    const cards = S.garage.vehicles.concat(S.garage.archived);
    // the overview shows every vehicle's numbers; elsewhere only the list and the names matter
    if (stale || rev !== S.garage.rev || cards.some((c) => vehicles[c.id]?.name !== c.name || (!S.vid && vehicles[c.id]?.rev !== c.rev))) {
      await loadGarage();
      if (!S.vid) render(true); else if (current.view) renderNav(current);
    }
    const mine = S.vid && vehicles[S.vid];
    if (S.vid && !mine) { const vid = S.vid; closeVehicle(); dropGarage(); closeModals(); notFound(vid, new Error('It was removed from the garage.')); } else if (mine && (stale || mine.rev !== S.data.rev)) await reload();
    offerFocus(vehicles);
  } catch {
    setOnline(false);
  }
}

function setOnline(ok) {
  if (S.online === ok) return;
  S.online = ok;
  const el = $('#sync');
  el.classList.toggle('off', !ok);
  el.querySelector('span').textContent = ok ? 'Live' : S.savedCopy || !navigator.onLine ? 'Offline · saved data' : 'Server offline';
  el.title = ok ? 'Changes made from the command line or by an AI assistant appear here automatically'
    : 'Showing the data last saved on this device. Changes can be made again once you are back online.';
}

// ---------------------------------------------------------------- boot

async function boot() {
  initPwa();
  window.addEventListener('garage-offline', () => { S.savedCopy = true; setOnline(false); });
  try {
    S.me = await fetch('/auth/me', { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
    if (S.me && S.me.login && !S.me.user) return location.replace('/login.html?next=' + encodeURIComponent(location.pathname + location.hash));
    onData(() => { if (!pageFor()) { render(true); maybePlayFocus(); } });
    await loadGarage();
  } catch (err) {
    fill(document.body, h('div', { class: 'fatal' }, h('h1', {}, 'The garage could not start'), h('p', {}, err.message)));
    return;
  }
  watchCollapsibles();
  window.addEventListener('hashchange', navigate);
  await navigate();
  for (const id of ['#brand', '#phone-brand']) $(id).addEventListener('click', (e) => openSwitcher(e.currentTarget));
  $('#meter-btn').addEventListener('click', meterForm);
  // Local: every 2 s. Hosted: every 4 s (each poll is a function call and a database read).
  setInterval(poll, S.me && S.me.hosted ? 4000 : 2000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
  window.addEventListener('online', poll);
  window.addEventListener('offline', () => setOnline(false));
  window.addEventListener('unhandledrejection', (e) => { if (e.reason && e.reason.message) toast(e.reason.message, 'error'); });
}

boot();
