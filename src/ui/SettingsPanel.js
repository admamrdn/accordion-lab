// Schema-driven settings sheet. Each control writes straight into the shared settings object.

export class SettingsPanel {
  /**
   * @param {HTMLElement} root container inside the dialog
   * @param {object} settings shared settings object (mutated)
   * @param {Array} schema [{ section, items: [{ key, type, label, help?, min, max, step, fmt?, options? }] }]
   * @param {(key, value) => void} onChange
   */
  constructor(root, settings, schema, onChange) {
    this.root = root;
    this.settings = settings;
    this.schema = schema;
    this.onChange = onChange;
    this.controls = new Map();
    this.render();
  }

  render() {
    this.root.textContent = '';
    this.controls.clear();
    for (const section of this.schema) {
      const fs = document.createElement('fieldset');
      fs.innerHTML = `<legend>${section.section}</legend>`;
      for (const item of section.items) fs.appendChild(this._control(item));
      this.root.appendChild(fs);
    }
  }

  _control(item) {
    const row = document.createElement('div');
    row.className = `set-row set-${item.type}`;
    const id = `set-${item.key}`;
    const help = item.help ? `<small class="set-help">${item.help}</small>` : '';
    const val = this.settings[item.key];

    if (item.type === 'range') {
      row.innerHTML = `<label for="${id}"><span>${item.label}</span><output></output></label>
        <input id="${id}" type="range" min="${item.min}" max="${item.max}" step="${item.step}">${help}`;
      const input = row.querySelector('input');
      const out = row.querySelector('output');
      const show = (v) => (out.textContent = item.fmt ? item.fmt(v) : String(v));
      input.value = val;
      show(val);
      input.addEventListener('input', () => {
        const v = parseFloat(input.value);
        show(v);
        this.onChange(item.key, v);
      });
      this.controls.set(item.key, (v) => {
        input.value = v;
        show(v);
      });
    } else if (item.type === 'select') {
      row.innerHTML = `<label for="${id}"><span>${item.label}</span></label><select id="${id}"></select>${help}`;
      const sel = row.querySelector('select');
      for (const [value, label] of item.options) sel.add(new Option(label, value));
      sel.value = val;
      sel.addEventListener('change', () => this.onChange(item.key, sel.value));
      this.controls.set(item.key, (v) => (sel.value = v));
    } else if (item.type === 'toggle') {
      row.innerHTML = `<label class="switch" for="${id}"><span>${item.label}</span>
        <input id="${id}" type="checkbox" role="switch"><i aria-hidden="true"></i></label>${help}`;
      const cb = row.querySelector('input');
      cb.checked = !!val;
      cb.addEventListener('change', () => this.onChange(item.key, cb.checked));
      this.controls.set(item.key, (v) => (cb.checked = !!v));
    }
    return row;
  }

  /** Sync a control after the value changed elsewhere (keyboard shortcut, reset…). */
  sync(key) {
    this.controls.get(key)?.(this.settings[key]);
  }

  syncAll() {
    for (const key of this.controls.keys()) this.sync(key);
  }
}
