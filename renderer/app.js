/* Boot, settings application, shortcuts and wiring. Loaded last. */

D.addHistory = (entry) => { if (D.settings.saveHistory) window.drift.addHistory(entry); };

async function setSetting(patch) {
  const { settings, restart } = await window.drift.setSettings(patch);
  D.settings = settings;
  onSettingsChanged();
  if (restart) {
    toast('Restart Drift to apply this change', { icon: 'reload', action: 'Restart now', onAction: () => window.drift.relaunch(), timeout: 8000 });
  }
  return settings;
}

function applyAccent(color) {
  const root = document.documentElement.style;
  root.setProperty('--accent', color);
}

function applyAnimations() {
  const s = D.settings;
  const off = !s.animations || (D.game.active && s.gameModeNoAnimations && !D.focused);
  document.body.classList.toggle('no-anim', off);
  document.documentElement.style.setProperty('--speed', s.animationSpeed || 1);
}

function onSettingsChanged() {
  const s = D.settings;
  applyAccent(s.accent);
  applyAnimations();
  document.body.classList.toggle('compact', !!s.compactMode);
  document.documentElement.style.setProperty('--tab-w', `${s.tabWidth || 260}px`);
  $('#home').hidden = !s.showHomeButton;
  $('#address').placeholder = `Search ${ENGINES[s.searchEngine]?.name || 'Google'} or type a URL`;
  renderBookmarksBar();
  Hud.start();
  Vpn.update();
  updateToolbar();
}

/* ---------- toolbar buttons ---------- */
$('#back').onclick = () => Tabs.active?.view?.goBack();
$('#forward').onclick = () => Tabs.active?.view?.goForward();
$('#reload').onclick = (e) => {
  const t = Tabs.active;
  if (!t?.view) return;
  if (t.loading) t.view.stop();
  else if (e.shiftKey || e.ctrlKey) t.view.reloadIgnoringCache();
  else t.view.reload();
};
$('#home').onclick = () => navigateTab(Tabs.active, homeUrl());
$('#new-tab').onclick = () => createTab();
$('#downloads-btn').onclick = () => Drawer.open('downloads');
$('#open-in-slate').onclick = () => {
  const t = Tabs.active;
  try {
    const p = decodeURIComponent(new URL(t.url).pathname.replace(/^\//, '')).replace(/\//g, '\\');
    window.drift.openFolder(p);
  } catch { /* not a file URL */ }
};
$('#site-chip').onclick = () => {
  const t = Tabs.active;
  if (!t || isInternal(t.url)) return;
  const host = hostOf(t.url);
  const secure = t.url.startsWith('https:');
  const p = Popover.open($('#site-chip'), `
    <h3>${icon(secure ? 'lock' : 'info')} ${esc(host || 'This page')}</h3>
    <p class="note">${secure ? 'Your connection to this site is encrypted.' : t.url.startsWith('file:') ? 'This is a file on your computer.' : 'Your connection to this site isn’t encrypted. Don’t enter passwords or card details.'}</p>
    ${D.settings.adblock ? `<p class="note">${icon('shield')} ${t.blocked} ads &amp; trackers blocked on this page</p>` : ''}
    <div class="pop-actions"><button class="btn ghost" id="si-copy">Copy link</button>${t.url.startsWith('file:') ? `<button class="btn" id="si-slate">Open in ${esc(fileManagerName())}</button>` : ''}</div>`, { width: 320 });
  if (!p) return;
  $('#si-copy', p).onclick = () => { window.drift.copy(t.url); Popover.close(); toast('Link copied', { icon: 'copy' }); };
  const slate = $('#si-slate', p);
  if (slate) slate.onclick = () => { $('#open-in-slate').click(); Popover.close(); };
};
$('#titlebar').addEventListener('dblclick', (e) => {
  if (e.target.id === 'tabs' || e.target.classList.contains('drag-space')) createTab();
});
// Horizontal wheel scrolling over a crowded tab strip.
Tabs.strip.addEventListener('wheel', (e) => {
  if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { Tabs.strip.scrollLeft += e.deltaY; e.preventDefault(); }
}, { passive: false });

/* ---------- shortcuts ---------- */
const ACTIONS = {
  'new-tab': () => createTab(),
  'close-tab': () => Tabs.active && closeTab(Tabs.active),
  'reopen-tab': reopenClosedTab,
  'focus-address': () => Omni.focus(),
  'focus-search': () => { Omni.focus(); Omni.input.value = ''; },
  'reload': () => Tabs.active?.view?.reload(),
  'hard-reload': () => Tabs.active?.view?.reloadIgnoringCache(),
  'next-tab': () => cycleTab(1),
  'prev-tab': () => cycleTab(-1),
  'back': () => { const v = Tabs.active?.view; if (v?.canGoBack()) v.goBack(); },
  'forward': () => { const v = Tabs.active?.view; if (v?.canGoForward()) v.goForward(); },
  'zoom-in': () => setZoom(1),
  'zoom-out': () => setZoom(-1),
  'zoom-reset': () => setZoom(0),
  'devtools': () => { const v = Tabs.active?.view; if (v) (v.isDevToolsOpened() ? v.closeDevTools() : v.openDevTools()); },
  'find': () => Find.show(),
  'find-next': () => (Find.open ? Find.run(true, true) : Find.show()),
  'find-prev': () => (Find.open ? Find.run(false, true) : Find.show()),
  'bookmark': () => $('#star').click(),
  'history': () => Drawer.open('history'),
  'downloads': () => Drawer.open('downloads'),
  'bookmarks': () => Drawer.open('bookmarks'),
  'performance': () => Drawer.open('performance'),
  'toggle-bookmarks-bar': () => setSetting({ showBookmarksBar: !D.settings.showBookmarksBar }),
  'settings': () => (Settings.isOpen() ? Settings.close() : Settings.open()),
  'game-mode': async () => Game.apply(await window.drift.toggleGame(), { announce: true }),
  'mute-tab': () => Tabs.active && toggleMute(Tabs.active),
  'print': () => Tabs.active?.view?.print(),
  'fullscreen': () => window.drift.toggleFullscreen(),
  'home': () => navigateTab(Tabs.active, homeUrl()),
  'tab-last': () => activateTab(Tabs.list[Tabs.list.length - 1]),
};
for (let i = 1; i <= 8; i++) ACTIONS[`tab-${i}`] = () => Tabs.list[i - 1] && activateTab(Tabs.list[i - 1]);
window.drift.onShortcut((a) => ACTIONS[a]?.());

window.drift.onConfirmClose(() => CloseDialog.open());

window.drift.onUpdate((u) => {
  const was = D.update?.status;
  D.update = { ...D.update, ...u };
  renderUpdateLine();
  if (u.status === 'ready' && was !== 'ready') {
    toast(`Drift ${u.version} is ready`, { icon: 'download', action: 'Restart now', onAction: () => window.drift.installUpdate(), timeout: 12000 });
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (CloseDialog.isOpen()) CloseDialog.hide();
  else if (!Menu.el.hidden) Menu.close();
  else if (!Popover.el.hidden) Popover.close();
  else if (Settings.isOpen()) Settings.close();
  else if (Drawer.isOpen()) Drawer.close();
  else if (Find.open) Find.close();
  else if (Tabs.active?.loading) Tabs.active.view.stop();
});

/* ---------- events from main ---------- */
window.drift.onOpenTab(({ url, background }) => createTab(url, { background, openerIndex: Tabs.list.indexOf(Tabs.active) }));
window.drift.onSettings((s) => { D.settings = s; onSettingsChanged(); if (Settings.isOpen()) Settings.render(); });
window.drift.onBookmarks((b) => {
  D.bookmarks = b;
  renderBookmarksBar();
  updateToolbar();
  if (Drawer.panel === 'bookmarks') Drawer.render();
});
D.focused = true; // Drift opens in front; focus events keep this current.
window.drift.onFocus((f) => { D.focused = f; applyAnimations(); });
window.drift.onGame((st) => { Game.apply(st, { announce: true }); Hud.start(); });
window.drift.onDownload((d) => Downloads.update(d));
window.drift.onBlocked((counts) => {
  for (const t of Tabs.list) if (t.wcId != null && counts[t.wcId] != null) t.blocked = counts[t.wcId];
  Shield.updateBadge();
});

/* ---------- boot ---------- */
(async () => {
  hydrateIcons();
  [D.settings, D.bookmarks, D.info, D.game] = await Promise.all([
    window.drift.getSettings(), window.drift.getBookmarks(), window.drift.info(), window.drift.getGame(),
  ]);
  window.drift.getUpdate().then((u) => { D.update = { ...u, ...D.update }; });
  onSettingsChanged();
  Game.apply(D.game);

  const [session, launch] = await Promise.all([window.drift.getSession(), window.drift.launchUrls()]);
  const saved = (session?.tabs || []).filter((t) => t);
  if (saved.length) {
    const activeIdx = Math.min(session.active || 0, saved.length - 1);
    saved.forEach((t, i) => {
      const url = t.url || startUrl(i === activeIdx && !launch.length);
      // Restored tabs start asleep — only the active one loads, so startup stays light.
      createTab(url, { background: true, noActivate: true, asleep: i !== activeIdx || launch.length > 0, pinned: t.pinned, title: t.title, iconUrl: t.icon });
    });
    if (!launch.length) activateTab(Tabs.list[activeIdx]);
  }
  for (const url of launch) createTab(url);
  if (!Tabs.list.length) createTab(startUrl(true));
  requestAnimationFrame(() => document.body.classList.remove('booting'));
})();
