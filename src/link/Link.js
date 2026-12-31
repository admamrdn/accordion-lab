// Phone ↔ laptop link. A direct WebRTC data channel, paired with a short code through PeerJS's free
// public broker (only used to introduce the two devices; strums then travel device-to-device).
// For tests on one computer, localStorage.linkTransport = 'local' swaps in a BroadcastChannel.

import Peer from 'peerjs';

const PREFIX = 'accordionlab-cam-';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I
export const CODE_LENGTH = 5;

export const newCode = () => Array.from({ length: CODE_LENGTH }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('');
export const cleanCode = (s) => String(s).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);

const useLocal = () => {
  try {
    return localStorage.getItem('linkTransport') === 'local';
  } catch {
    return false;
  }
};

/**
 * status: 'idle' | 'waiting' (host, no partner yet) | 'connecting' | 'connected' | 'error'
 * Events: onStatus(status, message), onMessage(obj)
 */
export class Link {
  constructor(role) {
    this.role = role; // 'camera' (host) | 'player' (joins)
    this.status = 'idle';
    this.message = '';
    this.code = null;
    this.peer = null;
    this.conn = null;
    this.onStatus = null;
    this.onMessage = null;
    this._bc = null;
  }

  get connected() {
    return this.status === 'connected';
  }

  _set(status, message = '') {
    this.status = status;
    this.message = message;
    this.onStatus?.(status, message);
  }

  send(obj) {
    if (!this.connected) return false;
    try {
      if (this._bc) this._bc.postMessage({ from: this.role, ...obj });
      else this.conn.send(obj);
      return true;
    } catch {
      return false;
    }
  }

  /** Laptop: open a room and wait for the phone. */
  host(code = newCode()) {
    this.close();
    this.code = code;
    if (useLocal()) return this._local();
    this._set('connecting', 'Opening a pairing room…');
    const peer = new Peer(PREFIX + code, { debug: 0 });
    this.peer = peer;
    peer.on('open', () => this._set('waiting', 'Waiting for the phone…'));
    peer.on('connection', (conn) => {
      this.conn?.close(); // one phone at a time: the newest wins
      this._wire(conn);
    });
    peer.on('disconnected', () => !peer.destroyed && peer.reconnect());
    peer.on('error', (err) => {
      if (err.type === 'unavailable-id') return this.host(); // code taken: pick another
      if (!this.connected) this._set('error', `Pairing service problem (${err.type}). Check the internet connection.`);
    });
  }

  /** Phone: join the laptop's room. */
  join(code) {
    this.close();
    this.code = cleanCode(code);
    if (this.code.length !== CODE_LENGTH) return this._set('error', `Codes have ${CODE_LENGTH} characters.`);
    if (useLocal()) return this._local();
    this._set('connecting', `Connecting to ${this.code}…`);
    const peer = new Peer({ debug: 0 });
    this.peer = peer;
    peer.on('open', () => this._wire(peer.connect(PREFIX + this.code, { reliable: true })));
    peer.on('disconnected', () => !peer.destroyed && peer.reconnect());
    peer.on('error', (err) => {
      const msg =
        err.type === 'peer-unavailable'
          ? `No laptop is waiting with code ${this.code}. Check the code on the camera page.`
          : `Couldn't connect (${err.type}). Check both devices are online.`;
      this._set('error', msg);
    });
  }

  _wire(conn) {
    this.conn = conn;
    if (this.status !== 'connected') this._set('connecting', 'Connecting…');
    conn.on('open', () => {
      this._set('connected', this.role === 'camera' ? 'Phone connected' : 'Camera connected');
      conn.send({ t: 'hello', role: this.role });
    });
    conn.on('data', (d) => this.onMessage?.(d));
    conn.on('close', () => {
      if (this.conn !== conn) return;
      this.conn = null;
      this._set(this.role === 'camera' ? 'waiting' : 'error', this.role === 'camera' ? 'Phone disconnected. Waiting…' : 'Camera disconnected.');
    });
    conn.on('error', () => {});
  }

  _local() {
    this._bc = new BroadcastChannel(PREFIX + this.code);
    this._bc.onmessage = (e) => {
      const d = e.data;
      if (d.from === this.role) return;
      if (d.t === 'hello' && !this.connected) {
        this._set('connected', this.role === 'camera' ? 'Phone connected' : 'Camera connected');
        this._bc.postMessage({ from: this.role, t: 'hello', role: this.role });
      }
      this.onMessage?.(d);
    };
    this._set(this.role === 'camera' ? 'waiting' : 'connecting', 'Local test link');
    if (this.role === 'player') this._bc.postMessage({ from: this.role, t: 'hello', role: this.role });
  }

  close() {
    this.conn?.close();
    this.conn = null;
    this.peer?.destroy();
    this.peer = null;
    this._bc?.close();
    this._bc = null;
    if (this.status !== 'idle') this._set('idle', '');
  }
}
