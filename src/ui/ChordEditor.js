// Chord-button editor: follow the key's chords, or build a custom set (pick root + type, or type a progression).

import { QUALITIES, chordName, keyChords, parseProgression, pcName, useFlats } from '../audio/music.js';

export const MAX_CHORDS = 12;

export class ChordEditor {
  /**
   * @param {HTMLDialogElement} dialog
   * @param {object} settings shared settings (uses key, scale, chordSource, customChords)
   * @param {() => void} onChange called after every change so the keys can be rebuilt
   */
  constructor(dialog, settings, onChange) {
    this.dialog = dialog;
    this.s = settings;
    this.onChange = onChange;
    this.root = 0;
    this.quality = 'maj';
    const q = (sel) => dialog.querySelector(sel);
    this.el = {
      source: q('#chordSource'),
      list: q('#chordList'),
      count: q('#chordCount'),
      roots: q('#chordRoots'),
      qualities: q('#chordQualities'),
      add: q('#chordAdd'),
      text: q('#chordText'),
      textBtn: q('#chordTextSet'),
      textMsg: q('#chordTextMsg'),
      fromKey: q('#chordFromKey'),
      clear: q('#chordClear'),
    };
    this._bind();
  }

  get flats() {
    return useFlats(this.s.key, this.s.scale);
  }

  /** The chord specs currently shown as buttons. */
  current() {
    return this.s.chordSource === 'custom' ? this.s.customChords : keyChords(this.s.key, this.s.scale);
  }

  open() {
    this.root = keyChords(this.s.key, this.s.scale)[0].root;
    this.render();
    this.dialog.showModal();
  }

  _commit(list) {
    this.s.customChords = list.slice(0, MAX_CHORDS).map(({ root, quality, bass, flats }) => ({
      root, quality, flats: !!flats, ...(bass != null ? { bass } : {}),
    }));
    this.s.chordSource = 'custom';
    this.render();
    this.onChange();
  }

  _bind() {
    const e = this.el;
    e.source.addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-value]');
      if (!b) return;
      if (b.dataset.value === 'custom' && !this.s.customChords.length) {
        this._commit(keyChords(this.s.key, this.s.scale)); // start custom from the key's chords
        return;
      }
      this.s.chordSource = b.dataset.value;
      this.render();
      this.onChange();
    });
    e.list.addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-act]');
      if (!b) return;
      const i = +b.dataset.i;
      const list = [...this.current()];
      if (b.dataset.act === 'remove') list.splice(i, 1);
      if (b.dataset.act === 'left' && i > 0) [list[i - 1], list[i]] = [list[i], list[i - 1]];
      this._commit(list);
    });
    e.roots.addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-pc]');
      if (!b) return;
      this.root = +b.dataset.pc;
      this._paintPicker();
    });
    e.qualities.addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-q]');
      if (!b) return;
      this.quality = b.dataset.q;
      this._paintPicker();
    });
    e.add.addEventListener('click', () => {
      const list = [...this.current()];
      if (list.length >= MAX_CHORDS) return;
      list.push({ root: this.root, quality: this.quality, flats: this.flats });
      this._commit(list);
    });
    const setFromText = () => {
      const { chords, errors } = parseProgression(e.text.value, this.flats);
      if (!chords.length) {
        e.textMsg.textContent = errors.length ? `Couldn't read: ${errors.join(', ')}` : 'Type some chord names first, e.g. C G Am F';
        e.textMsg.dataset.tone = 'bad';
        return;
      }
      const dropped = chords.length > MAX_CHORDS ? ` (kept the first ${MAX_CHORDS})` : '';
      e.textMsg.textContent = errors.length
        ? `Set ${Math.min(chords.length, MAX_CHORDS)} chords${dropped}. Skipped: ${errors.join(', ')}`
        : `Set ${Math.min(chords.length, MAX_CHORDS)} chords${dropped}.`;
      e.textMsg.dataset.tone = errors.length ? 'warn' : 'good';
      this._commit(chords);
    };
    e.textBtn.addEventListener('click', setFromText);
    e.text.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        setFromText();
      }
    });
    e.fromKey.addEventListener('click', () => this._commit(keyChords(this.s.key, this.s.scale)));
    e.clear.addEventListener('click', () => {
      this.s.customChords = [];
      this.s.chordSource = 'custom';
      this.render();
      this.onChange();
    });
  }

  render() {
    const e = this.el;
    const custom = this.s.chordSource === 'custom';
    e.source.querySelectorAll('button').forEach((b) => {
      const on = b.dataset.value === this.s.chordSource;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    });
    const list = this.current();
    e.count.textContent = `${list.length} / ${MAX_CHORDS}`;
    e.list.innerHTML = list.length
      ? list
          .map(
            (c, i) => `<li class="chip-chord q-${c.quality}">
              ${i > 0 ? `<button type="button" data-act="left" data-i="${i}" aria-label="Move ${chordName(c)} left">‹</button>` : ''}
              <span>${chordName(c)}</span>
              <button type="button" data-act="remove" data-i="${i}" aria-label="Remove ${chordName(c)}">×</button>
            </li>`,
          )
          .join('')
      : '<li class="empty">No chord buttons yet. Add some below.</li>';
    e.list.classList.toggle('auto', !custom);
    if (!e.text.value && custom) e.text.value = list.map(chordName).join(' ');
    this._renderPicker();
  }

  _renderPicker() {
    const flats = this.flats;
    this.el.roots.innerHTML = Array.from({ length: 12 }, (_, pc) => `<button type="button" data-pc="${pc}">${pcName(pc, flats)}</button>`).join('');
    this.el.qualities.innerHTML = Object.entries(QUALITIES)
      .map(([k, q]) => `<button type="button" data-q="${k}">${q.label}</button>`)
      .join('');
    this._paintPicker();
  }

  _paintPicker() {
    this.el.roots.querySelectorAll('button').forEach((b) => b.classList.toggle('on', +b.dataset.pc === this.root));
    this.el.qualities.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.q === this.quality));
    const full = this.current().length >= MAX_CHORDS;
    this.el.add.disabled = full;
    this.el.add.textContent = full ? `Maximum ${MAX_CHORDS} chords` : `Add ${chordName({ root: this.root, quality: this.quality, flats: this.flats })}`;
  }
}
