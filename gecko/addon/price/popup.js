// Price compare popup: same stores and wording as the original Drift.
const $ = (id) => document.getElementById(id);
const cleanQuery = (t) => t.replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/\s[-|–—:,]\s.*$/, '').split(/\s+/).slice(0, 9).join(' ').trim();

(async () => {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  const p = await browser.runtime.sendMessage({ type: 'get', tabId: tab.id });
  if (!p) { window.close(); return; }
  const saved = (await browser.storage.local.get('region')).region;
  const region = saved === 'uk' || saved === 'us' ? saved : /-GB$/i.test(navigator.language) ? 'uk' : 'us';
  const host = new URL(tab.url).hostname;
  const stores = (p.kind === 'game' ? STORES.game : [...STORES[region], ...STORES.common]).filter((s) => !host.includes(s.id));

  $('heading').textContent = p.kind === 'game' ? 'Find this game cheaper' : 'Find it cheaper';
  $('title').textContent = p.title;
  if (p.price) { $('price').hidden = false; $('price').textContent = `Here: ${p.currency && !/[£$€¥]/.test(p.price) ? p.currency + ' ' : ''}${p.price}`; }
  $('q').value = cleanQuery(p.title);
  $('region').textContent = region === 'uk' ? 'UK stores' : 'US stores';

  const url = (s) => s.url(encodeURIComponent($('q').value.trim()), region);
  const open = (s, background) => browser.tabs.create({ url: url(s), active: !background, openerTabId: tab.id, index: tab.index + 1 });
  for (const s of stores) {
    const b = document.createElement('button');
    b.className = 'store';
    const name = document.createElement('span'); name.textContent = s.name; b.append(name);
    if (s.compare || s.sorted) { const em = document.createElement('em'); em.textContent = s.compare ? 'compares shops' : 'cheapest first'; if (s.compare) em.className = 'hot'; b.append(em); }
    b.addEventListener('click', async (e) => { await open(s, e.ctrlKey); if (!e.ctrlKey) window.close(); });
    b.addEventListener('auxclick', (e) => { if (e.button === 1) open(s, true); });
    $('stores').append(b);
  }
  $('all').addEventListener('click', async () => {
    for (const [i, s] of stores.slice(0, 3).entries()) await open(s, i > 0);
    window.close();
  });
  $('region').addEventListener('click', async () => {
    await browser.storage.local.set({ region: region === 'uk' ? 'us' : 'uk' });
    location.reload();
  });
})();
