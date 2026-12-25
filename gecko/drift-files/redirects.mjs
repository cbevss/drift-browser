// Redirect blocker. Stops pages from sending the user to a different site by themselves (scripts,
// timed refreshes, pop-up tabs opened by a click) and shows a small card asking whether to go or stay.
// The page is never blocked: its request is cancelled before it is sent, and the card only covers its own corner.
//
// Let through: links the user clicked, forms they sent, the address bar, bookmarks, history, anything
// on the same site, and the sign-in, payment and link-forwarding pages listed below.

const HTML = 'http://www.w3.org/1999/xhtml';
const SVG = 'http://www.w3.org/2000/svg';
const BLOCK_PREF = 'drift.redirects.block';
const ASK_PREF = 'drift.redirects.ask';
const LINK_MS = 5000; // how long a clicked link counts: some sites do a little work before following it
const CLICK_MS = 300; // a redirect this soon after a click was set off by it
const ARM_MS = 500;   // "Go" waits this long after the address changes, so a page can't swap it under the pointer

// Sites hand over to these, and they hand back, as a normal part of signing in or paying.
const TRUSTED = [
  'accounts.google.com', 'accounts.youtube.com', 'pay.google.com', 'login.microsoftonline.com', 'login.live.com', 'login.microsoft.com',
  'appleid.apple.com', 'idmsa.apple.com', 'facebook.com/dialog', 'facebook.com/login', 'facebook.com/v', 'github.com/login', 'github.com/sessions',
  'discord.com/oauth2', 'discord.com/login', 'steamcommunity.com/openid', 'id.twitch.tv', 'accounts.spotify.com', 'x.com/i/oauth2',
  'twitter.com/i/oauth2', 'api.twitter.com/oauth', 'api.x.com/oauth', 'linkedin.com/oauth', 'login.yahoo.com', 'epicgames.com/id',
  'auth.riotgames.com', 'auth0.com', 'okta.com', 'onelogin.com', 'duosecurity.com', 'paypal.com', 'checkout.stripe.com', 'hooks.stripe.com', 'klarna.com',
];
// Pages whose only job is to forward a link the user clicked somewhere else.
const FORWARDERS = ['t.co', 'l.facebook.com', 'lm.facebook.com', 'l.messenger.com', 'l.instagram.com', 'lnkd.in', 'out.reddit.com'];

const listed = (uri, list) => list.some((entry) => {
  const slash = entry.indexOf('/');
  const host = slash < 0 ? entry : entry.slice(0, slash);
  return (uri.host === host || uri.host.endsWith('.' + host)) && (slash < 0 || uri.filePath.startsWith(entry.slice(slash)));
});
const forwards = (uri) => listed(uri, FORWARDERS) || (/^(www\.)?google\.[a-z.]+$/.test(uri.host) && uri.filePath === '/url');
const isWeb = (uri) => !!uri && (uri.schemeIs('http') || uri.schemeIs('https'));
function siteOf(uri) {
  try { return Services.eTLD.getBaseDomain(uri); } catch { return uri.host; } // IP addresses and localhost
}

const windowOf = (browser) => browser?.ownerDocument?.defaultView;

const clickedAt = new WeakMap(); // browser -> when the user last clicked in its page
const clicked = new WeakMap(); // browser -> { site, at } of the last link the user clicked in it
const pending = new WeakMap(); // browser -> the redirect waiting for an answer
const refused = new WeakMap(); // browser -> sites the user chose not to go to from the page it shows

export class DriftRedirectParent extends JSWindowActorParent {
  receiveMessage({ name, data }) {
    if (name !== 'Drift:Click') return;
    const browser = this.browsingContext?.top.embedderElement;
    if (!browser) return;
    clickedAt.set(browser, Date.now());
    if (!data.url) return;
    try {
      const uri = Services.io.newURI(data.url);
      if (isWeb(uri)) clicked.set(browser, { site: siteOf(uri), at: Date.now() });
    } catch {}
  }
}

// The redirect a request is, or null when the user asked for it.
function redirectOf(channel) {
  const info = channel.loadInfo;
  if (channel.requestMethod !== 'GET' || (info.isFormSubmission && info.hasValidUserGestureActivation)) return null;
  const by = info.triggeringPrincipal;
  // No page process or window: the browser itself started this load (address bar, bookmark, history, another app, "Go").
  if (!info.triggeringRemoteType || !info.triggeringWindowId || by.isSystemPrincipal || by.addonPolicy) return null;
  const source = WindowGlobalParent.getByInnerWindowId(info.triggeringWindowId)?.browsingContext?.top.embedderElement;
  const target = (info.targetBrowsingContext || info.browsingContext)?.top.embedderElement;
  const from = source?.currentURI, to = channel.URI;
  if (!target || !windowOf(source)?.gBrowser || !isWeb(from)) return null;
  const site = siteOf(to);
  if (site === siteOf(from) || listed(to, TRUSTED) || listed(from, TRUSTED) || forwards(from)) return null;
  const link = clicked.get(source);
  if (link && link.site === site && Date.now() - link.at < LINK_MS) return null;
  return {
    source, target, from, to, site,
    newTab: target !== source,
    byClick: Date.now() - (clickedAt.get(source) || 0) < CLICK_MS,
    principal: by,
    referrerInfo: channel.referrerInfo,
  };
}

const observer = {
  observe(subject) {
    let r;
    try {
      const channel = subject.QueryInterface(Ci.nsIHttpChannel);
      if (channel.loadInfo.externalContentPolicyType !== Ci.nsIContentPolicy.TYPE_DOCUMENT) return;
      r = redirectOf(channel);
      if (!r) return;
      channel.cancel(Cr.NS_BINDING_ABORTED);
    } catch (e) { console.error('Drift: redirect check failed', e); return; }
    // Closing tabs and drawing wait until Firefox is done with this request.
    Services.tm.dispatchToMainThread(() => {
      try { held(r); } catch (e) { console.error('Drift: could not show the redirect', e); }
    });
  },
};

function held(r) {
  const win = windowOf(r.source);
  if (r.newTab) closeEmptyTab(r.target, r.source);
  if (!win || win.closed || !Services.prefs.getBoolPref(ASK_PREF, true)) return;
  // After "Stay", the page can keep trying by itself without asking again. A click asks again.
  if (!r.byClick && refused.get(r.source)?.has(r.site)) return;
  const old = pending.get(r.source);
  if (old && old.to.spec === r.to.spec && old.newTab === r.newTab) return;
  delete r.target;
  r.armedAt = Date.now() + ARM_MS;
  pending.set(r.source, r);
  refresh(win);
}

// A tab or window the page opened only for the redirect is left blank, so close it and go back to the page.
function closeEmptyTab(browser, source) {
  const win = windowOf(browser);
  const tab = win?.gBrowser?.getTabForBrowser(browser);
  if (!tab || browser.currentURI?.spec !== 'about:blank') return;
  const sourceTab = win.gBrowser.getTabForBrowser(source);
  if (tab.selected && sourceTab) win.gBrowser.selectedTab = sourceTab;
  win.gBrowser.removeTab(tab, { animate: false });
}

/* ---------- The card, top right of the page ---------- */
function buildCard(win) {
  const doc = win.document;
  const el = (tag, cls, text) => {
    const n = doc.createElementNS(HTML, tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  };
  const card = el('div');
  card.id = 'drift-redirect';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', 'Redirect blocked');
  const svg = doc.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  const path = doc.createElementNS(SVG, 'path');
  path.setAttribute('d', 'M14 4.5h5.5V10M19.5 4.5L11 13M17 14v4.5a1 1 0 0 1-1 1H5.5a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1H10');
  svg.append(path);
  const body = el('div', 'drift-redirect-body');
  body.setAttribute('aria-live', 'polite');
  body.append(el('small', 'drift-redirect-from'), el('b', 'drift-redirect-host'), el('span', 'drift-redirect-url'));
  const row = el('div', 'drift-redirect-row');
  const stay = el('button', 'drift-btn ghost', 'Stay'), go = el('button', 'drift-btn', 'Go');
  stay.addEventListener('click', () => answer(win, false));
  go.addEventListener('click', () => answer(win, true));
  row.append(stay, go);
  card.append(svg, body, row);
  // Clicking the card doesn't take the keyboard away from the page.
  card.addEventListener('mousedown', (e) => e.preventDefault());
  doc.getElementById('browser').append(card);
  return card;
}

// Shows the current tab's waiting redirect, or hides the card.
function refresh(win) {
  const r = pending.get(win.gBrowser.selectedBrowser);
  let card = win.document.getElementById('drift-redirect');
  if (!r) { if (card) card.hidden = true; return; }
  card ||= buildCard(win);
  const $ = (cls) => card.querySelector('.drift-redirect-' + cls);
  $('from').textContent = `${r.from.displayHost} wants to ${r.newTab ? 'open a new tab' : 'send you'} to`;
  $('host').textContent = r.to.displayHost;
  $('url').textContent = r.to.displaySpec.slice(0, 300);
  card.title = r.to.displaySpec.slice(0, 1000);
  const go = card.querySelector('.drift-btn:not(.ghost)');
  const wait = r.armedAt - Date.now();
  go.disabled = wait > 0;
  win.clearTimeout(card.armTimer);
  if (wait > 0) card.armTimer = win.setTimeout(() => { go.disabled = false; }, wait);
  card.hidden = false;
}

function answer(win, go) {
  const browser = win.gBrowser.selectedBrowser;
  const r = pending.get(browser);
  if (!r || (go && Date.now() < r.armedAt)) return;
  pending.delete(browser);
  refresh(win);
  if (!go) {
    if (!refused.has(browser)) refused.set(browser, new Set());
    refused.get(browser).add(r.site);
    return;
  }
  // Loaded in the page's name, not Drift's, so the new site gets no extra trust.
  const params = { triggeringPrincipal: r.principal, referrerInfo: r.referrerInfo };
  if (r.newTab) win.gBrowser.selectedTab = win.gBrowser.addTab(r.to.spec, { ...params, ownerTab: win.gBrowser.selectedTab, relatedToCurrent: true });
  else browser.loadURI(r.to, params);
}

/* ---------- Setup ---------- */
export function setupRedirects(win) {
  win.gBrowser.tabContainer.addEventListener('TabSelect', () => refresh(win));
  win.gBrowser.addTabsProgressListener({
    onLocationChange(browser, progress, request, uri, flags) {
      if (!progress.isTopLevel || flags & Ci.nsIWebProgressListener.LOCATION_CHANGE_SAME_DOCUMENT) return;
      // A new page: whatever the last one wanted no longer matters.
      pending.delete(browser);
      refused.delete(browser);
      if (browser === win.gBrowser.selectedBrowser) refresh(win);
    },
  });
}

let watching = false;
function apply() {
  const on = Services.prefs.getBoolPref(BLOCK_PREF, true);
  if (on !== watching) {
    watching = on;
    if (on) Services.obs.addObserver(observer, 'http-on-opening-request');
    else Services.obs.removeObserver(observer, 'http-on-opening-request');
  }
  if (on && Services.prefs.getBoolPref(ASK_PREF, true)) return;
  for (const win of Services.wm.getEnumerator('navigator:browser')) {
    for (const b of win.gBrowser?.browsers || []) pending.delete(b);
    if (win.gBrowser) refresh(win);
  }
}

export function startRedirects() {
  ChromeUtils.registerWindowActor('DriftRedirect', {
    parent: { esModuleURI: 'resource://drift/redirects.mjs' },
    child: { esModuleURI: 'resource://drift/redirect-child.mjs', events: { click: { capture: true }, auxclick: { capture: true } } },
    matches: ['http://*/*', 'https://*/*'],
    allFrames: true,
    safeForUntrustedWebProcess: true, // needed for ordinary pages; all it can do is report a link's address
  });
  apply();
  Services.prefs.addObserver('drift.redirects.', apply);
}
