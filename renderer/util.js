/* Shared helpers, icons and app-wide state. Loaded first. */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const D = {
  settings: {},
  bookmarks: [],
  info: {},
  game: { active: false, game: null },
  START_URL: new URL('pages/start.html', location.href).href,
  ERROR_URL: new URL('pages/error.html', location.href).href,
  ICON: new URL('build/icon.svg', location.href).href,
};

const ENGINES = {
  google: { name: 'Google', url: 'https://www.google.com/search?q=' },
  bing: { name: 'Bing', url: 'https://www.bing.com/search?q=' },
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' },
  brave: { name: 'Brave Search', url: 'https://search.brave.com/search?q=' },
  startpage: { name: 'Startpage', url: 'https://www.startpage.com/do/search?q=' },
};

const P = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICONS = {
  back: P('<path d="M15 5l-7 7 7 7"/>'),
  forward: P('<path d="M9 5l7 7-7 7"/>'),
  up: P('<path d="M6 15l6-6 6 6"/>'),
  down: P('<path d="M6 9l6 6 6-6"/>'),
  reload: P('<path d="M20 12a8 8 0 1 1-2.4-5.7M20 4v4.5h-4.5"/>'),
  stop: P('<path d="M6 6l12 12M18 6L6 18"/>'),
  home: P('<path d="M4 11l8-6.5 8 6.5M6.5 9.5V19h11V9.5"/>'),
  plus: P('<path d="M12 5v14M5 12h14"/>'),
  x: P('<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>'),
  star: P('<path d="M12 3.8l2.5 5.1 5.6.8-4 3.9 1 5.6-5.1-2.7-5 2.7.9-5.6-4-3.9 5.6-.8z"/>'),
  shield: P('<path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.4-7.5 9.5-4.3-1.1-7.5-4.9-7.5-9.5V6z"/><path d="M8.8 12l2.2 2.2 4.3-4.4"/>'),
  globe: P('<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.5 3.5 5.3 3.5 8.5s-1.1 6-3.5 8.5c-2.4-2.5-3.5-5.3-3.5-8.5s1.1-6 3.5-8.5z"/>'),
  gamepad: P('<path d="M7.5 7.5h9c2.4 0 4.2 1.7 4.5 4l.6 4.3c.3 2-1.9 3.4-3.6 2.2l-2.6-1.9H8.6L6 18c-1.7 1.2-3.9-.2-3.6-2.2l.6-4.3c.3-2.3 2.1-4 4.5-4z"/><path d="M8 10.5v3M6.5 12h3"/><circle cx="15.5" cy="11" r=".6" fill="currentColor"/><circle cx="17.3" cy="13" r=".6" fill="currentColor"/>'),
  download: P('<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14"/>'),
  menu: P('<circle cx="12" cy="5.5" r="1.3" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="12" cy="18.5" r="1.3" fill="currentColor" stroke="none"/>'),
  history: P('<path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.5M4 4v4.5h4.5"/><path d="M12 8v4.5l3 2"/>'),
  bookmark: P('<path d="M7 4h10v16l-5-3.5L7 20z"/>'),
  settings: P('<circle cx="12" cy="12" r="3"/><path d="M19.4 13.5l1.6 1.2-2 3.4-1.9-.7a7.6 7.6 0 0 1-2 1.2L14.8 21h-3.9l-.3-2.4a7.6 7.6 0 0 1-2-1.2l-1.9.7-2-3.4 1.6-1.2a7.7 7.7 0 0 1 0-2.4L4.7 9.8l2-3.4 1.9.7a7.6 7.6 0 0 1 2-1.2L10.9 3h3.9l.3 2.4a7.6 7.6 0 0 1 2 1.2l1.9-.7 2 3.4-1.6 1.2a7.7 7.7 0 0 1 0 2.4z"/>'),
  search: P('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>'),
  lock: P('<rect x="5.5" y="10.5" width="13" height="9.5" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>'),
  unlock: P('<rect x="5.5" y="10.5" width="13" height="9.5" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 6.8-1.2"/>'),
  info: P('<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.6v.2"/>'),
  tag: P('<path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l8.3 8.3a1.5 1.5 0 0 1 0 2.1l-6.6 6.6a1.5 1.5 0 0 1-2.1 0z"/><circle cx="8" cy="8" r="1.4"/>'),
  moon: P('<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>'),
  volume: P('<path d="M4.5 9.5h3.5l4.5-4v13l-4.5-4H4.5z"/><path d="M16 9a4.5 4.5 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>'),
  mute: P('<path d="M4.5 9.5h3.5l4.5-4v13l-4.5-4H4.5z"/><path d="M16.5 9.5l5 5M21.5 9.5l-5 5"/>'),
  pin: P('<path d="M9 4h6l-1 5 3.5 3.5H6.5L10 9z"/><path d="M12 12.5V20"/>'),
  cpu: P('<rect x="6.5" y="6.5" width="11" height="11" rx="1.5"/><path d="M10 10h4v4h-4zM9.5 3v3.5M14.5 3v3.5M9.5 17.5V21M14.5 17.5V21M3 9.5h3.5M3 14.5h3.5M17.5 9.5H21M17.5 14.5H21"/>'),
  folder: P('<path d="M3.5 7a1.5 1.5 0 0 1 1.5-1.5h4.2l2 2.2H19a1.5 1.5 0 0 1 1.5 1.5v8.3A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z"/>'),
  copy: P('<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/>'),
  external: P('<path d="M14 4.5h5.5V10M19.5 4.5L11 13M17 14v4.5a1 1 0 0 1-1 1H5.5a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1H10"/>'),
  trash: P('<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5"/>'),
  check: P('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  chevron: P('<path d="M9.5 6l6 6-6 6"/>'),
  zap: P('<path d="M13 3L5 13.5h6L10.5 21 19 10.5h-6z"/>'),
  palette: P('<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.4 0 1.8-1.2 1.3-2.2-.6-1.2.2-2.6 1.6-2.6h1.8a3.8 3.8 0 0 0 3.8-3.8c0-4.7-3.8-8.4-8.5-8.4z"/><circle cx="7.8" cy="11.5" r="1" fill="currentColor"/><circle cx="10.5" cy="7.5" r="1" fill="currentColor"/><circle cx="15" cy="8" r="1" fill="currentColor"/>'),
  sliders: P('<path d="M5 7h9M18 7h1M5 17h3M12 17h7"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>'),
  key: P('<circle cx="8" cy="15" r="4"/><path d="M11 12l8.5-8.5M16.5 6.5l2.5 2.5M14 9l2 2"/>'),
  card: P('<rect x="3" y="6" width="18" height="12.5" rx="2"/><path d="M3 10h18M6.5 15h3"/>'),
  eye: P('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>'),
  cart: P('<path d="M3.5 4.5h2.2l2 10.5h10.6l1.9-7.5H7"/><circle cx="9.5" cy="19" r="1.3"/><circle cx="17" cy="19" r="1.3"/>'),
  print: P('<path d="M7 9V4h10v5M7 17H5a1.5 1.5 0 0 1-1.5-1.5v-5A1.5 1.5 0 0 1 5 9h14a1.5 1.5 0 0 1 1.5 1.5v5A1.5 1.5 0 0 1 19 17h-2"/><path d="M7 14h10v6H7z"/>'),
  expand: P('<path d="M4.5 9V4.5H9M15 4.5h4.5V9M19.5 15v4.5H15M9 19.5H4.5V15"/>'),
  code: P('<path d="M8.5 7.5L4 12l4.5 4.5M15.5 7.5L20 12l-4.5 4.5"/>'),
  image: P('<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M20 16l-5-5-8.5 8"/>'),
  link: P('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
  duplicate: P('<rect x="8" y="8" width="11.5" height="11.5" rx="2"/><path d="M4.5 15.5v-9a2 2 0 0 1 2-2h9"/>'),
  restore: P('<path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.5M4 4v4.5h4.5"/>'),
  sparkles: P('<path d="M12 3.5l1.6 4.4 4.4 1.6-4.4 1.6L12 15.5l-1.6-4.4L6 9.5l4.4-1.6zM18.5 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>'),
  translate: P('<path d="M4 5.5h9M8.5 3.5v2M11.2 5.5c-.8 3.6-3.3 6.4-6.7 7.9M6.4 8.6c1.2 2 3 3.6 5.2 4.6M12.5 20.5l4-9 4 9M14 17.2h5"/>'),
};

function hydrateIcons(root = document) {
  for (const node of $$('[data-icon]', root)) {
    const icon = ICONS[node.dataset.icon];
    if (icon && !node.querySelector(':scope > svg.ic')) node.insertAdjacentHTML('afterbegin', icon.replace('<svg', '<svg class="ic"'));
  }
}
const icon = (name) => (ICONS[name] || '').replace('<svg', '<svg class="ic"');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

function fmtBytes(n) {
  if (!n && n !== 0) return '';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(n >= 100 || i === 0 ? 0 : 1)} ${u[i]}`;
}

function timeLabel(t) {
  const d = new Date(t);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function dayLabel(t) {
  const d = new Date(t);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((today - new Date(d).setHours(0, 0, 0, 0)) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff < 7) return d.toLocaleDateString([], { weekday: 'long' });
  return d.toLocaleDateString([], { day: 'numeric', month: 'long', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}

function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

/** Favicon <img>, or a letter tile when the site gave none (no third-party favicon lookups). */
function faviconHtml(url, iconUrl, cls = 'fav') {
  const letter = esc(String(url).startsWith('file:') ? 'F' : (hostOf(url) || url || '?').slice(0, 1).toUpperCase());
  if (iconUrl && /^(https?|data|file):/.test(iconUrl)) {
    return `<span class="${cls}"><img src="${esc(iconUrl)}" alt="" onerror="this.remove()"><b>${letter}</b></span>`;
  }
  return `<span class="${cls}"><b>${letter}</b></span>`;
}

/** Returns the search query if `url` is a results page of a known search engine. */
function searchQueryOf(url) {
  try {
    const u = new URL(url);
    const h = u.hostname;
    if (/(^|\.)google\.[a-z.]+$/.test(h) && u.pathname === '/search') return u.searchParams.get('q');
    if (/(^|\.)bing\.com$/.test(h) && u.pathname === '/search') return u.searchParams.get('q');
    if (/(^|\.)duckduckgo\.com$/.test(h) && u.searchParams.get('q')) return u.searchParams.get('q');
    if (/search\.brave\.com$/.test(h)) return u.searchParams.get('q');
    if (/startpage\.com$/.test(h)) return u.searchParams.get('q') || u.searchParams.get('query');
  } catch { /* not a URL */ }
  return null;
}

function isInternal(url) {
  return url && (url.startsWith(D.START_URL.split('?')[0]) || url.startsWith(D.ERROR_URL.split('?')[0]));
}

function animOn() {
  return !document.body.classList.contains('no-anim');
}
