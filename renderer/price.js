/* Price compare: spots product pages (shops, Steam/Epic game pages) and offers
   one-click searches on other stores, sorted cheapest-first where the store supports it. */

// Runs inside the page. Reads schema.org Product data first, then store-specific selectors.
const PRICE_EXTRACTOR = `(() => {
  const txt = (s) => { const n = document.querySelector(s); return n ? (n.content || n.textContent || '').trim() : ''; };
  const out = { title: '', price: '', currency: '', kind: 'product' };
  const h = location.hostname;
  // Game stores
  if (/store\\.steampowered\\.com$/.test(h) && /^\\/app\\//.test(location.pathname)) {
    out.kind = 'game';
    out.title = txt('#appHubAppName') || txt('.apphub_AppName');
    out.price = txt('.game_purchase_action .discount_final_price') || txt('.game_purchase_action .game_purchase_price');
    return out.title ? out : null;
  }
  if (/store\\.epicgames\\.com$/.test(h) && /\\/p\\//.test(location.pathname)) {
    out.kind = 'game';
    out.title = (txt('meta[property="og:title"]') || document.title).replace(/\\s*\\|.*$/, '');
    return out.title ? out : null;
  }
  if (/store\\.playstation\\.com$|xbox\\.com$|gog\\.com$|nintendo\\./.test(h)) {
    const t = txt('meta[property="og:title"]') || txt('h1');
    if (t && /\\/(product|games?|concept|store\\/games)\\//i.test(location.pathname)) { out.kind = 'game'; out.title = t; return out; }
  }
  // schema.org Product in JSON-LD
  const walk = (node) => {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) { for (const n of node) { const r = walk(n); if (r) return r; } return null; }
    const type = [].concat(node['@type'] || []).join(' ');
    if (/\\bProduct\\b|ProductGroup/.test(type) && node.name) return node;
    return walk(node['@graph']) || walk(node.mainEntity) || null;
  };
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const p = walk(JSON.parse(s.textContent));
      if (p) {
        const offers = [].concat(p.offers || [])[0] || {};
        out.title = String(p.name);
        out.price = String(offers.price ?? offers.lowPrice ?? [].concat(offers.offers || [])[0]?.price ?? '');
        out.currency = offers.priceCurrency || '';
        break;
      }
    } catch (e) {}
  }
  // Store-specific fallbacks
  if (!out.title) {
    if (/amazon\\./.test(h)) { out.title = txt('#productTitle'); out.price = txt('#corePrice_feature_div .a-offscreen') || txt('.a-price .a-offscreen'); }
    else if (/ebay\\./.test(h)) { out.title = txt('h1.x-item-title__mainTitle') || txt('h1'); out.price = txt('.x-price-primary'); }
    else if (/walmart\\.com$/.test(h)) { out.title = txt('h1'); out.price = txt('[itemprop="price"]'); }
    else if (/bestbuy\\.com$/.test(h)) { out.title = txt('.sku-title h1') || txt('h1'); out.price = txt('.priceView-customer-price span'); }
  }
  if (!out.title) {
    // Only trust Open Graph product tags when they carry a real price (error pages often keep og:type=product).
    const amount = txt('meta[property="product:price:amount"]') || txt('meta[property="og:price:amount"]');
    if (amount) {
      out.title = txt('meta[property="og:title"]') || txt('h1');
      out.price = amount;
      out.currency = txt('meta[property="product:price:currency"]') || txt('meta[property="og:price:currency"]');
    }
  }
  if (!out.title) return null;
  out.title = out.title.replace(/\\s+/g, ' ').trim();
  return out;
})()`;

const STORES = {
  common: [
    { id: 'gshop', name: 'Google Shopping', sorted: true, url: (q) => `https://www.google.com/search?tbm=shop&tbs=p_ord:p&q=${q}` },
    { id: 'ebay', name: 'eBay', sorted: true, url: (q, r) => `https://www.ebay.${r === 'uk' ? 'co.uk' : 'com'}/sch/i.html?_nkw=${q}&_sop=15` },
    { id: 'amazon', name: 'Amazon', sorted: true, url: (q, r) => `https://www.amazon.${r === 'uk' ? 'co.uk' : 'com'}/s?k=${q}&s=price-asc-rank` },
    { id: 'camel', name: 'Amazon price history', url: (q, r) => `https://${r === 'uk' ? 'uk.' : ''}camelcamelcamel.com/search?sq=${q}` },
    { id: 'ali', name: 'AliExpress', sorted: true, url: (q) => `https://www.aliexpress.com/w/wholesale-${q}.html?SortType=price_asc` },
  ],
  uk: [
    { id: 'pricespy', name: 'PriceSpy', compare: true, url: (q) => `https://pricespy.co.uk/search?search=${q}` },
    { id: 'pricerunner', name: 'PriceRunner', compare: true, url: (q) => `https://www.pricerunner.com/results?q=${q}` },
    { id: 'argos', name: 'Argos', sorted: true, url: (q) => `https://www.argos.co.uk/search/${q}/opt/sort:price/` },
    { id: 'currys', name: 'Currys', url: (q) => `https://www.currys.co.uk/search?q=${q}&srule=Price%20(Low%20to%20High)` },
    { id: 'scan', name: 'Scan', url: (q) => `https://www.scan.co.uk/search?q=${q}` },
  ],
  us: [
    { id: 'walmart', name: 'Walmart', sorted: true, url: (q) => `https://www.walmart.com/search?q=${q}&sort=price_low` },
    { id: 'bestbuy', name: 'Best Buy', sorted: true, url: (q) => `https://www.bestbuy.com/site/searchpage.jsp?st=${q}&sp=%2Bcurrentprice` },
    { id: 'newegg', name: 'Newegg', sorted: true, url: (q) => `https://www.newegg.com/p/pl?d=${q}&Order=1` },
    { id: 'target', name: 'Target', url: (q) => `https://www.target.com/s?searchTerm=${q}&sortBy=PriceLow` },
  ],
  game: [
    { id: 'ggdeals', name: 'GG.deals', compare: true, url: (q) => `https://gg.deals/search/?title=${q}` },
    { id: 'itad', name: 'IsThereAnyDeal', compare: true, url: (q) => `https://isthereanydeal.com/search/?q=${q}` },
    { id: 'cdkeys', name: 'CDKeys', url: (q) => `https://www.cdkeys.com/catalogsearch/result/?q=${q}` },
    { id: 'fanatical', name: 'Fanatical', url: (q) => `https://www.fanatical.com/en/search?search=${q}` },
    { id: 'humble', name: 'Humble Store', url: (q) => `https://www.humblebundle.com/store/search?search=${q}&sort=price` },
    { id: 'steam', name: 'Steam', url: (q) => `https://store.steampowered.com/search/?term=${q}` },
    { id: 'gshop', name: 'Google Shopping', sorted: true, url: (q) => `https://www.google.com/search?tbm=shop&tbs=p_ord:p&q=${q}` },
  ],
};

const Price = {
  btn: $('#price-btn'),

  region() {
    const r = D.settings.shoppingRegion;
    if (r === 'uk' || r === 'us') return r;
    return (D.info.locale || '').toUpperCase() === 'GB' ? 'uk' : 'us';
  },

  async detect(tab) {
    if (!D.settings.priceCompare || !tab.view || !/^https:/.test(tab.url)) { tab.product = null; this.updateButton(tab); return; }
    try {
      const p = await tab.view.executeJavaScript(PRICE_EXTRACTOR);
      tab.product = p && p.title ? p : null;
    } catch { tab.product = null; }
    if (tab === Tabs.active) this.updateButton(tab);
  },

  updateButton(tab) {
    const show = !!(D.settings.priceCompare && tab?.product);
    const was = !this.btn.hidden;
    this.btn.hidden = !show;
    if (show && !was && animOn()) { this.btn.classList.remove('pop'); void this.btn.offsetWidth; this.btn.classList.add('pop'); }
    this.btn.title = show ? (tab.product.kind === 'game' ? 'Find this game cheaper' : 'Find this cheaper') : '';
  },

  cleanQuery(title) {
    return title
      .replace(/\(.*?\)|\[.*?\]/g, ' ')
      .replace(/\s[-|–—:,]\s.*$/, '')
      .split(/\s+/).slice(0, 9).join(' ')
      .trim();
  },

  open() {
    const tab = Tabs.active;
    const p = tab?.product;
    if (!p) return;
    const region = this.region();
    const stores = p.kind === 'game' ? STORES.game : [...STORES[region], ...STORES.common];
    const current = hostOf(tab.url);
    const priceText = p.price ? `${p.currency && !/[£$€¥]/.test(p.price) ? p.currency + ' ' : ''}${p.price}` : '';
    const pop = Popover.open(this.btn, `
      <h3>${icon('tag')} ${p.kind === 'game' ? 'Find this game cheaper' : 'Find it cheaper'}</h3>
      <div class="product">
        <b>${esc(p.title)}</b>
        ${priceText ? `<span class="price-now">Here: ${esc(priceText)}</span>` : ''}
      </div>
      <label class="field-label">Search for</label>
      <input class="field" id="pc-q" value="${esc(this.cleanQuery(p.title))}" spellcheck="false">
      <div class="stores">
        ${stores.filter((s) => !current.includes(s.id)).map((s) => `<button class="store" data-store="${s.id}">
          <span>${esc(s.name)}</span>${s.compare ? '<em class="tagpill hot">compares shops</em>' : s.sorted ? '<em class="tagpill">cheapest first</em>' : ''}${icon('external')}</button>`).join('')}
      </div>
      <div class="pop-actions"><button class="btn ghost" id="pc-region">${region === 'uk' ? '🇬🇧 UK stores' : '🇺🇸 US stores'}</button><button class="btn" id="pc-all">Open top 3</button></div>`, { width: 380 });
    if (!pop) return;
    const q = () => encodeURIComponent($('#pc-q', pop).value.trim());
    const go = (s, background) => createTab(s.url(q(), region), { background, openerIndex: Tabs.list.indexOf(tab) });
    $$('.store', pop).forEach((b) => {
      b.onclick = (e) => { const s = stores.find((x) => x.id === b.dataset.store); go(s, e.ctrlKey); if (!e.ctrlKey) Popover.close(); };
      b.onauxclick = (e) => { if (e.button === 1) go(stores.find((x) => x.id === b.dataset.store), true); };
    });
    $('#pc-all', pop).onclick = () => {
      stores.filter((s) => !current.includes(s.id)).slice(0, 3).forEach((s, i) => go(s, i > 0));
      Popover.close();
    };
    $('#pc-region', pop).onclick = async () => {
      await setSetting({ shoppingRegion: region === 'uk' ? 'us' : 'uk' });
      Popover.close();
      this.open();
    };
  },
};
Price.btn.onclick = () => Price.open();
