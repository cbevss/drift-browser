/* Address bar with suggestions, and the toolbar state that follows the active tab. */

const Omni = {
  input: $('#address'),
  drop: $('#omni-drop'),
  chip: $('#site-chip'),
  items: [],
  sel: -1,
  typed: '',
  reqId: 0,

  focus() {
    this.input.focus();
    this.input.select();
  },

  display(tab) {
    if (document.activeElement === this.input) return;
    const url = tab?.url || '';
    const q = searchQueryOf(url);
    if (isInternal(url)) this.input.value = '';
    else if (q && D.settings.showQueryInAddressBar) this.input.value = q;
    else this.input.value = prettyUrl(url);
    this.renderChip(url, q);
  },

  renderChip(url, q) {
    const c = this.chip;
    c.className = 'chip';
    if (q || isInternal(url)) {
      // Searches (and Drift's own pages) wear the drift. badge.
      c.classList.add('brand');
      c.innerHTML = 'drift<i>.</i>';
      c.title = q ? `Searching with ${ENGINES[D.settings.searchEngine]?.name || 'Google'}` : 'Drift';
    } else if (url.startsWith('https:')) {
      c.innerHTML = icon('lock');
      c.classList.add('secure');
      c.title = 'Connection is secure';
    } else if (url.startsWith('file:')) {
      c.innerHTML = icon('folder');
      c.title = 'Local file';
    } else if (url.startsWith('http:')) {
      c.innerHTML = icon('unlock') + '<em>Not secure</em>';
      c.classList.add('insecure');
      c.title = 'Connection is not secure';
    } else {
      c.innerHTML = icon('info');
      c.title = '';
    }
  },

  async suggest() {
    const text = this.input.value;
    this.typed = text;
    if (!text.trim()) { this.hide(); return; }
    const id = ++this.reqId;
    const engine = ENGINES[D.settings.searchEngine] || ENGINES.google;
    const base = [{ kind: 'search', text, label: text, sub: `${engine.name} search` }];
    const direct = toUrl(text);
    if (direct && !direct.startsWith(engine.url)) base.unshift({ kind: 'url', url: direct, label: prettyUrl(direct), sub: 'Go to address' });
    this.render(base);
    // Open the connection now so the page starts loading the instant Enter is pressed.
    window.drift.preconnect(direct && !direct.startsWith(engine.url) ? direct : engine.url);
    const { local = [], site, siteIcon, remote = [] } = await window.drift.suggest(text);
    if (id !== this.reqId || document.activeElement !== this.input) return;
    const items = [...base];
    // Straight to the site ("you" -> youtube.com), unless the typed text already is that address.
    if (site && !(direct && hostLabel(direct) === site)) items.push({ kind: 'site', url: 'https://' + site + '/', label: site, sub: '', icon: siteIcon || `https://${site}/favicon.ico` });
    for (const l of local) {
      const title = l.title && l.title !== l.url ? l.title : hostLabel(l.url);
      items.push({ kind: l.kind, url: l.url, label: title, sub: hostLabel(l.url), icon: l.icon });
    }
    const seen = new Set([text.trim().toLowerCase()]);
    for (const r of remote) {
      if (items.length >= 9) break;
      if (seen.has(r.toLowerCase())) continue;
      seen.add(r.toLowerCase());
      items.push({ kind: 'search', text: r, label: r, sub: '' });
    }
    this.render(items);
    const top = items.find((it) => it.url);
    if (top && (top.kind === 'bookmark' || top.kind === 'history')) window.drift.preconnect(top.url);
  },

  render(items) {
    this.items = items;
    this.sel = -1;
    this.drop.innerHTML = items.map((it, i) => {
      const lead = it.kind === 'search' ? `<span class="fav">${icon('search')}</span>`
        : it.kind === 'url' ? `<span class="fav">${icon('globe')}</span>`
          : faviconHtml(it.url, it.icon);
      const tag = it.kind === 'bookmark' ? `<span class="tagpill">${icon('star')}</span>` : it.kind === 'history' ? `<span class="tagpill">${icon('history')}</span>` : '';
      return `<div class="sug" data-i="${i}">${lead}<span class="sug-label">${highlight(it.label, this.typed)}</span><span class="sug-sub">${esc(it.sub)}</span>${tag}</div>`;
    }).join('');
    this.drop.hidden = !items.length;
    this.drop.classList.toggle('show', !!items.length);
  },

  move(d) {
    if (!this.items.length) return;
    const n = this.items.length;
    this.sel += d;
    if (this.sel >= n) this.sel = -1;
    else if (this.sel < -1) this.sel = n - 1;
    $$('.sug', this.drop).forEach((n, i) => n.classList.toggle('sel', i === this.sel));
    const it = this.items[this.sel];
    this.input.value = it ? (it.kind === 'search' ? it.text : it.url) : this.typed;
  },

  go(it) {
    this.hide();
    const engine = ENGINES[D.settings.searchEngine] || ENGINES.google;
    const url = !it ? toUrl(this.input.value) : it.kind === 'search' ? engine.url + encodeURIComponent(it.text) : it.url;
    if (!url) return;
    this.input.blur();
    navigateTab(Tabs.active, url).then(updateToolbar);
  },

  hide() {
    this.drop.hidden = true;
    this.drop.classList.remove('show');
    this.items = [];
    this.reqId++;
  },
};

function prettyUrl(url) {
  if (!url) return '';
  try {
    const u = new URL(url);
    if (u.protocol === 'file:') return decodeURIComponent(u.pathname.replace(/^\//, '')).replace(/\//g, '\\');
    return decodeURI(url);
  } catch { return url; }
}

function hostLabel(url) {
  try { const u = new URL(url); return u.protocol === 'file:' ? prettyUrl(url) : u.hostname.replace(/^www\./, ''); } catch { return url; }
}

function highlight(text, needle) {
  const t = esc(text);
  const n = needle.trim();
  if (!n) return t;
  const i = text.toLowerCase().indexOf(n.toLowerCase());
  if (i < 0) return t;
  return esc(text.slice(0, i)) + '<mark>' + esc(text.slice(i, i + n.length)) + '</mark>' + esc(text.slice(i + n.length));
}

const debouncedSuggest = debounce(() => Omni.suggest(), 90);
Omni.input.addEventListener('input', debouncedSuggest);
Omni.input.addEventListener('focus', () => {
  // Show the full URL while editing, even if the bar was showing a search query.
  const t = Tabs.active;
  if (t && !isInternal(t.url) && searchQueryOf(t.url) == null) Omni.input.value = prettyUrl(t.url);
  Omni.input.select();
  $('#omnibox').classList.add('focused');
  window.drift.preconnect((ENGINES[D.settings.searchEngine] || ENGINES.google).url);
});
Omni.input.addEventListener('blur', () => {
  $('#omnibox').classList.remove('focused');
  setTimeout(() => { Omni.hide(); Omni.display(Tabs.active); }, 120);
});
Omni.input.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') { e.preventDefault(); Omni.move(1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); Omni.move(-1); }
  else if (e.key === 'Escape') { Omni.hide(); Omni.input.blur(); Tabs.active?.view?.focus(); }
  else if (e.key === 'Enter' && e.altKey) {
    e.preventDefault();
    const url = toUrl(Omni.input.value);
    Omni.hide();
    if (url) createTab(url, { openerIndex: Tabs.list.indexOf(Tabs.active) });
  }
});
$('#address-form').addEventListener('submit', (e) => {
  e.preventDefault();
  Omni.go(Omni.sel >= 0 ? Omni.items[Omni.sel] : null);
});
Omni.drop.addEventListener('mouseover', (e) => {
  const it = Omni.items[+e.target.closest('.sug')?.dataset.i];
  if (it?.url) window.drift.preconnect(it.url);
});
Omni.drop.addEventListener('mousedown', (e) => {
  const n = e.target.closest('.sug');
  if (!n) return;
  e.preventDefault();
  Omni.go(Omni.items[+n.dataset.i]);
});

/* ---------- toolbar state ---------- */
const progressEl = $('#progress');
function updateToolbar() {
  const t = Tabs.active;
  if (!t) return;
  const v = t.view;
  Omni.display(t);
  $('#back').disabled = !t.ready || !v.canGoBack();
  $('#forward').disabled = !t.ready || !v.canGoForward();
  const reload = $('#reload');
  reload.classList.toggle('loading', t.loading);
  reload.innerHTML = icon(t.loading ? 'stop' : 'reload');
  reload.title = t.loading ? 'Stop (Esc)' : 'Reload (Ctrl+R)';
  progressEl.classList.toggle('active', t.loading);
  if (!t.loading && progressEl.dataset.was === '1') {
    progressEl.classList.add('done');
    setTimeout(() => progressEl.classList.remove('done'), 450);
  }
  progressEl.dataset.was = t.loading ? '1' : '0';

  const zoom = $('#zoom-label');
  zoom.hidden = t.zoom === 0;
  zoom.textContent = Math.round(Math.pow(1.2, t.zoom) * 100) + '%';

  const star = $('#star');
  const marked = isBookmarked(t.url);
  star.classList.toggle('on', marked);
  star.hidden = isInternal(t.url);
  star.title = marked ? 'Edit bookmark (Ctrl+D)' : 'Bookmark this page (Ctrl+D)';

  const fileBtn = $('#open-in-slate');
  fileBtn.hidden = !t.url.startsWith('file:') || isInternal(t.url);
  fileBtn.title = `Show this file in ${fileManagerName()}`;
  Price.updateButton(t);
  Autofill.update();
  Shield.updateBadge();
}
