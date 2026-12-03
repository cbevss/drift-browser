// Runs in every web page frame (isolated from the page's own scripts). Finds sign-in, sign-up
// and card forms, tells Drift when one is focused or submitted, and fills what the user picks.
// Card security codes (CVV/CVC) are never read.
(() => {
  if (!/^https?:$/.test(location.protocol)) return;
  const { ipcRenderer } = require('electron');

  const RE = {
    cvc: /cvv|cvc|csc|cvn|cid\b|security.?code|card.?code|verification.?(code|num)|securitycode/i,
    ccnum: /card.?(number|num|no\b)|cc.?(number|num)|cardnum|ccnum|credit.?card|debit.?card|acct.?num|\bpan\b/i,
    ccname: /name.?on.?card|card.?holder|holder.?name|cc.?name|card.?name|nameoncard/i,
    ccmonth: /exp.{0,12}(month|mm\b)|(month|mm\b).{0,6}exp|cc.?(exp.?)?month|card.?month/i,
    ccyear: /exp.{0,12}(year|yy)|(year|yy).{0,6}exp|cc.?(exp.?)?year|card.?year/i,
    ccexp: /expir|exp.?date|\bexp\b|valid.?(thru|until)|mm.?\/.?yy/i,
    newpw: /new|confirm|repeat|retype|again|verify|register|sign.?up|create|choose/i,
    signup: /sign.?up|register|create.{0,12}account|join|get started/i,
    submit: /log.?in|sign.?in|continue|next|submit|sign.?up|register|create|join|pay\b|place.?order|buy|checkout|confirm|save|done/i,
    user: /user|email|e-mail|login|account|phone|mobile|identifier|member/i,
  };

  const visible = (el) => {
    if (!el.isConnected || el.disabled) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity > 0.05;
  };
  const hint = (el) => [el.name, el.id, el.getAttribute('autocomplete'), el.placeholder, el.getAttribute('aria-label'),
    el.getAttribute('data-testid'), el.labels?.[0]?.textContent].filter(Boolean).join(' ');
  const fieldsIn = (root) => [...root.querySelectorAll('input, select')].filter((el) => !/^(hidden|submit|button|checkbox|radio|file|image|reset|range|color)$/i.test(el.type || ''));

  /** What kind of field this is, or null. */
  function kindOf(el) {
    const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
    const h = hint(el);
    // The page's own autocomplete hints are exact, so they win over guessing from names/labels.
    if (ac.includes('cc-csc')) return 'cvc';
    if (ac.includes('cc-number')) return 'ccnum';
    if (ac.includes('cc-name')) return 'ccname';
    if (ac.includes('cc-exp-month')) return 'ccmonth';
    if (ac.includes('cc-exp-year')) return 'ccyear';
    if (ac.includes('cc-exp')) return 'ccexp';
    if (RE.cvc.test(h)) return 'cvc';
    if (RE.ccnum.test(h)) return 'ccnum';
    if (RE.ccname.test(h)) return 'ccname';
    if (/mm\s*\/?\s*yy/i.test(h) && !/^(mm|month)$/i.test(el.placeholder || '')) return 'ccexp';
    if (RE.ccmonth.test(h)) return 'ccmonth';
    if (RE.ccyear.test(h)) return 'ccyear';
    if (RE.ccexp.test(h)) return 'ccexp';
    if (el.type === 'password') return ac.includes('new-password') ? 'newpw' : 'password';
    if (el.tagName === 'INPUT' && /^(text|email|tel|)$/i.test(el.type || '') && (ac.includes('username') || ac.includes('email') || RE.user.test(h) || el.type === 'email')) return 'user';
    return null;
  }

  const scopeOf = (el) => el.closest('form') || document.body;

  /** Password and username fields in a scope, with each password marked new or current. */
  function loginParts(scope) {
    const all = fieldsIn(scope);
    const pws = all.filter((el) => el.type === 'password' && (visible(el) || el.value));
    if (!pws.length) return null;
    const text = (scope.textContent || '').slice(0, 4000);
    const signupForm = pws.length >= 2 || pws.some((p) => (p.getAttribute('autocomplete') || '').includes('new-password'))
      || (RE.signup.test(scope.getAttribute?.('action') || '') || (scope !== document.body && RE.signup.test(text) && !/forgot/i.test(text)));
    const marked = pws.map((p, i) => ({ el: p, isNew: (p.getAttribute('autocomplete') || '').includes('new-password')
      || (signupForm && (pws.length < 3 || i > 0) && !/current|old/i.test(hint(p))) || RE.newpw.test(hint(p)) && !/current|old/i.test(hint(p)) }));
    // Username: the last text/email field before the first password field.
    const first = pws[0];
    let user = null;
    for (const el of all) {
      if (el === first) break;
      if (el.tagName === 'INPUT' && /^(text|email|tel)$/i.test(el.type || 'text') && (visible(el) || el.value) && kindOf(el) !== 'ccnum') user = el;
    }
    return { pws: marked, user, signup: signupForm };
  }

  /** Card fields in a scope (needs a card number field to count). */
  function cardParts(scope) {
    const parts = {};
    for (const el of fieldsIn(scope)) {
      if (!visible(el) && !el.value) continue;
      const k = kindOf(el);
      if (k && k.startsWith('cc') && !parts[k]) parts[k] = el;
    }
    return parts.ccnum ? parts : null;
  }

  /* ---------- tell Drift what's on the page ---------- */
  let lastReport = '';
  function report() {
    const pws = [...document.querySelectorAll('input[type=password]')].filter(visible);
    const lp = pws.length ? loginParts(scopeOf(pws[0])) : null;
    const st = { login: !!lp, isNew: !!lp?.pws.some((p) => p.isNew), card: !!cardParts(document.body) };
    const key = JSON.stringify(st);
    if (key !== lastReport) { lastReport = key; ipcRenderer.send('af:fields', st); }
  }
  let scanTimer = null;
  const scan = () => { clearTimeout(scanTimer); scanTimer = setTimeout(report, 350); };
  addEventListener('DOMContentLoaded', () => {
    scan();
    new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['type', 'style', 'class', 'hidden'] });
  });
  addEventListener('load', scan);

  /* ---------- focus: offer saved logins / a strong password / saved cards ---------- */
  let lastFocused = null;
  let lastAsk = { el: null, t: 0 };
  document.addEventListener('focusin', (e) => {
    const el = e.target;
    if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement)) return;
    lastFocused = el;
    const k = kindOf(el);
    let kind = null;
    if (k === 'password' || k === 'newpw' || k === 'user') {
      const lp = loginParts(scopeOf(el));
      // A lone email box (step one of a two-step sign-in) can still be filled from a saved login.
      const mine = lp?.pws.find((p) => p.el === el);
      kind = mine?.isNew || (k === 'user' && lp?.signup) ? 'new' : 'login';
      if (k === 'user' && kind === 'new') return; // strong password only makes sense on the password box
    } else if (k && k.startsWith('cc')) kind = 'card';
    if (!kind) return;
    if (lastAsk.el === el && Date.now() - lastAsk.t < 4000) return;
    lastAsk = { el, t: Date.now() };
    ipcRenderer.send('af:focus', { kind });
  }, true);

  /* ---------- submit: offer to save what was typed ---------- */
  let sentKey = '';
  function capture() {
    const pws = [...document.querySelectorAll('input[type=password]')].filter((p) => p.value);
    if (pws.length) {
      const lp = loginParts(scopeOf(pws[0]));
      if (lp) {
        const filled = lp.pws.filter((p) => p.el.value);
        const nw = filled.filter((p) => p.isNew);
        const pick = (nw.length ? nw[nw.length - 1] : filled[0]);
        const msg = { username: (lp.user?.value || '').trim(), password: pick.el.value, isNew: !!nw.length };
        const key = msg.username + '\u0000' + msg.password;
        if (msg.password.length >= 4 && key !== sentKey) { sentKey = key; ipcRenderer.send('af:submit', msg); }
      }
    } else {
      // Step one of a two-step sign-in (email first, password on the next page).
      const u = [...document.querySelectorAll('input')].find((el) => el.value && kindOf(el) === 'user' && (el.type === 'email' || /email|user|login|identifier/i.test(hint(el))));
      if (u) ipcRenderer.send('af:username', u.value.trim());
    }
    const cp = cardParts(document.body);
    if (cp) {
      const number = (cp.ccnum.value || '').replace(/[\s-]/g, '');
      if (/^\d{12,19}$/.test(number)) {
        let month = '', year = '';
        if (cp.ccexp?.value) {
          const m = cp.ccexp.value.match(/(\d{1,2})\s*[/\-. ]\s*(\d{2,4})/);
          if (m) { month = m[1]; year = m[2]; }
        }
        if (cp.ccmonth?.value) month = cp.ccmonth.value;
        if (cp.ccyear?.value) year = cp.ccyear.value;
        month = /^\d{1,2}$/.test(month) ? String(+month).padStart(2, '0') : '';
        year = /^\d{2}$/.test(year) ? '20' + year : /^\d{4}$/.test(year) ? year : '';
        const key = 'card' + number;
        if (key !== sentKey) { sentKey = key; ipcRenderer.send('af:card', { number, name: (cp.ccname?.value || '').trim(), month, year }); }
      }
    }
  }
  document.addEventListener('submit', capture, true);
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('button, input[type=submit], input[type=button], [role=button], a');
    if (!b) return;
    const label = (b.textContent || b.value || b.getAttribute('aria-label') || '').trim().slice(0, 60);
    if (b.type === 'submit' || RE.submit.test(label)) setTimeout(capture, 0);
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target instanceof HTMLInputElement) setTimeout(capture, 0);
  }, true);
  addEventListener('pagehide', capture);

  /* ---------- fill ---------- */
  function setValue(el, v) {
    if (!el || v == null) return;
    if (el instanceof HTMLSelectElement) {
      const want = String(v);
      const opt = [...el.options].find((o) => o.value === want || o.value === String(+want) || o.textContent.trim() === want
        || o.textContent.trim() === String(+want) || (want.length === 4 && (o.value === want.slice(2) || o.textContent.trim() === want.slice(2))));
      if (!opt) return;
      el.value = opt.value;
    } else {
      el.focus();
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(el, v);
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  ipcRenderer.on('af:fill', (_e, d) => {
    if (d.type === 'card') {
      const cp = cardParts(document.body);
      if (!cp) return;
      setValue(cp.ccnum, d.number);
      if (cp.ccname && d.name) setValue(cp.ccname, d.name);
      if (cp.ccexp && d.month && d.year) {
        const ph = (cp.ccexp.placeholder || '') + ' ' + (cp.ccexp.getAttribute('aria-label') || '');
        const long = /yyyy/i.test(ph) || +cp.ccexp.maxLength >= 9;
        const sep = / \/ /.test(ph) ? ' / ' : '/';
        setValue(cp.ccexp, d.month + sep + (long ? d.year : d.year.slice(2)));
      }
      if (cp.ccmonth && d.month) setValue(cp.ccmonth, d.month);
      if (cp.ccyear && d.year) setValue(cp.ccyear, d.year);
      return;
    }
    const pwFocus = lastFocused && lastFocused.isConnected ? lastFocused : null;
    const anyPw = [...document.querySelectorAll('input[type=password]')].find(visible);
    const scope = scopeOf(pwFocus || anyPw || document.body);
    const lp = loginParts(scope);
    if (d.type === 'login') {
      if (lp?.user && d.username) setValue(lp.user, d.username);
      else if (!lp && d.username) {
        // Username-only first step.
        const u = pwFocus && kindOf(pwFocus) === 'user' ? pwFocus : [...document.querySelectorAll('input')].find((el) => visible(el) && kindOf(el) === 'user');
        setValue(u, d.username);
      }
      const cur = lp?.pws.filter((p) => !p.isNew) || [];
      const target = cur.length ? cur : (lp?.pws.slice(0, 1) || []);
      for (const p of target) setValue(p.el, d.password);
    } else if (d.type === 'generated' && lp) {
      const nw = lp.pws.filter((p) => p.isNew);
      for (const p of (nw.length ? nw : lp.pws)) setValue(p.el, d.password);
    }
  });
})();
