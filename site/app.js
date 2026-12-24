import { seal, open, unb64 } from './crypto.js';
import { DAY, LISTS, SOURCES, live, daysUntil, inDays, isoDay, rollForward, money, mergeState, obligations, buildBrief, withClaude, keyList } from './brief.js';
import { h, ext, fmtDate, ago } from './html.js';
import { checklist, decisions, inVault, keyRow, mark, rate, search, searchIndex } from './ceo.js';
import { accountRisk, CONFIRM_DAYS, RULES_READ } from './account-risk.js';
import { checkCode, newSecret, qr, qrPath, setupLink } from './totp.js';
import { ceoPage, detailPanel, printPage, reviewPage } from './ceo-page.js';

const $ = (s, r = document) => r.querySelector(s);
if (/Mac|iP/.test(navigator.platform)) $('#findbtn kbd').textContent = '⌘ K';
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); return true; } catch { return false; } } };
const K = 'ptpl-cc.';
const lower = (t) => /^[A-Z]{2}/.test(t) ? t : t[0].toLowerCase() + t.slice(1);
const compact = (n) => new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

let pass = null, state = null, snap = {}, claude = null, plan = null, past = null, gh = null, held = null, wrong = 0, sha = null, vault = null, vaultPhrase = null, saving = Promise.resolve(), unsent = false;

// ---------- loading and saving ----------
async function file(name) { const r = await fetch(`data/${name}.enc.json`, { cache: 'no-store' }); return r.ok ? r.json() : null; }
const api = (path, opt = {}) => fetch(`https://api.github.com/repos/${gh.repo}/${path}`, { ...opt, cache: 'no-store', headers: { authorization: `Bearer ${gh.token}`, accept: 'application/vnd.github+json', ...(opt.body ? { 'content-type': 'application/json' } : {}) } });
let tokenEnds = null;
async function pullState() {
  const r = await api('contents/site/data/state.enc.json');
  if (!r.ok) throw new Error(r.status === 401 ? 'GitHub rejected the token. Add a new one in Setup.' : `GitHub answered with error ${r.status}.`);
  tokenEnds = r.headers.get('github-authentication-token-expiration')?.match(/^\d{4}-\d\d-\d\d/)?.[0] || tokenEnds;
  const j = await r.json(); sha = j.sha;
  return open(JSON.parse(new TextDecoder().decode(unb64(j.content))), pass, 'state');
}
function save() {
  saving = saving.then(async () => {
    store.set(K + 'state', JSON.stringify(await seal(state, pass, 'state')));
    if (!gh) { unsent = true; return syncLabel(); }
    syncLabel('Saving…');
    for (let i = 0; i < 3; i++) {
      if (i || !sha) state = mergeState(await pullState(), state);
      const body = JSON.stringify(await seal(state, pass, 'state'));
      const r = await api('contents/site/data/state.enc.json', { method: 'PUT', body: JSON.stringify({ message: 'Update records', content: btoa(body), sha }) });
      if (r.ok) { sha = (await r.json()).content.sha; unsent = false; return syncLabel(); }
      if (r.status !== 409 && r.status !== 422) throw new Error(r.status === 401 || r.status === 403 ? 'GitHub refused the save. The token needs Contents: read and write.' : `GitHub answered with error ${r.status}.`);
    }
    throw new Error('Someone else is saving at the same time. Try again.');
  }).catch((e) => { unsent = true; syncLabel(); toast(`Saved on this device only. ${e.message}`); });
  return saving;
}
function syncLabel(t) {
  const last = Math.max(0, ...Object.values(snap).map((s) => s?.at || 0));
  $('#sync').textContent = t || (unsent ? 'Changes are on this device only' : last ? `Synced ${ago(last)}` : 'Not synced yet');
}
async function unlock(p) {
  const box = await file('state');
  if (!box) throw new Error('No data found. Run "npm run setup" first.');
  let first; try { first = await open(box, p, 'state'); } catch { throw new Error('That passphrase does not open this Command Centre.'); }
  pass = p; state = first;
  const part = async (label, raw) => { try { return raw ? await open(typeof raw === 'string' ? JSON.parse(raw) : raw, pass, label) : null; } catch { return null; } };
  const [s, c, g, l, y, q, r] = await Promise.all([part('snapshot', await file('snapshot')), part('claude', await file('claude')), part('gh', store.get(K + 'gh')), part('state', store.get(K + 'state')), part('history', await file('history')), part('plan', await file('plan')), part('razorpay', await file('razorpay'))]);
  snap = s || {}; if (r) snap.razorpay = r; claude = c; past = y; plan = q; gh = g;
  if (gh) try { state = mergeState(state, await pullState()); } catch (e) { toast(e.message); }
  if (l) { const m = mergeState(state, l); unsent = LISTS.some((k) => (m[k] || []).some((x) => ((state[k] || []).find((y) => y.id === x.id)?.updatedAt || 0) < (x.updatedAt || 0))) || (l.goalsAt || 0) > (state.goalsAt || 0); state = m; if (unsent && gh) save(); }
}
// ---------- approved devices and phone codes ----------
// The site is public files, so this is a rule the page keeps. The encryption is what stops everyone else.
const phone = (st = state) => live(st?.settings).find((x) => x.id === 'lock');
const deviceId = () => { let d = store.get(K + 'device'); if (!d) { d = crypto.randomUUID(); store.set(K + 'device', d); } return d; };
const deviceName = () => `${/iPhone/.test(navigator.userAgent) ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android phone' : /Mac/.test(navigator.userAgent) ? 'Mac' : /Windows/.test(navigator.userAgent) ? 'Windows PC' : 'Computer'}, ${/Edg\//.test(navigator.userAgent) ? 'Edge' : /Firefox/.test(navigator.userAgent) ? 'Firefox' : /Chrome/.test(navigator.userAgent) ? 'Chrome' : 'Safari'}`;
const approved = (st) => !phone(st) || phone(st).devices.some((d) => d.id === deviceId());
const thisDevice = () => ({ id: deviceId(), name: deviceName(), at: isoDay(new Date()) });
async function codeOk(code, secret) { if (await checkCode(secret, code)) { wrong = 0; return true; } if (++wrong >= 5) lock(); return false; }
// Asks for the phone code, then runs `then`. Five wrong codes lock the site.
function withCode(why, then) {
  const p = phone(); if (!p) { toast('Set up your phone code first.'); return setupPhone(); }
  show(h`<form method="dialog"><h2>Code from your phone</h2><p class="soft">${why}</p><div><label for="f-code">6-digit code</label><input id="f-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required></div><p class="bad" id="cmsg" role="alert"></p><div class="row"><button type="button" data-x="close">Cancel</button><button class="primary" type="submit">Continue</button></div></form>`);
  $('#f-code').focus();
  $('#dlg form').onsubmit = async (e) => { e.preventDefault(); if (await codeOk($('#f-code').value, p.totp)) { shut(); then(); } else if ($('#cmsg')) { $('#cmsg').textContent = 'That code is not right. Wait for the next one and try again.'; $('#f-code').value = ''; $('#f-code').focus(); } };
}
function setupPhone() {
  const secret = newSecret();
  show(h`<form method="dialog"><h2>Connect your authenticator app</h2><p>On your phone, open Google Authenticator, Microsoft Authenticator or Apple Passwords, add an account, and scan this.</p><svg class="qr" viewBox="-4 -4 45 45" role="img" aria-label="QR code for your authenticator app"><rect x="-4" y="-4" width="45" height="45"/><path d="${qrPath(qr(setupLink(secret)))}"/></svg><p>Cannot scan? Type in this key: <code class="secret">${secret.match(/.{4}/g).join(' ')}</code></p><p class="warn">Save this key in your password manager now. It is the only way back in if you lose the phone, and it is not shown again.</p><div><label for="f-code">Code the app shows</label><input id="f-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required></div><p class="bad" id="cmsg" role="alert"></p><div class="row"><button type="button" data-x="close">Cancel</button><button class="primary" type="submit">Turn on</button></div></form>`);
  $('#dlg form').onsubmit = async (e) => { e.preventDefault(); if (!(await checkCode(secret, $('#f-code').value))) { $('#cmsg').textContent = 'That code does not match. Check that your phone sets its time automatically, then try the next code.'; return; } shut(); upsert('settings', { id: 'lock', totp: secret, devices: [...(phone()?.devices || []).filter((d) => d.id !== deviceId()), thisDevice()] }); toast(gh ? 'Phone code is on. New devices now need it' : 'Phone code is on. Turn on “Save changes for everyone” in Setup so other devices need it too', 9000); };
}
let hide; function reveal(x) {
  show(h`<div class="detail"><h2>${x.name}</h2>${x.login ? h`<p>${x.login}</p>` : ''}<p><code class="secret">${x.secret}</code></p><p class="soft">Hides in 30 seconds.</p><div class="row"><button type="button" class="primary" data-vnow="${x.id}">Copy</button><button type="button" data-x="close">Hide</button></div></div>`);
  clearTimeout(hide); hide = setTimeout(() => { if ($('#dlg [data-vnow]')) shut(); }, 30_000);
}
const copySecret = async (x) => { await copy(x.secret, 'Copied. It clears in 30 seconds if this tab stays open'); setTimeout(() => navigator.clipboard.writeText('').catch(() => {}), 30_000); };
const KNOWN = [['ChatGPT', 'https://chatgpt.com/', 'Build', 'Google'], ['Hostinger Mail', 'https://mail.hostinger.com/0/mailboxes/INBOX?p=1&c=all', 'Build', 'Password']];
const missing = () => KNOWN.filter(([n]) => !live(state.accounts).some((a) => plain(a.name) === plain(n)));
const plain = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]/g, '');
// A tool opens its own link, or the account or repository with the same name.
const toolUrl = (t) => t.url || live(state.accounts).find((a) => plain(a.name).startsWith(plain(t.name)))?.url || (snap.github?.data?.repos || []).find((r) => plain(r.name) === plain(t.name))?.url;
const li = (q) => `https://www.linkedin.com/search/results/content/?keywords=${encodeURIComponent(q)}&datePosted=%22past-week%22&sortBy=%22date_posted%22`;
const noPlan = h`<div class="empty"><h3>No plan from Claude yet</h3><p>Run <code>npm run connect claude</code> once in the project folder. Claude then writes a new plan every evening, using your own Claude plan.</p></div>`;
function lock() { pass = state = held = claude = plan = past = gh = vault = vaultPhrase = null; snap = {}; location.reload(); }
let idle, warned; const poke = () => { clearTimeout(idle); clearTimeout(warned); if (!pass) return; if ($('#toast').dataset.lock) { delete $('#toast').dataset.lock; $('#toast').classList.remove('on'); } idle = setTimeout(lock, 15 * 60_000); warned = setTimeout(() => { toast('Locking in one minute. Tap or press a key to stay.', 60_000); $('#toast').dataset.lock = 1; }, 14 * 60_000); };
for (const e of ['pointerdown', 'keydown', 'scroll']) addEventListener(e, poke, { passive: true });

let tt; function toast(m, ms = 5000) { const t = $('#toast'); delete t.dataset.lock; t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), ms); }
async function copy(text, msg) { try { await navigator.clipboard.writeText(text); toast(msg); } catch { toast('The browser blocked copying.'); } }
const upsert = (list, item) => { item.updatedAt = Date.now(); const i = (state[list] ||= []).findIndex((x) => x.id === item.id); i < 0 ? state[list].push(item) : state[list][i] = item; save(); render(); };
const id = () => crypto.randomUUID();

// ---------- forms ----------
const CUR = ['INR', 'USD', 'EUR', 'GBP'];
const FORMS = {
  bills: ['bill or renewal', [['name', 'Name'], ['due', 'Next due date', 'date', 0], ['amount', 'Amount', 'number', 0], ['currency', 'Currency', CUR], ['cycle', 'Repeats', ['monthly', 'quarterly', 'yearly', 'once']], ['url', 'Payment link', 'url', 0]]],
  tools: ['tool', [['name', 'Name'], ['kind', 'Type', ['External', 'Internal']], ['purpose', 'What it is used for', 'text', 0], ['owner', 'Owner', 'text', 0], ['cost', 'Cost per month', 'number', 0], ['currency', 'Currency', CUR], ['status', 'Status', ['In use', 'Building', 'Trial', 'To cancel']], ['url', 'Link', 'url', 0]]],
  keys: ['key or token', [['name', 'Name'], ['ends', 'End date', ['Has an end date', 'Never ends']], ['expires', 'Ends on', 'date', 0], ['url', 'Page where you replace it', 'url', 0]], 'Only the date is kept here. Put the key itself in the Vault.'],
  accounts: ['account', [['name', 'Name'], ['login', 'Sign-in email'], ['method', 'How you sign in', ['Password', 'Google', 'Company sign-in page', 'Other']], ['url', 'Link', 'url'], ['group', 'Group', ['Brand', 'Money', 'Build']], ['owner', 'Who holds the password', 'text', 0], ['twofa', 'Two-factor sign-in', ['Not checked', 'Yes', 'No']], ['rotated', 'Password last changed', 'date', 0]]],
  leads: ['client', [['name', 'Client or project'], ['source', 'Where it came from', ['Freelancer', 'LinkedIn', 'Startup', 'Referral', 'Website', 'Other']], ['stage', 'Stage', ['New', 'Contacted', 'Proposal sent', 'Won', 'Lost']], ['value', 'Expected value', 'number', 0], ['currency', 'Currency', CUR], ['followUp', 'Follow up on', 'date', 0], ['url', 'Link', 'url', 0], ['note', 'Notes', 'area', 0]]],
  vault: ['item', [['name', 'What is it for?'], ['kind', 'Type', ['Password', 'API key', 'Recovery codes', 'Other']], ['login', 'Username or email', 'text', 0], ['secret', 'Password or key', 'password'], ['url', 'Link', 'url', 0], ['expires', 'Ends on', 'date', 0], ['note', 'Notes', 'area', 0]]],
  cash: ['cash in bank', [['amount', 'Balance', 'number'], ['currency', 'Currency', CUR], ['date', 'Balance on this date', 'date']]],
  income: ['payment received', [['name', 'From'], ['amount', 'Amount', 'number'], ['currency', 'Currency', CUR], ['date', 'Received on', 'date']], 'Only for money that did not come through Razorpay. Razorpay payments are counted already.'],
  payments: ['paid bill', [['name', 'Name'], ['amount', 'Amount', 'number', 0], ['currency', 'Currency', CUR], ['date', 'Paid on', 'date']]],
  settings: ['exchange rate', [['rate', 'Rupees for 1 US dollar', 'number'], ['date', 'Date of this rate', 'date']]],
  reviews: ['Monday review', [['wins', 'Wins, one on each line', 'area', 0], ['misses', 'Misses, one on each line', 'area', 0], ['p1', 'Priority 1', 'text', 0], ['p2', 'Priority 2', 'text', 0], ['p3', 'Priority 3', 'text', 0]]],
  goals: ['goal', [['name', 'Name'], ['target', 'Target', 'number'], ['currency', 'Currency', CUR], ['from', 'Starts', 'date'], ['to', 'Ends', 'date']]],
};
function form(kind, item, done, remove) {
  const [noun, fields, hint] = FORMS[kind], d = $('#dlg'), isNew = !item?.id && item?.idx == null;
  d.innerHTML = h`<form method="dialog"><h2>${isNew ? 'Add' : 'Edit'} ${noun}</h2>${hint ? h`<p class="soft">${hint}</p>` : ''}${fields.map(([k, label, type = 'text', req = 1]) => {
    const v = item?.[k] ?? '', a = h`id="f-${k}" name="${k}" ${req ? h`required` : ''}`;
    return h`<div><label for="f-${k}">${label}${req ? '' : ' (optional)'}</label>${Array.isArray(type) ? h`<select ${a}>${[...new Set([...type, ...(v ? [v] : [])])].map((o) => h`<option ${o === v ? h`selected` : ''}>${o}</option>`)}</select>`
      : type === 'area' ? h`<textarea ${a} rows="3">${v}</textarea>` : h`<input ${a} type="${type}" value="${v}" ${type === 'number' ? h`min="0" step="any"` : ''} ${type === 'url' ? h`pattern="https://.*" title="Start with https://"` : ''} autocomplete="${type === 'password' ? 'new-password' : 'off'}">`}</div>`; })}
    <div class="row">${!isNew && remove ? h`<button type="button" data-x="del">Remove</button>` : ''}<button type="button" data-x="no">Cancel</button><button class="primary" type="submit">Save ${noun}</button></div></form>`;
  const f = $('form', d);
  f.onsubmit = (e) => { e.preventDefault(); const o = { ...item, ...Object.fromEntries(new FormData(f)) }; for (const [k, , t] of fields) if (t === 'number') o[k] = o[k] === '' ? null : Number(o[k]); d.close(); d.innerHTML = ''; done(o); };
  $('[data-x=no]', d).onclick = () => { d.close(); d.innerHTML = ''; };
  if ($('[data-x=del]', d)) $('[data-x=del]', d).onclick = () => { d.close(); d.innerHTML = ''; remove(); };
  if (!d.open) d.showModal();
}
const today = () => isoDay(new Date());
const edit = (list, item) => form(list, item, (o) => { if (list === 'leads' && o.stage !== item?.stage) o.stageAt = today(); if (list === 'bills' && o.due !== item?.due) o.autoDate = false; upsert(list, { ...o, id: o.id || id() }); }, () => upsert(list, { ...item, deleted: true }));
const markPaid = (x) => {
  const next = rollForward(x.due, x.cycle), p = { id: `p-${x.id}-${x.due}`, name: x.name, amount: x.amount, currency: x.currency, due: x.due, date: today(), updatedAt: Date.now() };
  state.payments = [...(state.payments || []).filter((y) => y.id !== p.id), p];
  upsert('bills', next ? { ...x, due: next } : { ...x, deleted: true }); toast(next ? `Paid. Next due ${fmtDate(next)}` : 'Paid and removed');
};
const ctx = () => { const now = Date.now(); return { state, snap, history: past, now, row: keyRow(state, snap, past, now) }; };
const show = (html) => { const d = $('#dlg'); if (!html) return; d.innerHTML = html; if (!d.open) d.showModal(); d.scrollTop = 0; };
const shut = () => { $('#dlg').close(); $('#dlg').innerHTML = ''; };
function decide(key, act, days = 0) {
  const all = decisions(state, snap, past), x = [...all.open, ...all.cto, ...all.snoozed].find((d) => d.id === key); if (!x) return;
  if (act === 'open') return upsert('decisions', { ...state.decisions.find((d) => d.id === key), deleted: true });
  if (act === 'done' && x.does === 'bill') return markPaid(state.bills.find((b) => b.id === x.ref));
  if (act === 'done' && x.does === 'lead') { toast('Set the next follow-up date, or change the stage.'); return edit('leads', state.leads.find((l) => l.id === x.ref)); }
  if (act === 'done' && x.does === 'twofa') { upsert('accounts', { ...state.accounts.find((a) => a.id === x.ref), twofa: 'Yes' }); return toast('Saved as 2FA on'); }
  if (act === 'snooze') {
    const can = [1, 3, 7].filter((n) => mark(x, 'snoozed', Date.now(), n));
    return show(h`<div class="detail"><h2>Snooze</h2><p>${x.title}</p>${can.length ? h`<div class="row">${can.map((n) => h`<button type="button" data-dec="${key}" data-act="snoozed" data-days="${n}">${n === 1 ? '1 day' : `${n} days`}</button>`)}</div>` : h`<p>This is due ${inDays(x.days)}, so it cannot be snoozed. Finish it or assign it.</p>`}<button type="button" data-x="close">Cancel</button></div>`);
  }
  const m = mark(x, act, Date.now(), days); if (!m) return;
  if ($('#dlg').open) shut();
  upsert('decisions', m); toast(act === 'cto' ? `With the CTO until ${fmtDate(m.until)}. Tell them, because no message is sent` : act === 'done' ? 'Done. It returns if it is still found later' : `Snoozed until ${fmtDate(m.until)}`);
}

// ---------- pieces ----------
const head = (t, p, act) => h`<div class="head"><div><h1>${t}</h1>${p ? h`<p>${p}</p>` : ''}</div>${act ? h`<div class="row">${act}</div>` : ''}</div>`;
function source(name, draw) {
  const s = snap[name], S = SOURCES[name];
  if (!s) return h`<div class="empty"><h3>${S.name} is not connected</h3><p>In the project folder on your computer, run <code>npm run connect</code> and answer yes at ${S.name}.</p></div>`;
  return h`${s.error ? h`<p class="bad">${S.name} did not sync. ${s.error}${s.data ? ` Showing data from ${ago(s.at)}.` : ''}</p>` : ''}${s.data ? draw(s.data) : ''}`;
}
function bars(data, fmt, label) {
  if (!data.length) return '';
  const W = 720, H = 210, L = 56, B = 24, T = 12, max = Math.max(...data.map((d) => d.v)) || 1;
  const mag = 10 ** Math.floor(Math.log10(max)), top = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((m) => m >= max), y = (v) => T + (H - T - B) * (1 - v / top), w = (W - L) / data.length, bw = Math.min(24, w - 2);
  const every = Math.ceil(data.length / 6);
  return h`<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="group" aria-label="${label}">${[0, .5, 1].map((f) => h`<line x1="${L}" x2="${W}" y1="${y(top * f)}" y2="${y(top * f)}"/><text x="${L - 8}" y="${y(top * f) + 4}" text-anchor="end">${fmt(top * f)}</text>`)}
  ${data.map((d, i) => { const x = L + i * w + (w - bw) / 2, hh = Math.max(d.v ? 2 : 0, y(0) - y(d.v)), r = Math.min(4, bw / 2, hh); return h`<g tabindex="0" data-tip="${fmtDate(d.d)}: ${fmt(d.v)}" data-cx="${(x + bw / 2) / W}" data-cy="${(y(0) - hh) / H}" role="img" aria-label="${fmtDate(d.d)}: ${fmt(d.v)}"><rect class="h" x="${L + i * w}" y="${T}" width="${w}" height="${H - T - B}"/>${hh ? h`<path class="b" d="M${x},${y(0)}v${-(hh - r)}q0,${-r} ${r},${-r}h${bw - 2 * r}q${r},0 ${r},${r}v${hh - r}z"/>` : ''}</g>${i % every === 0 ? h`<text x="${x + bw / 2}" y="${H - 6}" text-anchor="middle">${new Date(d.d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</text>` : ''}`; })}</svg></div>
  <details><summary>Show as a table</summary><div class="scroll"><table><tr><th>Day</th><th class="r">Amount</th></tr>${[...data].reverse().map((d) => h`<tr><td>${fmtDate(d.d)}</td><td class="r num">${fmt(d.v)}</td></tr>`)}</table></div></details>`;
}
function runway() {
  const all = obligations(state, snap).filter((o) => o.days <= 60);
  if (!all.length) return h`<div class="empty"><h3>No dates in the next 60 days</h3><p>Add due dates to your bills, or connect Hostinger, and they appear here on one line.</p><a class="btn" href="#money">Add due dates</a></div>`;
  const W = 1040, L = 16, R = 150, x = (d) => L + 14 + (W - L - R) * Math.max(0, d) / 60, rows = [];
  const items = all.slice(0, 10).map((o) => { const px = x(o.days), w = Math.max(o.name.length * 7.4, 95) + 16; let r = rows.findIndex((e) => e < px); if (r < 0) r = rows.length; rows[r] = px + w; return { ...o, px, r }; });
  const base = 14 + rows.length * 44, H = base + 30, now = new Date();
  return h`<div class="runway"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Dates in the next 60 days: ${items.map((o) => `${o.name} ${inDays(o.days)}`).join('; ')}">
  ${[0, 7, 14, 21, 28, 35, 42, 49, 56].map((d) => h`<line class="wk" x1="${x(d)}" x2="${x(d)}" y1="6" y2="${base}"/><text x="${x(d)}" y="${base + 20}" text-anchor="${d ? 'middle' : 'start'}">${d ? new Date(now.getFullYear(), now.getMonth(), now.getDate() + d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : 'Today'}</text>`)}
  <line class="axis" x1="${L}" x2="${W - 10}" y1="${base}" y2="${base}"/>
  ${items.map((o) => { const y = base - 34 - o.r * 44; return h`<line class="pin" x1="${o.px}" x2="${o.px}" y1="${y}" y2="${base}"/><circle class="dot${o.days <= 2 && !o.auto ? 0 : o.days <= 14 ? 1 : 2}" cx="${o.px}" cy="${y}" r="6"/><text class="nm" x="${o.px + 11}" y="${y + 4}">${o.name}</text><text x="${o.px + 11}" y="${y + 20}">${inDays(o.days)}</text>`; })}</svg></div>`;
}
function goalView() {
  return (state.goals || []).map((g, i) => {
    const manual = Number(g.manual) || 0, months = Math.max(1, Math.ceil(daysUntil(g.to) / 30.4)), have = manual;
    return h`<div class="panel"><div class="row between"><h3>${g.name}</h3><button class="link" data-goal="${i}">Edit</button></div>
    <meter min="0" max="${g.target}" value="${have}" aria-label="${g.name} progress"></meter>
    <p>${money(have, g.currency)} of ${money(g.target, g.currency)}</p><p class="soft">${daysUntil(g.to) > 0 ? `${money(Math.max(0, g.target - have) / months, g.currency)} a month needed until ${fmtDate(g.to)}` : `Ended ${fmtDate(g.to)}`}</p>
    <p><label class="soft" for="m${i}">Received so far</label><input id="m${i}" type="number" min="0" data-manual="${i}" value="${manual || ''}"></p></div>`; });
}
function usage() {
  const days = {};
  for (const m of Object.values(claude?.machines || {})) for (const [d, v] of Object.entries(m)) { const t = (days[d] ||= { fresh: 0, read: 0 }); t.fresh += v.in + v.out + v.write; t.read += v.read; }
  const list = []; for (let i = 29; i >= 0; i--) { const n = new Date(); n.setDate(n.getDate() - i); const d = isoDay(n); list.push({ d, v: days[d]?.fresh || 0, read: days[d]?.read || 0 }); }
  const active = list.filter((x) => x.v || x.read).length, sum = list.reduce((n, x) => n + x.v, 0), read = list.reduce((n, x) => n + x.read, 0);
  // Days before the first record are not counted as zero.
  const first = Object.keys(days).sort()[0], span = first ? Math.min(30, 1 - daysUntil(first)) : 30;
  return { list, active, span, avg: sum / span, avgActive: active ? sum / active : 0, avgRead: read / span, last: Object.keys(days).sort().at(-1) };
}

// ---------- search, meeting and print ----------
let found = [], pick = 0;
function openSearch() {
  if (!state || $('#dlg').open) return;
  show(h`<div class="find"><label for="q">Search pages, accounts, bills and clients</label><input id="q" type="search" autocomplete="off" role="combobox" aria-expanded="true" aria-controls="hits" aria-autocomplete="list"><ul id="hits" role="listbox" aria-label="Results"></ul><p class="soft">The vault is not searched.</p><button type="button" data-x="close">Close</button></div>`);
  $('#q').focus(); drawHits();
}
function drawHits(move = 0) {
  if (!move) { found = search(searchIndex(state, snap, Object.entries(PAGES).map(([k, [t]]) => [k, t])), $('#q').value); pick = 0; }
  else if (found.length) pick = (pick + move + found.length) % found.length;
  $('#hits').innerHTML = found.length ? found.map((x, i) => h`<li id="hit${i}" role="option" aria-selected="${i === pick}" data-hit="${i}"><b>${x.name}</b> <span class="soft">${[x.type, x.sub].filter(Boolean).join(', ')}</span></li>`).join('') : h`<li class="soft">Nothing matches.</li>`;
  $('#q').setAttribute('aria-activedescendant', found.length ? `hit${pick}` : ''); $(`#hit${pick}`)?.scrollIntoView({ block: 'nearest' });
}
function goTo(x) {
  shut(); if (!x) return; meeting(false); history.pushState(null, '', '#' + x.page); render(true);
  const at = x.row && $(`[data-edit="${CSS.escape(x.row)}"]`)?.closest('tr,article'); if (at) { at.classList.add('hit'); at.scrollIntoView({ block: 'center' }); }
}
function meeting(on) {
  if (on === document.body.classList.contains('meeting')) return;
  document.body.classList.toggle('meeting', on); $('#leave').hidden = !on;
  // iPhones have no full-screen mode for pages, so the layout alone fills the window there.
  if (on) document.documentElement.requestFullscreen?.().catch(() => {}); else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  scrollTo(0, 0);
}
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) meeting(false); });
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k' && state) { e.preventDefault(); return openSearch(); }
  if (e.target.id === 'q') { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); drawHits(e.key === 'ArrowDown' ? 1 : -1); } else if (e.key === 'Enter' && found[pick]) { e.preventDefault(); goTo(found[pick]); } }
  else if (e.key === 'Escape' && !$('#dlg').open) meeting(false);
});
document.addEventListener('input', (e) => { if (e.target.id === 'q') drawHits(); });
function printNow() { shut(); $('#print').innerHTML = printPage(ctx()); document.body.classList.add('printing'); window.print(); }
addEventListener('afterprint', () => { document.body.classList.remove('printing'); $('#print').innerHTML = ''; });

// ---------- pages ----------
const PAGES = {
  ceo: ['CEO', () => ceoPage(ctx())],
  today: ['Today', () => {
    const items = buildBrief(state, snap), now = items.filter((i) => i.level === 0).length, rz = snap.razorpay?.data, a = snap.aws?.data, u = claude && usage(), pipe = live(state.leads).filter((l) => !['Won', 'Lost'].includes(l.stage));
    const word = ['Act now', 'Soon', 'Good to know'], cls = ['bad', 'warn', 'soft'];
    return h`${head(now ? `${now} thing${now > 1 ? 's need' : ' needs'} you now` : items.length ? 'Nothing urgent today' : 'All clear', new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }))}
    ${runway()}
    <section><h2>In order of importance</h2>${items.length ? h`<ol class="todo">${items.map((i) => h`<li><span class="${cls[i.level]}">${word[i.level]}</span><div><b>${i.title}</b>${i.detail ? h`<p>${i.detail}</p>` : ''}</div><a href="#${i.page}">Open<span class="sr"> ${PAGES[i.page][0]}</span></a></li>`)}</ol>` : h`<div class="empty"><p>No bills, renewals, vulnerabilities or follow-ups are waiting.</p></div>`}</section>
    <section><h2>The numbers</h2><dl class="facts panel">
      <div><dt>Received this month</dt><dd>${rz ? money(rz.thisMonth) : '–'}<small>${rz ? `${rz.mode === 'test' ? 'Razorpay test mode. ' : ''}Last month ${money(rz.lastMonth)}` : 'Razorpay not connected'}</small></dd></div>
      <div><dt>Open pipeline</dt><dd>${pipe.length} client${pipe.length === 1 ? '' : 's'}<small>${CUR.map((c) => [c, pipe.filter((l) => l.currency === c).reduce((n, l) => n + (l.value || 0), 0)]).filter(([, v]) => v).map(([c, v]) => money(v, c)).join(' and ') || 'No values added'}</small></dd></div>
      <div><dt>AWS this month</dt><dd>${a ? money(a.thisMonth, 'USD') : '–'}<small>${a ? (a.forecast != null ? `Heading for ${money(a.forecast, 'USD')}` : `Last month ${money(a.lastMonth, 'USD')}`) : 'AWS not connected'}</small></dd></div>
      <div><dt>Claude tokens a day</dt><dd>${u ? compact(u.avg) : '–'}<small>${u ? `${u.span}-day average, cache reads excluded` : 'Run npm run connect claude'}</small></dd></div></dl></section>
    <section><h2>Yearly goals</h2><div class="cols">${goalView()}</div></section>`; }],
  clients: ['Clients', () => {
    const leads = live(state.leads), month = new Date().toLocaleDateString('en-IN', { month: 'long' });
    return h`${head(`Who to reach out to in ${month}`, 'Live projects and startups that need security work, refreshed every morning.', h`<button class="primary" data-add="leads">Add client</button>`)}
    ${plan ? h`<section><div class="row between"><h2>Claude's plan</h2><p class="soft">Written ${ago(plan.at)}</p></div><p class="lead">${plan.headline}</p>
      ${(() => { const rows = plan.now.map((x) => { const [k, i] = x.id.split(/:(.*)/), c = k === 'client' ? leads.find((l) => l.id === i) : snap.leads?.data?.items.find((l) => l.id === i); return c && { ...x, k, i, name: c.name || c.title, url: c.url }; }).filter(Boolean); return rows.length ? h`<ol class="todo">${rows.map((x) => h`<li><span class="good">${x.k === 'client' ? 'Your client' : 'New lead'}</span><div><b>${x.url ? ext(x.url, x.name) : x.name}</b><p>${x.why}</p><p><b>Do this:</b> ${x.step}</p></div>${x.k === 'client' ? h`<button data-edit="leads:${x.i}">Update</button>` : leads.some((l) => l.id === 'l-' + x.i) ? h`<span class="soft">In pipeline</span>` : h`<button data-pipe="${x.i}">Add to pipeline</button>`}</li>`)}</ol>` : h`<p class="soft">The people in this plan have moved on. A new one comes this evening.</p>`; })()}</section>
      <section><h2>Who to reach, month by month</h2><div class="cols">${plan.months.map((m) => h`<article class="panel"><h3>${new Date(m.month + '-15T00:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</h3><p><b>${m.who}</b></p><p>Offer: ${m.service}</p><p class="soft">${m.why}</p>${m.search ? ext(li(m.search), 'Find them on LinkedIn', 'btn') : ''}</article>`)}</div><p class="soft">These are Claude's suggestions from today's leads, your pipeline and usual buying seasons. They are not a promise of income.</p></section>` : h`<section><h2>Claude's plan</h2>${noPlan}</section>`}
    <section><h2>Your pipeline</h2>${leads.length ? h`<div class="scroll"><table><tr><th>Client</th><th>Stage</th><th class="r">Value</th><th>Follow up</th><th></th></tr>${leads.sort((a, b) => (a.followUp || '9').localeCompare(b.followUp || '9')).map((l) => h`<tr><td>${l.url ? ext(l.url, l.name) : l.name}<br><span class="soft">${l.source}</span></td><td>${l.stage}</td><td class="r num">${l.value ? money(l.value, l.currency) : '–'}</td><td>${l.followUp ? h`${fmtDate(l.followUp)}<br><span class="${daysUntil(l.followUp) < 0 && !['Won', 'Lost'].includes(l.stage) ? 'bad' : 'soft'}">${inDays(daysUntil(l.followUp))}</span>` : 'Not set'}</td><td><button data-edit="leads:${l.id}">Edit</button></td></tr>`)}</table></div>` : h`<div class="empty"><p>No clients yet. Use “Add to pipeline” on a lead below, or add one yourself.</p></div>`}</section>
    ${source('leads', (d) => h`${d.demand.length ? h`<section><h2>Lead with ${lower(d.demand[0].service)}</h2><p class="soft">It has the strongest demand in today's results, weighing budget, competition and freshness.</p><div class="scroll"><table><tr><th>Service</th><th class="r">Open jobs</th><th class="r">Middle budget</th><th class="r">Average bids</th></tr>${d.demand.map((x) => h`<tr><td>${x.service}</td><td class="r num">${x.count}</td><td class="r num">${x.medianUsd ? money(x.medianUsd, 'USD') : '–'}</td><td class="r num">${x.avgBids ?? '–'}</td></tr>`)}</table></div></section>` : ''}
      <section><h2>Best leads</h2>${(d.notes || []).map((n) => h`<p class="warn">${n}</p>`)}<ol class="rank">${d.items.slice(0, 20).map((l) => h`<li><div class="score num">${l.score}</div><div><h3>${ext(l.url, l.title)}</h3><p>${[l.source, l.service, l.budget, l.bids != null ? `${l.bids} bids` : '', `posted ${ago(l.posted)}`].filter(Boolean).join(', ')}</p><p>${l.snippet}</p></div><div class="act row"><button data-pitch="${l.id}">Copy pitch</button>${leads.some((x) => x.id === 'l-' + l.id) ? 'In pipeline' : h`<button data-pipe="${l.id}">Add to pipeline</button>`}</div></li>`)}</ol></section>`)}
    <section><h2>LinkedIn, posts from the past week</h2><p class="soft">LinkedIn does not offer these results to other sites, so each search opens there. Add anyone promising to your pipeline.</p><div class="row">${['looking for penetration tester', 'need VAPT vendor', 'SOC 2 startup security help', 'ISO 27001 consultant needed', 'freelance cloud security', 'raised seed round fintech India'].map((q) => ext(li(q), q, 'btn'))}</div></section>`; }],
  money: ['Money', () => {
    const bills = live(state.bills), host = snap.hostinger?.data?.items || [];
    return h`${head('Money', 'Bills, renewals, payments and cloud costs.', h`<button class="primary" data-add="bills">Add bill or renewal</button>`)}
    <section><h2>Bills and renewals</h2><div class="scroll"><table><tr><th>Name</th><th>Due</th><th class="r">Amount</th><th></th></tr>${bills.sort((a, b) => (a.due || '0').localeCompare(b.due || '0')).map((b) => { const d = daysUntil(b.due); return h`<tr><td>${b.name}<br><span class="soft">${b.cycle}${b.autoDate ? ', date worked out from your Claude plan' : ''}</span></td><td>${b.due ? h`${fmtDate(b.due)}<br><span class="${d < 0 ? 'bad' : d <= 7 ? 'warn' : 'soft'}">${inDays(d)}</span>` : h`<button class="link" data-edit="bills:${b.id}">Add date</button>`}</td><td class="r num">${b.amount ? money(b.amount, b.currency) : '–'}</td><td><div class="row">${b.url ? ext(b.url, 'Pay', 'btn') : ''}${b.due ? h`<button data-paid="${b.id}">Mark paid</button>` : ''}<button data-edit="bills:${b.id}">Edit</button></div></td></tr>`; })}${host.map((x) => h`<tr><td>${x.name}<br><span class="soft">Hostinger</span></td><td>${fmtDate(x.expires)}<br><span class="${daysUntil(x.expires) <= 30 ? 'warn' : 'soft'}">${x.expires ? inDays(daysUntil(x.expires)) : ''}</span></td><td class="r num">${x.price ? money(x.price, x.currency) : '–'}</td><td>${x.autoRenew == null ? 'Check renewal in Hostinger' : x.autoRenew ? 'Renews automatically' : h`<span class="warn">Auto-renewal off</span>`}</td></tr>`)}</table></div>${snap.hostinger ? (snap.hostinger.error ? source('hostinger', () => '') : '') : h`<p class="soft">Hostinger expiry dates fill in by themselves once connected. Run <code>npm run connect</code>.</p>`}</section>
    <section><div class="row between"><h2>Cash and money received</h2><div class="row"><button data-add="cash">Update cash</button><button data-add="income">Add money received</button><button data-fx>${rate(state) ? 'Edit' : 'Add'} exchange rate</button></div></div>
      ${live(state.cash).length || live(state.income).length ? h`<div class="scroll"><table><tr><th>Entry</th><th>Date</th><th class="r">Amount</th><th></th></tr>${[...live(state.cash).map((x) => ['cash', x, 'Cash in bank']), ...live(state.income).map((x) => ['income', x, `Received from ${x.name}`])].sort((a, b) => b[1].date.localeCompare(a[1].date)).slice(0, 20).map(([k, x, t]) => h`<tr><td>${t}</td><td>${fmtDate(x.date)}</td><td class="r num">${money(x.amount, x.currency)}</td><td><button data-edit="${k}:${x.id}">Edit</button></td></tr>`)}</table></div>` : h`<div class="empty"><p>Type in your bank balance to see how many months your cash will last. Add bank transfers here too, because Razorpay does not see them.</p></div>`}
      ${rate(state) ? h`<p class="soft">Exchange rate: ${money(rate(state).rate)} to the dollar on ${fmtDate(rate(state).date)}.</p>` : ''}</section>
    ${live(state.payments).length ? h`<section><h2>Bills paid</h2><div class="scroll"><table><tr><th>Name</th><th>Paid on</th><th class="r">Amount</th><th></th></tr>${live(state.payments).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 20).map((x) => h`<tr><td>${x.name}</td><td>${fmtDate(x.date)}</td><td class="r num">${x.amount != null ? money(x.amount, x.currency) : '–'}</td><td><button data-edit="payments:${x.id}">Edit</button></td></tr>`)}</table></div></section>` : ''}
    <section><h2>Razorpay</h2>${source('razorpay', (d) => h`${d.mode === 'test' ? h`<p class="warn">This is a test key, so these are not real payments.</p>` : ''}<dl class="facts panel"><div><dt>This month</dt><dd>${money(d.thisMonth)}</dd></div><div><dt>Last month</dt><dd>${money(d.lastMonth)}</dd></div><div><dt>Failed in 7 days</dt><dd>${d.failed7.count}<small>${money(d.failed7.amount)}</small></dd></div><div><dt>Last settlement</dt><dd>${d.settlements[0] ? money(d.settlements[0].amount) : '–'}<small>${d.settlements[0] ? `${fmtDate(d.settlements[0].at)}, ${d.settlements[0].status}` : 'None yet'}</small></dd></div></dl>
      ${d.recent.length ? h`<div class="scroll"><table><tr><th>Payment</th><th>When</th><th>Method</th><th>Status</th><th class="r">Amount</th></tr>${d.recent.slice(0, 25).map((p) => h`<tr><td>${ext('https://dashboard.razorpay.com/app/payments/' + encodeURIComponent(p.id), p.id)}</td><td>${fmtDate(p.at)}</td><td>${p.method}</td><td class="${p.status === 'failed' ? 'bad' : ''}">${p.status}${p.error ? h`<br><span class="soft">${p.error}</span>` : ''}</td><td class="r num">${money(p.amount, p.currency)}</td></tr>`)}</table></div>` : h`<p class="soft">No payments since the start of last month.</p>`}`)}</section>
    <section><h2>AWS</h2>${source('aws', (d) => h`<dl class="facts panel"><div><dt>Used this month</dt><dd>${money(d.thisMonth, 'USD')}<small>Before credits</small></dd></div><div><dt>Heading for</dt><dd>${d.forecast != null ? money(d.forecast, 'USD') : '–'}<small>${d.forecast != null ? 'AWS forecast' : 'Needs more history'}</small></dd></div><div><dt>Last month</dt><dd>${money(d.lastMonth, 'USD')}</dd></div><div><dt>Credits left</dt><dd>${d.plan?.credits != null ? money(d.plan.credits, 'USD') : '–'}<small>${d.plan?.expires ? `Free plan ends ${fmtDate(d.plan.expires)}` : `${money(-d.credits, 'USD')} used this month`}</small></dd></div></dl>
      <div class="panel"><h3>Cost per day, last 30 days</h3>${bars(d.daily.map((x) => ({ d: x.date, v: x.usd })), (v) => '$' + (v < 10 ? v.toFixed(2) : Math.round(v)), 'AWS cost per day')}</div>
      <div class="scroll"><table><tr><th>Service</th><th class="r">This month</th><th class="r">Last month</th></tr>${d.services.map((s) => h`<tr><td>${s.name}</td><td class="r num">${money(s.usd, 'USD')}</td><td class="r num">${money(s.last, 'USD')}</td></tr>`)}</table></div>
      ${d.freeTier.length ? h`<h3>Free tier usage</h3><div class="scroll"><table><tr><th>Service</th><th>Used</th><th class="r">Share</th></tr>${d.freeTier.map((f) => h`<tr><td>${f.service}<br><span class="soft">${f.usage}</span></td><td class="num">${compact(f.used)} of ${compact(f.limit)} ${f.unit}</td><td class="r num ${f.pct >= 85 ? 'bad' : ''}">${f.pct}%</td></tr>`)}</table></div>` : ''}`)}</section>`; }],
  code: ['Code', () => h`${head('Code and Claude', 'Open vulnerabilities in your GitHub repositories, and how much Claude Code is used.')}
    <section><h2>Repositories</h2>${source('github', (d) => h`<div class="scroll"><table><tr><th>Repository</th><th class="r">Critical</th><th class="r">High</th><th class="r">Medium</th><th class="r">Low</th><th class="r">Leaked secrets</th><th>Not scanned</th></tr>${[...d.repos].sort((a, b) => (b.secrets - a.secrets) || ((b.vulns?.critical || 0) - (a.vulns?.critical || 0)) || ((b.vulns?.high || 0) - (a.vulns?.high || 0))).map((r) => { const off = Object.entries(r.scanning).filter(([, v]) => !v).map(([k]) => k); return h`<tr><td>${ext(r.url + '/security', r.name)}<br><span class="soft">${[r.isPrivate ? 'Private' : 'Public', r.language].filter(Boolean).join(', ')}</span></td>${['critical', 'high', 'medium', 'low'].map((k) => h`<td class="r num ${r.vulns?.[k] && k === 'critical' ? 'bad' : r.vulns?.[k] && k === 'high' ? 'warn' : ''}">${r.vulns?.[k] ?? '–'}</td>`)}<td class="r num ${r.secrets ? 'bad' : ''}">${r.secrets ?? '–'}</td><td>${off.length ? h`${off.join(', ')}<br>${ext(r.url + '/settings/security_analysis', 'Turn on')}` : 'All on'}</td></tr>`; })}</table></div>
      ${d.repos.some((r) => r.top.length) ? h`<h3>Fix these first</h3><div class="scroll"><table><tr><th>Package</th><th>Problem</th><th>Fixed in</th></tr>${d.repos.flatMap((r) => r.top.map((t) => ({ ...t, repo: r.name }))).sort((a, b) => a.severity.localeCompare(b.severity)).slice(0, 15).map((t) => h`<tr><td>${t.pkg}<br><span class="soft">${t.repo}</span></td><td><span class="${t.severity === 'critical' ? 'bad' : 'warn'}">${t.severity}</span> ${ext(t.url, t.summary)}</td><td>${t.fix || 'No fix yet'}</td></tr>`)}</table></div>` : ''}`)}</section>
    <section><h2>Claude Code tokens</h2>${claude ? (() => { const u = usage(); return h`<dl class="facts panel"><div><dt>Average per day</dt><dd>${compact(u.avg)}<small>Over ${u.span} calendar day${u.span === 1 ? '' : 's'}</small></dd></div><div><dt>Average per active day</dt><dd>${compact(u.avgActive)}<small>${u.active} active days</small></dd></div><div><dt>Cache reads per day</dt><dd>${compact(u.avgRead)}<small>Counted separately</small></dd></div></dl><div class="panel"><h3>Tokens per day: input, output and cache writes</h3>${bars(u.list.map((x) => ({ d: x.d, v: x.v })), compact, 'Claude Code tokens per day')}</div><p class="soft">Covers Claude Code on computers connected with <code>npm run connect claude</code>, last on ${fmtDate(claude.at)}. Chats at claude.ai are not included.</p>`; })() : h`<div class="empty"><h3>No usage recorded yet</h3><p>Run <code>npm run connect claude</code> on the Mac where you use Claude Code. It then updates every day and reads token counts only, never your prompts.</p></div>`}</section>`],
  tools: ['Tools', () => {
    const t = live(state.tools), known = new Set(t.map((x) => x.name.toLowerCase().replace(/[^a-z0-9]/g, '')));
    const found = (snap.github?.data?.repos || []).filter((r) => !known.has(r.name.toLowerCase().replace(/[^a-z0-9]/g, '')));
    const cost = CUR.map((c) => [c, t.filter((x) => x.currency === c).reduce((n, x) => n + (x.cost || 0), 0)]).filter(([, v]) => v);
    const tbl = (kind) => h`<section><h2>${kind} tools</h2><div class="scroll"><table><tr><th>Tool</th><th>Used for</th><th>Owner</th><th>Status</th><th class="r">Per month</th><th></th></tr>${t.filter((x) => x.kind === kind).map((x) => h`<tr><td>${toolUrl(x) ? ext(toolUrl(x), x.name) : x.name}</td><td>${x.purpose}</td><td>${x.owner || '–'}</td><td>${x.status}</td><td class="r num">${x.cost ? money(x.cost, x.currency) : '–'}</td><td><button data-edit="tools:${x.id}">Edit</button></td></tr>`)}</table></div></section>`;
    return h`${head('Tools in use', cost.length ? `Costs ${cost.map(([c, v]) => money(v, c)).join(' and ')} a month.` : 'Add a monthly cost to each tool to see the total.', h`<button class="primary" data-add="tools">Add tool</button>`)}${tbl('External')}${tbl('Internal')}
    ${found.length ? h`<section><h2>Repositories not on the list</h2><div class="row">${found.slice(0, 20).map((r) => h`<button data-repo="${r.name}">Add ${r.name}</button>`)}</div></section>` : ''}`; }],
  review: ['Review', () => reviewPage(ctx()).html],
  accounts: ['Accounts', () => h`${head('Every company account', 'Open any account and see which email it uses.', h`${missing().map(([n]) => h`<button data-known="${n}">Add ${n}</button>`)}<button class="primary" data-add="accounts">Add account</button>`)}
    ${['Money', 'Build', 'Brand'].map((g) => { const as = live(state.accounts).filter((a) => a.group === g); return as.length ? h`<section><h2>${g}</h2><div class="launch">${as.map((a) => h`<article><div><h3>${a.name}</h3><p class="login">${a.login}${a.method && a.method !== 'Password' ? h`<br>${a.method === 'Google' ? 'Choose “Google”, then this email' : a.method}` : ''}</p><p class="${a.twofa === 'No' ? 'bad' : a.twofa === 'Yes' ? 'good' : 'warn'}">${a.twofa === 'Yes' ? '2FA on' : a.twofa === 'No' ? '2FA off' : '2FA not checked'}</p></div><div class="row">${ext(a.url, 'Open', 'btn primary')}<button data-copy="${a.login}">Copy email</button><button data-edit="accounts:${a.id}">Edit</button></div></article>`)}</div></section>` : ''; })}`],
  vault: ['Vault', () => vault ? h`${head('Vault', 'Kept only in this browser on this device. Every password needs a code from your phone.', h`<button data-v="export">Download backup</button><button class="primary" data-v="add">Add password or key</button>`)}
      ${phone() ? '' : h`<div class="empty"><h2>Connect your phone first</h2><p>Until you do, saved passwords cannot be viewed or copied.</p><button class="primary" data-phone>Set up phone code</button></div>`}
      ${vault.items.length ? h`<div class="scroll"><table><tr><th>For</th><th>Username</th><th>Password or key</th><th>Ends</th><th></th></tr>${[...vault.items].sort((a, b) => a.name.localeCompare(b.name)).map((x) => h`<tr><td>${x.url ? ext(x.url, x.name) : x.name}<br><span class="soft">${x.kind || 'Password'}${x.note ? `, ${x.note}` : ''}</span></td><td>${x.login || '–'}</td><td>••••••••<br><span class="soft">Changed ${fmtDate(x.changed)}</span></td><td>${x.expires ? h`${fmtDate(x.expires)}<br><span class="${daysUntil(x.expires) <= 14 ? 'warn' : 'soft'}">${daysUntil(x.expires) < 0 ? 'Expired' : inDays(daysUntil(x.expires))}</span>` : '–'}</td><td><div class="row"><button data-vview="${x.id}">View</button><button data-vcopy="${x.id}">Copy</button><button data-vedit="${x.id}">Edit</button></div></td></tr>`)}</table></div>` : h`<div class="empty"><p>Nothing saved yet. Add a password, an API key or recovery codes.</p></div>`}
      ${(() => { const left = live(state.accounts).filter((a) => !inVault(vault, a)); return left.length ? h`<section><h2>Accounts without a saved login</h2><div class="row">${left.map((a) => h`<button data-vadd="${a.id}">Add ${a.name}</button>`)}</div></section>` : ''; })()}
      <p class="soft">Clearing this browser's data deletes the vault, so download a backup after changes. The backup is encrypted with the vault phrase. The phrase is what protects the vault; the phone code is an extra check by this page.</p>`
    : h`${head('Vault', 'Passwords and keys, encrypted in this browser and never uploaded.')}
      <form id="vform" class="empty"><h2>${store.get(K + 'vault') ? 'Open the vault' : 'Create the vault'}</h2><p>${store.get(K + 'vault') ? 'Enter your vault phrase.' : 'Choose a phrase of at least 16 characters that is different from the company passphrase. It cannot be recovered.'}</p><label for="vp">Vault phrase</label><input id="vp" type="password" autocomplete="off" required minlength="${store.get(K + 'vault') ? 1 : 16}"><button class="primary">${store.get(K + 'vault') ? 'Open vault' : 'Create vault'}</button><p class="bad" id="vmsg" role="alert"></p></form>
      <section><h2>Restore a backup</h2><p class="soft">This replaces the vault in this browser.</p><input id="vfile" type="file" accept="application/json" aria-label="Vault backup file"></section>`],
  risk: ['Account risk', () => { const r = accountRisk(state, snap), all = [...r.services, ...r.own], bad = all.filter((x) => x.level === 0).length, mid = all.filter((x) => x.level === 1).length, word = ['Act now', 'Check', 'No problem found'], cls = ['bad', 'warn', 'good'];
    const list = (x) => x.problems.length ? h`<ul>${x.problems.map((p) => h`<li><b>${p.text}.</b> ${p.fix} <a href="#${p.page}">Open ${PAGES[p.page][0]}</a></li>`)}</ul>` : '';
    return h`${head(bad ? `${bad} account${bad > 1 ? 's' : ''} or tool${bad > 1 ? 's' : ''} at risk` : mid ? 'Nothing urgent, but some need a check' : 'No problems found', 'What could get an account suspended, or break its rules.')}
    <p class="soft">Worked out again each time you open this page. Rules last read on ${fmtDate(RULES_READ)}. ${snap.github?.at ? `Code scan from ${ago(snap.github.at)}.` : 'Code has not been scanned yet.'}</p>
    <section><h2>Accounts that could be suspended</h2><ol class="rank risk">${r.services.map((x) => h`<li><span class="${cls[x.level]}">${word[x.level]}</span><div><h3>${x.name}</h3>${list(x)}<p><b>Confirm:</b> ${x.confirm} ${ext(x.url, 'Read the rules')}</p><p class="soft">${x.confirmed ? `You confirmed this on ${fmtDate(x.confirmed)}` : x.stale ? `Your last check is over ${CONFIRM_DAYS} days old` : 'Not confirmed yet'}</p></div>${x.confirmed ? '' : h`<div class="act"><button data-check="${x.id}">Yes, this is true</button></div>`}</li>`)}</ol></section>
    ${r.own.length ? h`<section><h2>Your own tools and code</h2><p class="soft">These are security problems. They do not get an account suspended by themselves.</p><ol class="rank risk">${r.own.map((x) => h`<li><span class="${cls[x.level]}">${word[x.level]}</span><div><h3>${x.name}</h3>${x.repo && x.repo !== x.name ? h`<p class="soft">Checked against the ${x.repo} repository</p>` : ''}${list(x)}</div></li>`)}</ol></section>` : ''}
    <p class="soft">Services do not tell anyone how close an account is to suspension. This page uses your own data and the rules each service publishes. It is not a legal or compliance audit, and a clear result is not a guarantee.</p>`; }],
  links: ['All links', () => { const as = live(state.accounts), ts = live(state.tools), keys = keyList(state, snap).sort((a, b) => (a.ends === 'Never ends') - (b.ends === 'Never ends') || (a.expires || '0').localeCompare(b.expires || '0'));
    return h`${head('All links', 'Every page, account and tool in one place, and when each key runs out.')}
    <section><h2>Pages</h2><div class="row">${Object.entries(PAGES).filter(([k]) => k !== 'links').map(([k, [t]]) => h`<a class="btn" href="#${k}">${t}</a>`)}</div></section>
    <section><h2>Accounts</h2><div class="row">${as.map((a) => ext(a.url, a.name, 'btn'))}${missing().map(([n, u]) => ext(u, n, 'btn'))}</div></section>
    <section><h2>Tools</h2><div class="row">${ts.map((t) => toolUrl(t) ? ext(toolUrl(t), t.name, 'btn') : h`<button data-edit="tools:${t.id}">Add link for ${t.name}</button>`)}</div></section>
    <section><h2>Find work</h2><div class="row">${ext('https://www.freelancer.com/jobs/computer-security/', 'Freelancer security jobs', 'btn')}${ext(li('looking for penetration tester'), 'LinkedIn requests', 'btn')}</div></section>
    <section><div class="row between"><h2>Keys and tokens</h2><button data-add="keys">Add key</button></div><div class="scroll"><table><tr><th>Key</th><th>Ends</th><th></th></tr>${keys.map((k) => { const n = daysUntil(k.expires); return h`<tr><td>${k.name}<br><span class="soft">${k.auto ? 'Date read from GitHub' : 'Date typed in'}</span></td><td>${k.ends === 'Never ends' ? 'Never ends' : k.expires ? h`${fmtDate(k.expires)}<br><span class="${n < 0 ? 'bad' : n <= 14 ? 'warn' : 'soft'}">${n < 0 ? 'Expired' : inDays(n)}</span>` : h`<span class="warn">Date not added</span>`}</td><td><div class="row">${k.url ? ext(k.url, 'Replace', 'btn') : ''}${k.auto ? '' : h`<button data-key="${k.id}">${k.expires || k.ends === 'Never ends' ? 'Edit' : 'Add date'}</button>`}</div></td></tr>`; })}</table></div><p class="soft">You are warned on Today 14 days before a key ends. Hostinger, AWS and Razorpay do not report end dates, so type in the one you chose when you made the key.</p></section>`; }],
  setup: ['Setup', () => h`${head('Setup', 'What is connected, and saving across devices.')}
    ${(() => { const c = checklist(state, snap, claude, vault), n = c.filter((x) => x.ok).length; return h`<section><h2>${n} of ${c.length} ready</h2><div class="scroll"><table class="fit"><tr><th>Item</th><th>Status</th></tr>${c.map((x) => h`<tr><td><a href="#${x.page}">${x.name}</a><br><span class="soft">${x.auto ? 'Automatic' : 'Typed in'}</span></td><td><span class="${x.ok ? 'good' : 'warn'}">${x.ok ? '✓' : '!'} ${x.text}</span></td></tr>`)}</table></div></section>`; })()}
    <section><h2>Connections</h2><div class="scroll"><table><tr><th>Service</th><th>Status</th><th>Keys needed</th></tr>${Object.entries(SOURCES).map(([k, s]) => h`<tr><td>${ext(s.where, s.name)}</td><td>${!snap[k] ? 'Not connected' : snap[k].error ? h`<span class="bad">${snap[k].error}</span>` : h`<span class="good">Working</span>, ${ago(snap[k].at)}`}</td><td>${s.mac ? 'Kept in your Mac\'s Keychain' : s.secrets.join(', ') || 'None'}</td></tr>`)}</table></div><p>Run <code>npm run connect</code> in the project folder to add or replace keys. They go straight into GitHub's encrypted secrets, except Razorpay's, which stays in your Mac's Keychain. None of them reach this page.</p>${gh ? h`<div class="row"><button data-s="run">Sync now</button></div>` : ''}</section>
    <section><h2>Who can open this</h2>${phone() ? h`<p>Only the devices below. Any other device needs the passphrase and a code from your phone.</p>${gh ? '' : h`<p class="warn">This is only saved on this device. Turn on “Save changes for everyone” below so other devices are stopped too.</p>`}<div class="scroll"><table class="fit"><tr><th>Device</th><th>Approved</th><th></th></tr>${phone().devices.map((d) => h`<tr><td>${d.name}</td><td>${fmtDate(d.at)}</td><td>${d.id === deviceId() ? 'This device' : h`<button data-drop="${d.id}">Remove</button>`}</td></tr>`)}</table></div><div class="row"><button data-phone>Change phone</button></div>` : h`<div class="empty"><p>Connect the authenticator app on your phone. After that, a new device needs the passphrase and a code from your phone.</p><button class="primary" data-phone>Set up phone code</button></div>`}<p class="soft">The page itself is public, but it shows nothing without the passphrase. Never share the passphrase: someone technical who has it could read the encrypted company files without this page. The vault is not in those files.</p></section>
    <section><h2>Save changes for everyone</h2>${gh ? h`<p>Changes save to ${gh.repo}.</p><div class="row"><button data-s="forget">Disconnect this device</button></div>` : h`<form id="ghform" class="empty"><p>Without this, edits stay on this device. Open ${ext(tokenLink(), 'this GitHub page')}. The name, end date and permissions are filled in. Under “Repository access”, choose “Only select repositories”, pick ${guessRepo().split('/')[1] || 'this repository'}, then generate the token and paste it here.</p><label for="gr">Repository</label><input id="gr" required pattern=".+/.+" title="owner/repository" value="${guessRepo()}"><label for="gt">Token</label><input id="gt" type="password" autocomplete="off" required><button class="primary">Connect</button><p class="bad" id="gmsg" role="alert"></p></form>`}</section>`],
};
const tokenLink = () => `https://github.com/settings/personal-access-tokens/new?name=Command+Centre+saving&description=Saves+edits+made+on+the+site&target_name=${encodeURIComponent(guessRepo().split('/')[0])}&expires_in=90&contents=write&actions=write`;
function guessRepo() { const o = location.hostname.match(/^([\w-]+)\.github\.io$/)?.[1], r = location.pathname.split('/')[1]; return o && r ? `${o}/${r}` : ''; }

const NAV = [['Every day', ['ceo', 'today', 'clients', 'money']], ['Company', ['risk', 'code', 'tools', 'accounts', 'review']], ['Keys and settings', ['vault', 'links', 'setup']]];
function render(focus) {
  state = withClaude(state, claude);
  const p = PAGES[location.hash.slice(1)] ? location.hash.slice(1) : 'ceo';
  $('#nav').innerHTML = NAV.map(([g, ks]) => h`<span class="grp">${g}</span>${ks.map((k) => h`<a href="#${k}" ${k === p ? h`aria-current="page"` : ''}>${PAGES[k][0]}</a>`)}`).join('');
  $('#nav [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  if (p !== 'ceo') meeting(false);
  $('#view').innerHTML = PAGES[p][1](); document.title = `${PAGES[p][0]} | PTPL Command Centre`; syncLabel();
  if (focus) { scrollTo(0, 0); $('#view').focus({ preventScroll: true }); }
}
addEventListener('hashchange', () => state && render(true));

// ---------- actions ----------
async function saveVault() { if (!store.set(K + 'vault', JSON.stringify(await seal(vault, vaultPhrase, 'vault')))) toast('This browser refused to store the vault. Nothing was saved.'); }
const pitch = (l) => `Hi,

I read your post, "${l.title}". PolysiaTech is a cybersecurity company in India, and ${l.service === 'General security' ? 'this' : lower(l.service)} is work we do.

To give you a fixed price I need three things:
1. What is in scope (apps, APIs, cloud accounts)?
2. When do you need it finished?
3. Is it for a customer, an audit or your own assurance?

You would get a written report with evidence, severity and fixes, and one retest after you have fixed the findings.

PolysiaTech
hello@polysia.tech`;
document.addEventListener('click', async (e) => {
  const hit = e.target.closest('[data-hit]'); if (hit && state) return goTo(found[hit.dataset.hit]);
  if (e.target.closest('a[data-x=close]')) return shut();
  const b = e.target.closest('button'); if (!b || !state) return; const d = b.dataset, find = (list, i) => state[list].find((x) => x.id === i);
  if (b.id === 'lockbtn') return lock();
  if (b.id === 'findbtn') return openSearch();
  if (b.id === 'leave') return meeting(false);
  if (d.x === 'close') return shut();
  if (d.detail) return show(detailPanel(ctx(), d.detail, (p) => PAGES[p][0]));
  if (d.act) return decide(d.dec, d.act, +d.days || 0);
  if (d.view === 'meeting') return meeting(true);
  if (d.view === 'print') return show(h`<div class="detail"><h2>Print one page</h2><p>Paper and saved PDFs are not encrypted. Anyone who has them can read them.</p><div class="row"><button type="button" data-x="close">Cancel</button><button type="button" class="primary" data-view="printnow">Print</button></div></div>`);
  if (d.view === 'printnow') return printNow();
  if (d.fx != null) { const x = rate(state); return form('settings', x || { date: today() }, (o) => upsert('settings', { ...o, id: 'fx' }), () => upsert('settings', { ...x, deleted: true })); }
  if (d.review != null) return form('reviews', reviewPage(ctx()).draft, (o) => upsert('reviews', o), live(state.reviews).some((r) => r.id === reviewPage(ctx()).draft.id) ? () => upsert('reviews', { ...reviewPage(ctx()).draft, deleted: true }) : null);
  if (d.add) edit(d.add, ['cash', 'income'].includes(d.add) ? { date: today() } : null);
  else if (d.edit) { const [l, i] = d.edit.split(/:(.*)/); edit(l, find(l, i)); }
  else if (d.phone != null) phone() ? withCode('Enter a code from the current phone to connect another one.', setupPhone) : setupPhone();
  else if (d.drop) withCode('This removes the device. It will need a code to open the site again.', () => { const p = phone(); upsert('settings', { ...p, devices: p.devices.filter((x) => x.id !== d.drop) }); });
  else if (d.key) edit('keys', keyList(state, snap).find((k) => k.id === d.key));
  else if (d.known) { const [name, url, group, method] = KNOWN.find(([n]) => n === d.known); edit('accounts', { name, url, group, method, twofa: 'Not checked' }); }
  else if (d.check) upsert('checks', { id: d.check, date: today() });
  else if (d.copy) copy(d.copy, 'Email copied');
  else if (d.paid) markPaid(find('bills', d.paid));
  else if (d.goal != null) form('goals', { ...state.goals[d.goal], idx: +d.goal }, ({ idx, ...o }) => { state.goals[idx] = o; state.goalsAt = Date.now(); save(); render(); });
  else if (d.pipe) { const l = snap.leads.data.items.find((x) => x.id === d.pipe), f = new Date(Date.now() + 3 * DAY); upsert('leads', { id: 'l-' + l.id, name: l.title, source: l.source === 'Freelancer' ? 'Freelancer' : 'Startup', stage: 'New', stageAt: today(), value: l.usd, currency: 'USD', followUp: isoDay(f), url: l.url, note: l.service }); toast('Added. Follow-up set for 3 days from now'); }
  else if (d.pitch) copy(pitch(snap.leads.data.items.find((x) => x.id === d.pitch)), 'Pitch copied. Edit it before you send it');
  else if (d.repo) edit('tools', { name: d.repo, kind: 'Internal', status: 'In use' });
  else if (d.v === 'add' || d.vadd) form('vault', d.vadd ? (({ id: account, name, login }) => ({ account, name, login }))(find('accounts', d.vadd)) : null, async (o) => { vault.items.push({ ...o, id: id(), changed: isoDay(new Date()) }); await saveVault(); render(); });
  else if (d.vnow) { const x = vault?.items.find((y) => y.id === d.vnow); if (x && $('#dlg [data-vnow]')) copySecret(x); }
  else if (d.vview) { const x = vault.items.find((y) => y.id === d.vview); withCode(`To view the ${lower(x.kind || 'Password')} for ${x.name}.`, () => reveal(x)); }
  else if (d.vedit) { const x = vault.items.find((y) => y.id === d.vedit); withCode(`To edit ${x.name}.`, () => form('vault', x, async (o) => { if (o.secret !== x.secret) o.changed = isoDay(new Date()); Object.assign(x, o); await saveVault(); render(); }, async () => { vault.items = vault.items.filter((y) => y !== x); await saveVault(); render(); })); }
  else if (d.vcopy) { const x = vault.items.find((y) => y.id === d.vcopy); withCode(`To copy the ${lower(x.kind || 'Password')} for ${x.name}.`, () => copySecret(x)); }
  else if (d.v === 'export') withCode('To download the encrypted backup.', () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([store.get(K + 'vault')], { type: 'application/json' })); a.download = `ptpl-vault-${isoDay(new Date())}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); });
  else if (d.s === 'forget') { store.set(K + 'gh', null); gh = null; sha = null; render(); }
  else if (d.s === 'run') { const r = await api('actions/workflows/sync.yml/dispatches', { method: 'POST', body: '{"ref":"main"}' }).catch(() => null); toast(r?.ok ? 'Sync started. Lock and reopen in about three minutes' : 'GitHub refused. The token needs Actions: read and write'); }
});
document.addEventListener('change', async (e) => {
  if (e.target.dataset.manual != null) { state.goals[e.target.dataset.manual].manual = Number(e.target.value) || 0; state.goalsAt = Date.now(); save(); render(); }
  if (e.target.id === 'vfile' && e.target.files[0]) {
    try { const t = await e.target.files[0].text(), j = JSON.parse(t); if (j.v !== 1 || !j.ct) throw 0; if (store.get(K + 'vault') && !confirm('Replace the vault in this browser with this backup?')) return; store.set(K + 'vault', JSON.stringify(j)); render(); toast('Backup restored. Open it with its vault phrase'); } catch { toast('That file is not a vault backup.'); }
  }
});
document.addEventListener('submit', async (e) => {
  if (e.target.closest('dialog')) return; e.preventDefault();
  const btn = $('button.primary', e.target); btn.disabled = true;
  try {
    if (e.target.id === 'unlock') {
      $('#lockmsg').textContent = '';
      try {
        if (held) { if (!(await codeOk($('#code').value, phone(held).totp))) throw new Error('That code is not right. Wait for the next one and try again.'); state = held; held = null; const p = phone(); p.devices = [...p.devices, thisDevice()]; p.updatedAt = Date.now(); $('#code').value = ''; save(); }
        else { await unlock($('#pass').value.trim()); $('#pass').value = ''; if (!approved(state)) { await saving; held = state; state = null; $('#passbox').hidden = true; $('#pass').disabled = true; $('#codebox').hidden = false; $('#code').required = true; $('#code').focus(); return; } }
        $('#lock').hidden = true; $('#app').hidden = false; history.replaceState(null, '', '#ceo'); poke(); render();
      } catch (x) { $('#lockmsg').textContent = x.message; }
    } else if (e.target.id === 'vform') {
      const p = $('#vp').value, raw = store.get(K + 'vault');
      if (raw) { try { vault = await open(JSON.parse(raw), p, 'vault'); } catch { $('#vmsg').textContent = 'That phrase does not open the vault.'; return; } vaultPhrase = p; }
      else { if (p === pass) { $('#vmsg').textContent = 'Use a different phrase from the company passphrase.'; return; } vault = { items: [] }; vaultPhrase = p; await saveVault(); }
      render();
    } else if (e.target.id === 'ghform') {
      gh = { repo: $('#gr').value.trim(), token: $('#gt').value.trim() };
      try { state = mergeState(await pullState(), state); if (tokenEnds) state.keys = [...(state.keys || []).filter((k) => k.id !== 'ghsave'), { id: 'ghsave', name: 'GitHub saving token', url: 'https://github.com/settings/personal-access-tokens', ends: 'Has an end date', expires: tokenEnds, updatedAt: Date.now() }]; store.set(K + 'gh', JSON.stringify(await seal(gh, pass, 'gh'))); render(); await save(); toast('Connected'); } catch (x) { gh = null; $('#gmsg').textContent = x.message; }
    }
  } finally { btn.disabled = false; }
});
const showTip = (e) => { const g = e.target.closest?.('g[data-tip]'); document.querySelectorAll('.tip').forEach((t) => t.remove()); if (!g) return; const c = g.closest('.chart'), t = document.createElement('div'); t.className = 'tip'; t.textContent = g.dataset.tip; const s = $('svg', c).getBoundingClientRect(); c.append(t); t.style.left = `${Math.min(s.width - t.offsetWidth / 2, Math.max(t.offsetWidth / 2, g.dataset.cx * s.width))}px`; t.style.top = `${g.dataset.cy * s.height - 6}px`; };
document.addEventListener('pointerover', showTip); document.addEventListener('focusin', showTip);
