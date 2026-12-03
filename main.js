const {
  app, BrowserWindow, ipcMain, session, webContents, shell, dialog, clipboard,
  safeStorage, Menu, net,
} = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn, execFile } = require('child_process');
const { pathToFileURL } = require('url');
const { JsonStore, DEFAULT_SETTINGS } = require('./lib/store');
const { GameDetector, setPriority } = require('./lib/gamemode');
const { Network } = require('./lib/network');
const { Updater } = require('./lib/updater');
const { setupAutofill } = require('./lib/autofill');

/* ------------------------------------------------------------------ */
/* Startup flags (must happen before the app is ready)                 */
/* ------------------------------------------------------------------ */
app.setName('Drift');
// Matches the installer's shortcut ID, so Windows groups and names the taskbar button "Drift".
if (process.platform === 'win32') app.setAppUserModelId('app.drift.browser');
const userData = app.getPath('userData');
fs.mkdirSync(userData, { recursive: true });

const settingsStore = new JsonStore(userData, 'settings.json', {});
const settings = () => ({ ...DEFAULT_SETTINGS, ...settingsStore.data });

if (!settings().hardwareAcceleration) {
  app.disableHardwareAcceleration();
} else {
  // Smoother site animations and scrolling when the GPU is available.
  app.commandLine.appendSwitch('enable-gpu-rasterization');
  app.commandLine.appendSwitch('enable-zero-copy');
}
app.commandLine.appendSwitch(settings().smoothScrolling ? 'enable-smooth-scrolling' : 'disable-smooth-scrolling');

// Present as plain Chrome so sites (Google sign-in, etc.) don't serve degraded pages.
app.userAgentFallback = app.userAgentFallback
  .replace(/\s?Electron\/\S+/, '')
  .replace(/\s?(drift-browser|Drift)\/\S+/i, '');

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */
let win = null;
let net$ = null;            // Network pipeline
let tabCount = 1;
const bookmarks = new JsonStore(userData, 'bookmarks.json', []);
const history = new JsonStore(userData, 'history.json', []);
const sessionStore = new JsonStore(userData, 'session.json', { tabs: [], active: 0 });
const downloads = new Map(); // id -> { item, info }
let downloadSeq = 1;
let vault = null;
const blockedCounts = new Map();
let blockedFlush = null;

const send = (channel, ...args) => { if (win && !win.isDestroyed()) win.webContents.send(channel, ...args); };

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */
function publicSettings() {
  const s = settings();
  return { ...s, vpnPass: '', vpnPassSet: !!s.vpnPass };
}

function decryptPass() {
  const enc = settings().vpnPass;
  if (!enc) return '';
  try {
    return safeStorage.isEncryptionAvailable()
      ? safeStorage.decryptString(Buffer.from(enc, 'base64'))
      : Buffer.from(enc, 'base64').toString('utf8');
  } catch { return ''; }
}

const updater = new Updater((...a) => send(...a));

const RESTART_KEYS = new Set(['hardwareAcceleration', 'smoothScrolling']);

async function applySettings(changed) {
  const s = settings();
  const has = (...keys) => !changed || keys.some((k) => k in changed);
  if (has('autoUpdate')) updater.configure(s.autoUpdate);

  if (net$ && has('adblock', 'blockTrackers', 'httpsUpgrade', 'doNotTrack', 'adblockAllowlist')) {
    net$.allowlist = new Set(s.adblockAllowlist);
    net$.configure({ adblock: s.adblock, blockTrackers: s.blockTrackers, httpsUpgrade: s.httpsUpgrade, doNotTrack: s.doNotTrack });
  }
  if (net$ && has('vpnEnabled', 'vpnProtocol', 'vpnHost', 'vpnPort', 'vpnBypass')) {
    await net$.setProxy({ enabled: s.vpnEnabled, protocol: s.vpnProtocol, host: s.vpnHost, port: s.vpnPort, bypass: s.vpnBypass });
  }
  if (has('webrtcProtection', 'vpnEnabled')) {
    for (const wc of webContents.getAllWebContents()) applyWebRtc(wc);
  }
  if (has('gameDetection', 'gameScanSeconds', 'customGames')) {
    games.configure({ enabled: s.gameDetection, seconds: s.gameScanSeconds, custom: s.customGames });
  }
  if (has('backgroundThrottling')) {
    for (const wc of webContents.getAllWebContents()) {
      if (wc.getType() === 'webview') wc.setBackgroundThrottling(s.backgroundThrottling);
    }
  }
}

function applyWebRtc(wc) {
  const s = settings();
  const protect = s.webrtcProtection || s.vpnEnabled;
  try { wc.setWebRTCIPHandlingPolicy(protect ? 'disable_non_proxied_udp' : 'default'); } catch { /* ignore */ }
}

/* ------------------------------------------------------------------ */
/* Game mode                                                           */
/* ------------------------------------------------------------------ */
let gameActive = null;
const games = new GameDetector((game) => {
  gameActive = game;
  applyGamePriority();
  send('game:changed', { active: !!game, game });
});

// Game mode only holds Drift back while the game is in front. The moment you switch to
// Drift it gets full CPU priority again, and drops back when you return to the game.
let lowNow = null;
function applyGamePriority(force = false) {
  const focused = !!(win && !win.isDestroyed() && win.isFocused());
  const low = !!gameActive && settings().gameModeLowPriority && !focused;
  if (low === lowNow && !force) return;
  lowNow = low;
  setPriority(app.getAppMetrics().map((m) => m.pid), low);
}
// New renderer processes appear while browsing; keep them low-priority during game mode.
setInterval(() => { if (gameActive && lowNow) applyGamePriority(true); }, 20000).unref();

/* ------------------------------------------------------------------ */
/* Window                                                              */
/* ------------------------------------------------------------------ */
function createWindow() {
  win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 640,
    minHeight: 420,
    show: false,
    backgroundColor: '#0c0d11',
    icon: path.join(__dirname, 'build', 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0c0d11', symbolColor: '#c9ccd6', height: 42 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      spellcheck: false,
    },
  });
  if (process.platform === 'win32') {
    // The name and icon in the taskbar right-click menu ("Drift", not "Electron").
    win.setAppDetails({
      appId: 'app.drift.browser',
      relaunchDisplayName: 'Drift',
      appIconPath: process.execPath,
      appIconIndex: 0,
      relaunchCommand: app.isPackaged ? `"${process.execPath}"` : `"${process.execPath}" "${app.getAppPath()}"`,
    });
  }
  win.loadFile(path.join(__dirname, 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.on('focus', () => { applyGamePriority(); send('app:focus', true); });
  win.on('blur', () => { applyGamePriority(); send('app:focus', false); });

  // Drift draws its own close confirmation; the window only really closes once the user confirms.
  win.on('close', (e) => {
    if (!settings().confirmCloseWindow || tabCount < 2 || win.forceClose) return;
    e.preventDefault();
    if (win.isMinimized()) win.restore();
    win.focus();
    send('app:confirm-close');
  });

  // Native edit menu for the address bar and other inputs in Drift's own UI.
  win.webContents.on('context-menu', (_e, p) => {
    if (!p.isEditable) return;
    Menu.buildFromTemplate([
      { role: 'undo' }, { role: 'redo' }, { type: 'separator' },
      { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { type: 'separator' }, { role: 'selectAll' },
    ]).popup({ window: win });
  });
}

/* ------------------------------------------------------------------ */
/* Keyboard shortcuts (work even while a page has focus)               */
/* ------------------------------------------------------------------ */
const SHORTCUTS = [
  ['ctrl', 't', 'new-tab'], ['ctrl', 'n', 'new-tab'], ['ctrl', 'w', 'close-tab'], ['ctrl', 'F4', 'close-tab'],
  ['ctrl+shift', 't', 'reopen-tab'], ['ctrl', 'l', 'focus-address'], ['alt', 'd', 'focus-address'],
  ['ctrl', 'k', 'focus-search'], ['ctrl', 'e', 'focus-search'],
  ['ctrl', 'r', 'reload'], ['', 'F5', 'reload'], ['ctrl+shift', 'r', 'hard-reload'], ['ctrl', 'F5', 'hard-reload'],
  ['ctrl', 'Tab', 'next-tab'], ['ctrl+shift', 'Tab', 'prev-tab'], ['ctrl', 'PageDown', 'next-tab'], ['ctrl', 'PageUp', 'prev-tab'],
  ['alt', 'ArrowLeft', 'back'], ['alt', 'ArrowRight', 'forward'], ['', 'BrowserBack', 'back'], ['', 'BrowserForward', 'forward'],
  ['ctrl', '=', 'zoom-in'], ['ctrl', '+', 'zoom-in'], ['ctrl+shift', '+', 'zoom-in'], ['ctrl', '-', 'zoom-out'], ['ctrl', '0', 'zoom-reset'],
  ['', 'F12', 'devtools'], ['ctrl+shift', 'i', 'devtools'],
  ['ctrl', 'f', 'find'], ['', 'F3', 'find-next'], ['shift', 'F3', 'find-prev'],
  ['ctrl', 'd', 'bookmark'], ['ctrl', 'h', 'history'], ['ctrl', 'j', 'downloads'], ['ctrl+shift', 'o', 'bookmarks'],
  ['ctrl+shift', 'b', 'toggle-bookmarks-bar'], ['ctrl', ',', 'settings'], ['ctrl+shift', 'g', 'game-mode'],
  ['ctrl+shift', 'm', 'mute-tab'], ['ctrl', 'p', 'print'], ['', 'F11', 'fullscreen'], ['alt', 'Home', 'home'],
  ['ctrl+shift', 'Escape', 'performance'],
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => ['ctrl', String(n), `tab-${n}`]), ['ctrl', '9', 'tab-last'],
];

function matchShortcut(input) {
  if (input.type !== 'keyDown') return null;
  const mods = [input.control && 'ctrl', input.alt && 'alt', input.shift && 'shift'].filter(Boolean).join('+');
  const key = input.key.length === 1 ? input.key.toLowerCase() : input.key;
  for (const [m, k, action] of SHORTCUTS) {
    if (m === mods && k.toLowerCase() === key.toLowerCase()) return action;
  }
  return null;
}

function hookShortcuts(contents) {
  contents.on('before-input-event', (event, input) => {
    const action = matchShortcut(input);
    if (!action) return;
    // Let the page keep F11/Escape semantics when it's in HTML fullscreen.
    event.preventDefault();
    send('shortcut', action);
  });
}

/* ------------------------------------------------------------------ */
/* Web contents: webviews, popups                                      */
/* ------------------------------------------------------------------ */
app.on('web-contents-created', (_e, contents) => {
  contents.on('will-attach-webview', (_ev, prefs) => {
    delete prefs.preload;
    prefs.nodeIntegration = false;
    prefs.contextIsolation = true;
    prefs.sandbox = true;
    // Lets the (sandboxed, isolated) password/card detector run inside iframes too — many
    // card forms live in a payment provider's iframe. Node stays off.
    prefs.nodeIntegrationInSubFrames = true;
    prefs.backgroundThrottling = settings().backgroundThrottling;
  });

  if (contents.getType() === 'webview') {
    hookShortcuts(contents);
    applyWebRtc(contents);
    contents.setWindowOpenHandler(({ url, disposition, features }) => {
      // Real popups (sign-in windows, etc.) need window.opener, so keep them as windows.
      if (disposition === 'new-window' && features) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: { autoHideMenuBar: true, backgroundColor: '#0c0d11', icon: path.join(__dirname, 'build', 'icon.png') },
        };
      }
      send('open-tab', { url, background: disposition === 'background-tab' });
      return { action: 'deny' };
    });
  }
});

/* ------------------------------------------------------------------ */
/* Downloads                                                           */
/* ------------------------------------------------------------------ */
function uniquePath(dir, name) {
  const ext = path.extname(name);
  const base = path.basename(name, ext);
  let candidate = path.join(dir, name);
  for (let i = 1; fs.existsSync(candidate); i++) candidate = path.join(dir, `${base} (${i})${ext}`);
  return candidate;
}

function downloadInfo(id, item, extra = {}) {
  return {
    id,
    filename: item.getFilename(),
    url: item.getURL(),
    path: item.getSavePath(),
    state: item.isPaused() ? 'paused' : item.getState(),
    received: item.getReceivedBytes(),
    total: item.getTotalBytes(),
    start: item.getStartTime() * 1000,
    ...extra,
  };
}

function hookDownloads(ses) {
  ses.on('will-download', (_e, item) => {
    const s = settings();
    const id = downloadSeq++;
    if (!s.askWhereToSave) {
      const dir = s.downloadDir && fs.existsSync(s.downloadDir) ? s.downloadDir : app.getPath('downloads');
      item.setSavePath(uniquePath(dir, item.getFilename()));
    }
    const rec = { item, info: null, lastBytes: 0, lastTime: Date.now(), speed: 0 };
    downloads.set(id, rec);
    let lastSent = 0;
    const push = (force) => {
      const now = Date.now();
      if (!force && now - lastSent < 400) return;
      const bytes = item.getReceivedBytes();
      const dt = (now - rec.lastTime) / 1000;
      if (dt > 0.3) {
        rec.speed = Math.max(0, (bytes - rec.lastBytes) / dt);
        rec.lastBytes = bytes;
        rec.lastTime = now;
      }
      lastSent = now;
      rec.info = downloadInfo(id, item, { speed: rec.speed });
      send('downloads:update', rec.info);
    };
    item.on('updated', () => push(false));
    item.once('done', () => { push(true); });
    push(true);
  });
}

/* ------------------------------------------------------------------ */
/* Files / Slate integration                                           */
/* ------------------------------------------------------------------ */
const SLATE_EXE = path.join(process.env.LOCALAPPDATA || '', 'Slate', 'slate.exe');
const slateInstalled = () => fs.existsSync(SLATE_EXE);

function fileManagerExe() {
  const s = settings();
  if (s.fileManager === 'explorer') return null;
  if (s.fileManager === 'custom') return s.customFileManager && fs.existsSync(s.customFileManager) ? s.customFileManager : null;
  return slateInstalled() ? SLATE_EXE : null; // auto / slate
}

function openFolder(target) {
  let dir = target;
  let file = null;
  try {
    if (!fs.statSync(target).isDirectory()) { file = target; dir = path.dirname(target); }
  } catch { dir = path.dirname(target); }
  const exe = fileManagerExe();
  if (exe) {
    spawn(exe, [dir], { detached: true, stdio: 'ignore' }).unref();
  } else if (file) {
    shell.showItemInFolder(file);
  } else {
    shell.openPath(dir);
  }
}

function argsToUrls(argv) {
  const out = [];
  for (const raw of argv.slice(app.isPackaged ? 1 : 2)) {
    if (!raw || raw.startsWith('-')) continue;
    if (/^(https?|file|about|view-source):/i.test(raw)) { out.push(raw); continue; }
    const p = path.resolve(raw);
    if (fs.existsSync(p)) out.push(pathToFileURL(p).href);
  }
  return out;
}

function registerAsBrowser() {
  if (process.platform === 'linux') {
    // The .deb/AppImage installs drift-browser.desktop; xdg-settings makes it the default.
    return new Promise((resolve) => execFile('xdg-settings', ['set', 'default-web-browser', 'drift-browser.desktop'], () => resolve()));
  }
  const cmd = app.isPackaged ? `"${process.execPath}" "%1"` : `"${process.execPath}" "${app.getAppPath()}" "%1"`;
  const icon = app.isPackaged ? `"${process.execPath}",0` : path.join(__dirname, 'build', 'icon.png');
  const base = 'HKCU\\Software\\Clients\\StartMenuInternet\\Drift';
  const keys = [
    [`${base}`, '', 'Drift'],
    [`${base}\\Capabilities`, 'ApplicationName', 'Drift'],
    [`${base}\\Capabilities`, 'ApplicationDescription', 'Drift web browser'],
    [`${base}\\Capabilities`, 'ApplicationIcon', icon],
    [`${base}\\Capabilities\\URLAssociations`, 'http', 'DriftURL'],
    [`${base}\\Capabilities\\URLAssociations`, 'https', 'DriftURL'],
    [`${base}\\Capabilities\\FileAssociations`, '.html', 'DriftHTML'],
    [`${base}\\Capabilities\\FileAssociations`, '.htm', 'DriftHTML'],
    [`${base}\\Capabilities\\FileAssociations`, '.svg', 'DriftHTML'],
    [`${base}\\Capabilities\\FileAssociations`, '.pdf', 'DriftHTML'],
    [`${base}\\shell\\open\\command`, '', cmd],
    ['HKCU\\Software\\Classes\\DriftURL', '', 'Drift URL'],
    ['HKCU\\Software\\Classes\\DriftURL', 'URL Protocol', ''],
    ['HKCU\\Software\\Classes\\DriftURL\\shell\\open\\command', '', cmd],
    ['HKCU\\Software\\Classes\\DriftHTML', '', 'Drift Document'],
    ['HKCU\\Software\\Classes\\DriftHTML\\shell\\open\\command', '', cmd],
    ['HKCU\\Software\\RegisteredApplications', 'Drift', 'Software\\Clients\\StartMenuInternet\\Drift\\Capabilities'],
  ];
  return Promise.all(keys.map(([key, name, value]) => new Promise((resolve) => {
    const args = ['add', key, ...(name ? ['/v', name] : ['/ve']), '/d', value, '/f'];
    execFile('reg.exe', args, { windowsHide: true }, () => resolve());
  }))).then(() => shell.openExternal('ms-settings:defaultapps?registeredAppUser=Drift'));
}

/* ------------------------------------------------------------------ */
/* History / bookmarks / suggestions                                   */
/* ------------------------------------------------------------------ */
const HISTORY_CAP = 20000;
const skipHistory = (url) => !/^https?:|^file:/.test(url) || url.startsWith(pathToFileURL(__dirname).href);

function addHistory({ url, title, icon }) {
  if (!settings().saveHistory || !url || skipHistory(url)) return;
  const now = Date.now();
  const h = history.data;
  const last = h[h.length - 1];
  if (last && last.url === url && now - last.time < 30 * 60 * 1000) {
    if (title) last.title = title;
    if (icon) last.icon = icon;
  } else {
    h.push({ id: now.toString(36) + Math.random().toString(36).slice(2, 6), url, title: title || url, icon: icon || '', time: now });
    if (h.length > HISTORY_CAP) h.splice(0, h.length - HISTORY_CAP);
  }
  history.save(2000);
}

function queryHistory({ q = '', limit = 200, before = Infinity }) {
  const needle = q.trim().toLowerCase();
  const out = [];
  for (let i = history.data.length - 1; i >= 0 && out.length < limit; i--) {
    const e = history.data[i];
    if (e.time >= before) continue;
    if (needle && !(e.title.toLowerCase().includes(needle) || e.url.toLowerCase().includes(needle))) continue;
    out.push(e);
  }
  return out;
}

// Well-known sites, so typing "you" offers youtube.com even with no history yet.
const POPULAR_SITES = ['youtube.com', 'google.com', 'gmail.com', 'twitch.tv', 'reddit.com', 'discord.com', 'github.com',
  'store.steampowered.com', 'epicgames.com', 'x.com', 'instagram.com', 'facebook.com', 'tiktok.com', 'netflix.com',
  'spotify.com', 'amazon.co.uk', 'amazon.com', 'ebay.co.uk', 'wikipedia.org', 'bbc.co.uk', 'chatgpt.com', 'claude.ai',
  'outlook.com', 'linkedin.com', 'pinterest.com', 'roblox.com', 'minecraft.net', 'xbox.com', 'playstation.com'];

// Sign-in, OAuth and redirect pages aren't places anyone wants to go back to.
const JUNK_URL = /[?&](client_id|response_type|redirect_uri|code|state|token|access_token|oauth|session|sig|signature)=|\/(oauth2?|authorize|login|signin|sign-in|logout|callback|auth)(\/|\?|$)/i;

const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };

function localSuggestions(q) {
  const needle = q.trim().toLowerCase();
  if (!needle) return { local: [], site: null };
  // Match at the start of the domain, a domain part, or a word in the title — not mid-word
  // ("you" shouldn't pull in "Authorise access to your account").
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const wordStart = new RegExp(`(^|[^a-z0-9])${escaped}`, 'i');
  const matches = (e, host) => host.startsWith(needle) || host.split('.').some((p) => p.startsWith(needle)) || wordStart.test(e.title || '');

  const scores = new Map();
  const hosts = new Map(); // host -> visit weight, for the "go to site" result
  const hostIcons = new Map();
  const bump = (e, w, kind) => {
    if (!e.url || e.url.length > 300 || JUNK_URL.test(e.url)) return;
    const host = hostOf(e.url);
    if (!host || !matches(e, host)) return;
    if (host.startsWith(needle)) hosts.set(host, (hosts.get(host) || 0) + w);
    if (e.icon && /^https?:|^data:/.test(e.icon)) hostIcons.set(host, e.icon);
    const key = e.url.replace(/[#?].*$/, '').replace(/\/$/, '');
    const cur = scores.get(key) || { url: e.url, title: e.title, icon: e.icon, score: 0, kind };
    cur.score += w + (host.startsWith(needle) ? 6 : 0);
    if (kind === 'bookmark') cur.kind = 'bookmark';
    if (e.title && e.title !== e.url) cur.title = e.title;
    if (e.icon) cur.icon = e.icon;
    scores.set(key, cur);
  };
  for (const b of bookmarks.data) bump(b, 10, 'bookmark');
  const recent = history.data.slice(-4000);
  for (let i = 0; i < recent.length; i++) bump(recent[i], 1 + i / recent.length, 'history');

  // Best "go straight to the site" match: the most visited matching host, else a popular one.
  let site = [...hosts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
    || POPULAR_SITES.find((s) => s.startsWith(needle) || s.split('.').some((p) => p.startsWith(needle) && p.length > 3));
  site = site && needle.length >= 2 ? site : null;

  const local = [...scores.values()]
    .filter((s) => !(site && s.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') === site))
    .sort((a, b) => b.score - a.score).slice(0, 4);
  return { local, site, siteIcon: site ? hostIcons.get(site) || '' : '' };
}

async function remoteSuggestions(q) {
  const s = settings();
  if (!s.searchSuggestions || !q.trim()) return [];
  const engine = s.searchEngine;
  const url = engine === 'duckduckgo'
    ? `https://duckduckgo.com/ac/?type=list&q=${encodeURIComponent(q)}`
    : engine === 'bing'
      ? `https://api.bing.com/osjson.aspx?query=${encodeURIComponent(q)}`
      : `https://suggestqueries.google.com/complete/search?client=firefox&q=${encodeURIComponent(q)}`;
  try {
    const res = await session.defaultSession.fetch(url, { signal: AbortSignal.timeout(2500) });
    const data = await res.json();
    return (Array.isArray(data) ? data[1] : []).slice(0, 6);
  } catch { return []; }
}

/* ------------------------------------------------------------------ */
/* IPC                                                                 */
/* ------------------------------------------------------------------ */
function registerIpc() {
  ipcMain.handle('settings:get', () => publicSettings());
  ipcMain.handle('settings:set', async (_e, patch) => {
    const clean = { ...patch };
    if ('vpnPass' in clean) {
      const plain = String(clean.vpnPass || '');
      clean.vpnPass = !plain ? '' : safeStorage.isEncryptionAvailable()
        ? safeStorage.encryptString(plain).toString('base64')
        : Buffer.from(plain).toString('base64');
    }
    Object.assign(settingsStore.data, clean);
    settingsStore.save(200);
    await applySettings(clean);
    const pub = publicSettings();
    send('settings:changed', pub);
    return { settings: pub, restart: Object.keys(clean).some((k) => RESTART_KEYS.has(k)) };
  });
  ipcMain.handle('settings:reset', async () => {
    settingsStore.data = {};
    settingsStore.save(100);
    await applySettings(null);
    const pub = publicSettings();
    send('settings:changed', pub);
    return pub;
  });

  ipcMain.handle('bookmarks:get', () => bookmarks.data);
  ipcMain.handle('bookmarks:toggle', (_e, { url, title, icon }) => {
    const i = bookmarks.data.findIndex((b) => b.url === url);
    if (i >= 0) bookmarks.data.splice(i, 1);
    else bookmarks.data.push({ url, title: title || url, icon: icon || '', added: Date.now() });
    bookmarks.save(300);
    send('bookmarks:changed', bookmarks.data);
    return i < 0;
  });
  ipcMain.handle('bookmarks:remove', (_e, url) => {
    bookmarks.data = bookmarks.data.filter((b) => b.url !== url);
    bookmarks.save(300);
    send('bookmarks:changed', bookmarks.data);
  });
  ipcMain.handle('bookmarks:rename', (_e, url, title) => {
    const b = bookmarks.data.find((x) => x.url === url);
    if (b) { b.title = title; bookmarks.save(300); send('bookmarks:changed', bookmarks.data); }
  });
  ipcMain.handle('bookmarks:move', (_e, from, to) => {
    const [b] = bookmarks.data.splice(from, 1);
    if (b) bookmarks.data.splice(to, 0, b);
    bookmarks.save(300);
    send('bookmarks:changed', bookmarks.data);
  });

  ipcMain.on('history:add', (_e, entry) => addHistory(entry));
  ipcMain.handle('history:query', (_e, opts) => queryHistory(opts || {}));
  ipcMain.handle('history:remove', (_e, id) => {
    history.data = history.data.filter((h) => h.id !== id);
    history.save(300);
  });
  ipcMain.handle('history:clear', (_e, sinceMs) => {
    const cutoff = sinceMs ? Date.now() - sinceMs : 0;
    history.data = cutoff ? history.data.filter((h) => h.time < cutoff) : [];
    history.save(100);
  });

  ipcMain.handle('omnibox:suggest', async (_e, q) => ({ ...localSuggestions(q), remote: await remoteSuggestions(q) }));

  ipcMain.on('session:save', (_e, data) => { sessionStore.data = data; sessionStore.save(1000); });
  ipcMain.on('tabs:count', (_e, n) => { tabCount = n; });
  ipcMain.handle('session:get', () => (settings().startup === 'restore' ? sessionStore.data : { tabs: [], active: 0 }));
  ipcMain.handle('app:launch-urls', () => argsToUrls(process.argv));

  ipcMain.handle('downloads:list', () => [...downloads.values()].map((d) => d.info).filter(Boolean));
  ipcMain.handle('downloads:action', (_e, id, action) => {
    const d = downloads.get(id);
    if (!d) return;
    const { item } = d;
    if (action === 'open') shell.openPath(item.getSavePath());
    else if (action === 'show') openFolder(item.getSavePath());
    else if (action === 'cancel') item.cancel();
    else if (action === 'pause') item.pause();
    else if (action === 'resume' && item.canResume()) item.resume();
    else if (action === 'remove') { downloads.delete(id); }
  });
  ipcMain.handle('downloads:clear', () => {
    for (const [id, d] of downloads) if (d.item.getState() !== 'progressing') downloads.delete(id);
  });
  ipcMain.handle('files:open-downloads', () => openFolder(settings().downloadDir || app.getPath('downloads')));
  ipcMain.handle('files:open-folder', (_e, p) => openFolder(p));
  ipcMain.handle('files:is-dir', (_e, p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } });

  ipcMain.handle('perf:metrics', () => {
    const metrics = app.getAppMetrics();
    const byPid = new Map(metrics.map((m) => [m.pid, m]));
    const tabs = {};
    for (const wc of webContents.getAllWebContents()) {
      if (wc.getType() !== 'webview') continue;
      const m = byPid.get(wc.getOSProcessId());
      if (m) tabs[wc.id] = { mb: Math.round((m.memory.privateBytes || m.memory.workingSetSize) / 1024), cpu: m.cpu.percentCPUUsage };
    }
    const totalKb = metrics.reduce((a, m) => a + (m.memory.privateBytes || m.memory.workingSetSize), 0);
    const cpu = metrics.reduce((a, m) => a + m.cpu.percentCPUUsage, 0) / os.cpus().length;
    return { mb: Math.round(totalKb / 1024), cpu: Math.round(cpu * 10) / 10, processes: metrics.length, tabs };
  });

  ipcMain.handle('game:get', () => ({ active: !!gameActive, game: gameActive }));
  ipcMain.handle('game:toggle', () => { games.setManual(!gameActive); return { active: !!gameActive, game: gameActive }; });

  // Warm up DNS + TLS for where the user is probably about to go (address bar suggestions).
  const preconnected = new Map();
  ipcMain.on('net:preconnect', (_e, url) => {
    try {
      const origin = new URL(url).origin;
      if (!/^https?:/.test(origin) || Date.now() - (preconnected.get(origin) || 0) < 10000) return;
      preconnected.set(origin, Date.now());
      session.defaultSession.preconnect({ url: origin, numSockets: 1 });
    } catch { /* not a URL */ }
  });
  ipcMain.handle('net:https-fallback', (_e, url) => net$?.httpsFallback(url) || null);

  ipcMain.handle('vpn:test', async () => {
    const t0 = Date.now();
    try {
      const res = await session.defaultSession.fetch('https://ipwho.is/', { signal: AbortSignal.timeout(8000) });
      const j = await res.json();
      return { ok: true, ip: j.ip, country: j.country, city: j.city, isp: j.connection?.isp || j.connection?.org || '', ms: Date.now() - t0 };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    slate: slateInstalled(),
    slatePath: SLATE_EXE,
    userData,
    downloads: app.getPath('downloads'),
    locale: app.getLocaleCountryCode(),
  }));
  ipcMain.handle('app:close-confirmed', (_e, { dontAsk } = {}) => {
    if (dontAsk) { settingsStore.data.confirmCloseWindow = false; settingsStore.flush(); }
    win.forceClose = true;
    win.close();
  });
  ipcMain.handle('update:get', () => ({ ...updater.state, supported: updater.supported }));
  ipcMain.handle('update:check', () => updater.check());
  ipcMain.handle('update:install', () => { win.forceClose = true; updater.install(); });
  ipcMain.handle('app:relaunch', () => { win.forceClose = true; app.relaunch(); app.exit(0); });
  ipcMain.handle('app:set-default-browser', () => registerAsBrowser());
  ipcMain.handle('app:clear-data', async (_e, what) => {
    const ses = session.defaultSession;
    if (what.history) { history.data = []; history.flush(); }
    if (what.cache) await ses.clearCache();
    if (what.cookies) await ses.clearStorageData();
    if (what.downloads) for (const [id, d] of downloads) if (d.item.getState() !== 'progressing') downloads.delete(id);
  });
  ipcMain.handle('clipboard:write', (_e, text) => clipboard.writeText(String(text)));
  ipcMain.handle('dialog:pick-folder', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('dialog:pick-exe', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Programs', extensions: ['exe'] }] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('window:fullscreen', () => win.setFullScreen(!win.isFullScreen()));
}

/* ------------------------------------------------------------------ */
/* Lifecycle                                                           */
/* ------------------------------------------------------------------ */
app.on('second-instance', (_e, argv) => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
  for (const url of argsToUrls(argv)) send('open-tab', { url, background: false });
});

app.whenReady().then(async () => {
  const ses = session.defaultSession;
  net$ = new Network(ses, userData, (tabId) => {
    if (tabId == null) return;
    blockedCounts.set(tabId, (blockedCounts.get(tabId) || 0) + 1);
    if (!blockedFlush) {
      blockedFlush = setTimeout(() => {
        send('adblock:blocked', Object.fromEntries(blockedCounts));
        blockedFlush = null;
      }, 700);
    }
  });
  app.on('login', (event, _wc, _details, authInfo, callback) => {
    const s = settings();
    if (authInfo.isProxy && s.vpnEnabled && s.vpnUser) {
      event.preventDefault();
      callback(s.vpnUser, decryptPass());
    }
  });
  hookDownloads(ses);
  registerIpc();
  // Passwords & cards: detector in every page frame, vault encrypted with the OS keychain.
  const { Vault } = require('./lib/vault');
  vault = new Vault(userData);
  setupAutofill({ vault, settings, send });
  ses.setPreloads([path.join(__dirname, 'autofill-preload.js')]);
  createWindow();
  hookShortcuts(win.webContents);
  await applySettings(null);
});

let cleaned = false;
app.on('before-quit', (e) => {
  vault?.flush();
  bookmarks.flush();
  sessionStore.flush();
  settingsStore.flush();
  const s = settings();
  if (cleaned || (!s.clearHistoryOnExit && !s.clearCookiesOnExit)) { history.flush(); return; }
  e.preventDefault();
  cleaned = true;
  (async () => {
    if (s.clearHistoryOnExit) history.data = [];
    history.flush();
    if (s.clearCookiesOnExit) {
      await session.defaultSession.clearStorageData().catch(() => {});
      await session.defaultSession.clearCache().catch(() => {});
    }
    app.quit();
  })();
});

app.on('window-all-closed', () => app.quit());
