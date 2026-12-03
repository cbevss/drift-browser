/* Tabs: webview lifecycle, sleeping tabs, tab strip, page context menu. */

const Tabs = {
  list: [],
  active: null,
  closed: [],
  seq: 1,
  strip: $('#tabs'),
  views: $('#views'),
};

/* ---------- URL helpers ---------- */
/** `intro` plays the launch animation (only used for the first page Drift shows). */
function startUrl(intro = false) {
  const s = D.settings;
  const quick = s.newTabQuickLinks ? D.bookmarks.slice(0, 8).map((b) => ({ u: b.url, t: b.title, i: b.icon })) : [];
  const cfg = { e: s.searchEngine, a: s.accent, n: s.animations && !(D.game.active && s.gameModeNoAnimations && !D.focused), c: s.newTabClock, q: quick, ql: s.newTabQuickLinks, i: intro || undefined };
  return `${D.START_URL}#${encodeURIComponent(JSON.stringify(cfg))}`;
}

function homeUrl() {
  return D.settings.homePage ? toUrl(D.settings.homePage) : startUrl();
}

function toUrl(input) {
  const text = input.trim();
  if (!text) return null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text) || /^(about|data|view-source|mailto):/i.test(text)) return text;
  if (/^[a-z]:[\\/]/i.test(text) || text.startsWith('\\\\')) return 'file:///' + text.replace(/\\/g, '/').replace(/^\/+/, '');
  if (/^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?(\/.*)?$/i.test(text)) return 'http://' + text;
  if (!/\s/.test(text) && /^[^\s/?#]+\.[a-z]{2,}(:\d+)?([/?#].*)?$/i.test(text)) return 'https://' + text;
  const engine = ENGINES[D.settings.searchEngine] || ENGINES.google;
  return engine.url + encodeURIComponent(text);
}

/* ---------- creating tabs ---------- */
function createTab(url, opts = {}) {
  const { background = false, pinned = false, asleep = false, title, iconUrl, index, openerIndex } = opts;
  const tab = {
    id: Tabs.seq++, url: url || startUrl(), title: title || 'New Tab', icon: iconUrl || '',
    loading: false, ready: false, zoom: 0, pinned, muted: false, audible: false,
    asleep, lastActive: Date.now(), blocked: 0, wcId: null, product: null, view: null, pendingUrl: null,
  };
  tab.el = document.createElement('div');
  tab.el.className = 'tab entering' + (pinned ? ' pinned' : '');
  tab.el.draggable = true;
  tab.el.setAttribute('role', 'tab');
  tab.el.innerHTML = `
    <span class="tab-ic"><img alt=""><i class="spinner"></i><b class="letter"></b></span>
    <span class="tab-title"></span>
    <button class="tab-audio" title="Mute tab" hidden></button>
    <button class="tab-close" title="Close tab (Ctrl+W)" aria-label="Close tab">${icon('x')}</button>`;

  let pos = index ?? (openerIndex != null ? openerIndex + 1 : Tabs.list.length);
  if (!pinned) pos = Math.max(pos, Tabs.list.filter((t) => t.pinned).length);
  Tabs.list.splice(pos, 0, tab);
  const after = Tabs.list[pos + 1];
  Tabs.strip.insertBefore(tab.el, after ? after.el : null);
  requestAnimationFrame(() => requestAnimationFrame(() => tab.el.classList.remove('entering')));

  bindTabEl(tab);
  if (!asleep) makeView(tab, tab.url);
  renderTab(tab);
  if (!opts.noActivate && (!background || !Tabs.active)) activateTab(tab);
  tabsChanged();
  return tab;
}

function makeView(tab, url) {
  const view = document.createElement('webview');
  view.setAttribute('allowpopups', '');
  view.setAttribute('src', url);
  tab.view = view;
  tab.ready = false;
  tab.asleep = false;
  if (tab === Tabs.active) view.classList.add('active');
  Tabs.views.appendChild(view);

  view.addEventListener('dom-ready', () => {
    const first = !tab.ready;
    tab.ready = true;
    tab.wcId = view.getWebContentsId();
    if (first) {
      if (tab.muted) view.setAudioMuted(true);
      if (tab.zoom) view.setZoomLevel(tab.zoom);
    }
    if (tab.pendingUrl) {
      const u = tab.pendingUrl;
      tab.pendingUrl = null;
      view.loadURL(u).catch(() => {});
    }
    decoratePage(tab);
    if (tab === Tabs.active) updateToolbar();
  });
  view.addEventListener('did-start-loading', () => {
    tab.loading = true;
    renderTab(tab);
    if (tab === Tabs.active) updateToolbar();
  });
  view.addEventListener('did-stop-loading', () => {
    tab.loading = false;
    renderTab(tab);
    if (tab === Tabs.active) updateToolbar();
    Price.detect(tab);
    probeFavicon(tab);
  });
  const onNav = (e) => {
    if (e.isMainFrame === false) return;
    const newDoc = e.type === 'did-navigate';
    const prevHost = hostOf(tab.url);
    tab.url = e.url;
    if (newDoc) {
      tab.blocked = 0;
      tab.product = null;
      tab.af = null;
      tab.afSkip = null;
      tab.afFrame = null;
      // New site → drop the old site's icon so the tab never shows the wrong one.
      if (hostOf(e.url) !== prevHost) tab.icon = '';
      renderTab(tab);
    }
    if (!isInternal(e.url)) D.addHistory({ url: e.url, title: tab.title !== 'New Tab' ? tab.title : '', icon: tab.icon });
    if (!newDoc) decoratePage(tab);
    if (tab === Tabs.active) updateToolbar();
    tabsChanged();
  };
  view.addEventListener('did-navigate', onNav);
  view.addEventListener('did-navigate-in-page', onNav);
  view.addEventListener('page-title-updated', (e) => {
    tab.title = e.title || hostOf(tab.url) || tab.url;
    renderTab(tab);
    if (tab === Tabs.active) document.title = `${tab.title} — Drift`;
    if (!isInternal(tab.url)) D.addHistory({ url: tab.url, title: tab.title, icon: tab.icon });
    tabsChanged();
  });
  view.addEventListener('page-favicon-updated', (e) => {
    const ic = e.favicons?.[0];
    if (ic && ic !== tab.icon) { tab.icon = ic; renderTab(tab); tabsChanged(); }
  });
  view.addEventListener('did-fail-load', async (e) => {
    if (!e.isMainFrame || e.errorCode === -3) return;
    if (await openIfFolder(e.validatedURL)) {
      if (view.canGoBack()) view.goBack(); else view.loadURL(startUrl()).catch(() => {});
      return;
    }
    const fallback = await window.drift.httpsFallback(e.validatedURL);
    if (fallback) { view.loadURL(fallback).catch(() => {}); return; }
    const q = new URLSearchParams({ msg: e.errorDescription || 'Unknown error', code: e.errorCode, url: e.validatedURL || '', a: D.settings.accent });
    view.loadURL(`${D.ERROR_URL}?${q}`).catch(() => {});
  });
  view.addEventListener('media-started-playing', () => { tab.audible = true; renderTab(tab); });
  view.addEventListener('media-paused', () => { tab.audible = false; renderTab(tab); });
  view.addEventListener('context-menu', (e) => pageContextMenu(tab, e.params));
  view.addEventListener('found-in-page', (e) => Find.onResult(tab, e.result));
  view.addEventListener('update-target-url', (e) => { if (tab === Tabs.active) showStatus(e.url); });
  view.addEventListener('enter-html-full-screen', () => document.body.classList.add('page-fullscreen'));
  view.addEventListener('leave-html-full-screen', () => document.body.classList.remove('page-fullscreen'));
  view.addEventListener('render-process-gone', (e) => {
    if (e.details?.reason === 'clean-exit') return;
    toast(`"${tab.title}" crashed`, { icon: 'info', action: 'Reload', onAction: () => view.reload() });
  });
  return view;
}

/* ---------- tab strip element ---------- */
function bindTabEl(tab) {
  const el = tab.el;
  el.addEventListener('mousedown', (e) => {
    if (e.button === 1) { e.preventDefault(); closeTab(tab); return; }
    if (e.button === 0 && !e.target.closest('button')) activateTab(tab);
  });
  el.querySelector('.tab-close').addEventListener('click', (e) => { e.stopPropagation(); closeTab(tab); });
  el.querySelector('.tab-audio').addEventListener('click', (e) => { e.stopPropagation(); toggleMute(tab); });
  el.addEventListener('contextmenu', (e) => { e.preventDefault(); tabContextMenu(tab, e.clientX, e.clientY); });
  el.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) togglePin(tab); });

  // Drag to reorder
  el.addEventListener('dragstart', (e) => {
    Tabs.dragging = tab;
    el.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/uri-list', tab.url);
  });
  el.addEventListener('dragend', () => { el.classList.remove('dragging'); Tabs.dragging = null; tabsChanged(); });
  el.addEventListener('dragover', (e) => {
    const src = Tabs.dragging;
    if (!src || src === tab || src.pinned !== tab.pinned) return;
    e.preventDefault();
    const r = el.getBoundingClientRect();
    const before = e.clientX < r.left + r.width / 2;
    const from = Tabs.list.indexOf(src);
    Tabs.list.splice(from, 1);
    let to = Tabs.list.indexOf(tab) + (before ? 0 : 1);
    Tabs.list.splice(to, 0, src);
    Tabs.strip.insertBefore(src.el, before ? el : el.nextSibling);
  });
}

function renderTab(tab) {
  const el = tab.el;
  el.classList.toggle('loading', tab.loading);
  el.classList.toggle('asleep', tab.asleep);
  el.classList.toggle('pinned', tab.pinned);
  el.classList.toggle('audible', tab.audible || tab.muted);
  el.title = tab.title + (tab.asleep ? ' (sleeping — frees memory)' : '');
  el.querySelector('.tab-title').textContent = tab.title;
  const img = el.querySelector('.tab-ic img');
  const letter = el.querySelector('.tab-ic .letter');
  letter.textContent = tab.url.startsWith('file:') ? 'F' : (hostOf(tab.url) || '?').slice(0, 1).toUpperCase();
  // Drift's own pages wear the Drift icon; websites wear their favicon (letter tile if they have none).
  const want = isInternal(tab.url) ? D.ICON : tab.icon;
  el.classList.toggle('internal', isInternal(tab.url));
  if (want && img.getAttribute('src') !== want) {
    img.onload = () => { el.classList.add('has-icon'); swapIn(img); };
    img.onerror = () => el.classList.remove('has-icon');
    img.src = want;
  } else if (!want) { img.removeAttribute('src'); el.classList.remove('has-icon'); }
  const audio = el.querySelector('.tab-audio');
  audio.hidden = !(tab.audible || tab.muted);
  audio.innerHTML = icon(tab.muted ? 'mute' : 'volume');
  audio.title = tab.muted ? 'Unmute tab' : 'Mute tab';
}

function swapIn(img) {
  if (!animOn()) return;
  img.classList.remove('swap');
  void img.offsetWidth;
  img.classList.add('swap');
}

/** Sites that never announce a favicon often still serve /favicon.ico — try it before falling back to a letter. */
function probeFavicon(tab) {
  if (tab.icon || !/^https?:/.test(tab.url)) return;
  let origin;
  try { origin = new URL(tab.url).origin; } catch { return; }
  const forUrl = tab.url;
  const probe = new Image();
  probe.onload = () => {
    if (tab.url !== forUrl || tab.icon || probe.naturalWidth < 2) return;
    tab.icon = `${origin}/favicon.ico`;
    renderTab(tab);
    tabsChanged();
  };
  probe.src = `${origin}/favicon.ico`;
}

/* ---------- activation, closing ---------- */
function activateTab(tab) {
  if (!tab) return;
  const prev = Tabs.active;
  if (prev && prev !== tab) {
    prev.el.classList.remove('active');
    prev.view?.classList.remove('active');
    prev.lastActive = Date.now();
    if (prev.view && Find.open) prev.view.stopFindInPage('clearSelection');
  }
  Tabs.active = tab;
  tab.lastActive = Date.now();
  tab.el.classList.add('active');
  tab.el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: animOn() ? 'smooth' : 'auto' });
  if (tab.asleep) wakeTab(tab);
  tab.view.classList.add('active');
  document.title = tab.title === 'New Tab' ? 'Drift' : `${tab.title} — Drift`;
  Find.close();
  showStatus('');
  updateToolbar();
  if (isInternal(tab.url) && !tab.url.startsWith(D.ERROR_URL)) setTimeout(() => Omni.focus(), 0);
  else tab.view.focus();
  tabsChanged();
}

function closeTab(tab, { remember = true } = {}) {
  const idx = Tabs.list.indexOf(tab);
  if (idx === -1) return;
  if (remember && !isInternal(tab.url)) {
    Tabs.closed.push({ url: tab.url, title: tab.title, icon: tab.icon, index: idx, pinned: tab.pinned });
    if (Tabs.closed.length > 25) Tabs.closed.shift();
  }
  Tabs.list.splice(idx, 1);
  tab.view?.remove();
  tab.view = null;
  const el = tab.el;
  el.classList.add('leaving');
  setTimeout(() => el.remove(), animOn() ? 200 : 0);
  if (Tabs.list.length === 0) { createTab(); return; }
  if (tab === Tabs.active) {
    Tabs.active = null;
    activateTab(Tabs.list[Math.min(idx, Tabs.list.length - 1)]);
  }
  tabsChanged();
}

function reopenClosedTab() {
  const t = Tabs.closed.pop();
  if (!t) return;
  createTab(t.url, { index: Math.min(t.index, Tabs.list.length), title: t.title, iconUrl: t.icon, pinned: t.pinned });
}

function cycleTab(dir) {
  if (Tabs.list.length < 2) return;
  const i = Tabs.list.indexOf(Tabs.active);
  activateTab(Tabs.list[(i + dir + Tabs.list.length) % Tabs.list.length]);
}

/* ---------- sleeping tabs ---------- */
function sleepTab(tab) {
  if (tab === Tabs.active || tab.asleep || !tab.view) return false;
  tab.view.remove();
  tab.view = null;
  tab.asleep = true;
  tab.ready = false;
  tab.loading = false;
  tab.audible = false;
  tab.wcId = null;
  renderTab(tab);
  return true;
}

function wakeTab(tab) {
  makeView(tab, tab.url);
  renderTab(tab);
}

function sleepInactiveTabs({ all = false } = {}) {
  let n = 0;
  const limit = (D.settings.sleepAfterMinutes || 15) * 60000;
  for (const t of Tabs.list) {
    if (t === Tabs.active || t.asleep || (t.audible && !t.muted)) continue;
    if (all || Date.now() - t.lastActive > limit) n += sleepTab(t) ? 1 : 0;
  }
  return n;
}

setInterval(() => {
  if (D.settings.sleepingTabs) sleepInactiveTabs();
}, 60000);

/* ---------- tab actions ---------- */
function toggleMute(tab) {
  tab.muted = !tab.muted;
  tab.view?.setAudioMuted(tab.muted);
  renderTab(tab);
}

function togglePin(tab) {
  tab.pinned = !tab.pinned;
  const i = Tabs.list.indexOf(tab);
  Tabs.list.splice(i, 1);
  const pinnedCount = Tabs.list.filter((t) => t.pinned).length;
  const to = tab.pinned ? pinnedCount : pinnedCount;
  Tabs.list.splice(to, 0, tab);
  const next = Tabs.list[to + 1];
  Tabs.strip.insertBefore(tab.el, next ? next.el : null);
  renderTab(tab);
  tabsChanged();
}

function tabContextMenu(tab, x, y) {
  const i = Tabs.list.indexOf(tab);
  Menu.open([
    { label: 'New tab to the right', icon: 'plus', run: () => createTab(undefined, { openerIndex: i }) },
    '-',
    { label: 'Reload', icon: 'reload', run: () => (tab.asleep ? activateTab(tab) : tab.view.reload()) },
    { label: 'Duplicate', icon: 'duplicate', run: () => createTab(tab.url, { openerIndex: i, title: tab.title, iconUrl: tab.icon }) },
    { label: tab.pinned ? 'Unpin tab' : 'Pin tab', icon: 'pin', run: () => togglePin(tab) },
    { label: tab.muted ? 'Unmute site' : 'Mute site', icon: tab.muted ? 'volume' : 'mute', run: () => toggleMute(tab) },
    { label: 'Sleep tab', icon: 'moon', disabled: tab === Tabs.active || tab.asleep, run: () => { sleepTab(tab); toast('Tab is sleeping — memory freed', { icon: 'moon' }); } },
    { label: isBookmarked(tab.url) ? 'Remove bookmark' : 'Bookmark tab', icon: 'star', run: () => toggleBookmark(tab) },
    { label: 'Copy link', icon: 'link', run: () => window.drift.copy(tab.url) },
    '-',
    { label: 'Close tab', icon: 'x', hint: 'Ctrl+W', run: () => closeTab(tab) },
    { label: 'Close other tabs', disabled: Tabs.list.length < 2, run: () => Tabs.list.filter((t) => t !== tab && !t.pinned).forEach((t) => closeTab(t)) },
    { label: 'Close tabs to the right', disabled: i === Tabs.list.length - 1, run: () => Tabs.list.slice(i + 1).filter((t) => !t.pinned).forEach((t) => closeTab(t)) },
    { label: 'Reopen closed tab', icon: 'restore', hint: 'Ctrl+Shift+T', disabled: !Tabs.closed.length, run: reopenClosedTab },
  ], x, y);
}

/* ---------- page context menu ---------- */
function pageContextMenu(tab, p) {
  const v = tab.view;
  const r = v.getBoundingClientRect();
  const x = r.left + p.x;
  const y = r.top + p.y;
  const items = [];
  const idx = Tabs.list.indexOf(tab);
  if (p.linkURL) {
    items.push(
      { label: 'Open link in new tab', icon: 'external', run: () => createTab(p.linkURL, { openerIndex: idx }) },
      { label: 'Open link in background tab', run: () => createTab(p.linkURL, { background: true, openerIndex: idx }) },
      { label: 'Copy link address', icon: 'link', run: () => window.drift.copy(p.linkURL) },
      { label: 'Save link as…', icon: 'download', run: () => v.downloadURL(p.linkURL) },
      '-',
    );
  }
  if (p.mediaType === 'image' && p.srcURL) {
    items.push(
      { label: 'Open image in new tab', icon: 'image', run: () => createTab(p.srcURL, { openerIndex: idx }) },
      { label: 'Save image as…', icon: 'download', run: () => v.downloadURL(p.srcURL) },
      { label: 'Copy image', icon: 'copy', run: () => v.copyImageAt(p.x, p.y) },
      { label: 'Copy image address', run: () => window.drift.copy(p.srcURL) },
      { label: 'Search Google for this image', icon: 'search', run: () => createTab(`https://lens.google.com/uploadbyurl?url=${encodeURIComponent(p.srcURL)}`, { openerIndex: idx }) },
      '-',
    );
  }
  if ((p.mediaType === 'video' || p.mediaType === 'audio') && p.srcURL && !p.srcURL.startsWith('blob:')) {
    items.push({ label: `Save ${p.mediaType} as…`, icon: 'download', run: () => v.downloadURL(p.srcURL) }, '-');
  }
  if (p.isEditable) {
    const f = p.editFlags;
    items.push(
      { label: 'Undo', disabled: !f.canUndo, hint: 'Ctrl+Z', run: () => v.undo() },
      { label: 'Redo', disabled: !f.canRedo, hint: 'Ctrl+Y', run: () => v.redo() },
      '-',
      { label: 'Cut', disabled: !f.canCut, hint: 'Ctrl+X', run: () => v.cut() },
      { label: 'Copy', icon: 'copy', disabled: !f.canCopy, hint: 'Ctrl+C', run: () => v.copy() },
      { label: 'Paste', disabled: !f.canPaste, hint: 'Ctrl+V', run: () => v.paste() },
      { label: 'Paste as plain text', disabled: !f.canPaste, run: () => v.pasteAndMatchStyle() },
      { label: 'Select all', hint: 'Ctrl+A', run: () => v.selectAll() },
      '-',
    );
  } else if (p.selectionText) {
    const sel = p.selectionText.trim();
    const short = sel.length > 28 ? sel.slice(0, 26) + '…' : sel;
    const engine = ENGINES[D.settings.searchEngine] || ENGINES.google;
    items.push(
      { label: 'Copy', icon: 'copy', hint: 'Ctrl+C', run: () => v.copy() },
      { label: `Search ${engine.name} for “${short}”`, icon: 'search', run: () => createTab(engine.url + encodeURIComponent(sel), { openerIndex: idx }) },
      '-',
    );
  }
  if (!p.linkURL && !p.isEditable && !p.selectionText && p.mediaType !== 'image') {
    items.push(
      { label: 'Back', icon: 'back', disabled: !v.canGoBack(), hint: 'Alt+←', run: () => v.goBack() },
      { label: 'Forward', icon: 'forward', disabled: !v.canGoForward(), hint: 'Alt+→', run: () => v.goForward() },
      { label: 'Reload', icon: 'reload', hint: 'Ctrl+R', run: () => v.reload() },
      '-',
      { label: isBookmarked(tab.url) ? 'Remove bookmark' : 'Bookmark page', icon: 'star', hint: 'Ctrl+D', run: () => toggleBookmark(tab) },
      tab.product ? { label: 'Compare prices', icon: 'tag', run: () => Price.open() } : null,
      { label: 'Find in page', icon: 'search', hint: 'Ctrl+F', run: () => Find.show() },
      { label: 'Print…', icon: 'print', hint: 'Ctrl+P', run: () => v.print() },
      { label: 'View page source', icon: 'code', run: () => createTab('view-source:' + tab.url, { openerIndex: idx }) },
      '-',
    );
  }
  items.push({ label: 'Inspect', icon: 'code', hint: 'F12', run: () => v.inspectElement(p.x, p.y) });
  Menu.open(items, x, y);
}

/* ---------- status bubble (link hover) ---------- */
const statusEl = document.createElement('div');
statusEl.id = 'status';
Tabs.views.appendChild(statusEl);
function showStatus(url) {
  statusEl.textContent = url || '';
  statusEl.classList.toggle('show', !!url);
}

/* ---------- Google results: swap the logo for "drift." ---------- */
function decoratePage(tab) {
  if (!tab.view || !D.settings.driftLogoOnGoogle || !searchQueryOf(tab.url) || !/google\./.test(hostOf(tab.url))) return;
  const accent = JSON.stringify(D.settings.accent || '#8b5cf6');
  tab.view.executeJavaScript(`(() => {
    const ACCENT = ${accent};
    if (!document.getElementById('drift-logo-style')) {
      const st = document.createElement('style');
      st.id = 'drift-logo-style';
      st.textContent = '.drift-logo{display:inline-flex;align-items:center;justify-content:center;height:100%;min-height:30px;padding:0 4px;font:800 27px/1 "Segoe UI Variable Display","Segoe UI",system-ui,sans-serif;letter-spacing:-1.2px;color:var(--drift-ink);text-decoration:none;white-space:nowrap}.drift-logo i{font-style:normal;color:' + ACCENT + ';text-shadow:0 0 12px ' + ACCENT + '88}';
      document.head.appendChild(st);
    }
    const lum = (() => { const m = getComputedStyle(document.body).backgroundColor.match(/\\d+/g); if (!m) return 255; return 0.3*m[0] + 0.59*m[1] + 0.11*m[2]; })();
    document.documentElement.style.setProperty('--drift-ink', lum < 128 ? '#eef0f6' : '#15171c');
    const swap = () => {
      if (document.querySelector('.drift-logo')) return;
      const cands = [...document.querySelectorAll('a#logo, a[href*="/webhp"], a[href^="/?"][href*="sa=X"], a[aria-label*="Google"], a[title*="Google"]')];
      const a = cands.find((el) => { const r = el.getBoundingClientRect(); return r.top < 140 && r.width > 30 && r.width < 200 && el.querySelector('svg, img'); });
      if (!a) return;
      a.innerHTML = '<span class="drift-logo">drift<i>.</i></span>';
      a.setAttribute('aria-label', 'drift.');
      a.title = 'drift.';
    };
    swap();
    if (!window.__driftLogoObs) {
      window.__driftLogoObs = new MutationObserver(swap);
      window.__driftLogoObs.observe(document.body, { childList: true, subtree: true });
      setTimeout(() => { window.__driftLogoObs.disconnect(); window.__driftLogoObs = null; }, 15000);
    }
  })()`).catch(() => {});
}

/* ---------- navigation ---------- */
/** Folders can't be shown as pages, so they open in the user's file manager (Slate by default). */
async function openIfFolder(url) {
  if (!url?.startsWith('file:')) return false;
  let p;
  try { p = decodeURIComponent(new URL(url).pathname.replace(/^\//, '')).replace(/\//g, '\\'); } catch { return false; }
  if (!(await window.drift.isDir(p))) return false;
  window.drift.openFolder(p);
  toast(`Opened ${p} in ${fileManagerName()}`, { icon: 'folder' });
  return true;
}

async function navigateTab(tab, url) {
  if (!tab || !url) return;
  if (await openIfFolder(url)) return;
  tab.url = url;
  if (tab.asleep) { wakeTab(tab); return; }
  if (tab.ready) tab.view.loadURL(url).catch(() => {});
  else tab.pendingUrl = url;
  tab.view.focus();
}

function setZoom(delta) {
  const t = Tabs.active;
  if (!t || !t.ready) return;
  t.zoom = delta === 0 ? 0 : Math.max(-6, Math.min(8, t.zoom + delta));
  t.view.setZoomLevel(t.zoom);
  updateToolbar();
}

/* ---------- session ---------- */
const saveSession = debounce(() => {
  const tabs = Tabs.list.filter((t) => !t.url.startsWith(D.ERROR_URL)).map((t) => ({
    url: isInternal(t.url) ? '' : t.url, title: t.title, icon: t.icon, pinned: t.pinned,
  }));
  window.drift.saveSession({ tabs, active: Math.max(0, Tabs.list.indexOf(Tabs.active)) });
}, 1200);

function tabsChanged() {
  saveSession();
  window.drift.setTabCount(Tabs.list.length);
  Tabs.strip.classList.toggle('many', Tabs.list.length > 10);
}
