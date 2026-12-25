// Drift's own toolbar features, running inside the browser (privileged):
// the memory/CPU readout, game mode and the VPN button, plus Drift's toasts and toolbar layout.
// Loaded once by drift.cfg; per-window parts are set up for each browser window.

import { setTimeout, setInterval, clearInterval } from 'resource://gre/modules/Timer.sys.mjs';
import { startRedirects, setupRedirects } from 'resource://drift/redirects.mjs';

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  CustomizableUI: 'moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs',
  Subprocess: 'resource://gre/modules/Subprocess.sys.mjs',
  TranslationsParent: 'resource://gre/actors/TranslationsParent.sys.mjs',
  LanguageDetector: 'resource://gre/modules/translations/LanguageDetector.sys.mjs',
  Translator: 'chrome://global/content/translations/Translator.mjs',
});

const P = Services.prefs;
const pref = (name, fallback) => {
  try {
    switch (P.getPrefType(name)) {
      case P.PREF_BOOL: return P.getBoolPref(name);
      case P.PREF_INT: return P.getIntPref(name);
      case P.PREF_STRING: return P.getStringPref(name);
    }
  } catch {}
  return fallback;
};

/* ------------------------------------------------------------------ */
/* Toolbar layout: same order as the original Drift                    */
/* ------------------------------------------------------------------ */
const AD_BLOCKER = 'ublock0_raymondhill_net-browser-action';
const NAV_ORDER = ['back-button', 'forward-button', 'stop-reload-button', 'home-button', 'urlbar-container',
  AD_BLOCKER, 'drift-translate-button', 'drift-vpn-button', 'drift-game-button', 'drift-hud', 'downloads-button',
  'unified-extensions-button'];

function arrangeToolbar() {
  const CUI = lazy.CustomizableUI;
  // Only on first run (or after a Drift update that adds buttons); after that, people's own layout wins.
  const LAYOUT_VERSION = 1;
  if (pref('drift.layout.version', 0) >= LAYOUT_VERSION) return;
  // Take out springs and Firefox-only buttons, then put Drift's in its order.
  for (const id of CUI.getWidgetIdsInArea(CUI.AREA_NAVBAR)) {
    if (!NAV_ORDER.includes(id)) { try { CUI.removeWidgetFromArea(id); } catch {} }
  }
  NAV_ORDER.forEach((id, i) => {
    try { CUI.addWidgetToArea(id, CUI.AREA_NAVBAR, i); } catch {}
  });
  P.setIntPref('drift.layout.version', LAYOUT_VERSION);
}

// Firefox puts add-on buttons that lose their place into its extensions menu. Drift hides that menu's
// button, so the ad blocker would be out of reach there: put it back next to the address bar.
function keepAdBlockerOnToolbar() {
  const CUI = lazy.CustomizableUI;
  if (CUI.getPlacementOfWidget(AD_BLOCKER)?.area !== CUI.AREA_ADDONS) return;
  const bar = CUI.getPlacementOfWidget('urlbar-container');
  CUI.addWidgetToArea(AD_BLOCKER, CUI.AREA_NAVBAR, bar?.area === CUI.AREA_NAVBAR ? bar.position + 1 : undefined);
}
function watchAdBlockerButton() {
  const later = () => Services.tm.dispatchToMainThread(() => { try { keepAdBlockerOnToolbar(); } catch (e) { console.error('Drift: ad blocker button', e); } });
  lazy.CustomizableUI.addListener({
    onWidgetAdded: (id, area) => { if (id === AD_BLOCKER && area === lazy.CustomizableUI.AREA_ADDONS) later(); },
    onWidgetAfterCreation: (id) => { if (id === AD_BLOCKER) later(); },
    onAreaReset: later,
  });
}

/* ------------------------------------------------------------------ */
/* Toasts                                                              */
/* ------------------------------------------------------------------ */
const ICON = {
  download: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14"/>',
  folder: '<path d="M3.5 7a1.5 1.5 0 0 1 1.5-1.5h4.2l2 2.2H19a1.5 1.5 0 0 1 1.5 1.5v8.3A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z"/>',
  gamepad: '<path d="M7.5 7.5h9c2.4 0 4.2 1.7 4.5 4l.6 4.3c.3 2-1.9 3.4-3.6 2.2l-2.6-1.9H8.6L6 18c-1.7 1.2-3.9-.2-3.6-2.2l.6-4.3c.3-2.3 2.1-4 4.5-4z"/><path d="M8 10.5v3M6.5 12h3"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.5 3.5 5.3 3.5 8.5s-1.1 6-3.5 8.5c-2.4-2.5-3.5-5.3-3.5-8.5s1.1-6 3.5-8.5z"/>',
};
const HTML = 'http://www.w3.org/1999/xhtml';

function toast(win, text, icon = 'gamepad') {
  const doc = win.document;
  let box = doc.getElementById('drift-toasts');
  if (!box) {
    box = doc.createElementNS(HTML, 'div');
    box.id = 'drift-toasts';
    doc.getElementById('browser')?.appendChild(box) ?? doc.documentElement.appendChild(box);
  }
  const t = doc.createElementNS(HTML, 'div');
  t.className = 'drift-toast';
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.innerHTML = ICON[icon] || '';
  const span = doc.createElementNS(HTML, 'span');
  span.textContent = text;
  t.append(svg, span);
  box.appendChild(t);
  win.setTimeout(() => t.remove(), 3800);
}
const toastAll = (text, icon) => { for (const w of Services.wm.getEnumerator('navigator:browser')) toast(w, text, icon); };

/* ------------------------------------------------------------------ */
/* Memory and CPU readout                                              */
/* ------------------------------------------------------------------ */
let lastCpu = null;
let hudText = { ram: '— MB', cpu: '—%', warn: false };

async function sampleUsage() {
  const info = await ChromeUtils.requestProcInfo();
  const all = [info, ...info.children];
  const mem = all.reduce((s, p) => s + (p.memory || 0), 0);
  const cpu = all.reduce((s, p) => s + (p.cpuTime || 0), 0); // nanoseconds
  const now = Date.now();
  let pct = 0;
  if (lastCpu) {
    const cores = Services.sysinfo.getProperty('cpucores') || 1;
    pct = Math.max(0, (cpu - lastCpu.cpu) / 1e6 / (now - lastCpu.t) / cores * 100);
  }
  lastCpu = { cpu, t: now };
  const mb = mem / 1048576;
  hudText = {
    ram: mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${Math.round(mb)} MB`,
    cpu: `${pct.toFixed(1)}%`,
    warn: mb > 3000 || pct > 50,
    mem, pct, processes: all.length,
  };
  for (const w of Services.wm.getEnumerator('navigator:browser')) {
    const hud = w.document.getElementById('drift-hud');
    if (!hud) continue;
    hud.querySelector('.drift-hud-ram').textContent = hudText.ram;
    hud.querySelector('.drift-hud-cpu').textContent = hudText.cpu;
    hud.toggleAttribute('warn', hudText.warn);
    hud.setAttribute('tooltiptext', `Drift is using ${hudText.ram} of memory and ${hudText.cpu} CPU across ${all.length} processes. Click for details.`);
  }
}

/* ------------------------------------------------------------------ */
/* Game mode                                                           */
/* ------------------------------------------------------------------ */
const KNOWN_GAMES = [
  'rocketleague', 'rainbowsix', 'rainbowsix_vulkan', 'rainbowsix_be', 'robloxplayerbeta',
  'schedule i', 'cs2', 'csgo', 'valorant-win64-shipping', 'fortniteclient-win64-shipping',
  'r5apex', 'r5apex_dx12', 'gta5', 'gta5_enhanced', 'eldenring', 'league of legends',
  'overwatch', 'dota2', 'rdr2', 'cod', 'cyberpunk2077', 'destiny2', 'tslgame',
  'minecraft.windows', 'marvel-win64-shipping', 'helldivers2', 'bf2042',
  'witcher3', 'fifa23', 'fc24', 'fc25', 'fc26', 'wwm', 'wherewindsmeet', 'deadlock',
  'thefinals', 'pathofexile', 'pathofexile_x64steam', 'warframe.x64', 'starfield',
];
const IGNORE = /crash|launcher|helper|redist|setup|unins|update|wallpaper|webwallpaper|anticheat|easyanticheat|battleye|ui32|overlay|steamwebhelper|epicwebhelper|riotclient|ubisoftconnect|upc|bootstrapper/i;
const LIB_PATHS = String.raw`\\steamapps\\common\\|\\Epic Games\\|\\Riot Games\\(?!Riot Client)|\\Ubisoft Game Launcher\\games\\|\\EA Games\\|\\Origin Games\\|\\Battle\.net\\(?!Battle\.net)|\\GOG Galaxy\\Games\\|\\Roblox\\Versions\\.*RobloxPlayerBeta|\\XboxGames\\`;
const POWERSHELL = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';

const game = { active: null, manual: false, snoozed: null, scanning: false, timer: null };

async function powershell(script) {
  const proc = await lazy.Subprocess.call({
    command: POWERSHELL,
    arguments: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
    stderr: 'pipe',
  });
  let out = '';
  for (let s; (s = await proc.stdout.readString());) out += s;
  await proc.wait();
  return out;
}

async function scanGames() {
  if (game.scanning) return;
  game.scanning = true;
  try {
    const custom = pref('drift.gamemode.custom', '').split(',').map((s) => s.trim().toLowerCase().replace(/\.exe$/, '')).filter(Boolean);
    const names = [...KNOWN_GAMES, ...custom].map((n) => `'${n.replace(/'/g, "''")}'`).join(',');
    const out = await powershell(
      `[Console]::OutputEncoding=[Text.Encoding]::UTF8;$n=@(${names});` +
      `Get-Process | ForEach-Object { $p=$_.ProcessName.ToLower(); ` +
      `if ($n -contains $p -or ($_.Path -and $_.Path -match '${LIB_PATHS}')) { $_.ProcessName + '|' + $_.MainWindowTitle } }`);
    const hits = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
      .map((l) => { const [name, title] = l.split('|'); return { name, title: cleanTitle(title) }; })
      .filter((h) => h.name && !IGNORE.test(h.name));
    const hit = hits.find((h) => h.title) || hits[0];
    const found = hit ? (hit.title || hit.name) : null;
    if (game.snoozed && found !== game.snoozed) game.snoozed = null;
    const effective = found && found === game.snoozed ? null : found;
    if (!game.manual && effective !== game.active) setGame(effective);
  } catch (e) {
    console.error('Drift game scan', e);
  } finally {
    game.scanning = false;
  }
}

function cleanTitle(t) {
  return String(t || '').replace(/[\u200b-\u200f\u2060-\u206f\ufeff®™©]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
}

function configureGameMode() {
  clearInterval(game.timer);
  game.timer = null;
  if (pref('drift.gamemode.auto', true)) {
    const secs = Math.max(10, Math.min(300, pref('drift.gamemode.seconds', 30)));
    game.timer = setInterval(scanGames, secs * 1000);
    setTimeout(scanGames, 3000);
  }
}

async function setPriority(low) {
  const info = await ChromeUtils.requestProcInfo();
  const pids = [info.pid, ...info.children.map((c) => c.pid)].join(',');
  powershell(`foreach ($i in @(${pids})) { try { (Get-Process -Id $i).PriorityClass = '${low ? 'BelowNormal' : 'Normal'}' } catch {} }`).catch(() => {});
}

function setGame(name) {
  const was = !!game.active;
  game.active = name;
  const on = !!name;
  for (const w of Services.wm.getEnumerator('navigator:browser')) {
    const b = w.document.getElementById('drift-game-button');
    if (b) {
      b.toggleAttribute('checked', on);
      b.setAttribute('tooltiptext', on ? `Game mode on${name !== 'Manual' ? ` (${name})` : ''}. Click to turn it off.` : 'Game mode (Ctrl+Shift+G)');
    }
    if (on) {
      // Sleep background tabs that aren't playing sound.
      for (const tab of w.gBrowser.tabs) {
        if (!tab.selected && !tab.soundPlaying && !tab.pinned) { try { w.gBrowser.discardBrowser(tab); } catch {} }
      }
    }
  }
  if (on === was) return;
  if (on) {
    P.setIntPref('ui.prefersReducedMotion', 1);
    P.setStringPref('image.animation_mode', 'once');
  } else {
    P.clearUserPref('ui.prefersReducedMotion');
    P.clearUserPref('image.animation_mode');
  }
  setPriority(on);
  toastAll(on ? (name === 'Manual' ? 'Game mode on' : `${name} detected — Game mode on`) : 'Game mode off', 'gamepad');
}

function toggleGame() {
  if (game.active) {
    if (!game.manual) game.snoozed = game.active;
    game.manual = false;
    setGame(null);
  } else {
    game.manual = true;
    setGame('Manual');
  }
}

/* ------------------------------------------------------------------ */
/* VPN (your own SOCKS5 / HTTP proxy)                                  */
/* ------------------------------------------------------------------ */
const vpnOn = () => P.getIntPref('network.proxy.type', 5) === 1 && pref('drift.vpn.enabled', false);

function applyVpn(on) {
  const protocol = pref('drift.vpn.protocol', 'socks5');
  const host = pref('drift.vpn.host', '').trim();
  const port = pref('drift.vpn.port', 1080);
  if (on && host) {
    for (const k of ['http', 'ssl', 'socks']) { P.clearUserPref(`network.proxy.${k}`); P.clearUserPref(`network.proxy.${k}_port`); }
    if (protocol === 'http') {
      P.setStringPref('network.proxy.http', host); P.setIntPref('network.proxy.http_port', port);
      P.setStringPref('network.proxy.ssl', host); P.setIntPref('network.proxy.ssl_port', port);
    } else {
      P.setStringPref('network.proxy.socks', host); P.setIntPref('network.proxy.socks_port', port);
      P.setIntPref('network.proxy.socks_version', 5);
      P.setBoolPref('network.proxy.socks_remote_dns', true);
    }
    P.setIntPref('network.proxy.type', 1);
    P.setBoolPref('drift.vpn.enabled', true);
  } else {
    P.setIntPref('network.proxy.type', 5); // system settings
    P.setBoolPref('drift.vpn.enabled', false);
  }
  refreshVpnButtons();
}

function refreshVpnButtons() {
  const on = vpnOn();
  for (const w of Services.wm.getEnumerator('navigator:browser')) {
    const b = w.document.getElementById('drift-vpn-button');
    if (!b) continue;
    b.toggleAttribute('checked', on);
    b.setAttribute('tooltiptext', on ? `VPN on (${pref('drift.vpn.host', '')})` : 'VPN');
  }
}

function vpnPanel(win, anchor) {
  const doc = win.document;
  let panel = doc.getElementById('drift-vpn-panel');
  if (!panel) {
    panel = doc.createXULElement('panel');
    panel.id = 'drift-vpn-panel';
    panel.setAttribute('type', 'arrow');
    panel.setAttribute('role', 'dialog');
    const box = doc.createElementNS(HTML, 'div');
    box.className = 'drift-panel';
    box.setHTMLUnsafe(`
      <h3>VPN</h3>
      <p class="drift-muted">Send Drift's traffic through your own VPN or proxy (SOCKS5 or HTTP).</p>
      <label>Type <select id="drift-vpn-protocol"><option value="socks5">SOCKS5</option><option value="http">HTTP</option></select></label>
      <label>Server <input id="drift-vpn-host" placeholder="vpn.example.com" spellcheck="false"></label>
      <label>Port <input id="drift-vpn-port" type="number" min="1" max="65535"></label>
      <div class="drift-row"><span id="drift-vpn-state" class="drift-muted"></span><button id="drift-vpn-go" class="drift-btn"></button></div>`);
    panel.appendChild(box);
    doc.getElementById('mainPopupSet').appendChild(panel);
    const $ = (id) => doc.getElementById(id);
    const sync = () => {
      const on = vpnOn();
      $('drift-vpn-protocol').value = pref('drift.vpn.protocol', 'socks5');
      $('drift-vpn-host').value = pref('drift.vpn.host', '');
      $('drift-vpn-port').value = pref('drift.vpn.port', 1080);
      $('drift-vpn-state').textContent = on ? 'Connected' : 'Off';
      $('drift-vpn-go').textContent = on ? 'Turn off' : 'Connect';
    };
    panel.addEventListener('popupshowing', sync);
    $('drift-vpn-go').addEventListener('click', () => {
      if (vpnOn()) { applyVpn(false); toast(win, 'VPN off', 'globe'); sync(); return; }
      const host = $('drift-vpn-host').value.trim();
      const port = parseInt($('drift-vpn-port').value, 10);
      if (!host || !(port > 0 && port < 65536)) { $('drift-vpn-state').textContent = 'Enter a server and port'; return; }
      P.setStringPref('drift.vpn.protocol', $('drift-vpn-protocol').value);
      P.setStringPref('drift.vpn.host', host);
      P.setIntPref('drift.vpn.port', port);
      applyVpn(true);
      toast(win, `VPN on — ${host}`, 'globe');
      sync();
    });
  }
  panel.openPopup(anchor, 'bottomright topright', 0, 0, false, false);
}

function gamePanel(win, anchor) {
  const doc = win.document;
  let panel = doc.getElementById('drift-game-panel');
  if (!panel) {
    panel = doc.createXULElement('panel');
    panel.id = 'drift-game-panel';
    panel.setAttribute('type', 'arrow');
    panel.setAttribute('role', 'dialog');
    const box = doc.createElementNS(HTML, 'div');
    box.className = 'drift-panel';
    box.setHTMLUnsafe(`
      <h3>Game mode</h3>
      <div class="drift-hero" id="drift-gm-hero">
        <button class="drift-power" id="drift-gm-power" title="Turn game mode on or off"></button>
        <div><b id="drift-gm-title"></b><small id="drift-gm-sub"></small></div>
      </div>
      <label class="drift-switch-row"><span><b>Auto-detect games</b><small>Steam, Epic, Riot, Ubisoft, EA, Battle.net, Roblox and more</small></span><input type="checkbox" class="drift-switch" id="drift-gm-auto"></label>
      <p class="drift-muted">While on: background tabs sleep, Drift drops to low CPU priority and animations pause.</p>
      <div class="drift-row"><span></span><button class="drift-btn ghost" id="drift-gm-cfg">Game mode settings</button></div>`);
    panel.appendChild(box);
    doc.getElementById('mainPopupSet').appendChild(panel);
    const $ = (id) => doc.getElementById(id);
    const sync = () => {
      const on = !!game.active, auto = pref('drift.gamemode.auto', true);
      $('drift-gm-hero').classList.toggle('on', on);
      $('drift-gm-title').textContent = on ? 'Game mode on' : 'Game mode off';
      $('drift-gm-sub').textContent = on ? (game.active !== 'Manual' ? `Detected: ${game.active}` : 'Turned on manually') : auto ? 'Watching for games…' : 'Auto-detect is off';
      $('drift-gm-auto').checked = auto;
    };
    panel.addEventListener('popupshowing', sync);
    $('drift-gm-power').addEventListener('click', () => { toggleGame(); sync(); panel.hidePopup(); });
    $('drift-gm-auto').addEventListener('change', (e) => P.setBoolPref('drift.gamemode.auto', e.target.checked));
    $('drift-gm-cfg').addEventListener('click', () => { panel.hidePopup(); openSettings(win, 'game'); });
  }
  panel.openPopup(anchor, 'bottomright topright', 0, 0, false, false);
}

/* ------------------------------------------------------------------ */
/* Widgets                                                            */
/* ------------------------------------------------------------------ */
function createWidgets() {
  const CUI = lazy.CustomizableUI;
  CUI.createWidget({
    id: 'drift-vpn-button', type: 'button', label: 'VPN', tooltiptext: 'VPN', removable: true,
    defaultArea: CUI.AREA_NAVBAR,
    onCommand: (e) => {
      const win = e?.view || e?.target?.ownerDocument?.defaultView || Services.wm.getMostRecentWindow('navigator:browser');
      vpnPanel(win, win.document.getElementById('drift-vpn-button'));
    },
    onCreated: () => Services.tm.dispatchToMainThread(refreshVpnButtons),
  });
  CUI.createWidget({
    id: 'drift-translate-button', type: 'button', label: 'Translate', tooltiptext: 'Translate this page', removable: true,
    defaultArea: CUI.AREA_NAVBAR,
    onCommand: (e) => {
      const win = e?.view || e?.target?.ownerDocument?.defaultView || Services.wm.getMostRecentWindow('navigator:browser');
      toggleTranslate(win);
    },
    onCreated: (node) => { node.hidden = true; Services.tm.dispatchToMainThread(() => refreshTranslate(node.ownerDocument.defaultView)); },
  });
  CUI.createWidget({
    id: 'drift-game-button', type: 'button', label: 'Game mode', tooltiptext: 'Game mode (Ctrl+Shift+G)', removable: true,
    defaultArea: CUI.AREA_NAVBAR,
    onCommand: (e) => {
      const win = e?.view || e?.target?.ownerDocument?.defaultView || Services.wm.getMostRecentWindow('navigator:browser');
      gamePanel(win, win.document.getElementById('drift-game-button'));
    },
    onCreated: (node) => node.toggleAttribute('checked', !!game.active),
  });
  CUI.createWidget({
    id: 'drift-hud', type: 'custom', removable: true, defaultArea: CUI.AREA_NAVBAR,
    onBuild(doc) {
      const node = doc.createXULElement('toolbaritem');
      node.id = 'drift-hud';
      node.setAttribute('label', 'Memory and CPU');
      node.setAttribute('tooltiptext', "Drift's memory and CPU use. Click for details.");
      node.className = 'chromeclass-toolbar-additional';
      const ram = doc.createElementNS(HTML, 'span'); ram.className = 'drift-hud-ram'; ram.textContent = hudText.ram;
      const sep = doc.createElementNS(HTML, 'span'); sep.className = 'drift-hud-sep';
      const cpu = doc.createElementNS(HTML, 'span'); cpu.className = 'drift-hud-cpu'; cpu.textContent = hudText.cpu;
      node.append(ram, sep, cpu);
      node.addEventListener('click', () => doc.defaultView.switchToTabHavingURI('about:processes', true));
      return node;
    },
  });
}

/* ------------------------------------------------------------------ */
/* Translate button: shows next to the ad blocker when a page is in    */
/* another language, and translates it with Firefox's on-device engine */
/* ------------------------------------------------------------------ */
// The language pages are translated into: Drift's setting, or Windows' display language.
export function windowsLanguage() {
  try {
    const os = Cc['@mozilla.org/intl/ospreferences;1'].getService(Ci.mozIOSPreferences);
    const tag = os.systemLocales?.[0] || os.regionalPrefsLocales?.[0] || 'en';
    return tag.split('-')[0].toLowerCase();
  } catch { return 'en'; }
}
export const translateLanguage = () => pref('drift.translate.lang', '') || windowsLanguage();
const sameLang = (a, b) => !!a && !!b && a.split('-')[0].toLowerCase() === b.split('-')[0].toLowerCase();

// Firefox picks its target from the most recent one first, so keep Drift's language there.
function applyTranslateLanguage() {
  try { P.setStringPref('browser.translations.mostRecentTargetLanguages', translateLanguage()); } catch {}
}

function translateActor(win) {
  try { return lazy.TranslationsParent.getTranslationsActor(win.gBrowser.selectedBrowser); } catch { return null; }
}

// Pages Drift has translated: browser -> the address it was translated at.
const translated = new WeakMap();
const isTranslated = (browser) => translated.get(browser) === browser.currentURI?.spec;

function refreshTranslate(win, actor) {
  const btn = win.document.getElementById('drift-translate-button');
  if (!btn || win.__driftTrBusy) return;
  // Getting the actor can create it, which fires LanguageState again: don't loop.
  win.__driftTrBusy = true;
  try { actor ||= translateActor(win); } finally { win.__driftTrBusy = false; }
  const doc = actor?.languageState?.detectedLanguages?.docLangTag;
  const on = isTranslated(win.gBrowser.selectedBrowser);
  const target = translateLanguage();
  btn.hidden = !on && !(doc && !sameLang(doc, target));
  btn.toggleAttribute('checked', on);
  let name = target;
  try { name = new Intl.DisplayNames([target], { type: 'language' }).of(target); } catch {}
  btn.setAttribute('tooltiptext', on ? 'Show the original page' : `Translate this page to ${name}`);
  btn.setAttribute('label', on ? 'Show original' : 'Translate');
}

// One translator per language pair, kept while Drift runs (the engine loads models once).
const translators = new Map();
function translatorFor(source, target) {
  const key = source + '>' + target;
  if (!translators.has(key)) {
    const t = lazy.Translator.create({
      languagePair: { sourceLanguage: source, targetLanguage: target },
      requestTranslationsPort: (pair) => lazy.TranslationsParent.requestTranslationsPort(pair),
    });
    t.catch(() => translators.delete(key));
    translators.set(key, t);
  }
  return translators.get(key);
}

// Works out each block's own language and translates it, so every language on the page comes out
// in the user's language. Results go back to the page in small batches as they finish.
export async function translateUnits(actor, units, target = translateLanguage(), pageLang = null) {
  const groups = new Map();
  await Promise.all(units.map(async (u) => {
    let lang = null;
    try {
      const r = await lazy.LanguageDetector.detectLanguage({ text: u.text });
      lang = r?.language;
      // Short labels ("Artikel", "Lesen") can't be told apart reliably: they're in the page's language.
      if (pageLang && (!r?.confident || u.text.trim().length < 40)) lang = pageLang;
    } catch {}
    if (!lang || lang === 'un' || sameLang(lang, target)) return;
    if (!groups.has(lang)) groups.set(lang, []);
    groups.get(lang).push(u);
  }));
  let failed = 0, done = 0;
  await Promise.all([...groups].map(async ([lang, list]) => {
    let tr;
    try { tr = await translatorFor(lang, target); } catch { failed += list.length; return; }
    let batch = [];
    const flush = () => { if (batch.length) { try { actor.sendAsyncMessage('Drift:Apply', batch); } catch {} batch = []; } };
    await Promise.all(list.map(async (u) => {
      try {
        const out = await tr.translate(u.source, u.html);
        if (typeof out === 'string') { batch.push({ id: u.id, out }); done++; if (batch.length >= 15) flush(); }
      } catch { failed++; }
    }));
    flush();
  }));
  return { done, failed };
}

function pageLanguage(win, browser) {
  try { return lazy.TranslationsParent.getTranslationsActor(browser).languageState?.detectedLanguages?.docLangTag || null; } catch { return null; }
}

// Talks to the page side (translate-frame.js) of one tab.
let nextReq = 1;
const waiting = new Map();
function pageSide(browser) {
  return {
    send: (name, data) => { try { browser.messageManager.sendAsyncMessage(name, data); } catch {} },
    sendAsyncMessage(name, data) { this.send(name, data); },
    collect: () => new Promise((resolve, reject) => {
      const req = nextReq++;
      waiting.set(req, resolve);
      setTimeout(() => { if (waiting.delete(req)) reject(new Error('the page did not answer')); }, 15000);
      try { browser.messageManager.sendAsyncMessage('Drift:Collect', { req }); } catch (e) { waiting.delete(req); reject(e); }
    }),
  };
}

async function toggleTranslate(win) {
  const browser = win.gBrowser.selectedBrowser;
  const page = pageSide(browser);
  if (isTranslated(browser)) {
    translated.delete(browser);
    refreshTranslate(win);
    page.send('Drift:Restore', {});
    return;
  }
  translated.set(browser, browser.currentURI.spec);
  refreshTranslate(win);
  try {
    const units = await page.collect();
    const { done, failed } = await translateUnits(page, units, translateLanguage(), pageLanguage(win, browser));
    if (!done && failed) toast(win, "Couldn't translate this page", 'globe');
  } catch (e) {
    console.error('Drift: translation failed', e);
    toast(win, "Couldn't translate this page", 'globe');
  }
}

function setupTranslate(win) {
  const update = () => refreshTranslate(win);
  win.messageManager.addMessageListener('Drift:Units', ({ target, data }) => {
    if (data.req) { const done = waiting.get(data.req); waiting.delete(data.req); done?.(data.units); return; }
    // New content on a translated page.
    if (isTranslated(target) && data.units.length) translateUnits(pageSide(target), data.units, translateLanguage(), pageLanguage(win, target));
  });
  win.messageManager.loadFrameScript('resource://drift/translate-frame.js', true);
  win.addEventListener('TranslationsParent:LanguageState', (e) => {
    if (e.target === win.gBrowser.selectedBrowser) refreshTranslate(win, e.detail?.actor);
  });
  win.gBrowser.tabContainer.addEventListener('TabSelect', update);
  win.gBrowser.addTabsProgressListener({ onLocationChange: (b) => { if (b === win.gBrowser.selectedBrowser) update(); } });
  update();
}

// New Drift button for people who already have a layout: put it right after the ad blocker once.
function placeTranslateButton() {
  const CUI = lazy.CustomizableUI;
  if (pref('drift.translate.placed', false)) return;
  try {
    const ub = CUI.getPlacementOfWidget('ublock0_raymondhill_net-browser-action');
    if (ub?.area === CUI.AREA_NAVBAR) CUI.addWidgetToArea('drift-translate-button', CUI.AREA_NAVBAR, ub.position + 1);
    else if (!CUI.getPlacementOfWidget('drift-translate-button')) CUI.addWidgetToArea('drift-translate-button', CUI.AREA_NAVBAR);
  } catch {}
  P.setBoolPref('drift.translate.placed', true);
}

/* ------------------------------------------------------------------ */
/* drift. logo on Google results                                       */
/* ------------------------------------------------------------------ */
function applyGoogleLogo() {
  const sss = Cc['@mozilla.org/content/style-sheet-service;1'].getService(Ci.nsIStyleSheetService);
  const uri = Services.io.newURI('resource://drift/google-logo.css');
  const on = pref('drift.googleLogo', true);
  const has = sss.sheetRegistered(uri, sss.USER_SHEET);
  if (on && !has) sss.loadAndRegisterSheet(uri, sss.USER_SHEET);
  if (!on && has) sss.unregisterSheet(uri, sss.USER_SHEET);
}

/* ------------------------------------------------------------------ */
/* Price compare: the add-on finds products and shows its tag in the   */
/* address bar; this setting hides or shows that tag.                  */
/* ------------------------------------------------------------------ */
function applyPriceCompare() {
  const on = pref('drift.price.enabled', true);
  for (const w of Services.wm.getEnumerator('navigator:browser')) w.document.documentElement.toggleAttribute('drift-price-off', !on);
}

/* ------------------------------------------------------------------ */
/* Local folders open in Slate (or File Explorer)                      */
/* ------------------------------------------------------------------ */
function fileManagerExe() {
  const choice = pref('drift.files.manager', 'auto');
  const custom = pref('drift.files.customManager', '');
  if (choice === 'custom' && custom) return custom;
  if (choice !== 'explorer') {
    const slate = Services.dirsvc.get('LocalAppData', Ci.nsIFile);
    slate.append('Slate'); slate.append('slate.exe');
    if (slate.exists()) return slate.path;
  }
  return Services.dirsvc.get('WinD', Ci.nsIFile).path + '\\explorer.exe';
}
export const slateInstalled = () => {
  const f = Services.dirsvc.get('LocalAppData', Ci.nsIFile); f.append('Slate'); f.append('slate.exe'); return f.exists();
};

function openFolder(path) {
  const exe = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile);
  exe.initWithPath(fileManagerExe());
  const proc = Cc['@mozilla.org/process/util;1'].createInstance(Ci.nsIProcess);
  proc.init(exe);
  proc.runwAsync([path], 1);
}

function setupFolders(win) {
  win.gBrowser.addTabsProgressListener({
    onLocationChange(browser, progress, req, uri) {
      if (!progress.isTopLevel || uri?.scheme !== 'file') return;
      let file;
      try { file = uri.QueryInterface(Ci.nsIFileURL).file; } catch { return; }
      if (!file.exists() || !file.isDirectory()) return;
      openFolder(file.path);
      const tab = win.gBrowser.getTabForBrowser(browser);
      // Folders open in the file manager instead of as a page, like the original Drift.
      win.setTimeout(() => {
        if (browser.canGoBack) browser.goBack();
        else if (tab && win.gBrowser.tabs.length > 1) win.gBrowser.removeTab(tab);
        else browser.loadURI(Services.io.newURI(Services.prefs.getStringPref('browser.startup.homepage')), { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
      }, 0);
      toast(win, `Opened in ${slateInstalled() && pref('drift.files.manager', 'auto') !== 'explorer' ? 'Slate' : 'File Explorer'}`, 'folder');
    },
  });
}

/* ------------------------------------------------------------------ */
/* Drift settings (chrome://drift/content/settings.html)               */
/* ------------------------------------------------------------------ */
export const SETTINGS_URL = 'chrome://drift/content/settings.html';
export function openSettings(win, section) {
  win = win || Services.wm.getMostRecentWindow('navigator:browser');
  win.switchToTabHavingURI(SETTINGS_URL + (section ? '#' + section : ''), true, { ignoreFragment: 'whenComparingAndReplace', triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
}

function setupSettingsEntry(win) {
  const doc = win.document;
  // App menu: "Drift settings" above Firefox's own settings.
  const addItem = () => {
    const view = doc.getElementById('appMenu-mainView');
    if (!view || doc.getElementById('drift-appmenu-settings')) return;
    const item = doc.createXULElement('toolbarbutton');
    item.id = 'drift-appmenu-settings';
    item.className = 'subviewbutton';
    item.setAttribute('label', 'Drift settings');
    item.setAttribute('shortcut', 'Ctrl+,');
    item.addEventListener('command', () => { win.PanelUI.hide(); openSettings(win); });
    const before = doc.getElementById('appMenu-settings-button');
    if (before) before.before(item); else view.querySelector('.panel-subview-body')?.append(item);
  };
  doc.getElementById('appMenu-popup')?.addEventListener('popupshowing', addItem);
  addItem();
  win.addEventListener('keydown', (e) => {
    if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key === ',') { e.preventDefault(); openSettings(win); }
  }, true);
}

function applyAccent(win) {
  const c = pref('drift.accent', '#8b5cf6');
  const wins = win ? [win] : Services.wm.getEnumerator('navigator:browser');
  for (const w of wins) {
    if (/^#[0-9a-f]{6}$/i.test(c) && c.toLowerCase() !== '#8b5cf6') w.document.documentElement.style.setProperty('--accent', c);
    else w.document.documentElement.style.removeProperty('--accent');
  }
}

function applyHud() {
  const show = pref('drift.hud.show', true);
  for (const w of Services.wm.getEnumerator('navigator:browser')) {
    const n = w.document.getElementById('drift-hud');
    if (n) n.hidden = !show;
  }
}

/* ------------------------------------------------------------------ */
/* Auto-updates from GitHub Releases (same feed as the original Drift) */
/* ------------------------------------------------------------------ */
export const DRIFT_VERSION = '@VERSION@';

/* ------------------------------------------------------------------ */
/* One folder: %LOCALAPPDATA%\Programs\Drift holds App, Profile and Updates     */
/* ------------------------------------------------------------------ */
export const DRIFT_HOME = PathUtils.join(Services.dirsvc.get('LocalAppData', Ci.nsIFile).path, 'Programs', 'Drift');
const HOME_PROFILE = PathUtils.join(DRIFT_HOME, 'Profile');
const nsFile = (p) => { const f = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile); f.initWithPath(p); return f; };

// The profile another Drift install (e.g. Program Files or Programs\Drift) used, from Firefox's install list.
function oldDriftProfile(appDir) {
  // Each profile's compatibility.ini names the app folder that last ran it. Pick the most
  // recently used profile that an earlier Drift install (any other ...\Drift folder) ran.
  let best = null, bestTime = 0;
  try {
    const parser = Cc['@mozilla.org/xpcom/ini-parser-factory;1'].getService(Ci.nsIINIParserFactory);
    const ps = Cc['@mozilla.org/toolkit/profile-service;1'].getService(Ci.nsIToolkitProfileService);
    for (const prof of ps.profiles) {
      try {
        const dir = prof.rootDir;
        const compat = dir.clone(); compat.append('compatibility.ini');
        const prefs = dir.clone(); prefs.append('prefs.js');
        if (!compat.exists() || !prefs.exists()) continue;
        const ran = parser.createINIParser(compat).getString('Compatibility', 'LastPlatformDir');
        if (!/\\Drift(\\App)?$/i.test(ran) || ran.toLowerCase() === appDir.toLowerCase()) continue;
        if (prefs.lastModifiedTime > bestTime) { bestTime = prefs.lastModifiedTime; best = dir.path; }
      } catch {}
    }
  } catch {}
  return best;
}

// Returns true when Drift is restarting into %LOCALAPPDATA%\Programs\Drift\Profile.
function moveToHome() {
  if (!updatesSupported() || Services.env.get('DRIFT_TEST_SHOT')) return false; // only installed copies
  const svc = Cc['@mozilla.org/toolkit/profile-service;1'].getService(Ci.nsIToolkitProfileService);
  const cur = PathUtils.profileDir;
  if (cur.toLowerCase() === HOME_PROFILE.toLowerCase()) return false;
  if (!svc.currentProfile) return false; // started with -profile: leave it alone
  const appDir = Services.dirsvc.get('GreD', Ci.nsIFile).path;
  const fresh = !nsFile(PathUtils.join(HOME_PROFILE, 'prefs.js')).exists();
  const source = fresh ? (oldDriftProfile(appDir) || cur) : null;
  try {
    let prof = null;
    for (const p of svc.profiles) if (p.rootDir.path.toLowerCase() === HOME_PROFILE.toLowerCase()) prof = p;
    if (!prof) {
      let name = 'Drift', n = 1;
      for (const p of svc.profiles) if (p.name === name) name = 'Drift ' + (++n);
      prof = svc.createProfile(nsFile(HOME_PROFILE), name, ''); // Firefox 161: (root, name, storeID)
    }
    svc.defaultProfile = prof;
    svc.flush();
  } catch (e) { console.error('Drift: could not set up the profile folder', e); return false; }
  // Copy once Drift has closed (the profile files are in use until then), then reopen.
  const q = (s) => "'" + s.replace(/'/g, "''") + "'";
  const exe = Services.dirsvc.get('XREExeF', Ci.nsIFile).path;
  const script = `$e=${q(exe)};for($i=0;$i -lt 60 -and (Get-Process drift -ErrorAction SilentlyContinue|?{$_.Path -eq $e});$i++){Start-Sleep 1};` +
    (source ? `robocopy ${q(source)} ${q(HOME_PROFILE)} /E /R:1 /W:1 /XF parent.lock /NFL /NDL /NJH /NJS | Out-Null;` +
      // The copied add-on caches point at the old folder and stop add-on popups (uBlock) from loading.
      `Remove-Item -LiteralPath ${q(PathUtils.join(HOME_PROFILE, 'addonStartup.json.lz4'))} -Force -ErrorAction SilentlyContinue;` +
      `Remove-Item -LiteralPath ${q(PathUtils.join(HOME_PROFILE, 'startupCache'))} -Recurse -Force -ErrorAction SilentlyContinue;` : '') +
    `Start-Process -FilePath $e`;
  const proc = Cc['@mozilla.org/process/util;1'].createInstance(Ci.nsIProcess);
  proc.init(nsFile(PathUtils.join(Services.env.get('SystemRoot') || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')));
  proc.startHidden = true;
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-Command', script];
  proc.runw(false, args, args.length);
  Services.startup.quit(Ci.nsIAppStartup.eForceQuit);
  return true;
}
const FEED = 'https://github.com/cbevss/drift-browser/releases/latest/download/';
export const update = { status: 'idle', version: null, error: null, percent: 0 };
let updateFile = null;
const updateListeners = new Set();
export function onUpdate(fn) { updateListeners.add(fn); return () => updateListeners.delete(fn); }
function setUpdate(patch) {
  Object.assign(update, patch);
  for (const fn of updateListeners) { try { fn(update); } catch {} }
}
// Only installed copies can update themselves (the installer leaves its uninstaller next to Drift).
export function updatesSupported() {
  const f = Services.dirsvc.get('GreD', Ci.nsIFile); f.append('Uninstall Drift.exe');
  return f.exists();
}
const newer = (a, b) => {
  const pa = a.split(/[.-]/).map((n) => parseInt(n, 10) || 0), pb = b.split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
};

export async function checkForUpdate() {
  if (!updatesSupported()) { setUpdate({ status: 'unsupported' }); return update; }
  if (update.status === 'checking' || update.status === 'downloading' || update.status === 'ready') return update;
  const win = Services.wm.getMostRecentWindow('navigator:browser');
  if (!win) return update;
  setUpdate({ status: 'checking', error: null });
  try {
    const yml = await (await win.fetch(FEED + 'latest.yml', { cache: 'no-store' })).text();
    const field = (k) => (yml.match(new RegExp('^' + k + ':\s*[\'"]?([^\'"\n]+)', 'm')) || [])[1]?.trim();
    const version = field('version'), file = field('path'), sha512 = field('sha512');
    if (!version || !file || !sha512) throw new Error('The update information is incomplete');
    if (!newer(version, DRIFT_VERSION)) { setUpdate({ status: 'latest', version }); return update; }
    setUpdate({ status: 'downloading', version, percent: 0 });
    const res = await win.fetch(FEED + encodeURIComponent(file));
    if (!res.ok) throw new Error(`Download failed (${res.status})`);
    const total = +res.headers.get('content-length') || 0;
    const reader = res.body.getReader();
    const parts = []; let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); got += value.length;
      if (total) setUpdate({ percent: Math.round((got / total) * 100) });
    }
    const data = new Uint8Array(got); let at = 0;
    for (const p of parts) { data.set(p, at); at += p.length; }
    const digest = new Uint8Array(await win.crypto.subtle.digest('SHA-512', data));
    if (win.btoa(String.fromCharCode(...digest)) !== sha512) throw new Error('The download didn’t match the release, so it was thrown away');
    const dir = PathUtils.join(DRIFT_HOME, 'Updates');
    await IOUtils.makeDirectory(dir, { ignoreExisting: true });
    updateFile = PathUtils.join(dir, file.replace(/[\/]/g, '_'));
    await IOUtils.write(updateFile, data);
    setUpdate({ status: 'ready', percent: 100 });
    toastAll(`Drift ${version} is ready. It installs when you close Drift`, 'download');
  } catch (e) {
    setUpdate({ status: 'error', error: String(e?.message || e).split('\n')[0] });
  }
  return update;
}

function runUpdateOnQuit() {
  if (update.status !== 'ready' || !updateFile) return;
  try {
    // The installer gives up if Drift is still running, so a hidden PowerShell waits
    // for every Drift process from this install to exit, then runs it silently.
    const q = (s) => "'" + s.replace(/'/g, "''") + "'";
    const app = Services.dirsvc.get('XREExeF', Ci.nsIFile).path;
    const script = `$e=${q(app)};for($i=0;$i -lt 120 -and (Get-Process drift -ErrorAction SilentlyContinue|?{$_.Path -eq $e});$i++){Start-Sleep 1};` +
      `Start-Process -FilePath ${q(updateFile)} -ArgumentList '--updated','/S','/currentuser'`;
    const ps = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile);
    ps.initWithPath(PathUtils.join(Services.env.get('SystemRoot') || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'));
    const proc = Cc['@mozilla.org/process/util;1'].createInstance(Ci.nsIProcess);
    proc.init(ps);
    proc.startHidden = true;
    const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-Command', script];
    proc.runw(false, args, args.length);
  } catch {}
}

export function restartToUpdate() {
  if (update.status !== 'ready') return;
  Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit);
}

let updateTimer = null;
function configureUpdates() {
  clearInterval(updateTimer);
  updateTimer = null;
  if (!pref('drift.update.auto', true) || !updatesSupported()) return;
  setTimeout(() => checkForUpdate(), 15000); // let startup finish first
  updateTimer = setInterval(() => checkForUpdate(), 4 * 60 * 60 * 1000);
}

/* ------------------------------------------------------------------ */
/* Test hook: DRIFT_TEST_SHOT=<file.png> saves a picture of the window */
/* ------------------------------------------------------------------ */
async function testShot(win) {
  const file = Services.env.get('DRIFT_TEST_SHOT');
  if (!file) return;
  const delay = parseInt(Services.env.get('DRIFT_TEST_SHOT_DELAY') || '7000', 10);
  setTimeout(async () => {
    try {
      const bmp = await win.browsingContext.currentWindowGlobal.drawSnapshot(null, 1, 'rgb(0,0,0)');
      const canvas = win.document.createElementNS(HTML, 'canvas');
      canvas.width = bmp.width; canvas.height = bmp.height;
      canvas.getContext('2d').drawImage(bmp, 0, 0);
      const url = canvas.toDataURL('image/png');
      await IOUtils.write(file, Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0)));
      const hook = Services.env.get('DRIFT_TEST_EVAL');
      if (hook) {
        const sb = Cu.Sandbox(Services.scriptSecurityManager.getSystemPrincipal(), { sandboxPrototype: win, wantXrays: false });
        await IOUtils.writeUTF8(file + '.txt', String(await Cu.evalInSandbox('(async () => {' + hook + '})()', sb)));
      }
    } catch (e) { await IOUtils.writeUTF8(file + '.txt', 'shot failed ' + e); }
    if (Services.env.get('DRIFT_TEST_QUIT')) Services.startup.quit(Ci.nsIAppStartup.eForceQuit);
  }, delay);
}

/* ------------------------------------------------------------------ */
/* Per window                                                          */
/* ------------------------------------------------------------------ */
function setupWindow(win) {
  if (win.__drift) return;
  win.__drift = true;
  // Ctrl+Shift+G: game mode, like the original Drift.
  win.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.shiftKey && !e.altKey && (e.key === 'G' || e.key === 'g')) { e.preventDefault(); toggleGame(); }
  }, true);
  refreshVpnButtons();
  // Drift's start page counts as a blank page: empty address bar, like a new tab.
  const startUrl = Services.prefs.getStringPref('browser.startup.homepage', '');
  if (startUrl.startsWith('moz-extension:') && !win.gInitialPages.includes(startUrl)) win.gInitialPages.push(startUrl);
  // Firefox's translation code sets its own placeholder, so set Drift's after it and keep it.
  const setPlaceholder = () => {
    const input = win.gURLBar?.inputField;
    if (!input) return;
    input.removeAttribute('data-l10n-id');
    if (input.placeholder !== 'Search Google or type a URL') input.placeholder = 'Search Google or type a URL';
  };
  setPlaceholder();
  win.setTimeout(setPlaceholder, 500);
  try { new win.MutationObserver(setPlaceholder).observe(win.gURLBar.inputField, { attributes: true, attributeFilter: ['placeholder', 'data-l10n-id'] }); } catch {}
  arrangeToolbar();
  keepAdBlockerOnToolbar();
  placeTranslateButton();
  setupTranslate(win);
  setupRedirects(win);
  applyPriceCompare();
  setupFolders(win);
  setupSettingsEntry(win);
  applyHud();
  applyAccent(win);
  testShot(win);
}

/* Register Drift with Windows as a browser (per user), pointing at this copy of Drift.exe,
 * so it shows up in Settings > Apps > Default apps. Rewritten on every start so a moved or
 * updated install never leaves stale paths behind. */
function registerBrowser() {
  if (!updatesSupported()) return;
  try {
    const exe = Services.dirsvc.get('XREExeF', Ci.nsIFile).path;
    const open = `"${exe}" -osint -url "%1"`;
    const icon = `"${exe}",0`;
    const set = (path, values) => {
      const k = Cc['@mozilla.org/windows-registry-key;1'].createInstance(Ci.nsIWindowsRegKey);
      k.create(k.ROOT_KEY_CURRENT_USER, path, k.ACCESS_WRITE);
      for (const [name, v] of Object.entries(values)) k.writeStringValue(name, v);
      k.close();
    };
    const C = 'Software\\Clients\\StartMenuInternet\\Drift';
    set(C, { '': 'Drift' });
    set(C + '\\DefaultIcon', { '': icon });
    set(C + '\\shell\\open\\command', { '': `"${exe}"` });
    set(C + '\\Capabilities', { ApplicationName: 'Drift', ApplicationDescription: 'Drift web browser', ApplicationIcon: icon });
    set(C + '\\Capabilities\\URLAssociations', { http: 'DriftURL', https: 'DriftURL' });
    const files = { '.html': 'DriftHTML', '.htm': 'DriftHTML', '.xhtml': 'DriftXHTML', '.svg': 'DriftSVG', '.pdf': 'DriftPDF' };
    set(C + '\\Capabilities\\FileAssociations', files);
    // List Drift under each type's "Open with" so Windows offers it for those files.
    for (const [ext, id] of Object.entries(files)) set('Software\\Classes\\' + ext + '\\OpenWithProgids', { [id]: '' });
    set(C + '\\Capabilities\\StartMenu', { StartMenuInternet: 'Drift' });
    set('Software\\RegisteredApplications', { Drift: C + '\\Capabilities' });
    for (const [id, desc, url] of [['DriftURL', 'Drift URL', true], ['DriftHTML', 'Drift HTML Document', false], ['DriftXHTML', 'Drift XHTML Document', false],
      ['DriftSVG', 'Drift SVG Image', false], ['DriftPDF', 'Drift PDF Document', false]]) {
      const base = 'Software\\Classes\\' + id;
      set(base, url ? { '': desc, 'URL Protocol': '', FriendlyTypeName: desc } : { '': desc, FriendlyTypeName: desc });
      set(base + '\\Application', { ApplicationName: 'Drift', ApplicationIcon: icon });
      set(base + '\\DefaultIcon', { '': icon });
      set(base + '\\shell\\open\\command', { '': open });
    }
  } catch (e) { console.error('Drift: could not register as a browser', e); }
}

// Opens Windows' default apps page for Drift, where it can be made the default browser.
export function openDefaultAppsSettings() {
  registerBrowser();
  const proc = Cc['@mozilla.org/process/util;1'].createInstance(Ci.nsIProcess);
  // explorer.exe treats the link as a folder path, so let the shell open it as a URL.
  proc.init(nsFile(PathUtils.join(Services.env.get('SystemRoot') || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')));
  proc.startHidden = true;
  const args = ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', "Start-Process 'ms-settings:defaultapps?registeredAppUser=Drift'"];
  proc.runw(false, args, args.length);
}

export function start() {
  if (moveToHome()) return;
  registerBrowser();
  createWidgets();
  watchAdBlockerButton();
  startRedirects();
  configureGameMode();
  P.addObserver('drift.gamemode.', () => configureGameMode());
  applyGoogleLogo();
  P.addObserver('drift.googleLogo', () => applyGoogleLogo());
  applyPriceCompare();
  P.addObserver('drift.price.enabled', () => applyPriceCompare());
  P.addObserver('drift.hud.show', () => applyHud());
  P.addObserver('drift.accent', () => applyAccent());
  P.setBoolPref('browser.translations.enable', true);
  P.setBoolPref('browser.translations.automaticallyPopup', false); // Drift's own button instead of Firefox's popup
  applyTranslateLanguage();
  P.addObserver('drift.translate.lang', () => {
    applyTranslateLanguage();
    for (const w of Services.wm.getEnumerator('navigator:browser')) refreshTranslate(w);
  });
  configureUpdates();
  P.addObserver('drift.update.auto', () => configureUpdates());
  Services.obs.addObserver(() => runUpdateOnQuit(), 'quit-application');
  sampleUsage();
  setInterval(() => sampleUsage().catch(() => {}), 2000);
  Services.obs.addObserver((win) => setupWindow(win), 'browser-delayed-startup-finished');
  for (const w of Services.wm.getEnumerator('navigator:browser')) setupWindow(w);
}

// For tests.
export { toggleGame, applyVpn, vpnOn, game };
export const _test = { toggleGame, applyVpn, vpnOn, hud: () => hudText, game, vpnPanel, readyUpdate: (f) => { updateFile = f; setUpdate({ status: 'ready' }); } };
