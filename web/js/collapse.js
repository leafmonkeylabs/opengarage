// Collapsible panels everywhere: every page section, card and side panel with a heading gets a chevron.
// Click the heading (or the chevron) to fold it away; the choice is remembered in this browser.
import { svg } from './ui.js';

const KEY = 'collapsed-panels';
const closed = new Set(JSON.parse(localStorage.getItem(KEY) || '[]'));
const save = () => localStorage.setItem(KEY, JSON.stringify([...closed]));

// heading selector → the element that folds (its parent)
const HEADS = [
  '.page section > h2:first-child',
  '.page .card > h3:first-child',
  '.detail-body > section > h3:first-child',
  '.detail-body > .card > h3:first-child',
  '.panel-head:first-child',
];

function label(head) {
  const own = [...head.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join(' ').trim();
  return own || head.querySelector('h2, h3, strong')?.textContent.trim() || head.textContent.trim().slice(0, 40);
}

function chevron() {
  const el = svg('svg', { viewBox: '0 0 24 24', class: 'icon', 'aria-hidden': 'true' });
  el.append(svg('path', { d: 'M7.4 8.6L12 13.2l4.6-4.6L18 10l-6 6-6-6z', fill: 'currentColor' }));
  return el;
}

function setup(head) {
  const box = head.parentElement;
  const view = document.querySelector('#v-page:not([hidden])')?.dataset.view || 'garage';
  // the garage's side panels keep one state whatever part they show
  const sidePanel = head.classList.contains('panel-head') ? box.closest('.g-left, .g-right') : null;
  const side = sidePanel ? (sidePanel.classList.contains('g-left') ? 'left' : 'right') : null;
  const id = side ? `garage|side:${side}` : `${view}|${label(head)}`;
  head.dataset.collapsible = '1';
  head.classList.add('fold-head');
  box.classList.add('foldable');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'fold-btn';
  btn.append(chevron());
  const apply = (fold) => {
    box.classList.toggle('is-folded', fold);
    sidePanel?.classList.toggle('is-folded', fold);
    btn.setAttribute('aria-expanded', String(!fold));
    btn.setAttribute('aria-label', `${fold ? 'Expand' : 'Collapse'} ${label(head)}`);
  };
  const toggle = () => {
    const fold = !box.classList.contains('is-folded');
    if (fold) closed.add(id); else closed.delete(id);
    save();
    apply(fold);
    if (!fold) window.dispatchEvent(new Event('resize'));       // let charts and the 3D view re-measure
  };
  btn.addEventListener('click', (e) => { e.stopPropagation(); toggle(); });
  head.addEventListener('click', (e) => {
    if (e.target.closest('button, a, input, select, label, textarea') && !e.target.closest('.fold-btn')) return;
    toggle();
  });
  head.append(btn);
  apply(closed.has(id));
}

export function enhance(root = document.querySelector('main')) {
  for (const sel of HEADS) {
    for (const head of root.querySelectorAll(sel)) {
      if (!head.dataset.collapsible) setup(head);
    }
  }
}

/** Watch the main area so panels added by any page, now or later, become collapsible. */
export function watchCollapsibles() {
  const main = document.querySelector('main');
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; enhance(main); });
  }).observe(main, { childList: true, subtree: true });
  enhance(main);
}
