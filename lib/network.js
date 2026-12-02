// One request pipeline for the browsing session: HTTPS upgrade, ad/tracker blocking,
// Do-Not-Track headers, and the proxy ("VPN"). Electron allows only one listener per
// webRequest event, so everything that needs one goes through here.
const fs = require('fs');
const path = require('path');
const { ElectronBlocker } = require('@ghostery/adblocker-electron');

const LOCAL_HOST = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|[^.]+|.*\.(local|localhost|test|lan|internal|home\.arpa))$/i;

class Network {
  constructor(session, cacheDir, onBlocked) {
    this.session = session;
    this.cacheDir = cacheDir;
    this.onBlocked = onBlocked;
    this.blocker = null;
    this.blockerKind = null;     // 'ads' | 'full'
    this.blocking = false;
    this.opts = { adblock: true, blockTrackers: true, httpsUpgrade: true, doNotTrack: true };
    this.upgraded = new Map();   // host -> true when we upgraded it this session
    this.httpAllowed = new Set();
    this.allowlist = new Set();  // hosts where blocking is paused
    this.installHandlers();
  }

  installHandlers() {
    const wr = this.session.webRequest;
    wr.onBeforeRequest({ urls: ['<all_urls>'] }, (details, cb) => this.beforeRequest(details, cb));
    // Only documents need these two hooks, so images, scripts and the like skip the round trip.
    const docs = { urls: ['<all_urls>'], types: ['mainFrame', 'subFrame'] };
    wr.onHeadersReceived(docs, (details, cb) => {
      if (this.blocking && this.blocker && !this.isAllowlisted(details)) this.blocker.onHeadersReceived(details, cb);
      else cb({});
    });
    wr.onBeforeSendHeaders(docs, (details, cb) => {
      if (!this.opts.doNotTrack) return cb({});
      const h = details.requestHeaders;
      h['DNT'] = '1';
      h['Sec-GPC'] = '1';
      cb({ requestHeaders: h });
    });
  }

  isAllowlisted(details) {
    if (!this.allowlist.size) return false;
    const page = details.frame?.top?.url || details.referrer || details.url;
    try { return this.allowlist.has(new URL(page).hostname.replace(/^www\./, '')); } catch { return false; }
  }

  beforeRequest(details, cb) {
    if (this.opts.httpsUpgrade && details.resourceType === 'mainFrame' && details.url.startsWith('http://')) {
      try {
        const u = new URL(details.url);
        if (!LOCAL_HOST.test(u.hostname) && !this.httpAllowed.has(u.hostname)) {
          this.upgraded.set(u.hostname, true);
          u.protocol = 'https:';
          return cb({ redirectURL: u.href });
        }
      } catch { /* fall through */ }
    }
    if (this.blocking && this.blocker && !this.isAllowlisted(details)) return this.blocker.onBeforeRequest(details, cb);
    cb({});
  }

  // When an upgraded https:// load fails, the renderer asks whether to retry over http.
  httpsFallback(url) {
    try {
      const u = new URL(url);
      if (u.protocol !== 'https:' || !this.upgraded.has(u.hostname)) return null;
      this.httpAllowed.add(u.hostname);
      u.protocol = 'http:';
      return u.href;
    } catch { return null; }
  }

  async configure(opts) {
    Object.assign(this.opts, opts);
    const want = this.opts.adblock ? (this.opts.blockTrackers ? 'full' : 'ads') : null;
    if (!want) {
      this.setBlocking(false);
      return;
    }
    if (this.blockerKind !== want) {
      try {
        const cache = path.join(this.cacheDir, `adblock-${want}.bin`);
        const loader = want === 'full' ? ElectronBlocker.fromPrebuiltAdsAndTracking : ElectronBlocker.fromPrebuiltAdsOnly;
        const blocker = await loader.call(ElectronBlocker, fetch, {
          path: cache,
          read: fs.promises.readFile,
          write: fs.promises.writeFile,
        });
        blocker.on('request-blocked', (req) => this.onBlocked(req.tabId));
        blocker.on('request-redirected', (req) => this.onBlocked(req.tabId));
        this.setBlocking(false);
        this.blocker = blocker;
        this.blockerKind = want;
      } catch (err) {
        console.error('ad blocker failed to load:', err.message);
        return;
      }
    }
    this.setBlocking(true);
  }

  setBlocking(on) {
    if (on === this.blocking || !this.blocker) { this.blocking = on && !!this.blocker; return; }
    if (on) {
      // Ghostery registers its cosmetic-filter preload + IPC; we then reclaim the
      // network listeners so our pipeline stays in charge.
      this.blocker.enableBlockingInSession(this.session);
      this.installHandlers();
    } else {
      this.blocker.disableBlockingInSession(this.session);
      this.installHandlers();
    }
    this.blocking = on;
  }

  async setProxy({ enabled, protocol, host, port, bypass }) {
    if (enabled && host) {
      const scheme = protocol === 'http' ? 'http' : protocol === 'https' ? 'https' : protocol === 'socks4' ? 'socks4' : 'socks5';
      await this.session.setProxy({
        proxyRules: `${scheme}://${host}:${port}`,
        proxyBypassRules: bypass || '<local>',
      });
    } else {
      await this.session.setProxy({ mode: 'system' });
    }
    await this.session.closeAllConnections();
  }
}

module.exports = { Network };
