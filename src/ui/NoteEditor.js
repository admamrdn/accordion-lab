// Note-button editor: follow the scale, or build a custom set (pick note + octave, or type note names).

import { buildScale, isSharp, noteName, parseNotes, pcName, useFlats } from '../audio/music.js';

export const MAX_NOTES = 18;
const OCTAVES = [2, 3, 4, 5, 6];

export class NoteEditor {
  /**
   * @param {HTMLDialogElement} dialog
   * @param {object} settings shared settings (uses key, scale, noteSource, customNotes)
   * @param {() => void} onChange called after every change so the keys can be rebuilt
   */
  constructor(dialog, settings, onChange) {
    this.dialog = dialog;
    this.s = settings;
    this.onChange = onChange;
    this.pc = 0;
    this.octave = 4;
    const q = (sel) => dialog.querySelector(sel);
    this.el = {
      source: q('#noteSource'),
      list: q('#noteList'),
      count: q('#noteCount'),
      pcs: q('#notePcs'),
      octaves: q('#noteOctaves'),
      add: q('#noteAdd'),
      text: q('#noteText'),
      textBtn: q('#noteTextSet'),
      textMsg: q('#noteTextMsg'),
      fromScale: q('#noteFromScale'),
      all: q('#noteAll'),
      clear: q('#noteClear'),
    };
    this._bind();
  }

  get flats() {
    return useFlats(this.s.key, this.s.scale);
  }

  _scaleNotes() {
    return buildScale(this.s.key, this.s.scale).map(({ midi }) => ({ midi, flats: this.flats }));
  }

  /** The notes currently shown as buttons. */
  current() {
    return this.s.noteSource === 'custom' ? this.s.customNotes : this._scaleNotes();
  }

  open() {
    this.render();
    this.dialog.showModal();
  }

  _commit(list) {
    this.s.customNotes = list.slice(0, MAX_NOTES).map(({ midi, flats }) => ({ midi, flats: !!flats }));
    this.s.noteSource = 'custom';
    this.render();
    this.onChange();
  }

  _bind() {
    const e = this.el;
    e.source.addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-value]');
      if (!b) return;
      if (b.dataset.value === 'custom' && !this.s.customNotes.length) {
        this._commit(this._scaleNotes()); // start custom from the scale
        return;
      }
      this.s.noteSource = b.dataset.value;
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
    e.pcs.addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-pc]');
      if (!b) return;
      this.pc = +b.dataset.pc;
      this._paintPicker();
    });
    e.octaves.addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-oct]');
      if (!b) return;
      this.octave = +b.dataset.oct;
      this._paintPicker();
    });
    e.add.addEventListener('click', () => {
      const list = [...this.current()];
      if (list.length >= MAX_NOTES) return;
      list.push({ midi: this._picked(), flats: this.flats });
      this._commit(list);
    });
    const setFromText = () => {
      const { notes, errors } = parseNotes(e.text.value, this.flats);
      if (!notes.length) {
        e.textMsg.textContent = errors.length ? `Couldn't read: ${errors.join(', ')}` : 'Type some note names first, e.g. G4 D5 A4';
        e.textMsg.dataset.tone = 'bad';
        return;
      }
      const n = Math.min(notes.length, MAX_NOTES);
      const dropped = notes.length > MAX_NOTES ? ` (kept the first ${MAX_NOTES})` : '';
      e.textMsg.textContent = `Set ${n} note${n === 1 ? '' : 's'}${dropped}.${errors.length ? ` Skipped: ${errors.join(', ')}` : ''}`;
      e.textMsg.dataset.tone = errors.length ? 'warn' : 'good';
      this._commit(notes);
    };
    e.textBtn.addEventListener('click', setFromText);
    e.text.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        setFromText();
      }
    });
    e.fromScale.addEventListener('click', () => this._commit(this._scaleNotes()));
    // Every white and black key from middle C up.
    e.all.addEventListener('click', () => this._commit(Array.from({ length: MAX_NOTES }, (_, i) => ({ midi: 60 + i, flats: this.flats }))));
    e.clear.addEventListener('click', () => this._commit([]));
  }

  _picked() {
    return 12 * (this.octave + 1) + this.pc;
  }

  render() {
    const e = this.el;
    e.source.querySelectorAll('button').forEach((b) => {
      const on = b.dataset.value === this.s.noteSource;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    });
    const list = this.current();
    e.count.textContent = `${list.length} / ${MAX_NOTES}`;
    e.list.innerHTML = list.length
      ? list
          .map(({ midi, flats }, i) => {
            const name = noteName(midi, flats);
            return `<li class="chip-chord">
              ${i > 0 ? `<button type="button" data-act="left" data-i="${i}" aria-label="Move ${name} left">‹</button>` : ''}
              <span>${name}</span>
              <button type="button" data-act="remove" data-i="${i}" aria-label="Remove ${name}">×</button>
            </li>`;
          })
          .join('')
      : '<li class="empty">No note buttons yet. Add some below.</li>';
    e.list.classList.toggle('auto', this.s.noteSource !== 'custom');
    e.pcs.innerHTML = Array.from({ length: 12 }, (_, pc) => `<button type="button" data-pc="${pc}" class="${isSharp(pc) ? 'sharp' : ''}">${pcName(pc, this.flats)}</button>`).join('');
    e.octaves.innerHTML = OCTAVES.map((o) => `<button type="button" data-oct="${o}" aria-label="Octave ${o}">${o}</button>`).join('');
    this._paintPicker();
  }

  _paintPicker() {
    const e = this.el;
    e.pcs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', +b.dataset.pc === this.pc));
    e.octaves.querySelectorAll('button').forEach((b) => b.classList.toggle('on', +b.dataset.oct === this.octave));
    const full = this.current().length >= MAX_NOTES;
    e.add.disabled = full;
    e.add.textContent = full ? `Maximum ${MAX_NOTES} notes` : `Add ${noteName(this._picked(), this.flats)}`;
  }
}
