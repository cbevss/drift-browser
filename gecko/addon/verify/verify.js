/* Drift's human verification screen.
 * On "checking your browser" pages (Cloudflare, DDoS-Guard, Vercel and similar) Drift shows its own
 * screen while the site's check runs underneath. Drift doesn't answer the check: the site's own
 * widget does that. When the site wants a box ticked, Drift lifts that widget into its screen.
 * "Show the site's check" switches back to the site's own page at any time. */
(() => {
  if (window.top !== window) return;

  const CHECKS = [
    { name: 'Cloudflare', test: (d) => !!(d.querySelector('script[src*="/cdn-cgi/challenge-platform/"], #challenge-form, #challenge-stage, #cf-challenge-running, .cf-browser-verification') || /^(just a moment|attention required)/i.test(d.title) && d.querySelector('script[src*="challenges.cloudflare.com"], [id^="cf-"]')) },
    { name: 'DDoS-Guard', test: (d) => /ddos-guard/i.test(d.title) || !!d.querySelector('#ddg-l10n-title, script[src*="ddos-guard.net"]') },
    { name: 'Vercel', test: (d) => /vercel security checkpoint/i.test(d.title) },
    { name: 'Sucuri', test: (d) => /sucuri/i.test(d.title) && /verif|check/i.test(d.body?.innerText || '') },
    { name: 'the site', test: (d) => /^(checking your browser|one moment, please|please wait|human verification|verifying you are human|security check)/i.test(d.title.trim()) },
  ];
  // Where the site's widget sits, so it can be lifted into Drift's card.
  const WIDGETS = '.cf-turnstile, #turnstile-wrapper, [id^="cf-chl-widget"], #challenge-stage, .h-captcha, .g-recaptcha, iframe[src*="hcaptcha.com"], iframe[src*="recaptcha"], iframe[src*="challenges.cloudflare.com"]';

  let ui = null, found = null;
  const skip = () => { try { return sessionStorage.getItem('drift-verify-off') === location.host; } catch { return false; } };

  function detect() {
    if (ui || skip() || !document.documentElement) return;
    const d = document;
    if (!d.title && !d.body) return;
    found = CHECKS.find((c) => { try { return c.test(d); } catch { return false; } });
    if (found) show();
  }

  function show() {
    const host = document.createElement('drift-verify');
    host.style.cssText = 'all: initial; position: fixed; inset: 0; z-index: 2147483000;';
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `
      <style>
        :host { color-scheme: dark; }
        .bg { position: fixed; inset: 0; display: grid; place-items: center; font: 14px/1.45 "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif; color: #e9ebf1;
          background: radial-gradient(900px 420px at 50% -120px, #8b5cf633, transparent), #0b0c10; }
        .card { width: min(420px, calc(100vw - 32px)); text-align: center; padding: 34px 28px 22px; border-radius: 20px; background: #121419; border: 1px solid #2f3441;
          box-shadow: 0 40px 120px -30px #000, 0 0 80px -40px #8b5cf666; }
        .logo { font: 800 30px/1 "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif; letter-spacing: -1.5px; }
        .logo i { font-style: normal; color: #8b5cf6; text-shadow: 0 0 18px #8b5cf699; }
        .ring { width: 46px; height: 46px; margin: 26px auto 18px; border-radius: 50%; border: 3px solid #2a2f3a; border-top-color: #8b5cf6; animation: spin .9s linear infinite; }
        .ring.done { animation: none; border-color: #22c55e; }
        @keyframes spin { to { transform: rotate(360deg); } }
        @media (prefers-reduced-motion: reduce) { .ring { animation-duration: 2.4s; } }
        h1 { margin: 0 0 6px; font: 600 18px/1.3 "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif; }
        p { margin: 0; color: #8f95a5; font-size: 13px; }
        .slot { height: 0; }
        .slot.open { height: 96px; }
        .site { margin-top: 4px; color: #5d6372; font-size: 12px; }
        button { all: unset; cursor: pointer; margin-top: 18px; color: #5d6372; font-size: 11.5px; text-decoration: underline; text-underline-offset: 2px; }
        button:hover { color: #8f95a5; }
        button:focus-visible { outline: 2px solid #b9a3fb; outline-offset: 3px; border-radius: 3px; }
      </style>
      <div class="bg"><div class="card" role="status" aria-live="polite">
        <div class="logo">drift<i>.</i></div>
        <div class="ring" id="ring"></div>
        <h1 id="title">Checking you're human</h1>
        <p id="sub">${location.host} is making sure you're not a bot. This usually takes a few seconds.</p>
        <div class="slot" id="slot"></div>
        <div class="site">Check by ${found.name}</div>
        <button id="def" type="button">Show the site's check</button>
      </div></div>`;
    document.documentElement.appendChild(host);
    ui = { host, root, $: (id) => root.getElementById(id) };
    ui.$('def').addEventListener('click', () => off(true));
    track();
  }

  // Lift the site's widget into the card's slot when it needs a click.
  let lifted = null;
  function lift() {
    const el = [...document.querySelectorAll(WIDGETS)].find((e) => { const r = e.getBoundingClientRect(); return r.width > 40 && r.height > 30; });
    if (lifted && ui) { const s = ui.$('slot').getBoundingClientRect(); lifted.style.setProperty('top', (s.top + 14) + 'px', 'important'); }
    if (!el || el === lifted) return;
    lifted = el;
    const slot = ui.$('slot').getBoundingClientRect();
    el.style.setProperty('position', 'fixed', 'important');
    el.style.setProperty('left', '50%', 'important');
    el.style.setProperty('top', (slot.top + 14) + 'px', 'important');
    el.style.setProperty('transform', 'translateX(-50%)', 'important');
    el.style.setProperty('margin', '0', 'important');
    el.style.setProperty('z-index', '2147483600', 'important');
    ui.$('slot').classList.add('open');
    ui.$('title').textContent = 'One quick check';
    ui.$('sub').textContent = `Tick the box below so ${location.host} knows you're human.`;
    requestAnimationFrame(() => { const s = ui.$('slot').getBoundingClientRect(); el.style.setProperty('top', (s.top + 14) + 'px', 'important'); });
  }

  function track() {
    const tick = () => {
      if (!ui) return;
      const still = CHECKS.some((c) => { try { return c.test(document); } catch { return false; } });
      if (!still) { ui.$('ring').classList.add('done'); ui.$('title').textContent = "You're through"; ui.$('sub').textContent = 'Opening the site…'; setTimeout(() => off(false), 3000); return; }
      lift();
    };
    new MutationObserver(tick).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
    setInterval(tick, 700);
  }

  function off(remember) {
    if (!ui) return;
    if (remember) { try { sessionStorage.setItem('drift-verify-off', location.host); } catch {} }
    if (lifted) for (const p of ['position', 'left', 'top', 'transform', 'margin', 'z-index']) lifted.style.removeProperty(p);
    ui.host.remove();
    ui = null;
  }

  // Run as early as the page's title is known, so the site's screen never flashes.
  const mo = new MutationObserver(() => { detect(); if (ui || document.readyState === 'complete') mo.disconnect(); });
  mo.observe(document, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', detect);
  window.addEventListener('load', () => { detect(); mo.disconnect(); });
})();
