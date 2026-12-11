// One remote-desktop session over the RustDesk protocol:
// browser --WebSocket--> this server (/ws/id, /ws/relay) --> hbbs / hbbr --> remote computer.
import nacl from 'tweetnacl';
import { decompress as zstd } from 'fzstd';
import { encode, decode, ControlKey } from './proto.js';
import { sha256, fromB64, toB64 } from './sha256.js';

const VERSION = '1.4.6';
const te = new TextEncoder();
const td = new TextDecoder();

const MOUSE = { MOVE: 0, DOWN: 1, UP: 2, WHEEL: 3 };
const BTN = { 0: 1, 1: 4, 2: 2, 3: 8, 4: 16 }; // browser button -> RustDesk button bit

const CODECS = {
  vp9s: 'vp09.00.10.08',
  vp8s: 'vp8',
  av1s: 'av01.0.05M.08',
  h264s: 'avc1.42E01F',
  h265s: 'hev1.1.6.L93.B0',
};

const ERRORS = {
  'Wrong Password': 'Špatné heslo.',
  'Offline': 'Vzdálený počítač je offline.',
  'No Password Access': 'Vzdálený počítač nepovoluje přístup heslem.',
  'Please try 1 minute later': 'Příliš mnoho pokusů. Zkuste to za minutu.',
  'Too many wrong password attempts': 'Příliš mnoho špatných hesel. Zkuste to později.',
  'Connection not allowed': 'Připojení není povoleno.',
  'Reset by the peer': 'Spojení ukončila druhá strana.',
  'Connection failed, please try again.': 'Spojení se nepovedlo, zkuste to znovu.',
  'Desktop session not ready': 'Na vzdáleném počítači není přihlášený uživatel.',
  'Closed manually by web console': 'Spojení ukončil správce v administraci.',
  'Closed manually by the peer': 'Spojení ukončil uživatel vzdáleného počítače.',
  'Connection closed by the peer': 'Spojení ukončil uživatel vzdáleného počítače.',
  'Timeout': 'Vypršel časový limit.',
};
export const czech = (msg) => ERRORS[msg] || msg;

function nonce(n) {
  const b = new Uint8Array(24);
  let v = n;
  for (let i = 0; i < 8 && v > 0; i++) { b[i] = v % 256; v = Math.floor(v / 256); }
  return b;
}

// What the browser can decode: told to the remote computer so it picks a matching video codec.
export async function decoderSupport() {
  const out = { vp9s: false, vp8s: false, av1s: false, h264s: false, h265s: false };
  if (typeof VideoDecoder === 'undefined') return out;
  await Promise.all(Object.entries(CODECS).map(async ([k, codec]) => {
    try { out[k] = !!(await VideoDecoder.isConfigSupported({ codec, optimizeForLatency: true })).supported; } catch { out[k] = false; }
  }));
  return out;
}

class Socket {
  constructor(url) {
    this.url = url;
    this.queue = [];
    this.waiters = [];
    this.key = null;
    this.sendN = 0;
    this.recvN = 0;
    this.closed = false;
    this.onclose = null;
  }
  open(timeout = 12000) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url);
      ws.binaryType = 'arraybuffer';
      this.ws = ws;
      const t = setTimeout(() => { reject(new Error('Server neodpověděl včas.')); ws.close(); }, timeout);
      ws.onopen = () => { clearTimeout(t); resolve(this); };
      ws.onerror = () => { clearTimeout(t); reject(new Error('Nepodařilo se spojit se serverem RustDesk (' + this.url.replace(/^wss?:\/\/[^/]+/, '') + ').')); };
      ws.onclose = (e) => {
        this.closed = true;
        for (const w of this.waiters.splice(0)) w.reject(new Error('Spojení bylo ukončeno.'));
        if (this.onclose) this.onclose(e);
      };
      ws.onmessage = (e) => {
        let data = new Uint8Array(e.data);
        if (this.key) {
          this.recvN += 1;
          const opened = nacl.secretbox.open(data, nonce(this.recvN), this.key);
          if (!opened) { console.error('decryption failed'); this.close(); return; }
          data = opened;
        }
        const w = this.waiters.shift();
        if (w) { clearTimeout(w.t); w.resolve(data); } else this.queue.push(data);
      };
    });
  }
  next(timeout = 15000) {
    if (this.queue.length) return Promise.resolve(this.queue.shift());
    if (this.closed) return Promise.reject(new Error('Spojení bylo ukončeno.'));
    return new Promise((resolve, reject) => {
      const w = { resolve, reject };
      w.t = timeout ? setTimeout(() => { this.waiters = this.waiters.filter((x) => x !== w); reject(new Error('Vypršel čas čekání na odpověď.')); }, timeout) : 0;
      this.waiters.push(w);
    });
  }
  send(bytes) {
    if (this.closed || this.ws.readyState !== 1) return;
    if (this.key) {
      this.sendN += 1;
      bytes = nacl.secretbox(bytes, nonce(this.sendN), this.key);
    }
    this.ws.send(bytes);
  }
  close() { this.closed = true; try { this.ws.close(); } catch { /* already closed */ } }
}

export class Session {
  // opts: { id, key, wsBase, password, hash (base64 of sha256(password+salt)), myName, viewOnly, support, quality,
  //         mode ('ask' = ask the remote user to accept instead of using a password) }
  // ui:   { status(text, kind), needPassword(errorText) -> Promise<{password, remember}|{ask:true}|null>, waitApproval(), need2fa() -> Promise<code|null>,
  //         peerInfo(pi), display(info), frame(VideoFrame), cursor(url, hotx, hoty), clipboard(text), chat(text), message(title, text, type), closed(reason), passwordOk(hashB64) }
  constructor(opts, ui) {
    this.o = opts;
    this.ui = ui;
    this.sock = null;
    this.peer = null;
    this.display = null;
    this.decoder = null;
    this.codec = null;
    this.waitKey = true;
    this.cursors = new Map();
    this.audio = null;
    this.muted = !!opts.muted;
    this.ended = false;
    this.stats = { frames: 0, bytes: 0, since: performance.now(), fps: 0, kbps: 0, delay: 0 };
  }

  send(msg) { if (this.sock) this.sock.send(encode('Message', msg)); }

  async start() {
    try {
      await this.connect();
    } catch (e) {
      this.end(e.message || String(e));
    }
  }

  async connect() {
    const { id, key, wsBase } = this.o;
    this.ui.status('Hledám počítač ' + id + '…');
    const rs = new Socket(wsBase + '/ws/id');
    await rs.open();
    rs.send(encode('RendezvousMessage', { punch_hole_request: { id, nat_type: 2, licence_key: key || '', conn_type: 0, version: VERSION, force_relay: true } }));
    let msg;
    try { msg = decode('RendezvousMessage', await rs.next(20000)); } finally { rs.close(); }
    if (msg.punch_hole_response) {
      const r = msg.punch_hole_response;
      if (r.other_failure) throw new Error(czech(r.other_failure));
      const f = { 0: 'Toto ID na serveru neexistuje. Je počítač nastavený na tento RustDesk Server?', 2: 'Vzdálený počítač je offline.', 3: 'Klíč serveru nesouhlasí. Zkontrolujte „Klíč“ v nastavení serveru.', 4: 'Překročen počet připojení.' }[r.failure || 0];
      throw new Error(f || 'Server spojení odmítl.');
    }
    const rr = msg.relay_response;
    if (!rr) throw new Error('Server vrátil neočekávanou odpověď.');
    if (rr.refuse_reason) throw new Error(czech(rr.refuse_reason));
    if (!rr.version) throw new Error('Vzdálený počítač má příliš starou verzi RustDesku.');

    this.ui.status('Připojuji přes relay server…');
    const sock = new Socket(wsBase + '/ws/relay');
    await sock.open();
    sock.onclose = () => { if (!this.ended) this.end(this.peer ? 'Spojení bylo ukončeno.' : 'Vzdálený počítač spojení nepřijal.'); };
    sock.send(encode('RendezvousMessage', { request_relay: { uuid: rr.uuid, licence_key: key || '', id } }));
    this.sock = sock;
    this.secured = await this.secure(rr.pk);
    this.ui.status('Čekám na vzdálený počítač…');
    await this.loop();
  }

  // Key exchange: the server vouches for the remote computer's identity key; we send it a fresh session key sealed to it.
  async secure(signedPk) {
    const insecure = () => { this.send({ public_key: {} }); return false; };
    let peerSignPk = null;
    if (signedPk && signedPk.length > 64) {
      let idpkBytes = null;
      if (this.o.key) {
        try { idpkBytes = nacl.sign.open(signedPk, fromB64(this.o.key)); } catch { idpkBytes = null; }
        if (!idpkBytes) throw new Error('Ověření serveru se nepovedlo: klíč v nastavení serveru nesouhlasí s RustDesk Serverem.');
      } else {
        idpkBytes = signedPk.subarray(64); // no key configured: identity not verified
      }
      const idpk = decode('IdPk', idpkBytes);
      if (idpk.id === this.o.id && idpk.pk && idpk.pk.length === 32) peerSignPk = idpk.pk;
    }
    if (!peerSignPk) return insecure();
    const first = decode('Message', await this.sock.next(20000));
    if (!first.signed_id) {
      this.pending = first;
      return insecure();
    }
    const opened = nacl.sign.open(first.signed_id.id, peerSignPk);
    if (!opened) return insecure();
    const theirs = decode('IdPk', opened);
    if (theirs.id !== this.o.id || !theirs.pk || theirs.pk.length !== 32) return insecure();
    const mine = nacl.box.keyPair();
    const sessionKey = nacl.randomBytes(32);
    const sealed = nacl.box(sessionKey, new Uint8Array(24), theirs.pk, mine.secretKey);
    this.send({ public_key: { asymmetric_value: mine.publicKey, symmetric_value: sealed } });
    this.sock.key = sessionKey;
    return true;
  }

  async loop() {
    while (!this.ended) {
      let raw;
      if (this.pending) { raw = null; } else {
        try { raw = await this.sock.next(0); } catch (e) { if (!this.ended) this.end(e.message); return; }
      }
      let m = this.pending;
      this.pending = null;
      if (!m) {
        try { m = decode('Message', raw); } catch (e) {
          console.warn('Nečitelná zpráva (' + raw.length + ' B): ' + e.message, Array.from(raw.subarray(0, 48), (b) => b.toString(16).padStart(2, '0')).join(' '));
          continue;
        }
      }
      try { await this.handle(m); } catch (e) { console.error(e); }
    }
  }

  async handle(m) {
    if (m.hash) {
      this.hash = m.hash;
      this.login().catch((e) => this.end(e.message)); // not awaited: keep answering the peer while a dialog is open
    } else if (m.login_response) {
      const r = m.login_response;
      if (r.error) {
        if (/password/i.test(r.error) && !/access/i.test(r.error)) {
          this.storedHash = null;
          this.o.password = '';
          this.o.hash = '';
          this.login(czech(r.error)).catch((e) => this.end(e.message));
        } else if (/2FA/i.test(r.error)) {
          const code = await this.ui.need2fa();
          if (!code) return this.end('Připojení zrušeno.');
          this.send({ auth_2fa: { code } });
        } else {
          this.end(czech(r.error));
        }
      } else if (r.peer_info) {
        this.onPeerInfo(r.peer_info);
      }
    } else if (m.video_frame) {
      this.onVideo(m.video_frame);
    } else if (m.test_delay) {
      if (!m.test_delay.from_client) { this.stats.delay = m.test_delay.last_delay || 0; this.send({ test_delay: m.test_delay }); }
    } else if (m.cursor_data) {
      this.onCursorData(m.cursor_data);
    } else if (m.cursor_id != null) {
      clearTimeout(this.cursorTimer);
      this.cursorBurst = 0;
      const c = this.cursors.get(String(m.cursor_id));
      // unknown id: better the normal arrow than a stale shape
      if (c) this.ui.cursor(c.url, c.hotx, c.hoty); else this.ui.cursor(null);
    } else if (m.clipboard) {
      this.onClipboard(m.clipboard);
    } else if (m.multi_clipboards) {
      const t = m.multi_clipboards.clipboards.find((c) => !c.format);
      if (t) this.onClipboard(t);
    } else if (m.audio_frame) {
      this.onAudio(m.audio_frame.data);
    } else if (m.misc) {
      this.onMisc(m.misc);
    } else if (m.message_box) {
      const b = m.message_box;
      if (/error/i.test(b.msgtype) && !this.peer) this.end(czech(b.text || b.title));
      else this.ui.message(czech(b.title), czech(b.text), b.msgtype);
    } else if (m.peer_info) {
      this.onPeerInfo(m.peer_info);
    }
  }

  async login(errorText) {
    let pwHash = null; // sha256(password + salt)
    if (!errorText && this.o.hash) {
      try { pwHash = fromB64(this.o.hash); } catch { pwHash = null; }
    }
    if (!pwHash && !errorText && this.o.password) pwHash = sha256(this.o.password, this.hash.salt);
    if (pwHash) return this.sendLogin(pwHash, false);
    if (!errorText && this.o.mode === 'ask') return this.requestApproval();
    return this.askPassword(errorText);
  }

  // Shows the password dialog; the person can type the password or ask the remote side to accept instead.
  async askPassword(errorText = '') {
    if (this.ended || this.peer) return;
    this.ui.status('Zadejte heslo vzdáleného počítače');
    const r = await this.ui.needPassword(errorText || '');
    if (this.ended || this.peer) return;
    if (!r) return this.end('Připojení zrušeno.');
    if (r.ask || !r.password) return this.requestApproval();
    return this.sendLogin(sha256(r.password, this.hash.salt), !!r.remember);
  }

  // Login without a password: RustDesk on the other computer shows "accept / dismiss" to its user.
  requestApproval() {
    this.waitingApproval = true;
    this.sendLogin(null, false);
    if (this.ui.waitApproval) this.ui.waitApproval();
  }

  sendLogin(pwHash, remember) {
    this.lastHash = pwHash;
    this.rememberAsked = remember;
    this.ui.status(pwHash ? 'Přihlašuji…' : 'Čekám, až uživatel vzdáleného počítače připojení přijme…');
    const password = pwHash ? sha256(pwHash, this.hash.challenge) : new Uint8Array(0);
    this.send({
      login_request: {
        username: this.o.id, password, my_id: 'web', my_name: this.o.myName || 'Webový klient',
        option: this.optionMessage(), video_ack_required: true, session_id: Math.floor(Math.random() * 2 ** 40), version: VERSION, my_platform: 'Web',
      },
    });
  }

  optionMessage() {
    const s = this.o.support || {};
    const q = { low: 2, balanced: 3, best: 4 }[this.o.quality || 'balanced'];
    return {
      image_quality: q,
      disable_audio: this.muted ? 2 : 0,
      supported_decoding: {
        ability_vp9: s.vp9s ? 1 : 0, ability_vp8: s.vp8s ? 1 : 0, ability_av1: s.av1s ? 1 : 0, ability_h264: s.h264s ? 1 : 0, ability_h265: s.h265s ? 1 : 0,
        prefer: { vp9: 1, h264: 2, h265: 3, vp8: 4, av1: 5 }[this.o.codec] || 0,
      },
    };
  }

  onPeerInfo(pi) {
    this.peer = pi;
    if (this.lastHash && this.rememberAsked) this.ui.passwordOk(toB64(this.lastHash));
    if (!pi.displays.length) return this.end('Vzdálený počítač nemá žádnou obrazovku.');
    const d = pi.displays[pi.current_display] || pi.displays[0];
    this.setDisplay({ index: pi.current_display || 0, ...d });
    this.ui.peerInfo(pi);
    this.ui.status('Připojeno, čekám na obraz…', 'ok');
  }

  setDisplay(d) {
    this.display = { index: d.index ?? d.display ?? 0, x: d.x || 0, y: d.y || 0, width: d.width, height: d.height, cursor_embedded: !!d.cursor_embedded };
    this.resetDecoder();
    this.ui.display(this.display);
  }

  resetDecoder() {
    if (this.decoder && this.decoder.state !== 'closed') try { this.decoder.close(); } catch { /* closed */ }
    this.decoder = null;
    this.codec = null;
    this.waitKey = true;
  }

  onVideo(vf) {
    const kind = Object.keys(CODECS).find((k) => vf[k]);
    if (!kind) {
      if (vf.rgb || vf.yuv) this.end('Vzdálený počítač posílá obraz ve formátu, který prohlížeč neumí. Zkuste novější RustDesk.');
      return;
    }
    if (typeof VideoDecoder === 'undefined') return this.end('Tento prohlížeč neumí dekódovat video (WebCodecs). Použijte aktuální Chrome, Edge, Firefox nebo Safari a připojení přes HTTPS.');
    if (this.codec !== kind || !this.decoder || this.decoder.state === 'closed') {
      this.resetDecoder();
      this.codec = kind;
      this.decoder = new VideoDecoder({
        output: (frame) => { this.ui.frame(frame); },
        error: (e) => { console.warn('decoder error', e); this.resetDecoder(); this.send({ misc: { refresh_video: true } }); },
      });
      this.decoder.configure({ codec: CODECS[kind], optimizeForLatency: true, hardwareAcceleration: 'no-preference' });
    }
    for (const f of vf[kind].frames) {
      if (this.waitKey && !f.key) continue;
      this.waitKey = false;
      this.stats.frames++;
      this.stats.bytes += f.data.length;
      try {
        this.decoder.decode(new EncodedVideoChunk({ type: f.key ? 'key' : 'delta', timestamp: (f.pts || this.stats.frames) * 1000, data: f.data }));
      } catch (e) {
        console.warn(e);
        this.resetDecoder();
        this.send({ misc: { refresh_video: true } });
        break;
      }
    }
    if (this.waitKey) this.send({ misc: { refresh_video: true } });
    this.send({ misc: { video_received: true } });
    const now = performance.now();
    if (now - this.stats.since > 1000) {
      this.stats.fps = Math.round((this.stats.frames * 1000) / (now - this.stats.since));
      this.stats.kbps = Math.round((this.stats.bytes * 8) / (now - this.stats.since));
      this.stats.frames = 0; this.stats.bytes = 0; this.stats.since = now;
    }
  }

  onCursorData(cd) {
    try {
      const rgba = zstd(cd.colors);
      if (!cd.width || !cd.height || rgba.length < cd.width * cd.height * 4) return;
      const c = document.createElement('canvas');
      c.width = cd.width; c.height = cd.height;
      c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, cd.width * cd.height * 4), cd.width, cd.height), 0, 0);
      const cur = { url: c.toDataURL(), hotx: Math.max(0, Math.min(cd.width - 1, cd.hotx || 0)), hoty: Math.max(0, Math.min(cd.height - 1, cd.hoty || 0)) };
      this.cursors.set(String(cd.id), cur);
      // Right after connecting the remote side sends every cursor shape it has cached, one after
      // another; the last of them is not the current one (that is how a "resize" cursor got stuck).
      // A single cursor_data on its own is a new shape that is on screen now, so show it; a burst
      // only fills the cache and the arrow stays until the next cursor_id.
      const now = performance.now();
      if (!this.cursorSince) this.cursorSince = now;
      if (now - this.cursorSince > 3000) { this.ui.cursor(cur.url, cur.hotx, cur.hoty); return; }
      this.cursorBurst = (this.cursorBurst || 0) + 1;
      clearTimeout(this.cursorTimer);
      this.cursorTimer = setTimeout(() => {
        if (this.cursorBurst === 1) this.ui.cursor(cur.url, cur.hotx, cur.hoty);
        this.cursorBurst = 0;
      }, 120);
    } catch (e) { console.warn('cursor', e); }
  }

  onClipboard(cb) {
    try {
      const content = cb.compress ? zstd(cb.content) : cb.content;
      if (cb.format && cb.format !== 0) return;
      this.ui.clipboard(td.decode(content));
    } catch (e) { console.warn('clipboard', e); }
  }

  onMisc(m) {
    if (m.audio_format) this.initAudio(m.audio_format);
    else if (m.chat_message) this.ui.chat(m.chat_message.text);
    else if (m.switch_display) this.setDisplay({ ...m.switch_display, index: m.switch_display.display });
    else if (m.close_reason) this.end(czech(m.close_reason));
    else if (m.permission_info) {
      const p = m.permission_info;
      const name = { 0: 'Klávesnice a myš', 2: 'Schránka', 3: 'Zvuk' }[p.permission || 0];
      if (name) this.ui.message(name, p.enabled ? 'povoleno druhou stranou' : 'zakázáno druhou stranou', 'info');
    }
  }

  // ---- audio (Opus) ----
  initAudio(fmt) {
    this.closeAudio();
    if (typeof AudioDecoder === 'undefined' || !fmt.sample_rate) return;
    try {
      const ctx = new AudioContext({ sampleRate: fmt.sample_rate });
      const a = { ctx, at: 0, rate: fmt.sample_rate, ch: fmt.channels || 2, ts: 0 };
      a.dec = new AudioDecoder({
        output: (data) => {
          if (this.muted) { data.close(); return; }
          const buf = ctx.createBuffer(data.numberOfChannels, data.numberOfFrames, data.sampleRate);
          for (let c = 0; c < data.numberOfChannels; c++) {
            const arr = new Float32Array(data.numberOfFrames);
            data.copyTo(arr, { planeIndex: c, format: 'f32-planar' });
            buf.copyToChannel(arr, c);
          }
          data.close();
          const src = ctx.createBufferSource();
          src.buffer = buf;
          src.connect(ctx.destination);
          const now = ctx.currentTime;
          if (a.at < now || a.at > now + 0.5) a.at = now + 0.05;
          src.start(a.at);
          a.at += buf.duration;
        },
        error: (e) => console.warn('audio', e),
      });
      a.dec.configure({ codec: 'opus', sampleRate: fmt.sample_rate, numberOfChannels: a.ch });
      this.audio = a;
    } catch (e) { console.warn('audio init', e); }
  }
  onAudio(data) {
    const a = this.audio;
    if (!a || this.muted || a.dec.state !== 'configured') return;
    if (a.ctx.state === 'suspended') a.ctx.resume().catch(() => {});
    a.ts += 20000;
    try { a.dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: a.ts, data })); } catch { /* skip bad packet */ }
  }
  closeAudio() {
    if (!this.audio) return;
    try { this.audio.dec.close(); } catch { /* closed */ }
    try { this.audio.ctx.close(); } catch { /* closed */ }
    this.audio = null;
  }
  setMuted(m) {
    this.muted = m;
    this.send({ misc: { option: { disable_audio: m ? 2 : 1 } } });
    if (this.audio && !m) this.audio.ctx.resume().catch(() => {});
  }

  // ---- input ----
  mods(e) {
    const out = [];
    if (!e) return out;
    if (e.altKey) out.push(ControlKey.Alt);
    if (e.ctrlKey) out.push(ControlKey.Control);
    if (e.shiftKey) out.push(ControlKey.Shift);
    if (e.metaKey) out.push(ControlKey.Meta);
    return out;
  }
  mouse(type, button, x, y, e, delta) {
    if (this.o.viewOnly || !this.display) return;
    const d = this.display;
    const mask = type === MOUSE.WHEEL ? MOUSE.WHEEL : ((BTN[button] || 0) << 3) | type;
    if (type === MOUSE.WHEEL) {
      this.send({ mouse_event: { mask, x: delta.x, y: delta.y, modifiers: this.mods(e) } });
      return;
    }
    this.send({ mouse_event: { mask, x: Math.round(d.x + x), y: Math.round(d.y + y), modifiers: this.mods(e) } });
  }
  key(ev) { if (!this.o.viewOnly) this.send({ key_event: { mode: 0, ...ev } }); }
  typeText(text) { if (!this.o.viewOnly && text) this.send({ key_event: { mode: 0, seq: text } }); }
  sendClipboard(text) { if (!this.o.viewOnly) this.send({ clipboard: { content: te.encode(text), format: 0 } }); }
  ctrlAltDel() {
    if (this.peer && this.peer.platform === 'Windows') this.key({ control_key: ControlKey.CtrlAltDel, down: true });
    else { this.key({ control_key: ControlKey.Delete, down: true, modifiers: [ControlKey.Alt, ControlKey.Control] }); this.key({ control_key: ControlKey.Delete, down: false, modifiers: [ControlKey.Alt, ControlKey.Control] }); }
  }
  lockScreen() { this.key({ control_key: ControlKey.LockScreen, down: true }); }
  pressKey(ck, modifiers = []) { this.key({ control_key: ck, down: true, modifiers }); this.key({ control_key: ck, down: false, modifiers }); }
  chat(text) { this.send({ misc: { chat_message: { text } } }); }
  switchDisplay(i) { this.send({ misc: { switch_display: { display: i } } }); }
  refresh() { this.resetDecoder(); this.send({ misc: { refresh_video: true } }); }
  setQuality(q) { this.o.quality = q; this.send({ misc: { option: { image_quality: { low: 2, balanced: 3, best: 4 }[q] } } }); }
  blockInput(on) { this.send({ misc: { option: { block_input: on ? 2 : 1 } } }); }
  restart() { this.send({ misc: { restart_remote_device: true } }); }

  end(reason) {
    if (this.ended) return;
    this.ended = true;
    this.resetDecoder();
    this.closeAudio();
    if (this.sock) this.sock.close();
    this.ui.closed(reason || 'Spojení ukončeno.');
  }
}

export { MOUSE, ControlKey };
