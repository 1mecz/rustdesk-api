// Minimal protobuf (proto3) encoder/decoder driven by a small schema.
// Field numbers follow RustDesk's public protocol description (rendezvous.proto, message.proto).
// Schema: { Type: { field: [number, kind, repeated?] } }, kind = scalar name, 'enum', or another Type.

const S = {
  // ---- rendezvous ----
  RendezvousMessage: { punch_hole_request: [8, 'PunchHoleRequest'], punch_hole_response: [11, 'PunchHoleResponse'], request_relay: [18, 'RequestRelay'], relay_response: [19, 'RelayResponse'] },
  PunchHoleRequest: { id: [1, 'string'], nat_type: [2, 'enum'], licence_key: [3, 'string'], conn_type: [4, 'enum'], token: [5, 'string'], version: [6, 'string'], force_relay: [8, 'bool'] },
  PunchHoleResponse: { socket_addr: [1, 'bytes'], pk: [2, 'bytes'], failure: [3, 'enum'], relay_server: [4, 'string'], nat_type: [5, 'enum'], is_local: [6, 'bool'], other_failure: [7, 'string'], feedback: [8, 'int32'] },
  RequestRelay: { id: [1, 'string'], uuid: [2, 'string'], socket_addr: [3, 'bytes'], relay_server: [4, 'string'], secure: [5, 'bool'], licence_key: [6, 'string'], conn_type: [7, 'enum'], token: [8, 'string'] },
  RelayResponse: { socket_addr: [1, 'bytes'], uuid: [2, 'string'], relay_server: [3, 'string'], id: [4, 'string'], pk: [5, 'bytes'], refuse_reason: [6, 'string'], version: [7, 'string'], feedback: [9, 'int32'] },
  IdPk: { id: [1, 'string'], pk: [2, 'bytes'] },

  // ---- session messages ----
  Message: {
    signed_id: [3, 'SignedId'], public_key: [4, 'PublicKey'], test_delay: [5, 'TestDelay'], video_frame: [6, 'VideoFrame'],
    login_request: [7, 'LoginRequest'], login_response: [8, 'LoginResponse'], hash: [9, 'Hash'], mouse_event: [10, 'MouseEvent'],
    audio_frame: [11, 'AudioFrame'], cursor_data: [12, 'CursorData'], cursor_position: [13, 'CursorPosition'], cursor_id: [14, 'uint64'],
    key_event: [15, 'KeyEvent'], clipboard: [16, 'Clipboard'], misc: [19, 'Misc'], message_box: [21, 'MessageBox'], peer_info: [25, 'PeerInfo'],
    auth_2fa: [27, 'Auth2FA'], multi_clipboards: [28, 'MultiClipboards'],
  },
  SignedId: { id: [1, 'bytes'] },
  PublicKey: { asymmetric_value: [1, 'bytes'], symmetric_value: [2, 'bytes'], kx_version: [3, 'uint32'] },
  TestDelay: { time: [1, 'int64'], from_client: [2, 'bool'], last_delay: [3, 'uint32'], target_bitrate: [4, 'uint32'] },
  VideoFrame: { vp9s: [6, 'EncodedVideoFrames'], rgb: [7, 'Empty'], yuv: [8, 'Empty'], h264s: [10, 'EncodedVideoFrames'], h265s: [11, 'EncodedVideoFrames'], vp8s: [12, 'EncodedVideoFrames'], av1s: [13, 'EncodedVideoFrames'], display: [14, 'int32'] },
  EncodedVideoFrames: { frames: [1, 'EncodedVideoFrame', true] },
  EncodedVideoFrame: { data: [1, 'bytes'], key: [2, 'bool'], pts: [3, 'int64'] },
  Empty: {},
  LoginRequest: { username: [1, 'string'], password: [2, 'bytes'], my_id: [4, 'string'], my_name: [5, 'string'], option: [6, 'OptionMessage'], video_ack_required: [9, 'bool'], session_id: [10, 'uint64'], version: [11, 'string'], my_platform: [13, 'string'] },
  LoginResponse: { error: [1, 'string'], peer_info: [2, 'PeerInfo'], enable_trusted_devices: [3, 'bool'] },
  PeerInfo: { username: [1, 'string'], hostname: [2, 'string'], platform: [3, 'string'], displays: [4, 'DisplayInfo', true], current_display: [5, 'int32'], sas_enabled: [6, 'bool'], version: [7, 'string'], encoding: [10, 'SupportedEncoding'], platform_additions: [12, 'string'] },
  DisplayInfo: { x: [1, 'sint32'], y: [2, 'sint32'], width: [3, 'int32'], height: [4, 'int32'], name: [5, 'string'], online: [6, 'bool'], cursor_embedded: [7, 'bool'], original_resolution: [8, 'Resolution'], scale: [9, 'double'] },
  Resolution: { width: [1, 'int32'], height: [2, 'int32'] },
  SupportedEncoding: { h264: [1, 'bool'], h265: [2, 'bool'], vp8: [3, 'bool'], av1: [4, 'bool'] },
  Hash: { salt: [1, 'string'], challenge: [2, 'string'] },
  MouseEvent: { mask: [1, 'int32'], x: [2, 'sint32'], y: [3, 'sint32'], modifiers: [4, 'enum', true] },
  AudioFrame: { data: [1, 'bytes'] },
  CursorData: { id: [1, 'uint64'], hotx: [2, 'sint32'], hoty: [3, 'sint32'], width: [4, 'int32'], height: [5, 'int32'], colors: [6, 'bytes'] },
  CursorPosition: { x: [1, 'sint32'], y: [2, 'sint32'] },
  KeyEvent: { down: [1, 'bool'], press: [2, 'bool'], control_key: [3, 'enum'], chr: [4, 'uint32'], unicode: [5, 'uint32'], seq: [6, 'string'], modifiers: [8, 'enum', true], mode: [9, 'enum'] },
  Clipboard: { compress: [1, 'bool'], content: [2, 'bytes'], width: [3, 'int32'], height: [4, 'int32'], format: [5, 'enum'] },
  MultiClipboards: { clipboards: [1, 'Clipboard', true] },
  MessageBox: { msgtype: [1, 'string'], title: [2, 'string'], text: [3, 'string'], link: [4, 'string'] },
  Auth2FA: { code: [1, 'string'] },
  Misc: {
    chat_message: [4, 'ChatMessage'], switch_display: [5, 'SwitchDisplay'], permission_info: [6, 'PermissionInfo'], option: [7, 'OptionMessage'],
    audio_format: [8, 'AudioFormat'], close_reason: [9, 'string'], refresh_video: [10, 'bool'], video_received: [12, 'bool'],
    restart_remote_device: [14, 'bool'], refresh_video_display: [31, 'int32'],
  },
  ChatMessage: { text: [1, 'string'] },
  SwitchDisplay: { display: [1, 'int32'], x: [2, 'sint32'], y: [3, 'sint32'], width: [4, 'int32'], height: [5, 'int32'], cursor_embedded: [6, 'bool'], original_resolution: [8, 'Resolution'] },
  PermissionInfo: { permission: [1, 'enum'], enabled: [2, 'bool'] },
  AudioFormat: { sample_rate: [1, 'uint32'], channels: [2, 'uint32'] },
  OptionMessage: {
    image_quality: [1, 'enum'], lock_after_session_end: [2, 'enum'], show_remote_cursor: [3, 'enum'], privacy_mode: [4, 'enum'], block_input: [5, 'enum'],
    custom_image_quality: [6, 'int32'], disable_audio: [7, 'enum'], disable_clipboard: [8, 'enum'], enable_file_transfer: [9, 'enum'],
    supported_decoding: [10, 'SupportedDecoding'], custom_fps: [11, 'int32'], disable_keyboard: [12, 'enum'],
  },
  SupportedDecoding: { ability_vp9: [1, 'int32'], ability_h264: [2, 'int32'], ability_h265: [3, 'int32'], prefer: [4, 'enum'], ability_vp8: [5, 'int32'], ability_av1: [6, 'int32'], prefer_chroma: [8, 'enum'] },
};

export const ControlKey = {
  Alt: 1, Backspace: 2, CapsLock: 3, Control: 4, Delete: 5, DownArrow: 6, End: 7, Escape: 8,
  F1: 9, F10: 10, F11: 11, F12: 12, F2: 13, F3: 14, F4: 15, F5: 16, F6: 17, F7: 18, F8: 19, F9: 20,
  Home: 21, LeftArrow: 22, Meta: 23, PageDown: 25, PageUp: 26, Return: 27, RightArrow: 28, Shift: 29, Space: 30, Tab: 31, UpArrow: 32,
  Numpad0: 33, Numpad1: 34, Numpad2: 35, Numpad3: 36, Numpad4: 37, Numpad5: 38, Numpad6: 39, Numpad7: 40, Numpad8: 41, Numpad9: 42,
  Pause: 46, Snapshot: 57, Insert: 58, Scroll: 62, NumLock: 63, RWin: 64, Apps: 65, Multiply: 66, Add: 67, Subtract: 68, Decimal: 69, Divide: 70,
  NumpadEnter: 72, RShift: 73, RControl: 74, RAlt: 75, VolumeMute: 76, VolumeUp: 77, VolumeDown: 78, CtrlAltDel: 100, LockScreen: 101,
};

const WIRE = { int32: 0, int64: 0, uint32: 0, uint64: 0, sint32: 0, sint64: 0, bool: 0, enum: 0, string: 2, bytes: 2, double: 1, float: 5 };
const te = new TextEncoder();
const td = new TextDecoder();

class Writer {
  constructor() { this.buf = new Uint8Array(64); this.len = 0; }
  ensure(n) {
    if (this.len + n <= this.buf.length) return;
    let cap = this.buf.length * 2;
    while (cap < this.len + n) cap *= 2;
    const b = new Uint8Array(cap);
    b.set(this.buf.subarray(0, this.len));
    this.buf = b;
  }
  byte(b) { this.ensure(1); this.buf[this.len++] = b; }
  varint(v) {
    // v: non-negative Number up to 2^53, or BigInt for full 64-bit
    if (typeof v === 'bigint') {
      v = BigInt.asUintN(64, v);
      while (v > 127n) { this.byte(Number(v & 127n) | 128); v >>= 7n; }
      this.byte(Number(v));
      return;
    }
    while (v > 127) { this.byte((v % 128) | 128); v = Math.floor(v / 128); }
    this.byte(v);
  }
  bytes(b) { this.varint(b.length); this.ensure(b.length); this.buf.set(b, this.len); this.len += b.length; }
  finish() { return this.buf.slice(0, this.len); }
}

function writeScalar(w, kind, v) {
  switch (kind) {
    case 'string': w.bytes(te.encode(String(v))); break;
    case 'bytes': w.bytes(v instanceof Uint8Array ? v : new Uint8Array(v)); break;
    case 'bool': w.varint(v ? 1 : 0); break;
    case 'sint32': case 'sint64': { const n = Math.trunc(Number(v)); w.varint(n >= 0 ? n * 2 : -n * 2 - 1); break; }
    case 'double': { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v, true); w.ensure(8); w.buf.set(b, w.len); w.len += 8; break; }
    case 'float': { const b = new Uint8Array(4); new DataView(b.buffer).setFloat32(0, v, true); w.ensure(4); w.buf.set(b, w.len); w.len += 4; break; }
    default: { const n = typeof v === 'bigint' ? v : Math.trunc(Number(v)); w.varint(n < 0 ? BigInt(n) : n); }
  }
}

const isDefault = (kind, v) => v === undefined || v === null || (kind === 'string' && v === '') || (kind === 'bool' && v === false) || (kind === 'bytes' && v.length === 0) || (WIRE[kind] !== undefined && kind !== 'string' && kind !== 'bytes' && kind !== 'bool' && Number(v) === 0);

export function encode(type, obj) {
  const w = new Writer();
  encodeInto(w, type, obj || {});
  return w.finish();
}

function encodeInto(w, type, obj) {
  const fields = S[type];
  if (!fields) throw new Error('Unknown type ' + type);
  for (const [name, [no, kind, repeated]] of Object.entries(fields)) {
    const v = obj[name];
    if (v === undefined || v === null) continue;
    if (S[kind]) {
      for (const item of repeated ? v : [v]) {
        w.varint(no * 8 + 2);
        const sub = new Writer();
        encodeInto(sub, kind, item);
        w.bytes(sub.finish());
      }
      continue;
    }
    if (repeated) {
      if (!v.length) continue;
      if (kind === 'string' || kind === 'bytes') { for (const item of v) { w.varint(no * 8 + 2); writeScalar(w, kind, item); } continue; }
      const sub = new Writer();
      for (const item of v) writeScalar(sub, kind, item);
      w.varint(no * 8 + 2);
      w.bytes(sub.finish());
      continue;
    }
    if (isDefault(kind, v)) continue;
    w.varint(no * 8 + WIRE[kind]);
    writeScalar(w, kind, v);
  }
}

class Reader {
  constructor(buf) { this.buf = buf; this.pos = 0; }
  varint() {
    let result = 0, mul = 1, b;
    do {
      if (this.pos >= this.buf.length) throw new Error('truncated varint');
      b = this.buf[this.pos++];
      result += (b & 127) * mul;
      mul *= 128;
    } while (b & 128);
    return result;
  }
  // exact 64-bit value (cursor ids are hashes, a Number would round them and mix cursors up)
  varintBig() {
    let result = 0n, shift = 0n, b;
    do {
      if (this.pos >= this.buf.length) throw new Error('truncated varint');
      b = this.buf[this.pos++];
      result |= BigInt(b & 127) << shift;
      shift += 7n;
    } while (b & 128);
    return result <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(result) : result;
  }
  bytes() { const n = this.varint(); const out = this.buf.subarray(this.pos, this.pos + n); this.pos += n; return out; }
  skip(wire) {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) { const n = this.varint(); this.pos += n; }
    else if (wire === 5) this.pos += 4;
    else throw new Error('bad wire type ' + wire);
  }
}

function readScalar(r, kind) {
  switch (kind) {
    case 'string': return td.decode(r.bytes());
    case 'bytes': return r.bytes().slice();
    case 'bool': return r.varint() !== 0;
    case 'uint64': return r.varintBig();
    case 'sint32': case 'sint64': { const n = r.varint(); return n % 2 ? -(n + 1) / 2 : n / 2; }
    case 'int32': { const n = r.varint(); return n > 0x7fffffff ? n - 2 ** 64 : n; }
    case 'double': { const v = new DataView(r.buf.buffer, r.buf.byteOffset + r.pos, 8).getFloat64(0, true); r.pos += 8; return v; }
    case 'float': { const v = new DataView(r.buf.buffer, r.buf.byteOffset + r.pos, 4).getFloat32(0, true); r.pos += 4; return v; }
    default: return r.varint();
  }
}

export function decode(type, buf) {
  const fields = S[type];
  const byNo = new Map(Object.entries(fields).map(([name, d]) => [d[0], [name, ...d.slice(1)]]));
  const r = new Reader(buf);
  const out = {};
  for (const [name, [, kind, repeated]] of Object.entries(fields)) if (repeated) out[name] = [];
  while (r.pos < buf.length) {
    const tag = r.varint();
    const no = Math.floor(tag / 8), wire = tag & 7;
    const d = byNo.get(no);
    if (!d) { r.skip(wire); continue; }
    const [name, kind, repeated] = d;
    const want = S[kind] ? 2 : WIRE[kind];
    if (wire !== want && !(repeated && wire === 2)) { r.skip(wire); continue; } // unexpected encoding: ignore the field
    if (S[kind]) {
      const v = decode(kind, r.bytes());
      if (repeated) out[name].push(v); else out[name] = v;
    } else if (repeated && wire === 2 && kind !== 'string' && kind !== 'bytes') {
      const sub = new Reader(r.bytes());
      while (sub.pos < sub.buf.length) out[name].push(readScalar(sub, kind));
    } else {
      const v = readScalar(r, kind);
      if (repeated) out[name].push(v); else out[name] = v;
    }
  }
  return out;
}
