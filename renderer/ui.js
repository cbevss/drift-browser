/* Generic UI pieces: toasts, context menus, popovers. */

/* ---------- toasts ---------- */
function toast(message, { icon: ic = 'info', action, onAction, timeout = 3800 } = {}) {
  const box = document.createElement('div');
  box.className = 'toast';
  box.innerHTML = `${icon(ic)}<span>${esc(message)}</span>${action ? `<button>${esc(action)}</button>` : ''}`;
  if (action) box.querySelector('button').onclick = () => { onAction?.(); dismiss(); };
  $('#toasts').appendChild(box);
  const dismiss = () => {
    if (!box.isConnected) return;
    box.classList.add('out');
    setTimeout(() => box.remove(), animOn() ? 220 : 0);
  };
  setTimeout(dismiss, timeout);
  return dismiss;
}

/* ---------- context / dropdown menus ---------- */
const Menu = {
  el: $('#ctx'),
  open(items, x, y) {
    const m = this.el;
    m.innerHTML = '';
    for (const it of items) {
      if (!it) continue;
      if (it === '-') { m.insertAdjacentHTML('beforeend', '<hr>'); continue; }
      if (it.header) { m.insertAdjacentHTML('beforeend', `<div class="menu-head">${esc(it.header)}</div>`); continue; }
      const b = document.createElement('button');
      b.className = 'menu-item' + (it.danger ? ' danger' : '');
      b.disabled = !!it.disabled;
      b.innerHTML = `${it.icon ? icon(it.icon) : '<i class="ic"></i>'}<span>${esc(it.label)}</span>${it.hint ? `<kbd>${esc(it.hint)}</kbd>` : ''}${it.checked ? icon('check') : ''}`;
      b.onclick = () => { this.close(); it.run?.(); };
      m.appendChild(b);
    }
    m.hidden = false;
    m.classList.remove('show');
    const r = m.getBoundingClientRect();
    const px = Math.min(x, innerWidth - r.width - 8);
    const py = y + r.height > innerHeight - 8 ? Math.max(8, y - r.height) : y;
    m.style.left = `${Math.max(8, px)}px`;
    m.style.top = `${py}px`;
    m.style.transformOrigin = `${x - px}px ${y > py ? r.height : 0}px`;
    requestAnimationFrame(() => m.classList.add('show'));
  },
  close() { this.el.hidden = true; this.el.classList.remove('show'); },
};

/* ---------- popovers anchored to toolbar buttons ---------- */
const Popover = {
  el: $('#popover'),
  anchor: null,
  onClose: null,
  open(anchor, html, { width = 340, onClose } = {}) {
    if (this.anchor === anchor && !this.el.hidden) { this.close(); return null; }
    this.close();
    this.anchor = anchor;
    this.onClose = onClose;
    anchor.classList.add('pressed');
    const p = this.el;
    p.style.width = `${width}px`;
    p.innerHTML = html;
    hydrateIcons(p);
    p.hidden = false;
    const a = anchor.getBoundingClientRect();
    const left = Math.min(innerWidth - width - 10, Math.max(10, a.left + a.width / 2 - width + 40));
    p.style.left = `${left}px`;
    p.style.top = `${a.bottom + 8}px`;
    p.style.setProperty('--arrow-x', `${a.left + a.width / 2 - left}px`);
    requestAnimationFrame(() => p.classList.add('show'));
    return p;
  },
  close() {
    if (this.el.hidden) return;
    this.anchor?.classList.remove('pressed');
    this.el.hidden = true;
    this.el.classList.remove('show');
    this.anchor = null;
    const cb = this.onClose;
    this.onClose = null;
    cb?.();
  },
};

document.addEventListener('mousedown', (e) => {
  if (!Menu.el.hidden && !Menu.el.contains(e.target)) Menu.close();
  if (!Popover.el.hidden && !Popover.el.contains(e.target) && !Popover.anchor?.contains(e.target)) Popover.close();
});
window.addEventListener('blur', () => { Menu.close(); });
window.addEventListener('resize', () => { Menu.close(); Popover.close(); });

/* ---------- small form builders shared by popovers & settings ---------- */
function toggleHtml(id, on, label, desc) {
  return `<label class="row toggle-row"><span class="row-text"><b>${esc(label)}</b>${desc ? `<small>${esc(desc)}</small>` : ''}</span>
    <input type="checkbox" class="switch" id="${id}" ${on ? 'checked' : ''}></label>`;
}
