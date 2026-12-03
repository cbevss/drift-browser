// Price compare: shows the tag in the address bar on tabs where a product was found.
const products = new Map();
browser.runtime.onMessage.addListener((msg, sender) => {
  if (msg.type === 'product' && sender.tab) {
    const id = sender.tab.id;
    if (msg.product) {
      products.set(id, msg.product);
      browser.pageAction.setTitle({ tabId: id, title: msg.product.kind === 'game' ? 'Find this game cheaper' : 'Find this cheaper' });
      browser.pageAction.show(id);
    } else {
      products.delete(id);
      browser.pageAction.hide(id);
    }
  }
  if (msg.type === 'get') return Promise.resolve(products.get(msg.tabId) || null);
});
browser.tabs.onUpdated.addListener((id, info) => {
  if (info.status === 'loading' && info.url) { products.delete(id); browser.pageAction.hide(id); }
});
browser.tabs.onRemoved.addListener((id) => products.delete(id));
