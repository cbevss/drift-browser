
    const ENGINES = {
      google: ['Google', 'https://www.google.com/search?q='],
      bing: ['Bing', 'https://www.bing.com/search?q='],
      duckduckgo: ['DuckDuckGo', 'https://duckduckgo.com/?q='],
      brave: ['Brave Search', 'https://search.brave.com/search?q='],
      startpage: ['Startpage', 'https://www.startpage.com/do/search?q='],
    };
    const DEFAULT_LINKS = [
      { u: 'https://www.youtube.com', t: 'YouTube' }, { u: 'https://www.twitch.tv', t: 'Twitch' },
      { u: 'https://store.steampowered.com', t: 'Steam' }, { u: 'https://discord.com/app', t: 'Discord' },
      { u: 'https://www.reddit.com', t: 'Reddit' }, { u: 'https://store.epicgames.com', t: 'Epic Games' },
    ];
    let cfg = {};
    try { cfg = JSON.parse(decodeURIComponent(location.hash.slice(1))); } catch {}
    const engine = ENGINES[cfg.e] || ENGINES.google;
    if (cfg.a) document.documentElement.style.setProperty('--accent', cfg.a);
    if (cfg.n !== false) document.body.classList.add('anim');
    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Play the launch animation on the first start page each time Drift opens.
    // storage.session is cleared when Drift closes, so the flag resets every launch.
    if (cfg.n !== false && !reduceMotion) {
      const logo = document.getElementById('logo');
      logo.style.visibility = 'hidden'; // don't flash the finished logo before deciding
      (async () => {
        let first = !!cfg.i;
        try {
          const { introPlayed } = await browser.storage.session.get('introPlayed');
          if (!introPlayed) { first = true; await browser.storage.session.set({ introPlayed: true }); }
        } catch {}
        logo.style.visibility = '';
        if (first) { document.body.classList.add('intro'); playIntro(); }
      })();
    }

    /* Launch animation: the dot writes "drift" letter by letter, then lands as the full stop. */
    function playIntro() {
      const logo = document.getElementById('logo');
      const letters = [...logo.querySelectorAll('.l')];
      const dot = logo.querySelector('.dot');
      const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#8b5cf6';
      // Hide until measured so nothing flashes.
      letters.forEach((l) => { l.style.clipPath = 'inset(-30% 100% -30% -10%)'; });
      dot.style.opacity = '0';

      requestAnimationFrame(() => {
        const home = dot.getBoundingClientRect();
        const cx = home.left + home.width / 2;
        const by = home.top + home.height / 2;
        const rects = letters.map((l) => l.getBoundingClientRect());
        const widths = rects.map((r) => r.width);
        const totalW = widths.reduce((a, b) => a + b, 0);

        const START = 180, WRITE = 1000, RISE = 170, LAND = 430;
        const TOTAL = START + WRITE + RISE + LAND;
        const pts = []; // [time ms, x, y, extra]
        const at = (t, x, y, s = '') => pts.push([t, x - cx, y - by, s]);

        at(0, rects[0].left - 34, by);
        at(START, rects[0].left, by);
        let t = START;
        rects.forEach((r, i) => {
          const d = (widths[i] / totalW) * WRITE;
          const peak = r.top + r.height * 0.28;          // over the letter's x-height
          at(t + d * 0.5, r.left + r.width * 0.5, peak);  // arc over the letter, writing it
          at(t + d, r.right, i === rects.length - 1 ? peak + r.height * 0.1 : by - r.height * 0.18);
          letters[i].animate(
            [{ clipPath: 'inset(-30% 100% -30% -10%)' }, { clipPath: 'inset(-30% -10% -30% -10%)' }],
            { delay: t, duration: d, easing: 'linear', fill: 'both' },
          );
          letters[i].animate(
            [{ color: accent }, { color: accent, offset: 0.25 }, { color: '#e9ebf1' }],
            { delay: t, duration: d + 520, easing: 'ease-out', fill: 'both' },
          );
          t += d;
        });
        const last = rects[rects.length - 1];
        at(t + RISE, cx + 6, last.top + last.height * 0.05); // hop up off the "t"…
        const landT = t + RISE;

        // Build the dot's path, then the landing squash and settle.
        const frames = pts.map(([ms, x, y]) => ({ offset: ms / TOTAL, transform: `translate(${x}px, ${y}px) scale(1)`, opacity: 1 }));
        frames[0].opacity = 0;
        frames.push(
          { offset: (landT + LAND * 0.42) / TOTAL, transform: 'translate(0px, 0px) scale(1.5, .55)', easing: 'cubic-bezier(.2,.8,.2,1)' },
          { offset: (landT + LAND * 0.7) / TOTAL, transform: 'translate(0px, -7px) scale(.88, 1.12)' },
          { offset: 1, transform: 'translate(0px, 0px) scale(1)', opacity: 1 },
        );
        frames[frames.length - 4].easing = 'cubic-bezier(.5,0,.9,.4)'; // fall faster as it drops
        dot.style.opacity = '';
        dot.animate(frames, { duration: TOTAL, easing: 'linear', fill: 'both' });
        // A soft flash when it lands.
        dot.animate(
          [{ boxShadow: `0 0 22px ${accent}, 0 0 4px ${accent}` }, { boxShadow: `0 0 0 14px transparent, 0 0 46px ${accent}` }, { boxShadow: `0 0 22px ${accent}, 0 0 4px ${accent}` }],
          { delay: landT + LAND * 0.42, duration: 650, easing: 'ease-out' },
        );
        letters.forEach((l) => { l.style.clipPath = ''; });
      });
    }
    const q = document.getElementById('q');
    q.placeholder = 'Search ' + engine[0];
    document.getElementById('f').onsubmit = (e) => {
      e.preventDefault();
      const v = q.value.trim();
      if (!v) return;
      const looksUrl = !/\s/.test(v) && /^[^\s/]+\.[a-z]{2,}(\/.*)?$/i.test(v);
      location.href = /^https?:\/\//i.test(v) ? v : looksUrl ? 'https://' + v : engine[1] + encodeURIComponent(v);
    };

    if (cfg.c !== false) {
      const clock = document.getElementById('clock');
      clock.hidden = false;
      const tick = () => {
        const d = new Date();
        document.getElementById('time').textContent = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        document.getElementById('date').textContent = d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
      };
      tick();
      setInterval(tick, 10000);
    }

    if (cfg.ql !== false) {
      const links = (cfg.q && cfg.q.length) ? cfg.q : DEFAULT_LINKS;
      const box = document.getElementById('links');
      links.slice(0, 8).forEach((l, i) => {
        let host = '';
        try { host = new URL(l.u).hostname; } catch {}
        const a = document.createElement('a');
        a.href = l.u;
        a.style.animationDelay = `calc(var(--late) + ${0.16 + i * 0.035}s * var(--speed))`;
        const tile = document.createElement('span');
        tile.className = 'tile';
        tile.textContent = (l.t || host || '?').replace(/^www\./, '').slice(0, 1).toUpperCase();
        const img = new Image();
        img.alt = '';
        img.onerror = () => img.remove();
        img.src = l.i || (host ? `https://${host}/favicon.ico` : '');
        if (img.src) tile.appendChild(img);
        const label = document.createElement('span');
        label.textContent = l.t || host;
        a.append(tile, label);
        box.appendChild(a);
      });
    }
  