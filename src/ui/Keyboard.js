// Multi-touch key grid. Uses Pointer Events so touch, mouse and pen all work.
// Each finger is tracked separately and can slide from key to key (glissando / chord changes).

export class Keyboard {
  /**
   * @param {HTMLElement} root
   * @param {{ onPress(item), onRelease(item), onToggle?(item) }} handlers
   */
  constructor(root, handlers) {
    this.root = root;
    this.h = handlers;
    this.items = new Map(); // id -> item
    this.els = new Map(); // id -> element
    this.counts = new Map(); // id -> number of fingers/keys holding it
    this.pointers = new Map(); // pointerId -> item id | null
    this._bind();
  }

  /** items: [{ id, label, sub?, hint?, className?, toggle?, action?, notes? }] (toggle/action items are tap-only) */
  render(items, layoutClass) {
    this.releaseAll();
    this.items.clear();
    this.els.clear();
    this.root.textContent = '';
    this.root.className = `keys ${layoutClass}`;
    for (const item of items) {
      const el = document.createElement('div');
      el.className = `key ${item.className || ''}`;
      el.dataset.id = item.id;
      el.setAttribute('role', 'button');
      el.setAttribute('aria-label', item.aria || item.label);
      if (item.toggle) el.setAttribute('aria-pressed', 'false');
      el.innerHTML =
        `<span class="key-label">${item.label}</span>` +
        (item.sub ? `<span class="key-sub">${item.sub}</span>` : '') +
        (item.hint ? `<kbd class="key-hint">${item.hint}</kbd>` : '');
      this.root.appendChild(el);
      this.items.set(item.id, item);
      this.els.set(item.id, el);
    }
  }

  _idAt(x, y) {
    const el = document.elementFromPoint(x, y)?.closest?.('.key');
    return el && this.root.contains(el) ? el.dataset.id : null;
  }

  _bind() {
    const r = this.root;
    r.addEventListener('pointerdown', (e) => {
      const el = e.target.closest('.key');
      if (!el) return;
      e.preventDefault();
      const item = this.items.get(el.dataset.id);
      if (!item) return;
      if (item.toggle || item.action) {
        this.h.onToggle?.(item);
        return;
      }
      try {
        r.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      this.pointers.set(e.pointerId, item.id);
      this.press(item.id);
    });

    r.addEventListener('pointermove', (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      const prev = this.pointers.get(e.pointerId);
      let id = this._idAt(e.clientX, e.clientY);
      if (id && (this.items.get(id)?.toggle || this.items.get(id)?.action)) id = null;
      if (id === prev) return;
      if (id) this.press(id); // press new before releasing old -> no gap in sound
      if (prev) this.release(prev);
      this.pointers.set(e.pointerId, id);
    });

    const end = (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      const id = this.pointers.get(e.pointerId);
      this.pointers.delete(e.pointerId);
      if (id) this.release(id);
    };
    r.addEventListener('pointerup', end);
    r.addEventListener('pointercancel', end);
    r.addEventListener('lostpointercapture', end);
    r.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  press(id) {
    const item = this.items.get(id);
    if (!item) return;
    const c = (this.counts.get(id) || 0) + 1;
    this.counts.set(id, c);
    if (c === 1) {
      this.els.get(id)?.classList.add('active');
      this.h.onPress(item);
    }
  }

  release(id) {
    if (!this.counts.has(id)) return;
    const c = this.counts.get(id) - 1;
    if (c > 0) {
      this.counts.set(id, c);
      return;
    }
    this.counts.delete(id);
    this.els.get(id)?.classList.remove('active');
    this.h.onRelease(this.items.get(id));
  }

  releaseAll() {
    for (const id of [...this.counts.keys()]) {
      this.counts.delete(id);
      this.els.get(id)?.classList.remove('active');
      const item = this.items.get(id);
      if (item) this.h.onRelease(item);
    }
    this.pointers.clear();
  }

  /** Brief visual hit on a key (e.g. a shaker hit from motion). */
  flash(id) {
    const el = this.els.get(id);
    if (!el) return;
    el.classList.remove('hit');
    void el.offsetWidth; // restart the animation
    el.classList.add('hit');
  }

  setToggle(id, on) {
    const el = this.els.get(id);
    if (!el) return;
    el.classList.toggle('on', on);
    el.setAttribute('aria-pressed', String(on));
  }

  activeLabels() {
    return [...this.counts.keys()].map((id) => this.items.get(id)?.label).filter(Boolean);
  }
}
