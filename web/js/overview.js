// The whole garage: a card per vehicle, what is due on any of them, and costs per currency.
import { h, api, toast, icon, formModal, pageHead, emptyState, fill, fmt } from './ui.js';
import { S, link, loadGarage } from './state.js';
import { prefixFor } from './units.js';
import { settingsFields, settingsRows } from './settings.js';

export const vehicleIcon = (c) => ({ car: 'car', motorcycle: 'bike' }[c.shape] || 'box');
const money = (v, currency) => prefixFor(currency) + Math.round(v).toLocaleString();
const PAGE = { finance: 'finance', service: 'schedule', reminder: 'schedule', renewal: 'schedule' };
const names = () => Object.fromEntries([...S.garage.vehicles, ...S.garage.archived].map((c) => [c.id, c.name]));

/** `next`: a page to open once a vehicle is picked (from an app shortcut). */
export function overviewPage(root, next, redraw) {
  const g = S.garage;
  const restore = (vid, name) => async () => {
    try { await api('POST', `/api/vehicles/${vid}/restore`, {}); await loadGarage(); toast(`${name} is back in use`); redraw(); } catch (err) { toast(err.message, 'error'); }
  };
  const byId = names();
  fill(root,
    pageHead(next ? 'Which vehicle?' : 'Your garage', next ? 'Pick one to go on.' : `${g.vehicles.length} vehicle${g.vehicles.length === 1 ? '' : 's'} in use`,
      h('a', { class: 'btn primary', href: '#/add' }, icon('plus'), 'Add vehicle')),
    g.vehicles.length ? h('div', { class: 'garage-cards' }, g.vehicles.map((c) => vehicleCard(c, next)))
      : emptyState('No vehicle in use', 'Add one, or restore one from the lists below.'),
    next ? null : h('div', { class: 'overview-grid' },
      h('section', {}, h('h2', {}, 'What is due'),
        g.due.length ? h('ul', { class: 'rows' }, g.due.map((d) => h('li', {}, h('a', { class: 'row', href: link(PAGE[d.kind] || 'schedule', null, d.vehicle) },
          h('i', { class: `dot dot-${d.state === 'overdue' ? 'critical' : 'advisory'}` }),
          h('span', { class: 'row-main' }, h('strong', {}, d.title), h('span', { class: 'muted' }, h('b', { class: 'whose' }, byId[d.vehicle] || d.vehicle), ` · ${d.state === 'overdue' ? 'Overdue' : 'Due soon'}${d.when ? ' · ' + d.when : ''}`))))))
          : h('p', { class: 'muted' }, 'Nothing is due on any vehicle.')),
      h('section', {}, h('h2', {}, 'Running costs'),
        g.costs.some((c) => c.total || c.finance) ? [h('div', { class: 'table-wrap' }, h('table', { class: 'table compact' },
          h('thead', {}, h('tr', {}, h('th', {}, 'Vehicles'), h('th', { class: 'num' }, 'This year'), h('th', { class: 'num' }, 'In all'), h('th', { class: 'num' }, 'Finance costs'))),
          h('tbody', {}, g.costs.map((c) => h('tr', {}, h('td', {}, c.vehicles.map((v) => byId[v] || v).join(', ')),
            h('td', { class: 'num' }, money(c.this_year, c.currency)), h('td', { class: 'num' }, money(c.total, c.currency)), h('td', { class: 'num' }, c.finance ? money(c.finance, c.currency) : '—')))))),
        g.costs.length > 1 ? h('p', { class: 'muted' }, 'One line per currency. Different currencies are never added up.') : null]
          : h('p', { class: 'muted' }, 'No costs logged yet.')),
      garageSettings(redraw),
      g.archived.length ? h('section', {}, h('h2', {}, 'Archived'), h('p', { class: 'muted' }, 'Kept to look things up. No changes and no alerts.'),
        h('ul', { class: 'rows put-away' }, g.archived.map((c) => h('li', {}, h('a', { class: 'row', href: link('garage', null, c.id) }, icon(vehicleIcon(c)),
          h('span', { class: 'row-main' }, h('strong', {}, c.name), h('span', { class: 'muted' }, `${c.title} · since ${fmt.date(c.archived)}`))),
        h('button', { class: 'btn small', type: 'button', onclick: restore(c.id, c.name) }, 'Restore'))))) : null,
      g.removed.length ? h('section', {}, h('h2', {}, 'Removed'), h('p', { class: 'muted' }, 'Out of the garage. The data is still in the trash folder.'),
        h('ul', { class: 'rows put-away' }, g.removed.map((r) => h('li', {}, h('div', { class: 'row' }, icon('trash'),
          h('span', { class: 'row-main' }, h('strong', {}, r.name), h('span', { class: 'muted' }, `${r.id} · removed ${fmt.date(r.removed)}`))),
        h('button', { class: 'btn small', type: 'button', onclick: restore(r.id, r.name) }, 'Restore'))))) : null));
}

function vehicleCard(c, next) {
  const { high = 0, medium = 0, open } = c.issues;
  const late = c.due.filter((d) => d.state === 'overdue').length;
  const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  return h('a', { class: 'garage-card', href: link(next || 'garage', null, c.id) },
    h('span', { class: 'garage-card-head' }, h('span', { class: 'garage-pic', style: c.paint ? { color: c.paint } : {} }, icon(vehicleIcon(c))),
      h('span', { class: 'row-main' }, h('strong', {}, c.name), h('span', { class: 'muted' }, [c.title !== c.name ? c.title : null, c.plate].filter(Boolean).join(' · ') || c.id))),
    c.error ? h('span', { class: 'form-error' }, 'Its vehicle pack can\'t be read.') : null,
    h('span', { class: 'garage-facts' },
      h('span', {}, h('b', {}, c.meter.text || '—'), h('span', { class: 'muted' }, c.meter.name)),
      h('span', {}, h('b', {}, h('i', { class: `dot dot-${high ? 'critical' : medium ? 'attention' : open ? 'advisory' : 'ok'}` }), open), h('span', { class: 'muted' }, open === 1 ? 'Open issue' : 'Open issues')),
      h('span', {}, h('b', {}, h('i', { class: `dot dot-${late ? 'critical' : c.due.length ? 'advisory' : 'ok'}` }), c.due.length), h('span', { class: 'muted' }, 'Due'))),
    c.due.length ? h('span', { class: 'muted garage-next' }, `${c.due[0].title}${c.due[0].when ? ` (${c.due[0].when})` : ''}${c.due.length > 1 ? `, and ${count(c.due.length - 1, 'more', 'more')}` : ''}`) : null);
}

function garageSettings(redraw) {
  const s = S.garage.settings;
  return h('section', {}, h('h2', {}, 'Units & country', h('button', { class: 'link small', type: 'button', onclick: async () => {
    try {
      const { countries } = await api('GET', '/api/setup');
      formModal({
        title: 'Units & country of the garage', values: s, fields: settingsFields(countries, 'car'),
        intro: 'These hold for every vehicle that has none of its own.',
        async onSubmit(v) {
          await api('PUT', '/api/settings', Object.fromEntries(Object.entries(v).filter(([k, x]) => x !== (s[k] || ''))));
          await loadGarage(); redraw(); toast('Saved');
        },
      });
    } catch (err) { toast(err.message, 'error'); }
  } }, 'Change')),
  h('dl', { class: 'facts' }, settingsRows(s, { car: true, fuel: true }).map(([k, x]) => [h('dt', {}, k), h('dd', {}, x)])),
  h('p', { class: 'muted' }, 'A vehicle can have its own, on its Vehicle page. ', h('a', { href: '/api/export', target: '_blank', rel: 'noopener' }, 'Export the whole garage')));
}

