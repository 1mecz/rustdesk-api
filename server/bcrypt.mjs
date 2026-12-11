// bcrypt password check (no dependencies) - used only to accept passwords imported from
// lejianwen/rustdesk-api ($2a$/$2b$/$2y$ hashes). After a successful login the password is
// re-saved with scrypt, so bcrypt is needed only once per account.
// Blowfish's initial tables are the hexadecimal digits of pi; they are computed once here.

let INIT = null;

function piWords(count) {
  // pi * 16^(8*count) as a BigInt, from Machin's formula pi = 16 atan(1/5) - 4 atan(1/239)
  const digits = count * 8;
  const one = 1n << BigInt(digits * 4 + 64);
  const atanInv = (x) => {
    const X = BigInt(x);
    const x2 = X * X;
    let term = one / X;
    let sum = term;
    let k = 1n;
    let sign = -1n;
    while (term !== 0n) {
      term /= x2;
      sum += sign * (term / (2n * k + 1n));
      sign = -sign;
      k++;
    }
    return sum;
  };
  const pi = 16n * atanInv(5) - 4n * atanInv(239);
  const frac = (pi % one) >> 64n; // fractional part, digits*4 bits
  const hex = frac.toString(16).padStart(digits, '0');
  const out = new Uint32Array(count);
  for (let i = 0; i < count; i++) out[i] = parseInt(hex.slice(i * 8, i * 8 + 8), 16);
  return out;
}

function init() {
  if (!INIT) INIT = piWords(18 + 1024);
  return { P: INIT.slice(0, 18), S: INIT.slice(18) };
}

function encipher(st, lr, off) {
  const { P, S } = st;
  let L = lr[off], R = lr[off + 1];
  const F = (x) => ((((S[x >>> 24] + S[256 | ((x >>> 16) & 255)]) ^ S[512 | ((x >>> 8) & 255)]) + S[768 | (x & 255)]) >>> 0);
  L ^= P[0];
  for (let n = 1; n <= 16; n += 2) {
    R ^= F(L >>> 0) ^ P[n];
    L ^= F(R >>> 0) ^ P[n + 1];
  }
  lr[off] = (R ^ P[17]) >>> 0;
  lr[off + 1] = L >>> 0;
}

function streamWord(data, pos) {
  let w = 0;
  for (let i = 0; i < 4; i++) { w = (w << 8) | data[pos.p]; pos.p = (pos.p + 1) % data.length; }
  return w >>> 0;
}

function expand(st, salt, key) {
  const kp = { p: 0 }, sp = { p: 0 };
  for (let i = 0; i < 18; i++) st.P[i] = (st.P[i] ^ streamWord(key, kp)) >>> 0;
  const lr = new Uint32Array(2);
  for (let i = 0; i < 18; i += 2) {
    if (salt) { lr[0] ^= streamWord(salt, sp); lr[1] ^= streamWord(salt, sp); }
    encipher(st, lr, 0);
    st.P[i] = lr[0]; st.P[i + 1] = lr[1];
  }
  for (let i = 0; i < 1024; i += 2) {
    if (salt) { lr[0] ^= streamWord(salt, sp); lr[1] ^= streamWord(salt, sp); }
    encipher(st, lr, 0);
    st.S[i] = lr[0]; st.S[i + 1] = lr[1];
  }
}

const B64 = './ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
function b64decode(s, len) {
  const out = [];
  let i = 0;
  const v = (c) => B64.indexOf(c);
  while (out.length < len && i < s.length) {
    const c1 = v(s[i++]), c2 = v(s[i++]);
    out.push(((c1 << 2) | ((c2 & 0x30) >> 4)) & 255);
    if (out.length >= len || i >= s.length) break;
    const c3 = v(s[i++]);
    out.push((((c2 & 0x0f) << 4) | ((c3 & 0x3c) >> 2)) & 255);
    if (out.length >= len || i >= s.length) break;
    const c4 = v(s[i++]);
    out.push((((c3 & 0x03) << 6) | c4) & 255);
  }
  return Uint8Array.from(out);
}
function b64encode(d, len) {
  let s = '';
  let i = 0;
  while (i < len) {
    let c1 = d[i++];
    s += B64[(c1 >> 2) & 0x3f];
    c1 = (c1 & 0x03) << 4;
    if (i >= len) { s += B64[c1]; break; }
    let c2 = d[i++];
    c1 |= (c2 >> 4) & 0x0f;
    s += B64[c1];
    c1 = (c2 & 0x0f) << 2;
    if (i >= len) { s += B64[c1]; break; }
    c2 = d[i++];
    c1 |= (c2 >> 6) & 0x03;
    s += B64[c1] + B64[c2 & 0x3f];
  }
  return s;
}

export function bcryptHash(password, setting) {
  const m = /^\$(2[abxy]?)\$(\d\d)\$([./A-Za-z0-9]{22})/.exec(setting);
  if (!m) return null;
  const cost = Number(m[2]);
  if (cost < 4 || cost > 31) return null;
  const salt = b64decode(m[3], 16);
  const pw = Buffer.from(String(password), 'utf8');
  const key = new Uint8Array(Math.min(pw.length + 1, 72));
  key.set(pw.subarray(0, key.length));
  if (pw.length < 72) key[pw.length] = 0;
  const st = init();
  expand(st, salt, key);
  for (let i = 0, n = 2 ** cost; i < n; i++) { expand(st, null, key); expand(st, null, salt); }
  const ctext = new Uint32Array([0x4f727068, 0x65616e42, 0x65686f6c, 0x64657253, 0x63727944, 0x6f756274]); // "OrpheanBeholderScryDoubt"
  for (let i = 0; i < 64; i++) for (let j = 0; j < 6; j += 2) encipher(st, ctext, j);
  const bytes = new Uint8Array(24);
  for (let i = 0; i < 6; i++) { bytes[i * 4] = ctext[i] >>> 24; bytes[i * 4 + 1] = (ctext[i] >>> 16) & 255; bytes[i * 4 + 2] = (ctext[i] >>> 8) & 255; bytes[i * 4 + 3] = ctext[i] & 255; }
  return `$${m[1]}$${m[2]}$${m[3]}${b64encode(bytes, 23)}`;
}

export function bcryptVerify(password, hash) {
  const h = bcryptHash(password, String(hash));
  if (!h || h.length !== hash.length) return false;
  let diff = 0;
  for (let i = 0; i < h.length; i++) diff |= h.charCodeAt(i) ^ hash.charCodeAt(i);
  return diff === 0;
}
