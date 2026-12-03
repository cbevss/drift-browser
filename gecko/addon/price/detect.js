// Spots product and game pages for price compare and tells Drift's background page.
// The detector is copied from the original Drift (renderer/price.js) at build time.
/*@EXTRACTOR@*/
(() => {
  let last = null;
  const check = () => {
    let p = null;
    try { p = extract(document, location); } catch {}
    const key = p ? p.title + '|' + p.price : '';
    if (key === last) return;
    last = key;
    browser.runtime.sendMessage({ type: 'product', product: p && p.title ? p : null }).catch(() => {});
  };
  check();
  setTimeout(check, 2500); // shops often fill in product details after load
})();
