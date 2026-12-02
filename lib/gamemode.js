// Detects running games with one short process scan every N seconds (PowerShell on Windows, ps on Linux).
// A process counts as a game if its exe lives in a game-library folder
// (Steam, Epic, Riot, Ubisoft, EA, Battle.net, GOG, Roblox) or its name is on the known list.
const { execFile } = require('child_process');
const os = require('os');

const KNOWN_GAMES = [
  'rocketleague', 'rainbowsix', 'rainbowsix_vulkan', 'rainbowsix_be', 'robloxplayerbeta',
  'schedule i', 'cs2', 'csgo', 'valorant-win64-shipping', 'fortniteclient-win64-shipping',
  'r5apex', 'r5apex_dx12', 'gta5', 'gta5_enhanced', 'eldenring', 'league of legends',
  'overwatch', 'dota2', 'rdr2', 'cod', 'cyberpunk2077', 'destiny2', 'tslgame',
  'minecraft.windows','marvel-win64-shipping', 'helldivers2', 'bf2042',
  'witcher3', 'fifa23', 'fc24', 'fc25', 'fc26', 'wwm', 'wherewindsmeet', 'deadlock',
  'thefinals', 'pathofexile', 'pathofexile_x64steam', 'warframe.x64', 'starfield',
];

// Things that live in game folders but are not games.
const IGNORE = /crash|launcher|helper|redist|setup|unins|update|wallpaper|webwallpaper|anticheat|easyanticheat|battleye|ui32|overlay|steamwebhelper|epicwebhelper|riotclient|ubisoftconnect|upc|bootstrapper/i;

const LIB_PATHS = String.raw`\\steamapps\\common\\|\\Epic Games\\|\\Riot Games\\(?!Riot Client)|\\Ubisoft Game Launcher\\games\\|\\EA Games\\|\\Origin Games\\|\\Battle\.net\\(?!Battle\.net)|\\GOG Galaxy\\Games\\|\\Roblox\\Versions\\.*RobloxPlayerBeta|\\XboxGames\\`;

class GameDetector {
  constructor(onChange) {
    this.onChange = onChange;
    this.timer = null;
    this.active = null;     // name of detected game, or null
    this.manual = false;    // user forced game mode on
    this.custom = [];
    this.scanning = false;
  }

  configure({ enabled, seconds, custom }) {
    this.custom = (custom || []).map((s) => String(s).toLowerCase().replace(/\.exe$/, '').trim()).filter(Boolean);
    clearInterval(this.timer);
    this.timer = null;
    if (enabled) {
      const ms = Math.max(10, Math.min(300, seconds || 30)) * 1000;
      this.timer = setInterval(() => this.scan(), ms);
      setTimeout(() => this.scan(), 3000);
    } else if (this.active && !this.manual) {
      this.active = null;
      this.emit();
    }
  }

  scan() {
    if (this.scanning) return;
    this.scanning = true;
    const done = (hits) => { this.scanning = false; if (hits) this.handle(hits); };
    if (process.platform === 'win32') this.scanWindows(done);
    else this.scanUnix(done);
  }

  scanWindows(done) {
    const names = [...KNOWN_GAMES, ...this.custom].map((n) => `'${n.replace(/'/g, "''")}'`).join(',');
    const script =
      `[Console]::OutputEncoding=[Text.Encoding]::UTF8;$n=@(${names});` +
      `Get-Process | ForEach-Object { $p=$_.ProcessName.ToLower(); ` +
      `if ($n -contains $p -or ($_.Path -and $_.Path -match '${LIB_PATHS}')) { $_.ProcessName + '|' + $_.MainWindowTitle } }`;
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { windowsHide: true, timeout: 15000, encoding: 'utf8' }, (err, stdout) => {
        if (err) return done(null);
        done(stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
          .map((l) => { const [name, title] = l.split('|'); return { name, title: cleanTitle(title) }; }));
      });
  }

  // Linux/macOS: native games, and Windows games running through Proton/Wine from a Steam library.
  scanUnix(done) {
    const names = new Set([...KNOWN_GAMES, ...this.custom].map((n) => n.toLowerCase()));
    execFile('ps', ['-eo', 'comm=,args='], { timeout: 15000, encoding: 'utf8', maxBuffer: 8 << 20 }, (err, stdout) => {
      if (err) return done(null);
      const hits = [];
      for (const line of stdout.split('\n')) {
        const m = line.trim().match(/^(\S+)\s*(.*)$/);
        if (!m) continue;
        const comm = m[1].toLowerCase().replace(/\.exe$/, '');
        const args = m[2];
        const exe = (args.match(/([^/\\]+)\.exe\b/i) || [])[1];
        const inLibrary = /\/steamapps\/common\/|\/Games\/|\/heroic\//i.test(args) && !/proton|steam-runtime|reaper|pressure-vessel/i.test(comm);
        if (names.has(comm) || (exe && names.has(exe.toLowerCase())) || inLibrary) hits.push({ name: exe || m[1], title: '' });
      }
      done(hits);
    });
  }

  handle(raw) {
    const hits = raw.filter((h) => h.name && !IGNORE.test(h.name));
    // Prefer a process with a window title (the actual game, not a background service).
    const hit = hits.find((h) => h.title) || hits[0];
    const found = hit ? (hit.title || hit.name) : null;
    // A game the user switched game mode off for stays ignored until it closes.
    if (this.snoozed && found !== this.snoozed) this.snoozed = null;
    const effective = found && found === this.snoozed ? null : found;
    if (!this.manual && effective !== this.active) {
      this.active = effective;
      this.emit();
    }
  }

  /** User pressed the game mode button: force on, or force off (snoozing the running game). */
  setManual(on) {
    if (on) {
      this.manual = true;
      this.active = 'Manual';
    } else {
      if (!this.manual && this.active) this.snoozed = this.active;
      this.manual = false;
      this.active = null;
    }
    this.emit();
  }

  emit() { this.onChange(this.active); }
}

// Some games pad their window titles with zero-width characters and symbols.
function cleanTitle(t) {
  return String(t || '').replace(/[​-‏⁠-⁯﻿®™©]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
}

function setPriority(pids, low) {
  const level = low ? os.constants.priority.PRIORITY_BELOW_NORMAL : os.constants.priority.PRIORITY_NORMAL;
  for (const pid of pids) {
    try { os.setPriority(pid, level); } catch { /* process may have exited */ }
  }
}

module.exports = { GameDetector, setPriority };
