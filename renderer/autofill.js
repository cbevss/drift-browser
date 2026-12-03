/* Passwords & cards: the key button in the address bar and its popups.
   Pages report login/card forms; these popups let the user pick what happens. */

const Autofill = {
  btn: $('#key-btn'),

  tabFor(wcId) { return Tabs.list.find((t) => t.wcId === wcId); },

  /** Show the key button when the page has a login/card form, saved logins, or an unsaved offer. */
  update() {
    const t = Tabs.active;
    const a = t?.af;
    const show = !!t && !isInternal(t.url) && (!!t.afOffer || !!(a && (a.login || a.card || a.saved)));
    this.btn.hidden = !show;
    this.btn.classList.toggle('on', !!t?.afOffer);
    this.btn.title = t?.afOffer ? (t.afOffer.kind === 'card' ? 'Save card?' : 'Save password?') : 'Passwords and cards';
    if (t?.afOffer && !t.afOffer.shown && Popover.el.hidden) this.showOffer(t);
  },

  onPage(d) {
    const t = this.tabFor(d.wcId);
    if (!t) return;
    t.af = d;
    if (t === Tabs.active) this.update();
  },

  /* ---------- clicked a login / sign-up / card box ---------- */
  onFocus(d) {
    const t = this.tabFor(d.wcId);
    if (!t || t !== Tabs.active || t.afSkip?.has(d.kind)) return;
    if (d.kind === 'new') t.afFrame = d.frame;
    if (!Popover.el.hidden) return; // something's already open; the key button still works
    this.btn.hidden = false;
    this.chooser(t, d);
  },

  async chooser(t, d) {
    const host = hostOf(t.url);
    let html = '';
    if (d.kind === 'card') {
      html = `<h3>${icon('card')} Pay with a saved card</h3>
        <div class="af-list">${d.cards.map((c) => `<button class="af-item" data-card="${esc(c.id)}">
          <span class="af-av card">${esc(c.brand.slice(0, 4))}</span>
          <span class="af-txt"><b>${esc(c.brand)} •••• ${esc(c.last4)}</b><small>${esc([c.name, c.month && c.year ? `${c.month}/${c.year.slice(2)}` : ''].filter(Boolean).join(' · '))}</small></span>
          <span class="af-go">Fill</span></button>`).join('')}</div>
        <p class="note">${icon('lock')}Type the security code (CVV) yourself. Drift never saves it.</p>`;
    } else {
      const title = d.kind === 'new' && !d.logins.length ? 'Create a password' : `Sign in to ${esc(host)}`;
      html = `<h3>${icon('key')} ${title}</h3>`;
      if (d.logins.length) {
        html += `<div class="af-list">${d.logins.map((l) => `<button class="af-item" data-login="${esc(l.id)}">
          <span class="af-av">${esc((l.username || '?').slice(0, 1).toUpperCase())}</span>
          <span class="af-txt"><b>${esc(l.username || 'No username')}</b><small>Saved password</small></span>
          <span class="af-go">Fill</span></button>`).join('')}</div>`;
      }
      if (d.suggest) {
        html += `<div class="af-gen">
          <span class="af-gen-label">Strong password</span>
          <div class="af-gen-row"><code id="af-pw">…</code><button class="icon-btn sm" id="af-regen" title="Make another" data-icon="reload"></button></div>
          <button class="btn" id="af-use">${icon('check')} Use this password</button>
          <small>Drift offers to save it once you finish signing up.</small></div>`;
      }
    }
    html += `<div class="pop-actions af-foot"><button class="link-btn" id="af-manage">Manage</button><span class="spacer"></span><button class="btn ghost" id="af-skip">Not now</button></div>`;
    const p = Popover.open(this.btn, html, { width: 330 });
    if (!p) return;

    $$('[data-login]', p).forEach((b) => {
      b.onclick = async () => {
        Popover.close();
        const ok = await window.drift.fillLogin({ wcId: t.wcId, id: b.dataset.login });
        if (!ok) toast('Couldn’t find the sign-in box on this page', { icon: 'info' });
        t.view?.focus();
      };
    });
    $$('[data-card]', p).forEach((b) => {
      b.onclick = async () => {
        Popover.close();
        const ok = await window.drift.fillCard({ wcId: t.wcId, id: b.dataset.card });
        toast(ok ? 'Card filled. Enter the security code to finish.' : 'Couldn’t find the card boxes on this page', { icon: ok ? 'card' : 'info', timeout: 5000 });
        t.view?.focus();
      };
    });
    if (d.suggest) {
      let pw = '';
      const roll = async () => { pw = await window.drift.generatePassword(); const c = $('#af-pw', p); if (c) c.textContent = pw; };
      await roll();
      $('#af-regen', p).onclick = roll;
      $('#af-use', p).onclick = async () => {
        Popover.close();
        const ok = await window.drift.useGenerated({ wcId: t.wcId, frame: d.frame, password: pw });
        toast(ok ? 'Strong password filled in' : 'Couldn’t find the password box on this page', { icon: ok ? 'key' : 'info' });
        t.view?.focus();
      };
    }
    $('#af-skip', p).onclick = () => { (t.afSkip ||= new Set()).add(d.kind); Popover.close(); t.view?.focus(); };
    $('#af-manage', p).onclick = () => { Popover.close(); Settings.open('passwords'); };
  },

  /* ---------- after signing in / paying: save? ---------- */
  onOffer(d) {
    const t = this.tabFor(d.wcId);
    if (!t) return;
    t.afOffer = d;
    if (t === Tabs.active) { this.update(); if (!d.shown) this.showOffer(t); }
  },

  showOffer(t) {
    const d = t.afOffer;
    if (!d) return;
    d.shown = true;
    this.btn.hidden = false;
    let html;
    if (d.kind === 'card') {
      html = `<h3>${icon('card')} ${d.update ? 'Update saved card?' : 'Save card?'}</h3>
        <div class="af-cardviz"><span class="b">${esc(d.brand)}</span><span class="n">•••• •••• •••• ${esc(d.last4)}</span>
          <span class="m"><span>${esc(d.name || 'Name not entered')}</span><span>${d.month && d.year ? `${esc(d.month)}/${esc(d.year.slice(2))}` : ''}</span></span></div>
        <p class="note">${icon('lock')}Saved encrypted on this PC. The security code (CVV) is not saved.</p>
        <div class="pop-actions"><button class="btn ghost" id="af-later">Not now</button><button class="btn" id="af-save">${d.update ? 'Update' : 'Save card'}</button></div>`;
    } else {
      html = `<h3>${icon('key')} ${d.update ? 'Update password?' : 'Save password?'}</h3>
        <p class="af-site">${faviconHtml(d.origin, '')}<span>${esc(hostOf(d.origin))}</span></p>
        <label class="field-label" for="af-user">Username</label>
        <input class="field" id="af-user" spellcheck="false" value="${esc(d.username)}" placeholder="No username">
        <label class="field-label">Password</label>
        <div class="field af-dots">${'•'.repeat(Math.min(d.length, 24))}</div>
        <p class="note">${icon('lock')}Saved encrypted on this PC.</p>
        <div class="pop-actions"><button class="link-btn" id="af-never">Never for this site</button><span class="spacer"></span>
          <button class="btn ghost" id="af-later">Not now</button><button class="btn" id="af-save">${d.update ? 'Update' : 'Save'}</button></div>`;
    }
    const p = Popover.open(this.btn, html, { width: 330 });
    if (!p) return;
    const done = () => { t.afOffer = null; Popover.close(); this.update(); };
    $('#af-save', p).onclick = async () => {
      const ok = await window.drift.autofillSave({ wcId: t.wcId, username: $('#af-user', p)?.value });
      done();
      toast(ok ? (d.kind === 'card' ? 'Card saved' : 'Password saved') : 'That expired, sign in again to save it', { icon: ok ? 'check' : 'info' });
    };
    $('#af-later', p).onclick = () => { window.drift.autofillDismiss({ wcId: t.wcId }); done(); };
    const never = $('#af-never', p);
    if (never) never.onclick = () => { window.drift.autofillDismiss({ wcId: t.wcId, never: true }); done(); toast(`Drift won’t offer to save passwords for ${hostOf(d.origin)}`, { icon: 'info' }); };
    $('#af-user', p)?.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#af-save', p).click(); });
  },

  /* ---------- key button: what's saved for this site ---------- */
  async openMenu() {
    const t = Tabs.active;
    if (!t) return;
    if (t.afOffer) { this.showOffer(t); return; }
    const a = t.af || {};
    const all = await window.drift.vaultList();
    let origin = '';
    try { origin = new URL(t.url).origin; } catch { /* internal page */ }
    const logins = all.logins.filter((l) => l.origin === origin);
    const d = { kind: 'login', logins, cards: [], suggest: !!(a.isNew && t.afFrame && D.settings.suggestPasswords), frame: t.afFrame };
    if (a.card && !logins.length && all.cards.length) Object.assign(d, { kind: 'card', cards: all.cards });
    if (!d.logins.length && !d.cards.length && !d.suggest) {
      const p = Popover.open(this.btn, `<h3>${icon('key')} Passwords and cards</h3>
        <p class="note">Nothing saved for ${esc(hostOf(t.url))} yet. Sign in and Drift will offer to save your password${a.card ? ', or pay and it will offer to save your card' : ''}.</p>
        <div class="pop-actions"><button class="btn ghost" id="af-manage">Manage passwords</button></div>`, { width: 320 });
      if (p) $('#af-manage', p).onclick = () => { Popover.close(); Settings.open('passwords'); };
      return;
    }
    this.chooser(t, d);
  },
};

Autofill.btn.addEventListener('click', () => Autofill.openMenu());
window.drift.onAutofillPage((d) => Autofill.onPage(d));
window.drift.onAutofillFocus((d) => Autofill.onFocus(d));
window.drift.onAutofillOffer((d) => Autofill.onOffer(d));

/* ---------- Settings → Passwords & payments list ---------- */
async function renderVault(box) {
  const v = await window.drift.vaultList();
  if (!box.isConnected) return;
  const q = ($('#vault-filter', box)?.value || '').toLowerCase();
  const logins = v.logins.filter((l) => !q || `${l.origin} ${l.username}`.toLowerCase().includes(q))
    .sort((a, b) => hostOf(a.origin).localeCompare(hostOf(b.origin)));
  box.innerHTML = `
    <div class="vault-head"><b>Saved passwords <em>${v.logins.length}</em></b>
      <input class="field" id="vault-filter" placeholder="Search passwords" spellcheck="false" value="${esc(q)}"></div>
    ${logins.length ? `<div class="vault-list">${logins.map((l) => `<div class="vault-row">
      ${faviconHtml(l.origin, '')}<span class="vault-txt"><b>${esc(hostOf(l.origin))}</b><small>${esc(l.username || 'No username')}</small></span>
      <button class="icon-btn sm" data-copy="${esc(l.id)}" title="Copy password" data-icon="copy"></button>
      <button class="icon-btn sm" data-del-login="${esc(l.id)}" title="Delete" data-icon="trash"></button></div>`).join('')}</div>`
      : `<p class="vault-empty">${q ? 'No saved passwords match.' : 'No saved passwords yet. Sign in to a site and Drift will offer to save it.'}</p>`}
    <div class="vault-head"><b>Saved cards <em>${v.cards.length}</em></b></div>
    ${v.cards.length ? `<div class="vault-list">${v.cards.map((c) => `<div class="vault-row">
      <span class="af-av card">${esc(c.brand.slice(0, 4))}</span><span class="vault-txt"><b>${esc(c.brand)} •••• ${esc(c.last4)}</b>
      <small>${esc([c.name, c.month && c.year ? `Expires ${c.month}/${c.year}` : ''].filter(Boolean).join(' · ') || 'No details')}</small></span>
      <button class="icon-btn sm" data-del-card="${esc(c.id)}" title="Delete" data-icon="trash"></button></div>`).join('')}</div>`
      : '<p class="vault-empty">No saved cards. Pay on a site and Drift will offer to save the card (never the CVV).</p>'}
    ${v.never.length ? `<div class="vault-head"><b>Never save passwords on</b></div><div class="chips">${v.never.map((o) =>
      `<span class="chip-item">${esc(hostOf(o))}<button data-del-never="${esc(o)}" title="Remove">${icon('x')}</button></span>`).join('')}</div>` : ''}`;
  hydrateIcons(box);
  const f = $('#vault-filter', box);
  f.oninput = debounce(() => renderVault(box).then(() => { const n = $('#vault-filter', box); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }), 150);
  $$('[data-copy]', box).forEach((b) => { b.onclick = async () => { if (await window.drift.vaultCopy(b.dataset.copy)) toast('Password copied. It’s cleared from the clipboard in a minute', { icon: 'copy' }); }; });
  $$('[data-del-login]', box).forEach((b) => { b.onclick = async () => { if (!confirm('Delete this saved password? This can’t be undone.')) return; await window.drift.vaultRemove({ kind: 'login', id: b.dataset.delLogin }); renderVault(box); }; });
  $$('[data-del-card]', box).forEach((b) => { b.onclick = async () => { if (!confirm('Delete this saved card? This can’t be undone.')) return; await window.drift.vaultRemove({ kind: 'card', id: b.dataset.delCard }); renderVault(box); }; });
  $$('[data-del-never]', box).forEach((b) => { b.onclick = async () => { await window.drift.vaultRemove({ kind: 'never', id: b.dataset.delNever }); renderVault(box); }; });
}
