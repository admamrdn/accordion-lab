// Quick key + scale picker (all 12 keys, major/minor and more).

import { KEY_IDS, SCALES, keyLabel } from '../audio/music.js';

export class KeyPicker {
  constructor(dialog, settings, onChange) {
    this.dialog = dialog;
    this.s = settings;
    this.onChange = onChange;
    this.keys = dialog.querySelector('#keyGrid');
    this.scales = dialog.querySelector('#scaleList');
    this.keys.innerHTML = KEY_IDS.map((id) => `<button type="button" data-key="${id}">${keyLabel(id)}</button>`).join('');
    this.scales.innerHTML = Object.entries(SCALES)
      .map(([id, sc]) => `<button type="button" data-scale="${id}">${sc.label}</button>`)
      .join('');
    this.keys.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-key]');
      if (b) this._set('key', b.dataset.key);
    });
    this.scales.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-scale]');
      if (b) this._set('scale', b.dataset.scale);
    });
  }

  _set(k, v) {
    this.s[k] = v;
    this.paint();
    this.onChange(k);
  }

  open() {
    this.paint();
    this.dialog.showModal();
  }

  paint() {
    this.keys.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.key === this.s.key));
    this.scales.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.scale === this.s.scale));
  }
}
