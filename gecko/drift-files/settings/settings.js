// Drift settings. A privileged page: each row reads and writes a browser preference directly.
// Drift's own features use drift.* preferences (read by chrome.mjs); the rest are Firefox's own.
const drift = ChromeUtils.importESModule('resource://drift/chrome.mjs');
const P = Services.prefs;
const ICONS = window.DRIFT_ICONS;
const icon = (name) => `<svg class="ic" viewBox="0 0 24 24">${ICONS[name] || ''}</svg>`;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const $ = (s, el = document) => el.querySelector(s);
// Privileged pages strip buttons, inputs and SVG from innerHTML; every string here is built from
// Drift's own settings list with values escaped, so the unfiltered parser is safe.
const html = (el, markup) => el.setHTMLUnsafe(markup);
const START_PAGE = () => P.getDefaultBranch('').getStringPref('browser.startup.homepage', '');

function get(name, fallback) {
  try {
    switch (P.getPrefType(name)) {
      case P.PREF_BOOL: return P.getBoolPref(name);
      case P.PREF_INT: return P.getIntPref(name);
      case P.PREF_STRING: return P.getStringPref(name);
    }
  } catch {}
  return fallback;
}
function set(name, value) {
  if (typeof value === 'boolean') P.setBoolPref(name, value);
  else if (typeof value === 'number') P.setIntPref(name, value);
  else P.setStringPref(name, String(value));
}
const topWin = () => Services.wm.getMostRecentWindow('navigator:browser');
function openTab(url) { topWin().switchToTabHavingURI(url, true, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }); }

function toast(text, ic = 'check') {
  const t = document.createElement('div');
  t.className = 'toast';
  html(t, `${icon(ic)}<span>${esc(text)}</span>`);
  $('#toasts').append(t);
  setTimeout(() => t.remove(), 3800);
}

const ACCENTS = [
  ['#8b5cf6', 'Violet'], ['#3b82f6', 'Blue'], ['#22d3ee', 'Cyan'], ['#10b981', 'Emerald'],
  ['#84cc16', 'Lime'], ['#f59e0b', 'Amber'], ['#f97316', 'Orange'], ['#f43f5e', 'Crimson'], ['#ec4899', 'Pink'],
];

/* Row helpers. `pref` rows read and write one preference; `get`/`set` rows map a Drift choice onto Firefox's. */
const toggle = (pref, label, desc, extra = {}) => ({ type: 'toggle', pref, label, desc, ...extra });
const TRANSLATE_LANGS = ['ar', 'bg', 'ca', 'cs', 'da', 'de', 'el', 'en', 'es', 'et', 'fa', 'fi', 'fr', 'hr', 'hu', 'id', 'it', 'ja', 'ko', 'lt', 'lv',
  'nl', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'sv', 'tr', 'uk', 'vi', 'zh'];
const langName = (c) => { try { return new Intl.DisplayNames([c], { type: 'language' }).of(c); } catch { return c; } };
const SCHEMA = [
  { id: 'general', title: 'General', icon: 'sliders', rows: [
    { type: 'action', label: 'Search engine', desc: 'Used by the address bar. Drift uses Google unless you pick another', button: 'Choose…', run: () => openTab('about:preferences#search') },
    toggle('browser.search.suggest.enabled', 'Search suggestions', 'Show suggestions from your search engine as you type'),
    { type: 'select', pref: 'drift.translate.lang', def: '', label: 'Translate pages to', desc: 'The translate button shows next to the ad blocker on pages in another language',
      options: [['', `Windows language (${langName(drift.windowsLanguage())})`], ...TRANSLATE_LANGS.map((c) => [c, langName(c)]).sort((a, b) => a[1].localeCompare(b[1]))] },
    toggle('drift.googleLogo', 'drift. logo on Google results', 'Swap the Google logo next to the search box for drift.', { def: true }),
    { type: 'seg', label: 'On startup', get: () => (get('browser.startup.page', 3) === 3 ? 'restore' : 'newtab'),
      set: (v) => set('browser.startup.page', v === 'restore' ? 3 : 1), options: [['restore', 'Restore tabs'], ['newtab', 'New tab']] },
    { type: 'text', label: 'Home page', desc: 'Leave empty to use the Drift new tab page', placeholder: 'e.g. youtube.com',
      get: () => { const v = get('browser.startup.homepage', ''); return v === START_PAGE() ? '' : v; },
      set: (v) => { v = v.trim(); if (!v) P.clearUserPref('browser.startup.homepage'); else set('browser.startup.homepage', /^[a-z]+:/i.test(v) ? v : 'https://' + v); } },
    toggle('browser.tabs.warnOnClose', 'Confirm before closing several tabs'),
    { type: 'action', label: 'Default browser', desc: 'Make links from other apps (Slate, Discord, Steam…) open in Drift', button: 'Make Drift default',
      run: () => {
        try { drift.openDefaultAppsSettings(); toast('In the Windows window that opened, click Set default', 'info'); }
        catch { toast('Windows didn’t open its default apps settings. Open Settings › Apps › Default apps and pick Drift.', 'info'); }
      } },
  ] },
  { id: 'appearance', title: 'Appearance', icon: 'palette', rows: [
    { type: 'accent', label: 'Accent colour', pref: 'drift.accent' },
    { type: 'toggle', label: 'Animations', desc: 'Tab, panel and menu animations. Turn off for an instant, zero-motion UI',
      get: () => get('ui.prefersReducedMotion', 0) !== 1, set: (v) => (v ? P.clearUserPref('ui.prefersReducedMotion') : set('ui.prefersReducedMotion', 1)) },
    { type: 'toggle', label: 'Bookmarks bar', desc: 'Ctrl+Shift+B',
      get: () => get('browser.toolbars.bookmarks.visibility', 'always') !== 'never', set: (v) => set('browser.toolbars.bookmarks.visibility', v ? 'always' : 'never') },
  ] },
  { id: 'privacy', title: 'Privacy & ad blocker', icon: 'shield', rows: [
    { type: 'action', label: 'Block ads', desc: 'uBlock Origin is built in. Click its shield in the toolbar to pause it on a site', button: 'Ad blocker settings',
      run: async () => {
        const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
        const a = await AddonManager.getAddonByID('uBlock0@raymondhill.net');
        if (a?.optionsURL) openTab(a.optionsURL); else openTab('about:addons');
      } },
    toggle('drift.redirects.block', 'Block redirects', 'Stop pages from sending you to another site, or opening one in a new tab, when you didn’t click a link to it', { def: true }),
    toggle('drift.redirects.ask', 'Ask before each redirect', 'Shows a small popup at the top right with where it goes, and Go or Stay. Turn off to block redirects without asking',
      { def: true, when: () => get('drift.redirects.block', true) }),
    toggle('privacy.trackingprotection.enabled', 'Block trackers', 'Analytics, tracking pixels and fingerprinting scripts'),
    toggle('dom.security.https_first', 'Always use HTTPS', 'Upgrade insecure links, falling back to HTTP only if a site has no HTTPS'),
    { type: 'toggle', label: 'Send “Do Not Track” and Global Privacy Control',
      get: () => get('privacy.globalprivacycontrol.enabled', true), set: (v) => { set('privacy.globalprivacycontrol.enabled', v); set('privacy.donottrackheader.enabled', v); } },
    toggle('places.history.enabled', 'Save browsing history'),
    { type: 'toggle', label: 'Clear history when Drift closes',
      get: () => get('privacy.sanitize.sanitizeOnShutdown', false) && get('privacy.clearOnShutdown_v2.browsingHistoryAndDownloads', true),
      set: (v) => { set('privacy.clearOnShutdown_v2.browsingHistoryAndDownloads', v); syncShutdown(); } },
    { type: 'toggle', label: 'Clear cookies & site data when Drift closes', desc: 'Signs you out of sites',
      get: () => get('privacy.sanitize.sanitizeOnShutdown', false) && get('privacy.clearOnShutdown_v2.cookiesAndStorage', true),
      set: (v) => { set('privacy.clearOnShutdown_v2.cookiesAndStorage', v); syncShutdown(); } },
    { type: 'action', label: 'Clear browsing data', desc: 'History, cache, or cookies & site data', button: 'Choose…',
      run: () => { const w = topWin(); try { w.Sanitizer ? w.Sanitizer.showUI(w) : ChromeUtils.importESModule('resource:///modules/Sanitizer.sys.mjs').Sanitizer.showUI(w); } catch { openTab('about:preferences#privacy'); } } },
  ] },
  { id: 'passwords', title: 'Passwords & payments', icon: 'key', rows: [
    toggle('signon.rememberSignons', 'Offer to save passwords', 'After you sign in or sign up, ask whether to save the password'),
    toggle('signon.generation.enabled', 'Suggest strong passwords', 'On sign-up and change-password forms'),
    toggle('signon.autofillForms', 'Fill in saved passwords', 'Fill your username and password when you open a sign-in page'),
    toggle('extensions.formautofill.creditCards.enabled', 'Offer to save cards', 'Card number, name and expiry date. The security code (CVV) is never saved'),
    toggle('extensions.formautofill.addresses.enabled', 'Save and fill addresses'),
    { type: 'note', html: 'Passwords and cards are stored on this computer and only filled on the site they were saved for. Set a <b>primary password</b> in Firefox’s privacy settings to lock them.' },
    { type: 'action', label: 'Saved passwords', desc: 'See, edit, export or delete them', button: 'Open', run: () => openTab('about:logins') },
    { type: 'action', label: 'Saved cards and addresses', button: 'Open', run: () => openTab('about:preferences#privacy-payment-methods-autofill') },
  ] },
  { id: 'performance', title: 'Performance', icon: 'zap', rows: [
    { type: 'toggle', label: 'GPU hardware acceleration', restart: true, desc: 'Smoother video and site animations. Turn off if you see glitches or want to keep the GPU free for games',
      get: () => !get('layers.acceleration.disabled', false), set: (v) => set('layers.acceleration.disabled', !v) },
    toggle('general.smoothScroll', 'Smooth scrolling'),
    toggle('browser.tabs.unloadOnLowMemory', 'Sleeping tabs', 'Unload tabs you haven’t used for a while when memory runs low. They reload when you click them'),
    toggle('drift.hud.show', 'Show RAM / CPU meter in the toolbar', '', { def: true }),
    { type: 'action', label: 'What’s using memory', desc: 'Every tab and add-on with its memory and CPU', button: 'Open', run: () => openTab('about:processes') },
  ] },
  { id: 'game', title: 'Game mode', icon: 'gamepad', rows: [
    toggle('drift.gamemode.auto', 'Detect when a game is running', 'Checks for games from Steam, Epic, Riot, Ubisoft, EA, Battle.net, GOG, Xbox, Roblox and a built-in list', { def: true }),
    { type: 'range', pref: 'drift.gamemode.seconds', def: 30, label: 'Check every', min: 10, max: 120, step: 5, unit: 's', when: () => get('drift.gamemode.auto', true) },
    { type: 'text', pref: 'drift.gamemode.custom', label: 'Extra games to detect', desc: 'Program names, separated by commas', placeholder: 'minecraft.exe, valorant.exe' },
    { type: 'note', html: 'While a game runs, Drift puts background tabs to sleep, pauses its animations and lowers its own CPU priority so the game gets first pick.' },
    { type: 'action', label: 'Try it', desc: 'Toggle game mode by hand (Ctrl+Shift+G)', button: 'Toggle game mode', run: () => drift.toggleGame() },
  ] },
  { id: 'vpn', title: 'VPN', icon: 'globe', rows: [
    { type: 'note', html: 'Drift routes all of its traffic through a <b>SOCKS5 or HTTP server</b> from your VPN provider (Mullvad, NordVPN, Surfshark, PIA, ProtonVPN and others give you these in their account pages), or through Tor.' },
    { type: 'toggle', label: 'VPN on', desc: 'Only connects once a server is set below',
      get: () => drift.vpnOn(), set: (v) => { if (v && !get('drift.vpn.host', '').trim()) { toast('Enter a server first', 'globe'); render(); return; } drift.applyVpn(v); } },
    { type: 'select', pref: 'drift.vpn.protocol', def: 'socks5', label: 'Protocol', options: [['socks5', 'SOCKS5'], ['http', 'HTTP']], after: reconnectVpn },
    { type: 'text', pref: 'drift.vpn.host', label: 'Server', placeholder: 'e.g. uk-lon.socks.provider.net', after: reconnectVpn },
    { type: 'number', pref: 'drift.vpn.port', def: 1080, label: 'Port', min: 1, max: 65535, after: reconnectVpn },
    { type: 'action', label: 'Presets', desc: 'Tor Browser or the Tor service must be running', button: 'Use Tor (127.0.0.1:9150)',
      run: () => { set('drift.vpn.protocol', 'socks5'); set('drift.vpn.host', '127.0.0.1'); set('drift.vpn.port', 9150); reconnectVpn(); render(); } },
  ] },
  { id: 'shopping', title: 'Shopping', icon: 'cart', rows: [
    toggle('drift.price.enabled', 'Price compare', 'Shows a tag in the address bar on product and game pages to find them cheaper elsewhere', { def: true }),
    { type: 'note', html: 'Click the tag to see stores, cheapest first where the store allows it. Switch between <b>UK</b> and <b>US</b> stores at the bottom of that list.' },
  ] },
  { id: 'files', title: 'Downloads & files', icon: 'folder', rows: [
    { type: 'toggle', label: 'Ask where to save each download', get: () => !get('browser.download.useDownloadDir', true), set: (v) => set('browser.download.useDownloadDir', !v) },
    { type: 'action', label: 'Download folder', desc: () => get('browser.download.dir', '') || 'Downloads', button: 'Change…',
      run: () => {
        const fp = Cc['@mozilla.org/filepicker;1'].createInstance(Ci.nsIFilePicker);
        fp.init(window.browsingContext, 'Download folder', Ci.nsIFilePicker.modeGetFolder);
        fp.open((r) => { if (r === Ci.nsIFilePicker.returnOK) { P.setIntPref('browser.download.folderList', 2); P.setComplexValue('browser.download.dir', Ci.nsIFile, fp.file); render(); } });
      } },
    { type: 'seg', pref: 'drift.files.manager', def: 'auto', label: 'Open folders with', options: [['auto', 'Automatic'], ['slate', 'Slate'], ['explorer', 'Explorer']],
      desc: () => (drift.slateInstalled() ? 'Slate is installed: local folders open in Slate' : 'Slate wasn’t found, so Automatic uses File Explorer') },
  ] },
  { id: 'shortcuts', title: 'Shortcuts', icon: 'code', rows: [{ type: 'shortcuts' }] },
  { id: 'about', title: 'About', icon: 'info', rows: [
    { type: 'about' },
    toggle('drift.update.auto', 'Update Drift automatically', 'Downloads new versions from GitHub in the background and installs them when you close Drift', { def: true }),
    { type: 'update', label: 'Updates' },
    { type: 'action', label: 'All browser settings', desc: 'Firefox’s full settings: languages, fonts, permissions and more', button: 'Open', run: () => openTab('about:preferences') },
  ] },
];

const SHORTCUTS = [
  ['New tab', 'Ctrl+T'], ['Close tab', 'Ctrl+W'], ['Reopen closed tab', 'Ctrl+Shift+T'], ['Next / previous tab', 'Ctrl+Tab / Ctrl+Shift+Tab'],
  ['Jump to tab 1–8 / last', 'Ctrl+1…8 / Ctrl+9'], ['Address bar', 'Ctrl+L'], ['Find in page', 'Ctrl+F'], ['Bookmark page', 'Ctrl+D'],
  ['History', 'Ctrl+H'], ['Downloads', 'Ctrl+J'], ['Bookmarks', 'Ctrl+Shift+O'], ['Bookmarks bar', 'Ctrl+Shift+B'],
  ['Game mode', 'Ctrl+Shift+G'], ['Mute tab', 'Ctrl+M'], ['Zoom in / out / reset', 'Ctrl+= / Ctrl+- / Ctrl+0'], ['Hard reload', 'Ctrl+Shift+R'],
  ['Full screen', 'F11'], ['Developer tools', 'F12'], ['Settings', 'Ctrl+,'], ['Close tab', 'Middle-click tab'],
];

function syncShutdown() {
  set('privacy.sanitize.sanitizeOnShutdown', get('privacy.clearOnShutdown_v2.browsingHistoryAndDownloads', false) || get('privacy.clearOnShutdown_v2.cookiesAndStorage', false));
}
function reconnectVpn() { if (drift.vpnOn()) drift.applyVpn(true); }

/* Reading and writing a row's value. */
const value = (r) => (r.get ? r.get() : get(r.pref, r.def ?? (r.type === 'toggle' ? false : '')));
function write(r, v) {
  if (r.set) r.set(v); else set(r.pref, v);
  r.after?.();
}
const text = (x) => (typeof x === 'function' ? x() : x);

let section = location.hash.slice(1) || 'general';

function rowHtml(r, i) {
  const head = (extra = '') => `<div class="row-text"><b>${esc(r.label)}${r.restart ? '<span class="restart">Restart Drift</span>' : ''}</b>${r.desc ? `<small>${esc(text(r.desc))}</small>` : ''}${extra}</div>`;
  switch (r.type) {
    case 'toggle': return `<label class="row">${head()}<input type="checkbox" class="switch" data-i="${i}" ${value(r) ? 'checked' : ''}></label>`;
    case 'seg': return `<div class="row">${head()}<div class="seg" role="radiogroup">${r.options.map(([v, l]) =>
      `<button role="radio" aria-checked="${String(value(r)) === v}" class="${String(value(r)) === v ? 'on' : ''}" data-i="${i}" data-v="${v}">${esc(l)}</button>`).join('')}</div></div>`;
    case 'select': return `<div class="row">${head()}<select class="field" data-i="${i}">${r.options.map(([v, l]) => `<option value="${v}" ${value(r) === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`;
    case 'text': return `<div class="row">${head()}<input class="field" data-i="${i}" spellcheck="false" placeholder="${esc(r.placeholder || '')}" value="${esc(value(r))}"></div>`;
    case 'number': return `<div class="row">${head()}<input class="field" type="number" data-i="${i}" min="${r.min}" max="${r.max}" value="${esc(value(r))}"></div>`;
    case 'range': return `<div class="row">${head()}<span class="range"><input type="range" data-i="${i}" min="${r.min}" max="${r.max}" step="${r.step}" value="${value(r)}"><output>${value(r)}${r.unit}</output></span></div>`;
    case 'action': return `<div class="row">${head()}<button class="btn ghost" data-i="${i}">${esc(r.button)}</button></div>`;
    case 'note': return `<div class="row note-row"><p>${r.html}</p></div>`;
    case 'accent': {
      const cur = get(r.pref, '#8b5cf6');
      return `<div class="row">${head()}<div class="seg">${ACCENTS.map(([c, n]) =>
        `<button class="${cur === c ? 'on' : ''}" data-i="${i}" data-v="${c}" title="${n}" aria-label="${n}"><span style="display:inline-block;width:14px;height:14px;border-radius:50%;background:${c};box-shadow:0 0 8px ${c}66;vertical-align:-2px"></span></button>`).join('')}</div></div>`;
    }
    case 'update': {
      const u = drift.update;
      const line = !drift.updatesSupported() ? 'Updates work in the installed copy of Drift'
        : { idle: 'Not checked yet', checking: 'Checking…', latest: 'Drift is up to date', downloading: `Downloading Drift ${u.version}… ${u.percent}%`,
            ready: `Drift ${u.version} is ready. It installs when you close Drift`, error: `Couldn’t update: ${u.error}`, unsupported: 'Updates work in the installed copy of Drift' }[u.status];
      const btn = u.status === 'ready' ? '<button class="btn" data-i="' + i + '" data-v="restart">Restart to update</button>'
        : '<button class="btn ghost" data-i="' + i + '" data-v="check"' + (drift.updatesSupported() ? '' : ' disabled') + '>Check now</button>';
      return `<div class="row"><div class="row-text"><b>Updates</b><small>${esc(line)}</small></div>${btn}</div>`;
    }
    case 'shortcuts': return `<div class="shortcut-grid">${SHORTCUTS.map(([a, k]) => `<div><span>${esc(a)}</span><kbd>${esc(k)}</kbd></div>`).join('')}</div>`;
    case 'about': return `<div class="about"><div class="about-logo">drift<i>.</i></div><p>Version ${esc(window.DRIFT_VERSION)} · built on Firefox ${esc(Services.appinfo.version)}</p><p>A fast, private browser for gaming and everyday use.</p></div>`;
  }
  return '';
}

function sectionHtml(sec, rows) {
  return `<section class="set-sec"><h2>${icon(sec.icon)}${esc(sec.title)}</h2><div class="set-card">${rows.map(([r, i]) => rowHtml(r, i)).join('')}</div></section>`;
}

let flat = [];
function render() {
  const q = $('#filter').value.trim().toLowerCase();
  flat = [];
  const add = (r) => (flat.push(r), flat.length - 1);
  let out = '';
  for (const sec of SCHEMA) {
    if (!q && sec.id !== section) continue;
    const rows = sec.rows.filter((r) => !r.when || r.when())
      .filter((r) => !q || `${r.label || ''} ${text(r.desc) || ''} ${sec.title}`.toLowerCase().includes(q));
    if (rows.length) out += sectionHtml(sec, rows.map((r) => [r, add(r)]));
  }
  html($('#body'), out || `<p class="empty-search">No settings match “${esc(q)}”.</p>`);
  for (const b of document.querySelectorAll('#nav button')) b.classList.toggle('on', !q && b.dataset.id === section);
}

function renderNav() {
  const tmp = document.createElement('div');
  html(tmp, SCHEMA.map((s) => `<button data-id="${s.id}">${icon(s.icon)}<span>${esc(s.title)}</span></button>`).join(''));
  $('#nav').append(...tmp.children);
}

/* Events, delegated so re-rendering keeps working. */
document.addEventListener('DOMContentLoaded', () => {
  html($('#search-ic'), ICONS.search || '');
  renderNav();
  render();
  $('#nav').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-id]');
    if (!b) return;
    section = b.dataset.id;
    history.replaceState(null, '', '#' + section);
    $('#filter').value = '';
    render();
    $('#body').scrollTop = 0;
  });
  $('#filter').addEventListener('input', render);
  const stop = drift.onUpdate(() => { if (section === 'about' && !$('#filter').value) render(); });
  window.addEventListener('unload', stop);
  const body = $('#body');
  body.addEventListener('change', (e) => {
    const el = e.target.closest('[data-i]');
    if (!el) return;
    const r = flat[+el.dataset.i];
    if (r.type === 'toggle') write(r, el.checked);
    else if (r.type === 'select' || r.type === 'text') write(r, el.value);
    else if (r.type === 'number' || r.type === 'range') {
      const n = Math.max(r.min, Math.min(r.max, parseInt(el.value, 10) || r.def || r.min));
      write(r, n);
    }
    if (r.type !== 'text' && r.type !== 'number') render();
  });
  body.addEventListener('input', (e) => {
    const el = e.target.closest('input[type=range][data-i]');
    if (el) { const r = flat[+el.dataset.i]; el.nextElementSibling.textContent = el.value + r.unit; }
  });
  body.addEventListener('click', (e) => {
    const el = e.target.closest('button[data-i]');
    if (!el) return;
    const r = flat[+el.dataset.i];
    if (r.type === 'action') r.run(el);
    else if (r.type === 'update') { if (el.dataset.v === 'restart') drift.restartToUpdate(); else drift.checkForUpdate(); render(); }
    else if (r.type === 'seg' || r.type === 'accent') { write(r, el.dataset.v); render(); }
  });
});
document.title = 'Settings';
