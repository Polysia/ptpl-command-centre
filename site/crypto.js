// AES-256-GCM with a PBKDF2-SHA256 key. Used unchanged by the browser and by the Node scripts.
const ITER = 600_000;
const enc = new TextEncoder(), dec = new TextDecoder();
export const b64 = (buf) => {
  const u = new Uint8Array(buf); let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
export const unb64 = (s) => Uint8Array.from(atob(s.replace(/\s/g, '')), (c) => c.charCodeAt(0));

async function key(pass, salt, iterations) {
  const base = await crypto.subtle.importKey('raw', enc.encode(pass.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
// `label` is bound to the ciphertext, so one encrypted file cannot be swapped for another.
export async function seal(obj, pass, label) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(label) },
    await key(pass, salt, ITER), enc.encode(JSON.stringify(obj)));
  return { v: 1, iter: ITER, salt: b64(salt), iv: b64(iv), ct: b64(ct) };
}
export async function open(box, pass, label) {
  if (box?.v !== 1 || box.iter < ITER || box.iter > 5_000_000) throw new Error('Unsupported encrypted file');
  const k = await key(pass, unb64(box.salt), box.iter);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv), additionalData: enc.encode(label) }, k, unb64(box.ct));
  return JSON.parse(dec.decode(pt));
}
