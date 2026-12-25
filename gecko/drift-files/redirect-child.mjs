// Page side of the redirect blocker (redirects.mjs). Tells Drift when the user really clicked, and on which
// link if any, so following a link is never mistaken for the page sending them somewhere.
export class DriftRedirectChild extends JSWindowActorChild {
  handleEvent(e) {
    if (!e.isTrusted || e.button > 1) return;
    const link = e.composedPath().find((n) => (n.localName === 'a' || n.localName === 'area') && typeof n.href === 'string' && n.href);
    this.sendAsyncMessage('Drift:Click', { url: link?.href || '' });
  }
}
