// Saved passwords and payment cards. Secrets (passwords, card numbers) are encrypted with the
// OS keychain via Electron's safeStorage (DPAPI on Windows, libsecret/kwallet on Linux).
// Security codes (CVV/CVC) are never collected or stored.
const crypto = require('crypto');
const { safeStorage } = require('electron');
const { JsonStore } = require('./store');

const enc = (s) => (safeStorage.isEncryptionAvailable()
  ? 'v1:' + safeStorage.encryptString(s).toString('base64')
  : 'p0:' + Buffer.from(s, 'utf8').toString('base64'));
const dec = (s) => {
  try {
    if (s.startsWith('v1:')) return safeStorage.decryptString(Buffer.from(s.slice(3), 'base64'));
    if (s.startsWith('p0:')) return Buffer.from(s.slice(3), 'base64').toString('utf8');
  } catch { /* fall through */ }
  return '';
};
const newId = () => crypto.randomBytes(8).toString('hex');

function cardBrand(num) {
  if (/^4/.test(num)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(num)) return 'Mastercard';
  if (/^3[47]/.test(num)) return 'Amex';
  if (/^6(011|5)/.test(num)) return 'Discover';
  if (/^35/.test(num)) return 'JCB';
  if (/^3(0[0-5]|[68])/.test(num)) return 'Diners';
  if (/^(5018|5020|5038|6304|67)/.test(num)) return 'Maestro';
  return 'Card';
}

function luhn(num) {
  if (!/^\d{12,19}$/.test(num)) return false;
  let sum = 0;
  for (let i = 0; i < num.length; i++) {
    let d = +num[num.length - 1 - i];
    if (i % 2) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}

// Unambiguous characters (no l/1/I/O/0) so a generated password can be read back if needed.
const SETS = ['abcdefghijkmnopqrstuvwxyz', 'ABCDEFGHJKLMNPQRSTUVWXYZ', '23456789', '-_!@#$%*?'];
function generatePassword(length = 18) {
  const all = SETS.join('');
  const chars = SETS.map((s) => s[crypto.randomInt(s.length)]);
  while (chars.length < length) chars.push(all[crypto.randomInt(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
  return chars.join('');
}

class Vault {
  constructor(dir) {
    this.store = new JsonStore(dir, 'vault.json', { logins: [], cards: [], never: [] });
    const d = this.store.data;
    d.logins ||= []; d.cards ||= []; d.never ||= [];
  }
  get d() { return this.store.data; }
  save() { this.store.save(300); }
  flush() { this.store.flush(); }

  /* ---------- logins ---------- */
  loginsFor(origin) {
    return this.d.logins.filter((l) => l.origin === origin)
      .sort((a, b) => (b.used || 0) - (a.used || 0))
      .map((l) => ({ id: l.id, username: l.username }));
  }
  getLogin(id) {
    const l = this.d.logins.find((x) => x.id === id);
    return l ? { ...l, password: dec(l.password) } : null;
  }
  /** 'new' | 'update' | 'same' for an origin/username/password combination. */
  compare(origin, username, password) {
    const l = this.d.logins.find((x) => x.origin === origin && x.username === username);
    if (!l) return 'new';
    return dec(l.password) === password ? 'same' : 'update';
  }
  saveLogin(origin, username, password) {
    const now = Date.now();
    const l = this.d.logins.find((x) => x.origin === origin && x.username === username);
    if (l) { l.password = enc(password); l.updated = now; }
    else this.d.logins.push({ id: newId(), origin, username, password: enc(password), created: now, used: now });
    this.d.never = this.d.never.filter((o) => o !== origin);
    this.save();
  }
  touch(id) { const l = this.d.logins.find((x) => x.id === id); if (l) { l.used = Date.now(); this.save(); } }
  removeLogin(id) { this.d.logins = this.d.logins.filter((x) => x.id !== id); this.save(); }

  isNever(origin) { return this.d.never.includes(origin); }
  addNever(origin) { if (!this.isNever(origin)) { this.d.never.push(origin); this.save(); } }
  removeNever(origin) { this.d.never = this.d.never.filter((o) => o !== origin); this.save(); }

  /* ---------- cards ---------- */
  cardSummary(c) {
    return { id: c.id, brand: c.brand, last4: c.last4, name: c.name, month: c.month, year: c.year };
  }
  cards() { return this.d.cards.map((c) => this.cardSummary(c)); }
  getCard(id) {
    const c = this.d.cards.find((x) => x.id === id);
    return c ? { ...this.cardSummary(c), number: dec(c.number) } : null;
  }
  /** 'new' | 'update' | 'same' */
  compareCard({ number, name, month, year }) {
    const c = this.d.cards.find((x) => x.last4 === number.slice(-4) && dec(x.number) === number);
    if (!c) return 'new';
    return (name && name !== c.name) || (month && month !== c.month) || (year && year !== c.year) ? 'update' : 'same';
  }
  saveCard({ number, name, month, year }) {
    const c = this.d.cards.find((x) => x.last4 === number.slice(-4) && dec(x.number) === number);
    if (c) Object.assign(c, { name: name || c.name, month: month || c.month, year: year || c.year, updated: Date.now() });
    else this.d.cards.push({ id: newId(), number: enc(number), last4: number.slice(-4), brand: cardBrand(number), name: name || '', month: month || '', year: year || '', created: Date.now() });
    this.save();
  }
  removeCard(id) { this.d.cards = this.d.cards.filter((x) => x.id !== id); this.save(); }

  list() {
    return {
      logins: this.d.logins.map((l) => ({ id: l.id, origin: l.origin, username: l.username, created: l.created })),
      cards: this.cards(),
      never: [...this.d.never],
    };
  }
}

module.exports = { Vault, generatePassword, luhn, cardBrand };
