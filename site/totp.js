// Six-digit codes from an authenticator app (RFC 6238), and the QR code that sets the app up.
const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function newSecret() { return b32(crypto.getRandomValues(new Uint8Array(20))); }
export function b32(bytes) { let bits = ''; for (const b of bytes) bits += b.toString(2).padStart(8, '0'); return (bits.match(/.{1,5}/g) || []).map((x) => A[parseInt(x.padEnd(5, '0'), 2)]).join(''); }
export function unb32(s) { const bits = [...s.toUpperCase().replace(/[^A-Z2-7]/g, '')].map((c) => A.indexOf(c).toString(2).padStart(5, '0')).join(''); return Uint8Array.from(bits.match(/.{8}/g) || [], (x) => parseInt(x, 2)); }
export async function codeAt(secret, ms) {
  const k = await crypto.subtle.importKey('raw', unb32(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']), msg = new DataView(new ArrayBuffer(8)), step = Math.floor(ms / 30_000);
  msg.setUint32(0, Math.floor(step / 2 ** 32)); msg.setUint32(4, step >>> 0);
  const d = new DataView(await crypto.subtle.sign('HMAC', k, msg.buffer)), at = d.getUint8(19) & 15;
  return String((d.getUint32(at) & 0x7fffffff) % 1e6).padStart(6, '0');
}
// One step either side allows for a phone clock that is slightly off.
export async function checkCode(secret, code, now = Date.now()) {
  const c = String(code).replace(/\s/g, ''); let ok = false;
  for (const n of [-1, 0, 1]) if (await codeAt(secret, now + n * 30_000) === c) ok = true;
  return ok;
}
export const setupLink = (secret) => `otpauth://totp/PTPL%20Command%20Centre?secret=${secret}&issuer=PTPL`;

// A QR code of one fixed size: version 5, low correction, up to 106 bytes. Returns rows of true (dark) and false.
export function qr(text) {
  const src = new TextEncoder().encode(text), N = 37, KEEP = 108, EC = 26; if (src.length > 106) throw new Error('Too long for this QR code');
  let bits = '0100' + src.length.toString(2).padStart(8, '0') + [...src].map((b) => b.toString(2).padStart(8, '0')).join('') + '0000';
  bits = bits.slice(0, KEEP * 8); while (bits.length % 8) bits += '0';
  const data = bits.match(/.{8}/g).map((x) => parseInt(x, 2)); for (let i = 0; data.length < KEEP; i++) data.push(i % 2 ? 0x11 : 0xec);
  const mul = (x, y) => { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; } return z; };
  const gen = Array(EC).fill(0); gen[EC - 1] = 1; for (let i = 0, root = 1; i < EC; i++, root = mul(root, 2)) for (let j = 0; j < EC; j++) { gen[j] = mul(gen[j], root); if (j + 1 < EC) gen[j] ^= gen[j + 1]; }
  const rem = Array(EC).fill(0); for (const b of data) { const f = b ^ rem.shift(); rem.push(0); gen.forEach((g, i) => { rem[i] ^= mul(g, f); }); }
  const m = Array.from({ length: N }, () => Array(N).fill(false)), fixed = m.map((r) => r.slice()), put = (x, y, v) => { if (x >= 0 && y >= 0 && x < N && y < N) { m[y][x] = v; fixed[y][x] = true; } };
  for (let i = 0; i < N; i++) { put(6, i, i % 2 === 0); put(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [N - 4, 3], [3, N - 4]]) for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const d = Math.max(Math.abs(x), Math.abs(y)); put(cx + x, cy + y, d !== 2 && d !== 4); }
  for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) put(30 + x, 30 + y, Math.max(Math.abs(x), Math.abs(y)) !== 1);
  const f = (i) => ((0x77c4 >>> i) & 1) === 1; // low correction, mask 0
  for (let i = 0; i < 6; i++) put(8, i, f(i)); put(8, 7, f(6)); put(8, 8, f(7)); put(7, 8, f(8)); for (let i = 9; i < 15; i++) put(14 - i, 8, f(i));
  for (let i = 0; i < 8; i++) put(N - 1 - i, 8, f(i)); for (let i = 8; i < 15; i++) put(8, N - 15 + i, f(i)); put(8, N - 8, true);
  const all = [...data, ...rem]; let n = 0;
  for (let right = N - 1; right >= 1; right -= 2) { if (right === 6) right = 5; for (let v = 0; v < N; v++) for (let j = 0; j < 2; j++) {
    const x = right - j, y = ((right + 1) & 2) === 0 ? N - 1 - v : v; if (fixed[y][x]) continue;
    m[y][x] = (n < all.length * 8 && ((all[n >>> 3] >>> (7 - (n & 7))) & 1) === 1) !== ((x + y) % 2 === 0); n++;
  } }
  return m;
}
export const qrPath = (rows) => rows.map((r, y) => r.map((on, x) => on ? `M${x} ${y}h1v1h-1z` : '').join('')).join('');
