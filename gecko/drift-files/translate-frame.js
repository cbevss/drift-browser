// Drift's page translator, page side (a frame script, loaded into every tab).
// Splits the page into blocks of text, hands them to Drift (which works out each block's
// language and translates it), and puts the translations in. Every block is translated from
// its own language, so pages mixing languages come out whole.
(() => {
const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION', 'CODE', 'PRE', 'KBD', 'SAMP', 'SVG', 'MATH', 'CANVAS', 'IFRAME', 'TEMPLATE']);
const MAX = 4000; // characters per block


let state = null; // for the current page only

function fresh() {
  const doc = content.document;
  if (!state || state.doc !== doc) state = { doc, units: new Map(), seen: new WeakSet(), nextId: 1, active: false, observer: null, pending: null };
  return state;
}

// inline-block bits (icons, footnote marks) stay part of the sentence around them.
const isInline = (el) => { const d = content.getComputedStyle(el)?.display || 'inline'; return d.startsWith('inline') || d === 'contents' || d.startsWith('ruby'); };
function skipped(el) {
  for (let e = el; e; e = e.parentElement) {
    if (SKIP.has(e.tagName?.toUpperCase()) || e.isContentEditable || e.getAttribute?.('translate') === 'no' || e.classList?.contains('notranslate')) return true;
  }
  return false;
}
function insideTranslated(s, el) {
  for (let e = el; e; e = e.parentElement) if (s.seen.has(e)) return true;
  return false;
}
function add(s, units, kind, node, source, text, map) {
  const id = s.nextId++;
  s.units.set(id, { kind, node, map, original: kind === 'html' ? [...node.childNodes] : source });
  units.push({ id, html: kind === 'html', source, text: text.slice(0, 600) });
}

// Markup is reduced to bare numbered <b> tags before translating (long links and attributes
// confuse the translator and leave words untranslated), then rebuilt from the real elements.
const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function simplify(el, map) {
  let out = '';
  for (const n of el.childNodes) {
    if (n.nodeType === 3) out += esc(n.nodeValue);
    else if (n.nodeType === 1) {
      const i = map.length; map.push(n);
      out += SKIP.has(n.tagName.toUpperCase()) || n.getAttribute('translate') === 'no' || n.classList.contains('notranslate')
        ? `<b id="d${i}" data-keep="1"></b>` : `<b id="d${i}">${simplify(n, map)}</b>`;
    }
  }
  return out;
}
function rebuild(doc, node, map, used) {
  const parts = [];
  for (const n of node.childNodes) {
    if (n.nodeType === 3) parts.push(doc.createTextNode(n.nodeValue));
    else if (n.nodeType === 1) {
      const i = /^d(\d+)$/.exec(n.id || '')?.[1];
      const orig = i != null ? map[+i] : null;
      if (!orig || used.has(orig)) { parts.push(...rebuild(doc, n, map, used)); continue; }
      used.add(orig);
      if (orig.childNodes.length && n.hasAttribute('data-keep')) { parts.push(orig.cloneNode(true)); continue; }
      const copy = orig.cloneNode(false);
      copy.append(...rebuild(doc, n, map, used));
      parts.push(copy);
    }
  }
  return parts;
}

// Blocks: the nearest non-inline ancestor of each piece of text. A block that holds other
// blocks has its own loose text translated piece by piece instead, so nothing is done twice.
function collect(s, root) {
  if (!root || skipped(root)) return [];
  const walker = s.doc.createTreeWalker(root, 4 /* SHOW_TEXT */);
  const blocks = new Set();
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    if (!t.nodeValue.trim() || !/\p{L}/u.test(t.nodeValue)) continue;
    let el = t.parentElement;
    if (!el || skipped(el)) continue;
    while (el.parentElement && el !== root && isInline(el)) el = el.parentElement;
    if (!insideTranslated(s, el)) blocks.add(el);
  }
  const units = [];
  for (const el of blocks) {
    let holdsBlock = false;
    for (const other of blocks) if (other !== el && el.contains(other)) { holdsBlock = true; break; }
    if (!holdsBlock && el.textContent.length <= MAX) {
      const map = [];
      add(s, units, 'html', el, simplify(el, map), el.textContent, map);
      s.seen.add(el);
    } else {
      for (const t of el.childNodes) {
        if (t.nodeType === 3 && t.nodeValue.trim() && /\p{L}/u.test(t.nodeValue) && !s.seen.has(t)) {
          add(s, units, 'text', t, t.nodeValue, t.nodeValue);
          s.seen.add(t);
        }
      }
    }
  }
  return units;
}

// New content (infinite scroll, opened menus, chat): translate it too.
function watch(s) {
  if (!s.active || !s.doc.body) return;
  if (!s.observer) {
    s.observer = new content.MutationObserver((records) => {
      const roots = new Set();
      for (const r of records) for (const n of r.addedNodes) {
        const el = n.nodeType === 1 ? n : n.parentElement;
        if (el && !insideTranslated(s, el)) roots.add(el);
      }
      if (!roots.size) return;
      content.clearTimeout(s.pending);
      s.pending = content.setTimeout(() => {
        const units = [];
        for (const root of roots) if (root.isConnected) units.push(...collect(s, root));
        if (units.length) sendAsyncMessage('Drift:Units', { req: 0, units });
      }, 400);
    });
  }
  s.observer.observe(s.doc.body, { childList: true, subtree: true });
}

addMessageListener('Drift:Collect', ({ data }) => {
  const s = fresh();
  s.active = true;
  let units = [];
  try { units = collect(s, s.doc.body); } catch (e) { Cu.reportError(e); }
  watch(s);
  sendAsyncMessage('Drift:Units', { req: data.req, units });
});

addMessageListener('Drift:Apply', ({ data }) => {
  const s = fresh();
  if (!s.active) return;
  s.observer?.disconnect();
  for (const { id, out } of data) {
    const u = s.units.get(id);
    if (!u || !u.node.isConnected) continue;
    try {
      if (u.kind === 'html') {
        u.dir = u.node.getAttribute('dir');
        const tpl = s.doc.createElement('template');
        tpl.innerHTML = out;
        u.node.replaceChildren(...rebuild(s.doc, tpl.content, u.map, new Set()));
        u.node.setAttribute('dir', 'auto'); // e.g. Arabic translated to English reads left to right
      } else u.node.nodeValue = out;
      u.done = true;
    } catch {}
  }
  watch(s);
});

addMessageListener('Drift:Restore', () => {
  const s = fresh();
  s.active = false;
  s.observer?.disconnect();
  s.observer = null;
  for (const u of s.units.values()) {
    if (!u.done || !u.node.isConnected) continue;
    if (u.kind === 'html') {
      u.node.replaceChildren(...u.original); // the page's own nodes, with their listeners
      if (u.dir === null) u.node.removeAttribute('dir'); else u.node.setAttribute('dir', u.dir);
    } else u.node.nodeValue = u.original;
  }
  state = null;
});
})();
