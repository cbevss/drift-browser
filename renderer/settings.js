/* Settings overlay, generated from a schema. */

const ACCENTS = [
  ['#8b5cf6', 'Violet'], ['#3b82f6', 'Blue'], ['#22d3ee', 'Cyan'], ['#10b981', 'Emerald'],
  ['#84cc16', 'Lime'], ['#f59e0b', 'Amber'], ['#f97316', 'Orange'], ['#f43f5e', 'Crimson'], ['#ec4899', 'Pink'],
];

const SETTINGS_SCHEMA = [
  { id: 'general', title: 'General', icon: 'sliders', rows: [
    { key: 'searchEngine', type: 'select', label: 'Search engine', desc: 'Used by the address bar and new tab page',
      options: Object.entries(ENGINES).map(([v, e]) => [v, e.name]) },
    { key: 'searchSuggestions', type: 'toggle', label: 'Search suggestions', desc: 'Show suggestions from your search engine as you type' },
    { key: 'showQueryInAddressBar', type: 'toggle', label: 'Show search terms in the address bar', desc: 'Instead of the long results URL, with the drift. badge' },
    { key: 'driftLogoOnGoogle', type: 'toggle', label: 'drift. logo on Google results', desc: 'Swap the Google logo next to the search box for drift.' },
    { key: 'startup', type: 'seg', label: 'On startup', options: [['restore', 'Restore tabs'], ['newtab', 'New tab']] },
    { key: 'homePage', type: 'text', label: 'Home page', desc: 'Leave empty to use the Drift new tab page', placeholder: 'e.g. youtube.com' },
    { key: 'confirmCloseWindow', type: 'toggle', label: 'Confirm before closing several tabs' },
    { type: 'action', label: 'Default browser', desc: 'Make links from other apps (Slate, Discord, Steam…) open in Drift',
      button: 'Make Drift default', run: async () => { await window.drift.setDefaultBrowser(); toast('Pick Drift in the Windows settings window that just opened', { icon: 'info', timeout: 6000 }); } },
  ] },
  { id: 'appearance', title: 'Appearance', icon: 'palette', rows: [
    { key: 'accent', type: 'accent', label: 'Accent colour' },
    { key: 'animations', type: 'toggle', label: 'Animations', desc: 'Tab, panel and menu animations. Turn off for an instant, zero-motion UI' },
    { key: 'animationSpeed', type: 'seg', label: 'Animation speed', options: [[0.6, 'Snappy'], [1, 'Normal'], [1.5, 'Relaxed']], when: (s) => s.animations },
    { key: 'compactMode', type: 'toggle', label: 'Compact mode', desc: 'Slimmer toolbar and bookmarks bar' },
    { key: 'tabWidth', type: 'range', label: 'Tab width', desc: 'Width of each tab while there is room. Tabs shrink automatically when lots are open', min: 160, max: 360, step: 10, unit: 'px' },
    { key: 'showBookmarksBar', type: 'toggle', label: 'Bookmarks bar', desc: 'Ctrl+Shift+B' },
    { key: 'showHomeButton', type: 'toggle', label: 'Home button' },
    { key: 'newTabQuickLinks', type: 'toggle', label: 'Bookmarks on the new tab page' },
    { key: 'newTabClock', type: 'toggle', label: 'Clock on the new tab page' },
  ] },
  { id: 'privacy', title: 'Privacy & ad blocker', icon: 'shield', rows: [
    { key: 'adblock', type: 'toggle', label: 'Block ads', desc: 'EasyList + uBlock filter lists, updated automatically' },
    { key: 'blockTrackers', type: 'toggle', label: 'Block trackers', desc: 'Analytics, tracking pixels and fingerprinting scripts', when: (s) => s.adblock },
    { key: 'adblockAllowlist', type: 'list', label: 'Sites where blocking is paused', empty: 'None — pause a site from the shield button', when: (s) => s.adblock },
    { key: 'httpsUpgrade', type: 'toggle', label: 'Always use HTTPS', desc: 'Upgrade insecure links, falling back to HTTP only if a site has no HTTPS' },
    { key: 'doNotTrack', type: 'toggle', label: 'Send “Do Not Track” and Global Privacy Control' },
    { key: 'webrtcProtection', type: 'toggle', label: 'WebRTC IP leak protection', desc: 'Always on while the VPN is connected' },
    { key: 'saveHistory', type: 'toggle', label: 'Save browsing history' },
    { key: 'clearHistoryOnExit', type: 'toggle', label: 'Clear history when Drift closes' },
    { key: 'clearCookiesOnExit', type: 'toggle', label: 'Clear cookies & site data when Drift closes', desc: 'Signs you out of sites' },
    { type: 'action', label: 'Clear browsing data', desc: 'History, cache, or cookies & site data', button: 'Choose…', run: () => clearDataDialog() },
  ] },
  { id: 'passwords', title: 'Passwords & payments', icon: 'key', rows: [
    { key: 'autofillPopups', type: 'toggle', label: 'Show sign-in and card popups', desc: 'When you click a login or card box, offer your saved passwords, a strong password, or saved cards' },
    { key: 'savePasswords', type: 'toggle', label: 'Offer to save passwords', desc: 'After you sign in or sign up, ask whether to save the password' },
    { key: 'suggestPasswords', type: 'toggle', label: 'Suggest strong passwords', desc: 'On sign-up and change-password forms', when: (s) => s.autofillPopups },
    { key: 'saveCards', type: 'toggle', label: 'Offer to save cards', desc: 'Card number, name and expiry date. The security code (CVV) is never saved' },
    { type: 'note', html: 'Passwords and card numbers are encrypted with your computer’s login (Windows or your Linux keyring) and never leave this computer. Drift fills a password only on the site it was saved for.' },
    { type: 'vault' },
  ] },
  { id: 'performance', title: 'Performance', icon: 'zap', rows: [
    { key: 'hardwareAcceleration', type: 'toggle', label: 'GPU hardware acceleration', desc: 'Smoother video and site animations. Turn off if you see glitches or want to keep the GPU free for games', restart: true },
    { key: 'smoothScrolling', type: 'toggle', label: 'Smooth scrolling', restart: true },
    { key: 'sleepingTabs', type: 'toggle', label: 'Sleeping tabs', desc: 'Unload tabs you haven’t used for a while to free memory and CPU. They reload when you click them' },
    { key: 'sleepAfterMinutes', type: 'range', label: 'Put tabs to sleep after', min: 1, max: 120, step: 1, unit: 'min', when: (s) => s.sleepingTabs },
    { key: 'backgroundThrottling', type: 'toggle', label: 'Throttle background tabs', desc: 'Slows timers and animations in tabs you aren’t looking at' },
    { key: 'showPerfHud', type: 'toggle', label: 'Show RAM / CPU meter in the toolbar' },
  ] },
  { id: 'game', title: 'Game mode', icon: 'gamepad', rows: [
    { key: 'gameDetection', type: 'toggle', label: 'Detect when a game is running', desc: 'Checks for games from Steam, Epic, Riot, Ubisoft, EA, Battle.net, GOG, Xbox, Roblox and a built-in list' },
    { key: 'gameScanSeconds', type: 'range', label: 'Check every', min: 10, max: 120, step: 5, unit: 's', when: (s) => s.gameDetection },
    { key: 'customGames', type: 'tags', label: 'Extra games to detect', desc: 'Program names, e.g. minecraft.exe', placeholder: 'Add a game .exe and press Enter' },
    { key: 'gameModeSleepTabs', type: 'toggle', label: 'Sleep background tabs', desc: 'Frees RAM for the game' },
    { key: 'gameModeLowPriority', type: 'toggle', label: 'Lower Drift’s CPU priority', desc: 'Windows gives the game first pick of CPU time' },
    { key: 'gameModeNoAnimations', type: 'toggle', label: 'Pause Drift’s animations' },
    { key: 'gameModeMute', type: 'toggle', label: 'Mute all tabs' },
    { key: 'gameModeToast', type: 'toggle', label: 'Notify me when game mode switches' },
    { type: 'action', label: 'Try it', desc: 'Toggle game mode by hand (Ctrl+Shift+G)', button: 'Toggle game mode',
      run: async () => Game.apply(await window.drift.toggleGame(), { announce: true }) },
  ] },
  { id: 'vpn', title: 'VPN', icon: 'globe', rows: [
    { type: 'note', html: 'Drift routes all of its traffic through a <b>SOCKS5 or HTTP server</b> from your VPN provider (Mullvad, NordVPN, Surfshark, PIA, ProtonVPN and others give you these in their account pages), or through Tor. While it’s on, WebRTC IP leaks are blocked too.' },
    { key: 'vpnEnabled', type: 'toggle', label: 'VPN on', desc: 'Only connects once a server is set below' },
    { key: 'vpnProtocol', type: 'select', label: 'Protocol', options: [['socks5', 'SOCKS5'], ['socks4', 'SOCKS4'], ['http', 'HTTP'], ['https', 'HTTPS']] },
    { key: 'vpnHost', type: 'text', label: 'Server', placeholder: 'e.g. uk-lon.socks.provider.net' },
    { key: 'vpnPort', type: 'number', label: 'Port', min: 1, max: 65535 },
    { key: 'vpnUser', type: 'text', label: 'Username', placeholder: 'optional' },
    { key: 'vpnPass', type: 'password', label: 'Password', placeholder: 'optional — stored encrypted' },
    { key: 'vpnBypass', type: 'text', label: 'Don’t use the VPN for', desc: 'Comma-separated hosts', placeholder: '<local>, *.example.com' },
    { type: 'action', label: 'Presets', desc: 'Tor Browser or the Tor service must be running', button: 'Use Tor (127.0.0.1:9150)',
      run: () => setSetting({ vpnProtocol: 'socks5', vpnHost: '127.0.0.1', vpnPort: 9150, vpnUser: '' }).then(() => Settings.render()) },
    { type: 'action', label: 'Check connection', desc: 'Shows the IP address websites see', button: 'Test',
      run: async (btn) => { btn.disabled = true; const r = await window.drift.testVpn(); btn.disabled = false; toast(r.ok ? `IP ${r.ip} · ${r.country || ''}` : `Can’t connect: ${r.error}`, { icon: 'globe', timeout: 6000 }); } },
  ] },
  { id: 'shopping', title: 'Shopping', icon: 'cart', rows: [
    { key: 'priceCompare', type: 'toggle', label: 'Price compare', desc: 'Shows a tag in the address bar on product and game pages to find them cheaper elsewhere' },
    { key: 'shoppingRegion', type: 'seg', label: 'Stores', options: [['auto', 'Automatic'], ['uk', 'UK'], ['us', 'US']] },
  ] },
  { id: 'files', title: 'Downloads & files', icon: 'folder', rows: [
    { key: 'askWhereToSave', type: 'toggle', label: 'Ask where to save each download' },
    { key: 'downloadDir', type: 'folder', label: 'Download folder' },
    { key: 'fileManager', type: 'seg', label: 'Open folders with', options: [['auto', 'Automatic'], ['slate', 'Slate'], ['explorer', 'Explorer'], ['custom', 'Other…']],
      desc: () => (D.info.slate ? 'Slate is installed — “Show in folder” and local folders open in Slate' : 'Slate wasn’t found, so Automatic uses File Explorer') },
    { key: 'customFileManager', type: 'exe', label: 'File manager program', when: (s) => s.fileManager === 'custom' },
  ] },
  { id: 'shortcuts', title: 'Shortcuts', icon: 'code', rows: [{ type: 'shortcuts' }] },
  { id: 'about', title: 'About', icon: 'info', rows: [
    { type: 'about' },
    { key: 'autoUpdate', type: 'toggle', label: 'Update Drift automatically', desc: 'Downloads new versions from GitHub in the background and installs them when you close Drift' },
  ] },
];

const SHORTCUT_LIST = [
  ['New tab', 'Ctrl+T'], ['Close tab', 'Ctrl+W'], ['Reopen closed tab', 'Ctrl+Shift+T'], ['Next / previous tab', 'Ctrl+Tab / Ctrl+Shift+Tab'],
  ['Jump to tab 1–8 / last', 'Ctrl+1…8 / Ctrl+9'], ['Address bar', 'Ctrl+L'], ['Open in new tab from address bar', 'Alt+Enter'],
  ['Find in page', 'Ctrl+F'], ['Bookmark page', 'Ctrl+D'], ['History', 'Ctrl+H'], ['Downloads', 'Ctrl+J'], ['Bookmarks', 'Ctrl+Shift+O'],
  ['Bookmarks bar', 'Ctrl+Shift+B'], ['Performance', 'Ctrl+Shift+Esc'], ['Game mode', 'Ctrl+Shift+G'], ['Mute tab', 'Ctrl+Shift+M'],
  ['Zoom in / out / reset', 'Ctrl+= / Ctrl+- / Ctrl+0'], ['Hard reload', 'Ctrl+Shift+R'], ['Full screen', 'F11'], ['Developer tools', 'F12'],
  ['Settings', 'Ctrl+,'], ['Close tab', 'Middle-click tab'], ['Pin tab', 'Double-click tab'],
];

const Settings = {
  el: $('#settings'),
  nav: $('#settings-nav'),
  body: $('#settings-body'),
  filter: $('#settings-filter'),
  section: 'general',

  open(section) {
    if (section) this.section = section;
    this.el.hidden = false;
    requestAnimationFrame(() => this.el.classList.add('show'));
    this.filter.value = '';
    this.renderNav();
    this.render();
  },
  close() {
    this.el.classList.remove('show');
    setTimeout(() => { this.el.hidden = true; }, animOn() ? 200 : 0);
  },
  isOpen() { return !this.el.hidden; },

  renderNav() {
    this.nav.innerHTML = `<div class="settings-title">Settings</div>` + SETTINGS_SCHEMA.map((s) =>
      `<button data-sec="${s.id}" class="${s.id === this.section ? 'on' : ''}">${icon(s.icon)}<span>${s.title}</span></button>`).join('');
  },

  render() {
    const q = this.filter.value.trim().toLowerCase();
    const s = D.settings;
    const sections = q ? SETTINGS_SCHEMA : SETTINGS_SCHEMA.filter((x) => x.id === this.section);
    this.body.innerHTML = sections.map((sec) => {
      const rows = sec.rows.filter((r) => (!r.when || r.when(s)) && (!q || `${r.label || ''} ${typeof r.desc === 'string' ? r.desc : ''} ${sec.title}`.toLowerCase().includes(q)));
      if (!rows.length) return '';
      return `<section class="set-sec"><h2>${icon(sec.icon)}${sec.title}</h2><div class="set-card">${rows.map((r) => this.row(r, s)).join('')}</div></section>`;
    }).join('') || `<div class="empty">${icon('search')}<p>No settings match “${esc(q)}”.</p></div>`;
    this.bind();
  },

  row(r, s) {
    const desc = typeof r.desc === 'function' ? r.desc() : r.desc;
    const text = `<span class="row-text"><b>${esc(r.label || '')}${r.restart ? ' <em class="tagpill">restart</em>' : ''}</b>${desc ? `<small>${esc(desc)}</small>` : ''}</span>`;
    const k = r.key;
    const v = s[k];
    switch (r.type) {
      case 'toggle':
        return `<label class="row toggle-row">${text}<input type="checkbox" class="switch" data-key="${k}" ${v ? 'checked' : ''}></label>`;
      case 'select':
        return `<div class="row">${text}<select class="field" data-key="${k}">${r.options.map(([ov, ol]) => `<option value="${ov}" ${String(v) === String(ov) ? 'selected' : ''}>${esc(ol)}</option>`).join('')}</select></div>`;
      case 'seg':
        return `<div class="row">${text}<div class="seg" data-key="${k}">${r.options.map(([ov, ol]) => `<button data-v="${ov}" class="${String(v) === String(ov) ? 'on' : ''}">${esc(ol)}</button>`).join('')}</div></div>`;
      case 'range':
        return `<div class="row">${text}<div class="range"><input type="range" data-key="${k}" min="${r.min}" max="${r.max}" step="${r.step}" value="${v}"><output>${v} ${r.unit}</output></div></div>`;
      case 'text': case 'password': case 'number':
        return `<div class="row">${text}<input class="field" data-key="${k}" type="${r.type}" ${r.min ? `min="${r.min}" max="${r.max}"` : ''} spellcheck="false" placeholder="${esc(r.type === 'password' && s.vpnPassSet ? '•••••••• (saved)' : r.placeholder || '')}" value="${r.type === 'password' ? '' : esc(v ?? '')}"></div>`;
      case 'accent':
        return `<div class="row">${text}<div class="swatches">${ACCENTS.map(([c, n]) => `<button class="swatch ${v === c ? 'on' : ''}" data-color="${c}" title="${n}" style="--c:${c}"></button>`).join('')}
          <label class="swatch custom ${ACCENTS.some(([c]) => c === v) ? '' : 'on'}" title="Custom colour" style="--c:${esc(v)}"><input type="color" data-key="${k}" value="${esc(v)}"></label></div></div>`;
      case 'list': {
        const items = v || [];
        return `<div class="row col">${text}<div class="chips">${items.length ? items.map((it) => `<span class="chip-item">${esc(it)}<button data-remove="${k}" data-v="${esc(it)}">${icon('x')}</button></span>`).join('') : `<small class="muted">${esc(r.empty)}</small>`}</div></div>`;
      }
      case 'tags':
        return `<div class="row col">${text}<div class="chips">${(v || []).map((it) => `<span class="chip-item">${esc(it)}<button data-remove="${k}" data-v="${esc(it)}">${icon('x')}</button></span>`).join('')}
          <input class="field tag-input" data-tags="${k}" placeholder="${esc(r.placeholder)}" spellcheck="false"></div></div>`;
      case 'folder':
        return `<div class="row">${text}<div class="pick"><span class="path">${esc(v || D.info.downloads || 'Downloads')}</span><button class="btn ghost sm" data-pick-folder="${k}">Change</button></div></div>`;
      case 'exe':
        return `<div class="row">${text}<div class="pick"><span class="path">${esc(v || 'Not set')}</span><button class="btn ghost sm" data-pick-exe="${k}">Browse…</button></div></div>`;
      case 'action':
        return `<div class="row">${text}<button class="btn ghost" data-action="${esc(r.label)}">${esc(r.button)}</button></div>`;
      case 'note':
        return `<div class="row note-row"><p>${r.html}</p></div>`;
      case 'vault':
        return '<div class="vault" id="vault-box"></div>';
      case 'shortcuts':
        return `<div class="shortcut-grid">${SHORTCUT_LIST.map(([a, k2]) => `<div><span>${esc(a)}</span><kbd>${esc(k2)}</kbd></div>`).join('')}</div>`;
      case 'about':
        return `<div class="about"><div class="about-logo">drift<i>.</i></div>
          <p>Version ${esc(D.info.version)} · Chromium ${esc(D.info.chrome)} · Electron ${esc(D.info.electron)}</p>
          <p class="muted">Settings, history and bookmarks are stored in ${esc(D.info.userData)}</p>
          <p class="update-line" id="update-line">${esc(updateText(D.update))}</p>
          <div class="about-actions"><button class="btn" id="check-update">${D.update?.status === 'ready' ? 'Restart to update' : 'Check for updates'}</button>
          <button class="btn ghost danger" id="reset-settings">Reset all settings</button></div></div>`;
      default: return '';
    }
  },

  bind() {
    const b = this.body;
    $$('input.switch[data-key]', b).forEach((n) => { n.onchange = () => this.set({ [n.dataset.key]: n.checked }); });
    $$('select[data-key]', b).forEach((n) => { n.onchange = () => this.set({ [n.dataset.key]: n.value }); });
    $$('.seg[data-key] button', b).forEach((n) => {
      n.onclick = () => {
        const key = n.parentElement.dataset.key;
        const raw = n.dataset.v;
        this.set({ [key]: isNaN(+raw) ? raw : +raw });
      };
    });
    $$('input[type=range][data-key]', b).forEach((n) => {
      const unit = n.nextElementSibling.textContent.split(' ')[1] || '';
      n.oninput = () => { n.nextElementSibling.textContent = `${n.value} ${unit}`; };
      n.onchange = () => this.set({ [n.dataset.key]: +n.value }, false);
    });
    $$('input.field[data-key]', b).forEach((n) => {
      const commit = () => {
        const val = n.type === 'number' ? +n.value : n.value.trim();
        if (n.type === 'password' && !val) return;
        if (n.type !== 'password' && val === D.settings[n.dataset.key]) return;
        this.set({ [n.dataset.key]: val }, n.type === 'password');
        if (n.type === 'password') { n.value = ''; n.placeholder = '•••••••• (saved)'; }
      };
      n.onchange = commit;
      n.onkeydown = (e) => { if (e.key === 'Enter') { commit(); n.blur(); } };
    });
    $$('.swatch[data-color]', b).forEach((n) => { n.onclick = () => this.set({ accent: n.dataset.color }); });
    $$('input[type=color][data-key]', b).forEach((n) => {
      n.oninput = () => applyAccent(n.value);
      n.onchange = () => this.set({ accent: n.value });
    });
    $$('[data-remove]', b).forEach((n) => {
      n.onclick = () => {
        const key = n.dataset.remove;
        this.set({ [key]: (D.settings[key] || []).filter((x) => x !== n.dataset.v) });
      };
    });
    $$('[data-tags]', b).forEach((n) => {
      n.onkeydown = (e) => {
        if (e.key !== 'Enter' || !n.value.trim()) return;
        const key = n.dataset.tags;
        const val = n.value.trim().toLowerCase();
        this.set({ [key]: [...new Set([...(D.settings[key] || []), val])] }).then(() => $(`[data-tags="${key}"]`, this.body)?.focus());
      };
    });
    $$('[data-pick-folder]', b).forEach((n) => { n.onclick = async () => { const p = await window.drift.pickFolder(); if (p) this.set({ [n.dataset.pickFolder]: p }); }; });
    $$('[data-pick-exe]', b).forEach((n) => { n.onclick = async () => { const p = await window.drift.pickExe(); if (p) this.set({ [n.dataset.pickExe]: p }); }; });
    $$('[data-action]', b).forEach((n) => {
      const row = SETTINGS_SCHEMA.flatMap((s) => s.rows).find((r) => r.type === 'action' && r.label === n.dataset.action);
      n.onclick = () => row?.run(n);
    });
    const vaultBox = $('#vault-box', b);
    if (vaultBox) renderVault(vaultBox);
    const upd = $('#check-update', b);
    if (upd) {
      upd.onclick = async () => {
        if (D.update?.status === 'ready') return window.drift.installUpdate();
        upd.disabled = true;
        D.update = { ...D.update, ...(await window.drift.checkUpdate()) };
        upd.disabled = false;
        renderUpdateLine();
      };
    }
    const reset = $('#reset-settings', b);
    if (reset) reset.onclick = async () => {
      if (!confirm('Reset every Drift setting to its default? Bookmarks and history are kept.')) return;
      D.settings = await window.drift.resetSettings();
      onSettingsChanged();
      this.render();
      toast('Settings reset', { icon: 'restore' });
    };
  },

  async set(patch, rerender = true) {
    await setSetting(patch);
    if (rerender) this.render();
  },
};

Settings.nav.addEventListener('click', (e) => {
  const b = e.target.closest('[data-sec]');
  if (!b) return;
  Settings.section = b.dataset.sec;
  Settings.filter.value = '';
  Settings.renderNav();
  Settings.render();
  Settings.body.scrollTop = 0;
});
Settings.filter.addEventListener('input', debounce(() => Settings.render(), 100));
$('#settings-close').onclick = () => Settings.close();
Settings.el.addEventListener('mousedown', (e) => { if (e.target === Settings.el) Settings.close(); });

function clearDataDialog() {
  const anchor = $('[data-action="Clear browsing data"]') || $('#menu-btn');
  const p = Popover.open(anchor, `
    <h3>${icon('trash')} Clear browsing data</h3>
    ${toggleHtml('cd-history', true, 'Browsing history')}
    ${toggleHtml('cd-cache', true, 'Cached images and files')}
    ${toggleHtml('cd-cookies', false, 'Cookies and site data', 'Signs you out of most sites')}
    ${toggleHtml('cd-downloads', false, 'Download list')}
    <div class="pop-actions"><button class="btn ghost" id="cd-cancel">Cancel</button><button class="btn danger" id="cd-go">Clear data</button></div>`, { width: 340 });
  if (!p) return;
  $('#cd-cancel', p).onclick = () => Popover.close();
  $('#cd-go', p).onclick = async () => {
    const what = { history: $('#cd-history', p).checked, cache: $('#cd-cache', p).checked, cookies: $('#cd-cookies', p).checked, downloads: $('#cd-downloads', p).checked };
    Popover.close();
    await window.drift.clearData(what);
    if (what.downloads) Downloads.prune();
    toast('Browsing data cleared', { icon: 'check' });
  };
}

/* ---------- updates ---------- */
function updateText(u) {
  if (!u || u.supported === false || u.status === 'unsupported') return 'Updates are installed from GitHub Releases in the installed app.';
  switch (u.status) {
    case 'checking': return 'Checking for updates…';
    case 'latest': return 'Drift is up to date.';
    case 'downloading': return `Downloading version ${u.version || ''} — ${u.percent || 0}%`;
    case 'ready': return `Version ${u.version} is ready. It installs when you restart Drift.`;
    case 'error': return `Couldn’t check for updates: ${u.error || 'unknown error'}`;
    default: return D.settings.autoUpdate ? 'Drift checks for updates in the background.' : 'Automatic updates are off.';
  }
}
function renderUpdateLine() {
  const line = document.getElementById('update-line');
  if (line) line.textContent = updateText(D.update);
  const btn = document.getElementById('check-update');
  if (btn) btn.textContent = D.update?.status === 'ready' ? 'Restart to update' : 'Check for updates';
}
