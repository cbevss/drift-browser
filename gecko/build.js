// Builds Drift on top of the official Firefox release: gecko/out/Drift
//   node gecko/build.js
// Nothing is compiled. Firefox's program files are copied, renamed and rebranded, and Drift's
// startup file, theme and built-in add-on are added next to them.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const FIREFOX_VERSION = '161.0.1';
const ROOT = path.join(__dirname, '..');
const HERE = __dirname;
const CACHE = path.join(HERE, '.cache');
const OUT = path.join(HERE, 'out', 'Drift');
const SEVEN = path.join(ROOT, 'node_modules', '7zip-bin', 'win', 'x64', '7za.exe');
const RCEDIT = path.join(process.env.LOCALAPPDATA, 'electron-builder', 'Cache', 'winCodeSign', 'winCodeSign-2.6.0', 'rcedit-x64.exe');
const VERSION = require(path.join(ROOT, 'package.json')).version;
function rcedit() {
  if (fs.existsSync(RCEDIT)) return RCEDIT;
  const exe = path.join(CACHE, 'rcedit-x64.exe');
  if (!fs.existsSync(exe)) {
    fs.mkdirSync(CACHE, { recursive: true });
    log('downloading rcedit');
    run('curl', ['-sSL', '-o', exe, 'https://github.com/electron/rcedit/releases/download/v2.0.0/rcedit-x64.exe']);
  }
  return exe;
}

const run = (exe, args, opts = {}) => execFileSync(exe, args, { stdio: ['ignore', 'pipe', 'pipe'], ...opts });
const log = (m) => console.log('[build]', m);

/* 1. Firefox, downloaded once and unpacked. */
function firefox() {
  const core = path.join(CACHE, 'extract', 'core');
  if (fs.existsSync(path.join(core, 'firefox.exe'))) return core;
  fs.mkdirSync(CACHE, { recursive: true });
  const setup = path.join(CACHE, 'firefox-setup.exe');
  if (!fs.existsSync(setup)) {
    log(`downloading Firefox ${FIREFOX_VERSION}`);
    run('curl', ['-sSL', '-o', setup, `https://download-installer.cdn.mozilla.net/pub/firefox/releases/${FIREFOX_VERSION}/win64/en-GB/Firefox%20Setup%20${FIREFOX_VERSION}.exe`]);
  }
  run(SEVEN, ['x', '-y', `-o${path.join(CACHE, 'extract')}`, setup]);
  return core;
}

/* 2. Drift's icon as an .ico (256, 64, 48, 32, 16), made from build/icon.png. */
function icon() {
  const dir = path.join(CACHE, 'icon');
  fs.mkdirSync(dir, { recursive: true });
  const sizes = [256, 64, 48, 32, 16];
  const ps = `Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Image]::FromFile('${path.join(ROOT, 'build', 'icon.png')}')
foreach ($s in @(${sizes.join(',')})) {
  $b = New-Object System.Drawing.Bitmap $s, $s
  $g = [System.Drawing.Graphics]::FromImage($b)
  $g.InterpolationMode = 'HighQualityBicubic'; $g.SmoothingMode = 'HighQuality'; $g.PixelOffsetMode = 'HighQuality'
  $g.DrawImage($src, 0, 0, $s, $s)
  $b.Save('${dir}\\' + $s + '.png', [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $b.Dispose()
}
$src.Dispose()`;
  run('powershell', ['-NoProfile', '-Command', ps]);
  const pngs = sizes.map((s) => fs.readFileSync(path.join(dir, `${s}.png`)));
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach((p, i) => {
    const e = 6 + i * 16;
    header.writeUInt8(sizes[i] >= 256 ? 0 : sizes[i], e);
    header.writeUInt8(sizes[i] >= 256 ? 0 : sizes[i], e + 1);
    header.writeUInt16LE(1, e + 4); header.writeUInt16LE(32, e + 6);
    header.writeUInt32LE(p.length, e + 8); header.writeUInt32LE(offset, e + 12);
    offset += p.length;
  });
  const ico = path.join(dir, 'drift.ico');
  fs.writeFileSync(ico, Buffer.concat([header, ...pngs]));
  return { ico, png: (s) => path.join(dir, `${s}.png`) };
}

/* 3. Replace "Firefox" with "Drift" in the window title, menus and About page. */
function rebrandOmni(omniPath, ic) {
  const tmp = path.join(CACHE, 'omni-work');
  fs.rmSync(tmp, { recursive: true, force: true });
  try { run(SEVEN, ['x', '-y', `-o${tmp}`, omniPath]); } catch { /* 7-Zip warns about Firefox's jar header, the files still come out */ }
  const ftl = [
    '-brand-shorter-name = Drift',
    '-brand-short-name = Drift',
    '-brand-shortcut-name = Drift',
    '-brand-full-name = Drift',
    '-brand-product-name = Drift',
    '-vendor-short-name = Drift',
    'trademarkInfo = Drift is built on Mozilla Firefox. Firefox and the Firefox logos are trademarks of the Mozilla Foundation.',
    '',
  ].join('\n');
  const props = 'brandShorterName=Drift\nbrandShortName=Drift\nbrandFullName=Drift\n';
  for (const loc of fs.readdirSync(path.join(tmp, 'localization'))) {
    const f = path.join(tmp, 'localization', loc, 'branding', 'brand.ftl');
    if (fs.existsSync(f)) fs.writeFileSync(f, ftl);
  }
  for (const loc of fs.readdirSync(path.join(tmp, 'chrome')).filter((d) => fs.existsSync(path.join(tmp, 'chrome', d, 'locale', 'branding')))) {
    fs.writeFileSync(path.join(tmp, 'chrome', loc, 'locale', 'branding', 'brand.properties'), props);
  }
  const brandDir = path.join(tmp, 'chrome', 'browser', 'content', 'branding');
  for (const s of [16, 32, 48, 64, 128]) fs.copyFileSync(ic.png(s === 128 ? 256 : s), path.join(brandDir, `icon${s}.png`));
  for (const f of ['about-logo.png', 'about-logo@2x.png', 'about.png']) fs.copyFileSync(ic.png(256), path.join(brandDir, f));
  fs.writeFileSync(path.join(brandDir, 'about-logo.svg'), fs.readFileSync(path.join(ROOT, 'build', 'icon.svg')));
  fs.rmSync(omniPath);
  run(SEVEN, ['a', '-tzip', '-mx0', omniPath, '.\\*'], { cwd: tmp });
  fs.rmSync(tmp, { recursive: true, force: true });
}

/* Drift's icons (renderer/util.js) as data: URLs Firefox can colour, put into drift.css. */
function driftCss(iconDir) {
  fs.mkdirSync(iconDir, { recursive: true });
  const util = fs.readFileSync(path.join(ROOT, 'renderer', 'util.js'), 'utf8');
  const icons = {};
  for (const m of util.matchAll(/^\s*(\w+): P\('(.*)'\),?\s*$/gm)) icons[m[1]] = m[2];
  const svgOf = (name) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="context-fill" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${icons[name].replace(/currentColor/g, 'context-fill')}</svg>`;
  for (const name of Object.keys(icons)) fs.writeFileSync(path.join(iconDir, name + '.svg'), svgOf(name));
  const css = fs.readFileSync(path.join(HERE, 'drift-files', 'drift.css'), 'utf8');
  // Only real uses (list-style-image: icon(x)), not the mention in the file's header comment.
  return css.replace(/(?<=:\s*)icon\((\w+)\)/g, (all, name) => {
    if (!icons[name]) throw new Error('drift.css: no icon called ' + name);
    const body = icons[name].replace(/currentColor/g, 'context-fill');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="context-fill" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
    fs.writeFileSync(path.join(iconDir, name + '.svg'), svg);
    return `url("resource://drift/icons/${name}.svg")`;
  });
}

/* Price compare: the product detector and store list come straight from the original Drift. */
function priceParts() {
  const price = fs.readFileSync(path.join(ROOT, 'renderer', 'price.js'), 'utf8');
  const extractor = (0, eval)(price.match(/const PRICE_EXTRACTOR = (`[\s\S]*?`);/)[1]);
  const stores = price.match(/const STORES = \{[\s\S]*?\n\};/)[0];
  const detect = fs.readFileSync(path.join(HERE, 'addon', 'price', 'detect.js'), 'utf8')
    .replace('/*@EXTRACTOR@*/', () => 'function extract(document, location) {\n  return ' + extractor + ';\n}');
  return { stores, detect };
}

function copyDir(from, to) { fs.cpSync(from, to, { recursive: true }); }

function build() {
  const core = firefox();
  log('copying Firefox');
  // Empty the folder rather than deleting it, in case a shell or Explorer window is open in it.
  fs.mkdirSync(OUT, { recursive: true });
  for (const f of fs.readdirSync(OUT)) fs.rmSync(path.join(OUT, f), { recursive: true, force: true });
  copyDir(core, OUT);

  // Drop Firefox's updater and helpers that Drift doesn't use.
  for (const f of ['updater.exe', 'updater.ini', 'maintenanceservice.exe', 'maintenanceservice_installer.exe',
    'default-browser-agent.exe', 'crashreporter.exe', 'crashhelper.exe', 'firefox.exe.sig', 'pingsender.exe', 'update-settings.ini']) {
    fs.rmSync(path.join(OUT, f), { force: true });
  }

  const ic = icon();
  log('branding');
  fs.renameSync(path.join(OUT, 'firefox.exe'), path.join(OUT, 'Drift.exe')); // the installer expects <productName>.exe
  run(rcedit(), [path.join(OUT, 'Drift.exe'),
    '--set-icon', ic.ico,
    '--set-version-string', 'FileDescription', 'Drift',
    '--set-version-string', 'ProductName', 'Drift',
    '--set-version-string', 'CompanyName', 'Drift',
    '--set-version-string', 'InternalName', 'drift',
    '--set-version-string', 'OriginalFilename', 'Drift.exe',
    '--set-version-string', 'LegalCopyright', 'Drift. Built on Mozilla Firefox (MPL 2.0).',
    '--set-product-version', VERSION]);
  const ve = path.join(OUT, 'firefox.VisualElementsManifest.xml');
  if (fs.existsSync(ve)) fs.renameSync(ve, path.join(OUT, 'Drift.VisualElementsManifest.xml'));
  rebrandOmni(path.join(OUT, 'browser', 'omni.ja'), ic);
  // Each Drift version gets its own build ID, so Firefox clears its startup cache after an update
  // (otherwise it could keep running the previous version's cached code).
  const appIni = path.join(OUT, 'application.ini');
  const [maj, min, pat] = VERSION.split('.').map((n) => parseInt(n, 10) || 0);
  const tag = String(maj * 10000 + min * 100 + pat).padStart(6, '0');
  fs.writeFileSync(appIni, fs.readFileSync(appIni, 'utf8').replace(/^BuildID=(\d{8})\d*\r?$/m, (all, day) => 'BuildID=' + day + tag));

  log('adding Drift');
  copyDir(path.join(HERE, 'config'), OUT);                       // drift.cfg, autoconfig.js, policies.json
  fs.mkdirSync(path.join(OUT, 'drift'), { recursive: true });
  fs.writeFileSync(path.join(OUT, 'drift', 'drift.css'), driftCss(path.join(OUT, 'drift', 'icons')));
  fs.writeFileSync(path.join(OUT, 'drift', 'chrome.mjs'), fs.readFileSync(path.join(HERE, 'drift-files', 'chrome.mjs'), 'utf8').replace(/@VERSION@/g, VERSION));
  copyDir(path.join(HERE, 'addon'), path.join(OUT, 'drift', 'addon'));
  copyDir(path.join(HERE, 'drift-files', 'settings'), path.join(OUT, 'drift', 'settings'));
  {
    const util = fs.readFileSync(path.join(ROOT, 'renderer', 'util.js'), 'utf8');
    const icons = {};
    for (const m of util.matchAll(/^\s*(\w+): P\('(.*)'\),?\s*$/gm)) icons[m[1]] = m[2];
    fs.writeFileSync(path.join(OUT, 'drift', 'settings', 'icons.js'),
      `window.DRIFT_ICONS = ${JSON.stringify(icons)};\nwindow.DRIFT_VERSION = ${JSON.stringify(VERSION)};\n`);
  }
  fs.writeFileSync(path.join(OUT, 'drift', 'chrome.manifest'), 'content drift settings/\n');
  fs.copyFileSync(path.join(HERE, 'drift-files', 'google-logo.css'), path.join(OUT, 'drift', 'google-logo.css'));
  for (const f of ['translate-frame.js', 'redirects.mjs', 'redirect-child.mjs']) fs.copyFileSync(path.join(HERE, 'drift-files', f), path.join(OUT, 'drift', f));
  const price = priceParts();
  const addonPrice = path.join(OUT, 'drift', 'addon', 'price');
  fs.writeFileSync(path.join(addonPrice, 'detect.js'), price.detect);
  fs.writeFileSync(path.join(addonPrice, 'stores.js'), price.stores + '\n');
  // Add-on icons can't take the toolbar's colour, so the tag is drawn in Drift's light violet.
  fs.writeFileSync(path.join(addonPrice, 'tag.svg'), fs.readFileSync(path.join(OUT, 'drift', 'icons', 'tag.svg'), 'utf8').replace(/context-fill/g, '#b9a3fb'));
  fs.copyFileSync(path.join(ROOT, 'build', 'icon.png'), path.join(OUT, 'drift', 'addon', 'icon.png'));
  fs.mkdirSync(path.join(OUT, 'resources'), { recursive: true }); // the installer puts its elevate.exe helper here
  log(`done: ${OUT}`);
}

build();
