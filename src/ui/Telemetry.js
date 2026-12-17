// Collapsible debug drawer: live sensor values + a scrolling plot of intensity vs threshold vs gain.

export class Telemetry {
  constructor(details, grid, canvas) {
    this.details = details;
    this.grid = grid;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.fields = new Map();
    this.hist = [];
    this.maxHist = 240;
    this._last = 0;
  }

  get open() {
    return this.details.open;
  }

  /** rows: [[label, value, tone?]] – throttled to ~10 Hz. */
  update(now, rows) {
    if (!this.open || now - this._last < 100) return;
    this._last = now;
    for (const [label, value, tone] of rows) {
      let dd = this.fields.get(label);
      if (!dd) {
        const dt = document.createElement('dt');
        dt.textContent = label;
        dd = document.createElement('dd');
        this.grid.append(dt, dd);
        this.fields.set(label, dd);
      }
      if (dd.textContent !== value) dd.textContent = value;
      dd.dataset.tone = tone || '';
    }
  }

  /** Values normalised 0..1 (intensity & threshold relative to full scale). */
  plot(intensity, threshold, gain) {
    this.hist.push([intensity, gain]);
    if (this.hist.length > this.maxHist) this.hist.shift();
    if (!this.open) return;
    const c = this.canvas;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(c.clientWidth * dpr);
    const h = Math.round(c.clientHeight * dpr);
    if (!w || !h) return;
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    const g = this.ctx;
    g.clearRect(0, 0, w, h);
    const y = (v) => h - 2 * dpr - Math.min(1, Math.max(0, v)) * (h - 4 * dpr);
    // threshold line
    g.strokeStyle = 'rgba(240,168,58,.85)';
    g.setLineDash([4 * dpr, 4 * dpr]);
    g.lineWidth = dpr;
    g.beginPath();
    g.moveTo(0, y(threshold));
    g.lineTo(w, y(threshold));
    g.stroke();
    g.setLineDash([]);
    const step = w / (this.maxHist - 1);
    const off = this.maxHist - this.hist.length;
    const line = (idx, color, width) => {
      g.strokeStyle = color;
      g.lineWidth = width * dpr;
      g.beginPath();
      this.hist.forEach((p, i) => {
        const px = (i + off) * step;
        i ? g.lineTo(px, y(p[idx])) : g.moveTo(px, y(p[idx]));
      });
      g.stroke();
    };
    line(0, 'rgba(90,168,240,.95)', 1.5);
    line(1, 'rgba(214,61,53,1)', 2);
  }
}
