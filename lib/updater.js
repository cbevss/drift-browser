/* Auto-updates from GitHub Releases (electron-updater).
 * Only runs in the installed app: the Windows NSIS installer and the Linux AppImage
 * can update themselves. The .deb build is updated by reinstalling. */
const { app } = require('electron');

const CHECK_EVERY = 4 * 60 * 60 * 1000;

class Updater {
  constructor(send) {
    this.send = send;
    this.state = { status: 'idle', version: null, percent: 0, error: null };
    this.timer = null;
    this.au = null;
    // Unpackaged runs (npm start) and .deb installs have nothing to update from.
    this.supported = app.isPackaged && (process.platform === 'win32' || !!process.env.APPIMAGE);
  }

  load() {
    if (this.au || !this.supported) return this.au;
    try {
      ({ autoUpdater: this.au } = require('electron-updater'));
    } catch { this.supported = false; return null; }
    const au = this.au;
    au.autoDownload = true;
    au.autoInstallOnAppQuit = true;
    au.logger = null;
    au.on('checking-for-update', () => this.set({ status: 'checking', error: null }));
    au.on('update-not-available', () => this.set({ status: 'latest' }));
    au.on('update-available', (i) => this.set({ status: 'downloading', version: i.version, percent: 0 }));
    au.on('download-progress', (p) => this.set({ status: 'downloading', percent: Math.round(p.percent) }));
    au.on('update-downloaded', (i) => this.set({ status: 'ready', version: i.version, percent: 100 }));
    au.on('error', (err) => this.set({ status: 'error', error: String(err?.message || err).split('\n')[0] }));
    return au;
  }

  set(patch) {
    this.state = { ...this.state, ...patch };
    this.send('update:status', this.state);
  }

  /** Turn background checks on or off (the "Update automatically" setting). */
  configure(enabled) {
    clearInterval(this.timer);
    this.timer = null;
    if (!enabled || !this.load()) return;
    setTimeout(() => this.check(), 15000); // let startup finish first
    this.timer = setInterval(() => this.check(), CHECK_EVERY);
  }

  async check() {
    if (!this.load()) {
      this.set({ status: 'unsupported' });
      return this.state;
    }
    if (this.state.status === 'downloading' || this.state.status === 'ready') return this.state;
    try { await this.au.checkForUpdates(); } catch (err) { this.set({ status: 'error', error: String(err?.message || err).split('\n')[0] }); }
    return this.state;
  }

  install() {
    if (this.state.status === 'ready' && this.au) this.au.quitAndInstall(true, true);
  }
}

module.exports = { Updater };
