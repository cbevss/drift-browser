/* Bookmarks, the side drawer (history / bookmarks / downloads / performance),
   toolbar popovers (ad blocker, VPN, game mode, main menu), find bar, perf HUD. */

/* ================= Bookmarks ================= */
const isBookmarked = (url) => D.bookmarks.some((b) => b.url === url);

async function toggleBookmark(tab = Tabs.active) {
  if (!tab || isInternal(tab.url)) return;
  const added = await window.drift.toggleBookmark({ url: tab.url, title: tab.title, icon: tab.icon });
  toast(added ? 'Bookmarked' : 'Bookmark removed', { icon: 'star' });
}

function renderBookmarksBar() {
  const bar = $('#bookmarks-bar');
  bar.classList.toggle('hidden', !D.settings.showBookmarksBar);
  if (!D.bookmarks.length) {
    bar.innerHTML = '<span class="bm-empty">Press Ctrl+D or click the star in the address bar to add bookmarks here.</span>';
    return;
  }
  bar.innerHTML = D.bookmarks.map((b, i) =>
    `<button class="bm" data-i="${i}" title="${esc(b.title)}\n${esc(b.url)}" draggable="true">${faviconHtml(b.url, b.icon)}<span>${esc(b.title || hostOf(b.url))}</span></button>`).join('');
}

$('#bookmarks-bar').addEventListener('click', (e) => {
  const b = e.target.closest('.bm');
  if (!b) return;
  const bm = D.bookmarks[+b.dataset.i];
  if (e.ctrlKey) createTab(bm.url, { background: true });
  else navigateTab(Tabs.active, bm.url);
});
$('#bookmarks-bar').addEventListener('auxclick', (e) => {
  const b = e.target.closest('.bm');
  if (b && e.button === 1) createTab(D.bookmarks[+b.dataset.i].url, { background: true });
});
$('#bookmarks-bar').addEventListener('contextmenu', (e) => {
  const b = e.target.closest('.bm');
  if (!b) return;
  e.preventDefault();
  const bm = D.bookmarks[+b.dataset.i];
  Menu.open([
    { label: 'Open in new tab', icon: 'external', run: () => createTab(bm.url) },
    { label: 'Open in background tab', run: () => createTab(bm.url, { background: true }) },
    { label: 'Rename…', icon: 'sliders', run: () => renameBookmark(bm) },
    { label: 'Copy link', icon: 'link', run: () => window.drift.copy(bm.url) },
    '-',
    { label: 'Delete', icon: 'trash', danger: true, run: () => window.drift.removeBookmark(bm.url) },
  ], e.clientX, e.clientY);
});
let bmDrag = null;
$('#bookmarks-bar').addEventListener('dragstart', (e) => { const b = e.target.closest('.bm'); if (b) bmDrag = +b.dataset.i; });
$('#bookmarks-bar').addEventListener('dragover', (e) => { if (bmDrag != null) e.preventDefault(); });
$('#bookmarks-bar').addEventListener('drop', (e) => {
  const b = e.target.closest('.bm');
  if (bmDrag != null && b) window.drift.moveBookmark(bmDrag, +b.dataset.i);
  bmDrag = null;
});

function renameBookmark(bm) {
  const p = Popover.open($('#star'), `
    <h3>Rename bookmark</h3>
    <input class="field" id="bm-name" value="${esc(bm.title)}" spellcheck="false">
    <div class="pop-actions"><button class="btn ghost" id="bm-cancel">Cancel</button><button class="btn" id="bm-save">Save</button></div>`, { width: 320 });
  if (!p) return;
  const inp = $('#bm-name', p);
  inp.focus(); inp.select();
  const save = () => { window.drift.renameBookmark(bm.url, inp.value.trim() || bm.title); Popover.close(); };
  $('#bm-save', p).onclick = save;
  $('#bm-cancel', p).onclick = () => Popover.close();
  inp.onkeydown = (e) => { if (e.key === 'Enter') save(); };
}

$('#star').addEventListener('click', async () => {
  const t = Tabs.active;
  if (!isBookmarked(t.url)) { await toggleBookmark(t); return; }
  const bm = D.bookmarks.find((b) => b.url === t.url);
  const p = Popover.open($('#star'), `
    <h3>${icon('star')} Bookmark</h3>
    <input class="field" id="bm-name" value="${esc(bm.title)}" spellcheck="false">
    <div class="pop-actions"><button class="btn ghost danger" id="bm-del">Remove</button><button class="btn" id="bm-save">Done</button></div>`, { width: 320 });
  if (!p) return;
  const inp = $('#bm-name', p);
  inp.focus(); inp.select();
  const save = () => { if (inp.value.trim() && inp.value !== bm.title) window.drift.renameBookmark(bm.url, inp.value.trim()); Popover.close(); };
  $('#bm-save', p).onclick = save;
  inp.onkeydown = (e) => { if (e.key === 'Enter') save(); };
  $('#bm-del', p).onclick = () => { window.drift.removeBookmark(bm.url); Popover.close(); };
});

/* ================= Drawer ================= */
const Drawer = {
  el: $('#drawer'),
  body: $('#drawer-body'),
  foot: $('#drawer-foot'),
  filter: $('#drawer-filter'),
  panel: null,
  perfTimer: null,

  open(panel) {
    if (this.panel === panel && this.el.classList.contains('open')) { this.close(); return; }
    this.panel = panel;
    this.el.classList.add('open');
    this.el.setAttribute('aria-hidden', 'false');
    $$('#drawer-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.panel === panel));
    this.filter.value = '';
    this.filter.parentElement.hidden = panel === 'performance' || panel === 'downloads';
    this.render();
    if (!this.filter.parentElement.hidden) setTimeout(() => this.filter.focus(), 50);
  },
  close() {
    this.el.classList.remove('open');
    this.el.setAttribute('aria-hidden', 'true');
    this.panel = null;
    clearInterval(this.perfTimer);
    this.perfTimer = null;
  },
  isOpen() { return this.el.classList.contains('open'); },
  async render() {
    clearInterval(this.perfTimer);
    this.perfTimer = null;
    const q = this.filter.value;
    if (this.panel === 'history') await this.renderHistory(q);
    else if (this.panel === 'bookmarks') this.renderBookmarks(q);
    else if (this.panel === 'downloads') this.renderDownloads();
    else if (this.panel === 'performance') {
      await this.renderPerf();
      this.perfTimer = setInterval(() => this.renderPerf(), 2000);
    }
    hydrateIcons(this.el);
  },

  async renderHistory(q) {
    const rows = await window.drift.queryHistory({ q, limit: 300 });
    if (!rows.length) {
      this.body.innerHTML = `<div class="empty">${icon('history')}<p>${q ? 'No matches.' : D.settings.saveHistory ? 'Pages you visit will show up here.' : 'History saving is turned off in Settings.'}</p></div>`;
    } else {
      let lastDay = '';
      this.body.innerHTML = rows.map((h) => {
        const day = dayLabel(h.time);
        const head = day !== lastDay ? `<div class="group-head">${esc(day)}</div>` : '';
        lastDay = day;
        return `${head}<div class="item" data-url="${esc(h.url)}" data-id="${h.id}">
          ${faviconHtml(h.url, h.icon)}<span class="item-text"><b>${esc(h.title)}</b><small>${esc(hostOf(h.url) || h.url)}</small></span>
          <span class="item-time">${timeLabel(h.time)}</span>
          <button class="icon-btn xs item-del" title="Remove from history">${icon('x')}</button></div>`;
      }).join('');
    }
    this.foot.innerHTML = `<button class="btn ghost" id="hist-clear-hour">Clear last hour</button><button class="btn ghost danger" id="hist-clear-all">Clear all history</button>`;
    $('#hist-clear-hour').onclick = async () => { await window.drift.clearHistory(3600000); this.render(); toast('Cleared the last hour', { icon: 'trash' }); };
    $('#hist-clear-all').onclick = async () => { await window.drift.clearHistory(0); this.render(); toast('History cleared', { icon: 'trash' }); };
  },

  renderBookmarks(q) {
    const n = q.trim().toLowerCase();
    const list = D.bookmarks.filter((b) => !n || (b.title + b.url).toLowerCase().includes(n));
    this.body.innerHTML = list.length ? list.map((b) => `<div class="item" data-url="${esc(b.url)}">
        ${faviconHtml(b.url, b.icon)}<span class="item-text"><b>${esc(b.title)}</b><small>${esc(hostOf(b.url) || b.url)}</small></span>
        <button class="icon-btn xs item-del" title="Delete bookmark">${icon('trash')}</button></div>`).join('')
      : `<div class="empty">${icon('star')}<p>${n ? 'No matches.' : 'No bookmarks yet. Press Ctrl+D on any page.'}</p></div>`;
    this.foot.innerHTML = toggleHtml('bm-bar-toggle', D.settings.showBookmarksBar, 'Show bookmarks bar');
    $('#bm-bar-toggle').onchange = (e) => setSetting({ showBookmarksBar: e.target.checked });
  },

  renderDownloads() {
    const list = [...Downloads.items.values()].reverse();
    this.body.innerHTML = list.length ? list.map((d) => {
      const pct = d.total ? Math.round((d.received / d.total) * 100) : 0;
      const live = d.state === 'progressing' || d.state === 'paused';
      const status = d.state === 'completed' ? `${fmtBytes(d.total || d.received)} · Done`
        : d.state === 'cancelled' ? 'Cancelled' : d.state === 'interrupted' ? 'Failed'
          : d.state === 'paused' ? `Paused · ${fmtBytes(d.received)} of ${fmtBytes(d.total)}`
            : `${fmtBytes(d.received)}${d.total ? ' of ' + fmtBytes(d.total) : ''} · ${fmtBytes(d.speed || 0)}/s`;
      return `<div class="item dl ${d.state}" data-id="${d.id}">
        <span class="fav dl-ic">${icon('download')}</span>
        <span class="item-text"><b>${esc(d.filename)}</b><small>${esc(status)}</small>
          ${live ? `<span class="bar"><i style="width:${pct}%"></i></span>` : ''}</span>
        <span class="dl-actions">
          ${d.state === 'completed' ? `<button class="icon-btn xs" data-act="show" title="Show in folder">${icon('folder')}</button>` : ''}
          ${d.state === 'progressing' ? `<button class="icon-btn xs" data-act="pause" title="Pause">${icon('moon')}</button>` : ''}
          ${d.state === 'paused' ? `<button class="icon-btn xs" data-act="resume" title="Resume">${icon('reload')}</button>` : ''}
          ${live ? `<button class="icon-btn xs" data-act="cancel" title="Cancel">${icon('x')}</button>` : `<button class="icon-btn xs" data-act="remove" title="Remove from list">${icon('x')}</button>`}
        </span></div>`;
    }).join('') : `<div class="empty">${icon('download')}<p>Downloads you start will show up here.</p></div>`;
    const fm = fileManagerName();
    this.foot.innerHTML = `<button class="btn ghost" id="dl-folder">${icon('folder')} Open folder in ${esc(fm)}</button><button class="btn ghost" id="dl-clear">Clear list</button>`;
    $('#dl-folder').onclick = () => window.drift.openDownloadsFolder();
    $('#dl-clear').onclick = async () => { await window.drift.clearDownloads(); Downloads.prune(); this.render(); };
  },

  async renderPerf() {
    if (this.panel !== 'performance') return;
    const m = await window.drift.metrics();
    const rows = Tabs.list.map((t) => {
      const tm = t.wcId != null ? m.tabs[t.wcId] : null;
      const mem = t.asleep ? 'Sleeping' : tm ? `${tm.mb} MB` : '—';
      return `<div class="item perf-row ${t.asleep ? 'asleep' : ''}" data-tab="${t.id}">
        ${faviconHtml(t.url, t.icon)}<span class="item-text"><b>${esc(t.title)}</b><small>${esc(mem)}${tm && !t.asleep ? ` · CPU ${tm.cpu.toFixed(1)}%` : ''}</small></span>
        ${t === Tabs.active ? '<span class="pill">Active</span>' : t.asleep ? `<span class="pill dim">${icon('moon')}</span>` : `<button class="btn ghost sm" data-sleep="${t.id}">${icon('moon')} Sleep</button>`}
      </div>`;
    }).join('');
    const awake = Tabs.list.filter((t) => !t.asleep && t !== Tabs.active).length;
    this.body.innerHTML = `
      <div class="perf-cards">
        <div class="card"><small>Memory</small><b>${m.mb}<em> MB</em></b></div>
        <div class="card"><small>CPU</small><b>${m.cpu}<em>%</em></b></div>
        <div class="card"><small>Processes</small><b>${m.processes}</b></div>
      </div>
      <div class="group-head">Tabs</div>${rows}`;
    this.foot.innerHTML = `<button class="btn" id="perf-sleep-all" ${awake ? '' : 'disabled'}>${icon('moon')} Sleep ${awake} background tab${awake === 1 ? '' : 's'}</button>`;
    $('#perf-sleep-all').onclick = () => { const n = sleepInactiveTabs({ all: true }); toast(`${n} tab${n === 1 ? '' : 's'} put to sleep`, { icon: 'moon' }); this.renderPerf(); };
  },
};

$('#drawer-tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) Drawer.open(b.dataset.panel); });
$('#drawer-close').onclick = () => Drawer.close();
Drawer.filter.addEventListener('input', debounce(() => Drawer.render(), 120));
Drawer.body.addEventListener('click', async (e) => {
  const sleepBtn = e.target.closest('[data-sleep]');
  if (sleepBtn) { const t = Tabs.list.find((x) => x.id === +sleepBtn.dataset.sleep); if (t) sleepTab(t); Drawer.renderPerf(); return; }
  const act = e.target.closest('[data-act]');
  if (act) { await window.drift.downloadAction(+act.closest('.item').dataset.id, act.dataset.act); if (act.dataset.act === 'remove') Downloads.items.delete(+act.closest('.item').dataset.id); Drawer.render(); return; }
  const item = e.target.closest('.item');
  if (!item) return;
  if (e.target.closest('.item-del')) {
    if (Drawer.panel === 'history') { await window.drift.removeHistory(item.dataset.id); item.remove(); }
    else if (Drawer.panel === 'bookmarks') { await window.drift.removeBookmark(item.dataset.url); }
    return;
  }
  if (item.dataset.tab) { activateTab(Tabs.list.find((t) => t.id === +item.dataset.tab)); return; }
  if (item.classList.contains('dl')) { if (item.classList.contains('completed')) window.drift.downloadAction(+item.dataset.id, 'open'); return; }
  if (item.dataset.url) {
    if (e.ctrlKey) createTab(item.dataset.url, { background: true });
    else navigateTab(Tabs.active, item.dataset.url);
  }
});
Drawer.body.addEventListener('auxclick', (e) => {
  const item = e.target.closest('.item[data-url]');
  if (item && e.button === 1) createTab(item.dataset.url, { background: true });
});

/* ================= Downloads ================= */
const Downloads = {
  items: new Map(),
  update(d) {
    const prev = this.items.get(d.id);
    this.items.set(d.id, d);
    if (!prev) {
      toast(`Downloading ${d.filename}`, { icon: 'download', action: 'Show', onAction: () => Drawer.open('downloads') });
      $('#downloads-btn').classList.add('pulse');
      setTimeout(() => $('#downloads-btn').classList.remove('pulse'), 900);
    } else if (prev.state !== 'completed' && d.state === 'completed') {
      toast(`${d.filename} finished`, { icon: 'check', action: 'Open', onAction: () => window.drift.downloadAction(d.id, 'open') });
    }
    this.ring();
    if (Drawer.panel === 'downloads') Drawer.renderDownloads();
  },
  prune() { for (const [id, d] of this.items) if (d.state !== 'progressing' && d.state !== 'paused') this.items.delete(id); this.ring(); },
  ring() {
    const live = [...this.items.values()].filter((d) => d.state === 'progressing');
    const btn = $('#downloads-btn');
    btn.classList.toggle('active-dl', live.length > 0);
    const total = live.reduce((a, d) => a + (d.total || 0), 0);
    const got = live.reduce((a, d) => a + d.received, 0);
    const pct = total ? got / total : 0.15;
    btn.style.setProperty('--dl', (1 - pct) * 94.25);
  },
};

function fileManagerName() {
  const fm = D.settings.fileManager;
  if (fm === 'explorer') return 'File Explorer';
  if (fm === 'custom') return 'your file manager';
  return D.info.slate ? 'Slate' : 'File Explorer';
}

/* ================= Ad blocker popover ================= */
const Shield = {
  updateBadge() {
    const t = Tabs.active;
    const badge = $('#shield-btn .badge');
    const btn = $('#shield-btn');
    const paused = t && D.settings.adblockAllowlist?.includes(hostOf(t.url));
    btn.classList.toggle('off', !D.settings.adblock || !!paused);
    const n = t?.blocked || 0;
    badge.hidden = !D.settings.adblock || !n || paused;
    badge.textContent = n > 99 ? '99+' : n;
  },
  open() {
    const t = Tabs.active;
    const host = hostOf(t.url);
    const paused = D.settings.adblockAllowlist.includes(host);
    const p = Popover.open($('#shield-btn'), `
      <h3>${icon('shield')} Ad &amp; tracker blocker</h3>
      <div class="big-stat"><b>${D.settings.adblock && !paused ? t.blocked : 0}</b><span>blocked on this page</span></div>
      ${toggleHtml('sh-on', D.settings.adblock, 'Block ads', 'Uses EasyList & uBlock filter lists')}
      ${toggleHtml('sh-tr', D.settings.blockTrackers, 'Block trackers', 'Analytics, fingerprinting and tracking pixels')}
      ${host ? toggleHtml('sh-site', !paused, `Protect ${host}`, 'Turn off if this site breaks') : ''}
      <p class="note">Changes apply when the page reloads.</p>`, { width: 330 });
    if (!p) return;
    $('#sh-on', p).onchange = (e) => setSetting({ adblock: e.target.checked });
    $('#sh-tr', p).onchange = (e) => setSetting({ blockTrackers: e.target.checked });
    const site = $('#sh-site', p);
    if (site) site.onchange = (e) => {
      const set = new Set(D.settings.adblockAllowlist);
      if (e.target.checked) set.delete(host); else set.add(host);
      setSetting({ adblockAllowlist: [...set] }).then(() => t.view?.reload());
    };
  },
};
$('#shield-btn').onclick = () => Shield.open();

/* ================= VPN popover ================= */
const Vpn = {
  update() {
    const s = D.settings;
    const btn = $('#vpn-btn');
    btn.classList.toggle('on', !!(s.vpnEnabled && s.vpnHost));
    btn.title = s.vpnEnabled && s.vpnHost ? `VPN on — ${s.vpnHost}` : 'VPN';
  },
  open() {
    const s = D.settings;
    const configured = !!s.vpnHost;
    const p = Popover.open($('#vpn-btn'), `
      <h3>${icon('globe')} Drift VPN</h3>
      <div class="vpn-hero ${s.vpnEnabled && configured ? 'on' : ''}">
        <button class="vpn-power" id="vpn-power" ${configured ? '' : 'disabled'}>${icon('zap')}</button>
        <div><b>${s.vpnEnabled && configured ? 'Protected' : 'Not connected'}</b>
        <small>${configured ? `${esc(s.vpnProtocol.toUpperCase())} · ${esc(s.vpnHost)}:${s.vpnPort}` : 'Add a server to get started'}</small></div>
      </div>
      <div id="vpn-ip" class="note">Click “Test connection” to see the IP websites see.</div>
      <p class="note">Routes all of Drift's traffic through your VPN provider's SOCKS5 or HTTP server and blocks WebRTC IP leaks while on.</p>
      <div class="pop-actions"><button class="btn ghost" id="vpn-test">Test connection</button><button class="btn" id="vpn-cfg">${configured ? 'Server settings' : 'Add server'}</button></div>`, { width: 350 });
    if (!p) return;
    const ipEl = $('#vpn-ip', p);
    const test = async () => {
      ipEl.className = 'note';
      ipEl.textContent = 'Checking your IP…';
      const r = await window.drift.testVpn();
      if (!ipEl.isConnected) return;
      if (!r.ok) {
        ipEl.innerHTML = `<span class="danger-text">Can't connect: ${esc(r.error)}</span>`;
        return;
      }
      const on = D.settings.vpnEnabled && D.settings.vpnHost;
      const where = [[r.city, r.country].filter(Boolean).join(', '), r.isp].filter(Boolean).join(' · ');
      ipEl.className = 'vpn-ip';
      ipEl.innerHTML = `<div class="ip-head"><span>${on ? 'Websites see' : 'Your IP (not hidden)'}</span><span class="ip-ms">${r.ms} ms</span></div>
        <span class="ip-addr">${esc(r.ip)}</span>${where ? `<span class="ip-where">${esc(where)}</span>` : ''}`;
    };
    if (s.vpnEnabled && configured) test();
    $('#vpn-test', p).onclick = test;
    $('#vpn-cfg', p).onclick = () => { Popover.close(); Settings.open('vpn'); };
    const power = $('#vpn-power', p);
    power.onclick = async () => {
      await setSetting({ vpnEnabled: !D.settings.vpnEnabled });
      toast(D.settings.vpnEnabled ? 'VPN on' : 'VPN off', { icon: 'globe' });
      Popover.close();
      Vpn.open();
    };
  },
};
$('#vpn-btn').onclick = () => Vpn.open();

/* ================= Game mode ================= */
const Game = {
  apply(state, { announce = false } = {}) {
    const was = D.game.active;
    D.game = state;
    const s = D.settings;
    document.body.classList.toggle('game-mode', state.active);
    $('#game-btn').classList.toggle('on', state.active);
    $('#game-btn').title = state.active ? `Game mode on${state.game && state.game !== 'Manual' ? ` — ${state.game}` : ''} (Ctrl+Shift+G)` : 'Game mode (Ctrl+Shift+G)';
    applyAnimations();
    if (state.active && !was) {
      let slept = 0;
      if (s.gameModeSleepTabs) slept = sleepInactiveTabs({ all: true });
      if (s.gameModeMute) Tabs.list.forEach((t) => { if (!t.muted && t.view) { t.view.setAudioMuted(true); t.gameMuted = true; } });
      if (announce && s.gameModeToast) {
        const name = state.game && state.game !== 'Manual' ? state.game : null;
        toast(`${name ? `${name} detected — ` : ''}Game mode on${slept ? ` · ${slept} tab${slept === 1 ? '' : 's'} slept` : ''}`, { icon: 'gamepad', timeout: 5000 });
      }
    } else if (!state.active && was) {
      Tabs.list.forEach((t) => { if (t.gameMuted) { t.view?.setAudioMuted(t.muted); t.gameMuted = false; } });
      if (announce && s.gameModeToast) toast('Game mode off — back to full speed', { icon: 'gamepad' });
    }
  },
  open() {
    const s = D.settings;
    const g = D.game;
    const p = Popover.open($('#game-btn'), `
      <h3>${icon('gamepad')} Game mode</h3>
      <div class="vpn-hero ${g.active ? 'on' : ''}">
        <button class="vpn-power" id="gm-power">${icon('gamepad')}</button>
        <div><b>${g.active ? 'Game mode on' : 'Game mode off'}</b>
        <small>${g.active ? (g.game && g.game !== 'Manual' ? `Detected: ${esc(g.game)}` : 'Turned on manually') : s.gameDetection ? 'Watching for games…' : 'Auto-detect is off'}</small></div>
      </div>
      ${toggleHtml('gm-auto', s.gameDetection, 'Auto-detect games', 'Steam, Epic, Riot, Ubisoft, EA, Battle.net, Roblox & more')}
      <p class="note">While on: background tabs sleep, Drift drops to low CPU priority${s.gameModeNoAnimations ? ', animations pause' : ''}.</p>
      <div class="pop-actions"><button class="btn ghost" id="gm-cfg">Game mode settings</button></div>`, { width: 340 });
    if (!p) return;
    $('#gm-power', p).onclick = async () => { const st = await window.drift.toggleGame(); Game.apply(st, { announce: true }); Popover.close(); };
    $('#gm-auto', p).onchange = (e) => setSetting({ gameDetection: e.target.checked });
    $('#gm-cfg', p).onclick = () => { Popover.close(); Settings.open('game'); };
  },
};
$('#game-btn').onclick = () => Game.open();

/* ================= Main menu ================= */
$('#menu-btn').onclick = (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  const t = Tabs.active;
  Menu.open([
    { label: 'New tab', icon: 'plus', hint: 'Ctrl+T', run: () => createTab() },
    { label: 'Reopen closed tab', icon: 'restore', hint: 'Ctrl+Shift+T', disabled: !Tabs.closed.length, run: reopenClosedTab },
    '-',
    { label: 'History', icon: 'history', hint: 'Ctrl+H', run: () => Drawer.open('history') },
    { label: 'Bookmarks', icon: 'bookmark', hint: 'Ctrl+Shift+O', run: () => Drawer.open('bookmarks') },
    { label: 'Downloads', icon: 'download', hint: 'Ctrl+J', run: () => Drawer.open('downloads') },
    { label: 'Performance', icon: 'cpu', hint: 'Ctrl+Shift+Esc', run: () => Drawer.open('performance') },
    '-',
    { label: 'Find in page', icon: 'search', hint: 'Ctrl+F', run: () => Find.show() },
    { label: `Zoom ${Math.round(Math.pow(1.2, t?.zoom || 0) * 100)}% — reset`, icon: 'search', hint: 'Ctrl+0', run: () => setZoom(0) },
    { label: 'Print…', icon: 'print', hint: 'Ctrl+P', run: () => t?.view?.print() },
    { label: 'Full screen', icon: 'expand', hint: 'F11', run: () => window.drift.toggleFullscreen() },
    { label: 'Game mode', icon: 'gamepad', hint: 'Ctrl+Shift+G', checked: D.game.active, run: async () => Game.apply(await window.drift.toggleGame(), { announce: true }) },
    '-',
    { label: 'Settings', icon: 'settings', hint: 'Ctrl+,', run: () => Settings.open() },
  ], r.right - 250, r.bottom + 6);
};

/* ================= Find in page ================= */
const Find = {
  bar: $('#findbar'),
  input: $('#find-input'),
  count: $('#find-count'),
  open: false,
  show() {
    const t = Tabs.active;
    if (!t?.view) return;
    this.open = true;
    this.bar.hidden = false;
    requestAnimationFrame(() => this.bar.classList.add('show'));
    this.input.focus();
    this.input.select();
    if (this.input.value) this.run(true);
  },
  close() {
    if (!this.open) return;
    this.open = false;
    this.bar.classList.remove('show');
    this.bar.hidden = true;
    this.count.textContent = '';
    Tabs.active?.view?.stopFindInPage('keepSelection');
  },
  run(forward = true, findNext = false) {
    const t = Tabs.active;
    if (!t?.view || !this.input.value) { this.count.textContent = ''; t?.view?.stopFindInPage('clearSelection'); return; }
    t.view.findInPage(this.input.value, { forward, findNext });
  },
  onResult(tab, r) {
    if (tab !== Tabs.active || !r.finalUpdate) return;
    this.count.textContent = r.matches ? `${r.activeMatchOrdinal}/${r.matches}` : 'No results';
    this.bar.classList.toggle('none', !r.matches);
  },
};
Find.input.addEventListener('input', () => Find.run(true, false));
Find.input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') Find.run(!e.shiftKey, true);
  if (e.key === 'Escape') { Find.close(); Tabs.active?.view?.focus(); }
});
$('#find-next').onclick = () => Find.run(true, true);
$('#find-prev').onclick = () => Find.run(false, true);
$('#find-close').onclick = () => Find.close();

/* ================= Close confirmation ================= */
const CloseDialog = {
  el: $('#close-dialog'),
  lastFocus: null,
  open() {
    if (!this.el.hidden) return;
    Menu.close();
    Popover.close();
    const n = Tabs.list.length;
    const restore = D.settings.startup === 'restore';
    $('#cd-title').textContent = `Close ${n} tabs?`;
    $('#cd-body').textContent = restore
      ? 'They’ll reopen next time you start Drift.'
      : 'They won’t be reopened next time — Drift is set to start with a new tab.';
    const live = [...Downloads.items.values()].filter((d) => d.state === 'progressing' || d.state === 'paused').length;
    const warn = $('#cd-warn');
    warn.hidden = !live;
    warn.textContent = live ? `${live} download${live === 1 ? ' is' : 's are'} still running and will stop.` : '';

    const shown = Tabs.list.slice(0, 7);
    $('#cd-stack').innerHTML = shown.map((t, i) => {
      if (isInternal(t.url)) return `<span class="app" style="--i:${i}"><img src="${esc(D.ICON)}" alt=""></span>`;
      const letter = esc((hostOf(t.url) || '?').slice(0, 1).toUpperCase());
      return `<span style="--i:${i}">${letter}${t.icon ? `<img src="${esc(t.icon)}" alt="" onerror="this.remove()">` : ''}</span>`;
    }).join('') + (n > shown.length ? `<span class="more" style="--i:${shown.length}">+${n - shown.length}</span>` : '');

    $('#cd-dont-ask').checked = false;
    this.lastFocus = document.activeElement;
    this.el.hidden = false;
    requestAnimationFrame(() => this.el.classList.add('show'));
    $('#cd-close').focus();
  },
  hide() {
    this.el.classList.remove('show');
    setTimeout(() => { this.el.hidden = true; }, animOn() ? 180 : 0);
    this.lastFocus?.focus?.();
  },
  isOpen() { return !this.el.hidden; },
  confirm() {
    window.drift.confirmClose({ dontAsk: $('#cd-dont-ask').checked });
  },
};
$('#cd-cancel').onclick = () => CloseDialog.hide();
$('#cd-close').onclick = () => CloseDialog.confirm();
CloseDialog.el.addEventListener('mousedown', (e) => { if (e.target === CloseDialog.el) CloseDialog.hide(); });
CloseDialog.el.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.stopPropagation(); CloseDialog.hide(); }
  else if (e.key === 'Enter' && !e.target.closest('.cd-check, #cd-cancel')) { e.preventDefault(); CloseDialog.confirm(); }
  else if (e.key === 'Tab') { // keep focus inside the dialog
    const f = $$('input, button', CloseDialog.el);
    const i = f.indexOf(document.activeElement);
    const next = e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : (i + 1) % f.length;
    e.preventDefault();
    f[next].focus();
  }
});

/* ================= Perf HUD ================= */
const Hud = {
  timer: null,
  start() {
    this.stop();
    if (!D.settings.showPerfHud) { $('#perf-hud').hidden = true; return; }
    $('#perf-hud').hidden = false;
    const tick = async () => {
      if (document.hidden) return;
      const m = await window.drift.metrics();
      $('#perf-hud .hud-ram').textContent = `${m.mb} MB`;
      $('#perf-hud .hud-cpu').textContent = `${m.cpu}%`;
      $('#perf-hud').classList.toggle('warn', m.mb > 1500);
    };
    tick();
    this.timer = setInterval(tick, D.game.active ? 6000 : 2500);
  },
  stop() { clearInterval(this.timer); this.timer = null; },
};
$('#perf-hud').onclick = () => Drawer.open('performance');
