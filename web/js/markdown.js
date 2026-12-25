// Shows markdown that other people wrote (vehicle packs, uploaded documents), so none of it is trusted.
// Two layers: the renderer drops raw HTML, images and any link that is not plain http(s); then the result is
// rebuilt from a short list of allowed elements. The page's Content Security Policy is a third.
import { Marked } from 'marked';
import { link } from './state.js';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const WEB = /^https?:\/\//i;
const ARTICLE = /^(?:knowledge\/)?([a-z0-9][a-z0-9-]*)\.md(?:#.*)?$/i;

const make = (articles) => new Marked({
  gfm: true,
  renderer: {
    html() { return ''; },
    image(token) { return token.text ? `[${esc(token.text)}]` : ''; },
    link(token) {
      const text = this.parser.parseInline(token.tokens);
      const href = String(token.href || '').trim();
      const local = articles && href.match(ARTICLE);
      if (local) return `<a href="${link('knowledge', local[1].toLowerCase())}">${text}</a>`;
      if (!WEB.test(href)) return text;
      return `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer nofollow">${text}</a>`;
    },
  },
});
const pack = make(true), plain = make(false);

/** Markdown to HTML text. Exported for the tests; pages use renderMarkdown(). */
export const toHtml = (text, { articles = false } = {}) => (articles ? pack : plain).parse(String(text ?? ''));

const ALLOWED = new Set(('A P BR HR H1 H2 H3 H4 H5 H6 STRONG EM DEL CODE PRE BLOCKQUOTE UL OL LI TABLE THEAD TBODY TR TH TD INPUT').split(' '));

function clean(node, out) {
  for (const kid of [...node.childNodes]) {
    if (kid.nodeType === Node.TEXT_NODE) { out.append(kid.nodeValue); continue; }
    if (kid.nodeType !== Node.ELEMENT_NODE || !ALLOWED.has(kid.tagName)) continue;
    const el = document.createElement(kid.tagName);
    if (kid.tagName === 'A') {
      const href = kid.getAttribute('href') || '';
      if (/^#\/v\/[a-z0-9-]+\/knowledge\/[a-z0-9-]+$/.test(href)) el.setAttribute('href', href);
      else if (WEB.test(href)) { el.setAttribute('href', href); el.target = '_blank'; el.rel = 'noopener noreferrer nofollow'; }
    } else if (kid.tagName === 'INPUT') {            // task lists: a tick that can't be changed
      el.type = 'checkbox'; el.disabled = true; el.checked = kid.hasAttribute('checked');
    } else if (kid.tagName === 'TH' || kid.tagName === 'TD') {
      const align = kid.getAttribute('align');
      if (['left', 'right', 'center'].includes(align)) el.style.textAlign = align;
    } else if (kid.tagName === 'OL') {
      const start = Number(kid.getAttribute('start'));
      if (Number.isInteger(start) && start > 0) el.start = start;
    }
    clean(kid, el);
    out.append(el);
  }
  return out;
}

export function renderMarkdown(host, text, options) {
  const doc = new DOMParser().parseFromString(toHtml(text, options), 'text/html');   // inert: nothing in it runs or loads
  host.replaceChildren(clean(doc.body, document.createDocumentFragment()));
  return host;
}
