/* Drift: on login pages that offer passkeys, ask whether to sign in with one.
 * "Use passkey" starts the site's own passkey sign-in (its button, or the passkey list on its
 * username box), which Windows Hello then handles. Drift never sees or stores the passkey. */
(() => {
  if (window.top !== window) return;
  const KEY = 'passkeyNever';
  const host = location.host;
  let shown = false, dismissed = false;

  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };

  // The site's own way to start a passkey sign-in.
  function passkeyEntry() {
    const btn = [...document.querySelectorAll('button, a, [role="button"], input[type="submit"], input[type="button"]')]
      .find((el) => visible(el) && /pass\s?key/i.test((el.innerText || el.value || el.getAttribute('aria-label') || '').trim()) && !/create|add|set ?up|register|learn|what/i.test(el.innerText || el.value || ''));
    if (btn) return { click: () => btn.click() };
    const field = [...document.querySelectorAll('input[autocomplete~="webauthn"]')].find(visible);
    if (field) return { click: () => { field.focus(); field.click(); } };
    return null;
  }
  const isLogin = () => !!document.querySelector('input[type="password"], input[autocomplete~="webauthn"], input[autocomplete="username"]')
    || /sign[\s-]?in|log[\s-]?in/i.test(location.pathname + ' ' + document.title);

  function ask(entry) {
    shown = true;
    const el = document.createElement('drift-passkey');
    el.style.cssText = 'all: initial; position: fixed; top: 14px; right: 14px; z-index: 2147483000;';
    const root = el.attachShadow({ mode: 'closed' });
    root.innerHTML = `
      <style>
        .card { width: 310px; padding: 16px 16px 12px; border-radius: 14px; background: #121419; border: 1px solid #2f3441; color: #e9ebf1;
          font: 13px/1.45 "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif; box-shadow: 0 24px 60px -16px #000, 0 0 50px -30px #8b5cf6aa;
          animation: in 260ms cubic-bezier(.34, 1.4, .5, 1); }
        @keyframes in { from { opacity: 0; transform: translateY(-8px); } }
        @media (prefers-reduced-motion: reduce) { .card { animation: none; } }
        .top { display: flex; gap: 12px; align-items: flex-start; }
        .ic { flex: none; width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center; background: #8b5cf629; color: #b9a3fb; }
        .ic svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
        b { display: block; font-weight: 600; font-size: 14px; }
        p { margin: 2px 0 0; color: #8f95a5; font-size: 12.5px; }
        .row { display: flex; gap: 8px; margin-top: 14px; }
        button { all: unset; cursor: pointer; height: 32px; padding: 0 14px; border-radius: 9px; font-weight: 600; font-size: 13px; display: inline-flex; align-items: center; }
        .go { background: #8b5cf6; color: #fff; box-shadow: 0 4px 14px -6px #8b5cf6aa; }
        .go:hover { filter: brightness(1.12); }
        .no { background: #20242d; border: 1px solid #2f3441; font-weight: 500; }
        .no:hover { background: #2a2f3a; }
        .never { display: block; height: auto; padding: 0; margin-top: 10px; color: #5d6372; font-size: 11.5px; font-weight: 400; text-decoration: underline; text-underline-offset: 2px; }
        .never:hover { color: #8f95a5; }
        button:focus-visible { outline: 2px solid #b9a3fb; outline-offset: 2px; }
      </style>
      <div class="card" role="dialog" aria-label="Sign in with a passkey">
        <div class="top">
          <div class="ic"><svg viewBox="0 0 24 24"><circle cx="8" cy="15" r="4"/><path d="M10.8 12.2 20 3M17 6l3 3M15 8l2 2"/></svg></div>
          <div><b>Sign in with a passkey?</b><p>${host} supports passkeys. Use Windows Hello instead of typing a password.</p></div>
        </div>
        <div class="row"><button class="go" id="go">Use passkey</button><button class="no" id="no">Not now</button></div>
        <button class="never" id="never">Don't ask on this site</button>
      </div>`;
    document.documentElement.appendChild(el);
    const close = () => { dismissed = true; el.remove(); };
    root.getElementById('go').addEventListener('click', () => { close(); (passkeyEntry() || entry).click(); });
    root.getElementById('no').addEventListener('click', close);
    root.getElementById('never').addEventListener('click', async () => {
      close();
      const { [KEY]: list = [] } = await browser.storage.local.get(KEY);
      if (!list.includes(host)) await browser.storage.local.set({ [KEY]: [...list, host] });
    });
    root.getElementById('go').focus({ preventScroll: true });
  }

  let busy = false;
  async function check() {
    if (busy || shown || dismissed || !isLogin()) return;
    const entry = passkeyEntry();
    if (!entry) return;
    busy = true;
    try {
      const { [KEY]: list = [] } = await browser.storage.local.get(KEY);
      if (!list.includes(host) && !shown) ask(entry);
    } finally { busy = false; }
  }

  // Login forms are often drawn after load, so keep looking for a little while.
  check();
  const mo = new MutationObserver(() => check());
  mo.observe(document.documentElement, { childList: true, subtree: true });
  setTimeout(() => mo.disconnect(), 15000);
})();
