// Small JSON-file stores kept in the user-data folder, written atomically and debounced
// so frequent updates (history, session) never hammer the disk.
const fs = require('fs');
const path = require('path');

class JsonStore {
  constructor(dir, name, fallback) {
    this.file = path.join(dir, name);
    this.timer = null;
    try {
      this.data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      this.data = typeof fallback === 'function' ? fallback() : structuredClone(fallback);
    }
  }
  save(delay = 800) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), delay);
  }
  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    try {
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.data));
      fs.renameSync(tmp, this.file);
    } catch (err) {
      console.error('store write failed', this.file, err.message);
    }
  }
}

const DEFAULT_SETTINGS = {
  // General
  searchEngine: 'google',
  autoUpdate: true,
  searchSuggestions: true,
  startup: 'restore',            // restore | newtab
  homePage: '',                  // empty = new tab page
  confirmCloseWindow: true,
  showQueryInAddressBar: true,
  driftLogoOnGoogle: true,
  // Appearance
  accent: '#8b5cf6',
  animations: true,
  animationSpeed: 1,             // 0.5 fast .. 1.5 slow
  compactMode: false,
  showBookmarksBar: true,
  showHomeButton: true,
  showPerfHud: true,
  tabWidth: 260,
  newTabQuickLinks: true,
  newTabClock: true,
  // Privacy & security
  adblock: true,
  blockTrackers: true,
  adblockAllowlist: [],
  httpsUpgrade: true,
  doNotTrack: true,
  webrtcProtection: false,
  saveHistory: true,
  clearHistoryOnExit: false,
  clearCookiesOnExit: false,
  // Passwords & payments
  savePasswords: true,           // offer to save passwords after signing in
  suggestPasswords: true,        // offer a strong password on sign-up forms
  saveCards: true,               // offer to save cards (never the CVV)
  autofillPopups: true,          // show saved sign-ins/cards when a login or card box is clicked
  // Performance
  hardwareAcceleration: true,    // restart
  smoothScrolling: true,         // restart
  sleepingTabs: true,
  sleepAfterMinutes: 15,
  backgroundThrottling: true,
  // Game mode
  gameDetection: true,
  gameScanSeconds: 30,
  customGames: [],
  gameModeSleepTabs: true,
  gameModeMute: false,
  gameModeLowPriority: true,
  gameModeNoAnimations: true,
  gameModeToast: true,
  // VPN / proxy
  vpnEnabled: false,
  vpnProtocol: 'socks5',
  vpnHost: '',
  vpnPort: 1080,
  vpnUser: '',
  vpnPass: '',                   // stored encrypted (see main.js)
  vpnBypass: '<local>',
  // Shopping
  priceCompare: true,
  shoppingRegion: 'auto',        // auto | uk | us
  // Downloads & files
  askWhereToSave: false,
  downloadDir: '',
  fileManager: 'auto',           // auto | slate | explorer | custom
  customFileManager: '',
};

module.exports = { JsonStore, DEFAULT_SETTINGS };
