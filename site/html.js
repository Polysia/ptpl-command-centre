// The only way pages are built. Every value put into `h` is escaped unless it came from another template.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const h = (t, ...v) => new Raw(t.reduce((o, s, i) => o + s + (i < v.length ? [v[i]].flat(3).map((x) => x instanceof Raw ? x.s : x === false || x == null ? '' : esc(x)).join('') : ''), ''));
const link = (u) => { try { const x = new URL(u); return x.protocol === 'https:' ? x.href : '#'; } catch { return '#'; } };
export const ext = (u, label, cls = '') => h`<a class="${cls}" href="${link(u)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
export const fmtDate = (d) => d ? new Date(String(d).length === 10 ? d + 'T00:00:00' : d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'No date';
export const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 2 ? 'just now' : m < 60 ? `${m} minutes ago` : m < 2880 ? `${Math.round(m / 60)} hours ago` : `${Math.round(m / 1440)} days ago`; };
