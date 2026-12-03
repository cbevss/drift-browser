// Connects the page-side form detector (autofill-preload.js), the encrypted vault and Drift's
// popups. Pages only ever report what they see; they can't read saved data. A saved login is
// only filled into a frame whose origin matches the one it was saved for.
const { ipcMain, webContents, webFrameMain, clipboard } = require('electron');
const { generatePassword, luhn } = require('./vault');

const originOf = (url) => { try { const u = new URL(url); return /^https?:$/.test(u.protocol) ? u.origin : null; } catch { return null; } };
const keyOf = (f) => `${f.processId}:${f.routingId}`;
const str = (v, max = 512) => (typeof v === 'string' ? v.slice(0, max) : '');

function setupAutofill({ vault, settings, send }) {
  const pages = new Map(); // webContents id -> { frames: Map<key, info>, pending, lastUser }

  const page = (wc) => {
    let p = pages.get(wc.id);
    if (!p) {
      p = { frames: new Map(), pending: null, lastUser: null };
      pages.set(wc.id, p);
      wc.once('destroyed', () => pages.delete(wc.id));
      wc.on('did-navigate', () => { p.frames.clear(); pushState(wc); });
    }
    return p;
  };

  // Who sent this: a page frame inside a tab, with a real web origin.
  const from = (e) => {
    const wc = e.sender;
    if (!wc || wc.getType() !== 'webview' || !e.senderFrame) return null;
    const origin = originOf(e.senderFrame.url);
    return origin ? { wc, frame: e.senderFrame, origin, p: page(wc) } : null;
  };
  const fromUi = (e) => e.sender.getType() === 'window';

  function pushState(wc) {
    const p = pages.get(wc.id);
    const st = { login: false, isNew: false, card: false };
    if (p) for (const f of p.frames.values()) { st.login ||= f.login; st.isNew ||= f.isNew; st.card ||= f.card; }
    const top = originOf(wc.getURL());
    send('af:page', { wcId: wc.id, ...st, saved: top ? vault.loginsFor(top).length : 0 });
  }

  const frameFor = (key) => {
    const [pid, rid] = String(key).split(':').map(Number);
    try { return webFrameMain.fromId(pid, rid) || null; } catch { return null; }
  };
  // Send to the frames of a page that pass a test (live frames only, origin re-checked now).
  const sendTo = (p, test, msg) => {
    let n = 0;
    for (const [key, info] of p.frames) {
      if (!test(info)) continue;
      const f = frameFor(key);
      if (f && originOf(f.url) === info.origin) { f.send('af:fill', msg); n++; }
    }
    return n;
  };

  /* ---------- from pages ---------- */
  ipcMain.on('af:fields', (e, st) => {
    const s = from(e);
    if (!s || !st) return;
    s.p.frames.set(keyOf(s.frame), { origin: s.origin, login: !!st.login, isNew: !!st.isNew, card: !!st.card });
    pushState(s.wc);
  });

  ipcMain.on('af:focus', (e, msg) => {
    const s = from(e);
    const st = settings();
    if (!s || !st.autofillPopups) return;
    const kind = ['login', 'new', 'card'].includes(msg?.kind) ? msg.kind : null;
    if (!kind) return;
    const info = s.p.frames.get(keyOf(s.frame)) || { origin: s.origin };
    if (kind === 'card') info.card = true; else info.login = true;
    s.p.frames.set(keyOf(s.frame), info);
    const logins = kind === 'card' ? [] : vault.loginsFor(s.origin);
    const cards = kind === 'card' ? vault.cards() : [];
    const suggest = kind === 'new' && st.suggestPasswords;
    if (!logins.length && !cards.length && !suggest) return;
    send('af:focus', { wcId: s.wc.id, kind, origin: s.origin, frame: keyOf(s.frame), logins, cards, suggest });
  });

  ipcMain.on('af:username', (e, value) => {
    const s = from(e);
    if (s && str(value)) s.p.lastUser = { origin: s.origin, value: str(value, 256), t: Date.now() };
  });

  ipcMain.on('af:submit', (e, msg) => {
    const s = from(e);
    const st = settings();
    if (!s || !st.savePasswords || vault.isNever(s.origin)) return;
    const password = str(msg?.password);
    let username = str(msg?.username, 256);
    if (password.length < 4) return;
    const lu = s.p.lastUser;
    if (!username && lu && lu.origin === s.origin && Date.now() - lu.t < 10 * 60e3) username = lu.value;
    const state = vault.compare(s.origin, username, password);
    if (state === 'same') return;
    s.p.pending = { kind: 'password', origin: s.origin, username, password, t: Date.now() };
    send('af:offer', { wcId: s.wc.id, kind: 'password', origin: s.origin, username, update: state === 'update', length: password.length });
  });

  ipcMain.on('af:card', (e, msg) => {
    const s = from(e);
    if (!s || !settings().saveCards) return;
    const number = str(msg?.number, 19).replace(/\D/g, '');
    if (!luhn(number)) return;
    const card = { number, name: str(msg?.name, 120), month: /^\d{2}$/.test(msg?.month) ? msg.month : '', year: /^\d{4}$/.test(msg?.year) ? msg.year : '' };
    const state = vault.compareCard(card);
    if (state === 'same') return;
    s.p.pending = { kind: 'card', ...card, t: Date.now() };
    const { cardBrand } = require('./vault');
    send('af:offer', { wcId: s.wc.id, kind: 'card', brand: cardBrand(number), last4: number.slice(-4), name: card.name, month: card.month, year: card.year, update: state === 'update' });
  });

  /* ---------- from Drift's UI ---------- */
  ipcMain.handle('af:save', (e, { wcId, username } = {}) => {
    if (!fromUi(e)) return false;
    const p = pages.get(wcId);
    const pend = p?.pending;
    if (!pend || Date.now() - pend.t > 30 * 60e3) return false;
    if (pend.kind === 'password') vault.saveLogin(pend.origin, typeof username === 'string' ? username.trim().slice(0, 256) : pend.username, pend.password);
    else vault.saveCard(pend);
    p.pending = null;
    const wc = webContents.fromId(wcId);
    if (wc) pushState(wc);
    return true;
  });

  ipcMain.handle('af:dismiss', (e, { wcId, never } = {}) => {
    if (!fromUi(e)) return;
    const p = pages.get(wcId);
    if (never && p?.pending?.kind === 'password') vault.addNever(p.pending.origin);
    if (p) p.pending = null;
  });

  ipcMain.handle('af:fill-login', (e, { wcId, id } = {}) => {
    if (!fromUi(e)) return false;
    const p = pages.get(wcId);
    const login = vault.getLogin(id);
    if (!p || !login) return false;
    const n = sendTo(p, (f) => f.origin === login.origin && f.login, { type: 'login', username: login.username, password: login.password });
    if (n) vault.touch(id);
    return n > 0;
  });

  ipcMain.handle('af:generate', (e) => (fromUi(e) ? generatePassword() : ''));

  ipcMain.handle('af:use-generated', (e, { wcId, frame, password } = {}) => {
    if (!fromUi(e)) return false;
    const p = pages.get(wcId);
    const info = p?.frames.get(frame);
    if (!info || typeof password !== 'string') return false;
    return sendTo(p, (f) => f === info, { type: 'generated', password: password.slice(0, 128) }) > 0;
  });

  ipcMain.handle('af:fill-card', (e, { wcId, id } = {}) => {
    if (!fromUi(e)) return false;
    const p = pages.get(wcId);
    const card = vault.getCard(id);
    if (!p || !card) return false;
    // Card details only go to secure (https) frames that have card fields.
    const secure = (o) => o.startsWith('https:') || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(o);
    return sendTo(p, (f) => f.card && secure(f.origin),{ type: 'card', number: card.number, name: card.name, month: card.month, year: card.year }) > 0;
  });

  ipcMain.handle('vault:list', (e) => (fromUi(e) ? vault.list() : null));
  ipcMain.handle('vault:copy', (e, id) => {
    if (!fromUi(e)) return false;
    const l = vault.getLogin(id);
    if (!l) return false;
    clipboard.writeText(l.password);
    // Clear it again after a minute unless something else was copied since.
    setTimeout(() => { if (clipboard.readText() === l.password) clipboard.clear(); }, 60e3).unref?.();
    return true;
  });
  ipcMain.handle('vault:remove', (e, { kind, id } = {}) => {
    if (!fromUi(e)) return;
    if (kind === 'card') vault.removeCard(id);
    else if (kind === 'never') vault.removeNever(id);
    else vault.removeLogin(id);
  });
}

module.exports = { setupAutofill };
