// The CEO page's rules. No page code here: the daily sync uses the same rules to save history.
// A number that is not known is null, never 0.
import { DAY, live, daysUntil, inDays, isoDay, rollForward, money, obligations } from './brief.js';

export const LIMITS = { cashMonths: 3, billLateDays: 7, staleHours: 48, expiryDays: 30, criticalFixDays: 7, secretFixDays: 1, twofaFixDays: 7, trendPoints: 3 };
export const WEIGHTS = { New: 0.1, Contacted: 0.25, 'Proposal sent': 0.5 };
export const RULES = [
  `Not okay: a leaked secret, an open critical vulnerability, a bill more than ${LIMITS.billLateDays} days late, or under ${LIMITS.cashMonths} months of cash.`,
  `Can't say yet: no cash figure, or GitHub or Razorpay is missing, failing or more than ${LIMITS.staleHours} hours old.`,
  'On track, but: none of the above, and at least one decision is waiting.',
  'On track: none of the above.',
];
const fmt = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const plus = (o, cur, n) => { o[cur] = (o[cur] || 0) + n; return o; };
export const sums = (o) => Object.entries(o || {}).sort(([a], [b]) => a === 'INR' ? -1 : b === 'INR' ? 1 : a.localeCompare(b));
export const amounts = (o) => { const all = sums(o), some = all.filter(([, v]) => v); return (some.length ? some : all.slice(0, 1)).map(([c, v]) => money(v, c)).join(' and ') || '–'; };
const dayOf = (now) => isoDay(new Date(now));
const shift = (now, n) => { const d = new Date(now); d.setDate(d.getDate() + n); return isoDay(d); };
const addDays = (date, n) => shift(new Date(date + 'T12:00:00').getTime(), n);
const good = (snap, k) => snap?.[k]?.data && !snap[k].error ? snap[k] : null;
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

// ---------- money ----------
export const rate = (state) => { const x = live(state.settings).find((s) => s.id === 'fx'); return x?.rate > 0 ? x : null; };
// Adds INR and USD only when the user has typed in a rate. Other currencies are never converted.
export function combined(o, fx) {
  if (!fx || !o || !o.USD || o.INR == null) return null;
  return (o.INR || 0) + o.USD * fx.rate;
}
export function cashNow(state) {
  const out = {};
  for (const c of live(state.cash)) { if (c.amount == null || !c.date) continue; const p = out[c.currency]; if (!p || c.date > p.date || (c.date === p.date && (c.updatedAt || 0) > (p.updatedAt || 0))) out[c.currency] = c; }
  return out;
}
export function received(state, snap, now = Date.now()) {
  const today = dayOf(now), d = new Date(now), month = today.slice(0, 7), lastEnd = isoDay(new Date(d.getFullYear(), d.getMonth(), 0)), prev = lastEnd.slice(0, 7);
  const sameDay = `${prev}-${String(Math.min(d.getDate(), +lastEnd.slice(8))).padStart(2, '0')}`;
  const rows = [], missing = [], notes = [], base = {}, at = [];
  const rz = snap?.razorpay;
  if (!rz?.data) missing.push('Razorpay');
  else if (rz.data.mode === 'test') notes.push('Razorpay is using a test key, so its payments are not counted.');
  else if (!rz.data.daily) missing.push('Razorpay');
  else {
    base.INR = 0; at.push(['Razorpay', rz.at]);
    for (const [date, amount] of Object.entries(rz.data.daily)) rows.push({ name: 'Razorpay', date, amount, currency: 'INR' });
    if (rz.data.capped) notes.push('Razorpay has more payments than one sync reads, so older ones may be missing.');
    if (Object.keys(rz.data.other || {}).length) notes.push(`Razorpay payments in ${Object.keys(rz.data.other).join(', ')} are not counted here.`);
  }
  for (const i of live(state.income)) if (i.amount && i.date) rows.push({ name: i.name, date: i.date, amount: i.amount, currency: i.currency, manual: true });
  const known = Object.keys(base).length || rows.length;
  const total = (from, to) => known ? rows.filter((r) => r.date >= from && r.date <= to).reduce((o, r) => plus(o, r.currency, r.amount), { ...base }) : null;
  return { month: total(month + '-01', today), lastSame: total(prev + '-01', sameDay), last: total(prev + '-01', lastEnd), between: total, sameDay, lastEnd, missing, notes, at,
    rows: rows.filter((r) => r.date >= prev + '-01' && r.date <= today && r.amount).sort((a, b) => b.date.localeCompare(a.date)) };
}
const norm = (s) => String(s || '').toLowerCase().replace(/\b(bill|renewal|subscription|plan)\b/g, '').replace(/[^a-z0-9]/g, '');
const same = (a, b) => a && b && (a === b || (Math.min(a.length, b.length) > 3 && (a.includes(b) || b.includes(a))));
export function spend(state, snap) {
  const lines = [], missing = [], skipped = [], bills = live(state.bills), months = { monthly: 1, quarterly: 3, yearly: 12 };
  const aws = snap?.aws?.data, host = snap?.hostinger?.data?.items || [];
  const covered = (n) => (aws && /^(aws|amazonwebservices)/.test(norm(n))) || (host.some((x) => x.price && x.months) && /hostinger/.test(norm(n)));
  for (const b of bills) {
    if (!months[b.cycle]) continue;
    if (covered(b.name)) skipped.push(`${b.name} (its connected service is counted instead)`);
    else if (b.amount == null) missing.push(b.name);
    else lines.push({ name: b.name, from: 'Bills', monthly: b.amount / months[b.cycle], currency: b.currency, at: b.updatedAt });
  }
  for (const t of live(state.tools)) {
    if (!t.cost) continue;
    const twin = bills.find((b) => months[b.cycle] && same(norm(b.name), norm(t.name)));
    if (twin && twin.amount != null) skipped.push(`${t.name} (already in Bills as ${twin.name})`);
    else if (covered(t.name)) skipped.push(`${t.name} (its connected service is counted instead)`);
    else lines.push({ name: t.name, from: 'Tools', monthly: t.cost, currency: t.currency, at: t.updatedAt });
    if (twin && twin.amount == null) missing.splice(missing.indexOf(twin.name), missing.includes(twin.name) ? 1 : 0);
  }
  for (const x of host) {
    if (bills.some((b) => same(norm(b.name), norm(x.name)))) skipped.push(`${x.name} from Hostinger (already in Bills)`);
    else if (x.price && x.months) lines.push({ name: x.name, from: 'Hostinger', monthly: x.price / x.months, currency: x.currency, at: snap.hostinger.at });
    else missing.push(x.name);
  }
  if (aws) {
    const full = aws.forecast ?? aws.thisMonth, left = Math.max(0, full - aws.thisMonth);
    const net = Math.max(0, aws.thisMonth + aws.credits) + Math.max(0, left - (aws.plan?.credits || 0));
    lines.push({ name: 'AWS after credits', from: aws.forecast != null ? 'AWS forecast' : 'AWS, month so far', monthly: net < 0.005 ? 0 : net, currency: 'USD', at: snap.aws.at, note: net < 0.005 ? `${money(full, 'USD')} of use is covered by credits` : '' });
  }
  const totals = lines.length ? lines.reduce((o, l) => plus(o, l.currency, l.monthly), {}) : null;
  return { totals, lines: lines.sort((a, b) => b.monthly - a.monthly), missing, skipped, payroll: [...bills, ...live(state.tools)].some((b) => /salar|payroll|wage|stipend|\brent\b/i.test(b.name)) };
}
export function cashLeft(state, snap) {
  const c = cashNow(state), s = spend(state, snap), fx = rate(state), cur = Object.keys(c), notes = [];
  if (!cur.length) return { months: null, why: 'Enter the cash in bank' };
  const costs = sums(s.totals).filter(([, v]) => v > 0);
  if (!costs.length) return { months: null, why: 'Add amounts to your bills' };
  if (s.missing.length) notes.push(`No amount for ${s.missing.join(', ')}.`);
  if (!s.payroll) notes.push('No salary or rent is in Bills, so the real figure may be shorter.');
  const inr = (o) => (o.INR || 0) + (o.USD || 0) * (fx?.rate || 0);
  let months = null, left = [];
  if (fx) {
    const have = inr(Object.fromEntries(cur.map((k) => [k, c[k].amount]))), out = inr(s.totals);
    if (out > 0) months = have / out;
    left = costs.filter(([k]) => !['INR', 'USD'].includes(k));
    notes.push(`INR and USD are combined at ${money(fx.rate)} to the dollar (${fx.date}).`);
  } else {
    for (const [k, v] of costs) if (c[k]) months = Math.min(months ?? Infinity, c[k].amount / v); else left.push([k, v]);
  }
  if (left.length) notes.push(`Leaves out ${left.map(([k, v]) => money(v, k)).join(' and ')} a month${fx ? '' : ', because no exchange rate is set'}.`);
  return months == null ? { months: null, why: 'Cash and costs are in different currencies. Add an exchange rate' } : { months, notes };
}
export function billsAhead(state, snap, now = Date.now(), days = LIMITS.expiryDays) {
  const items = obligations(state, snap, now).filter((o) => o.days <= days && (o.kind === 'bill' || (o.kind === 'renewal' && o.name !== 'AWS free plan ends')));
  // A monthly bill that is late or due now comes round again inside the window.
  for (const b of live(state.bills)) for (let next = rollForward(b.due, b.cycle); next && daysUntil(next, now) <= days; next = rollForward(next, b.cycle)) items.push({ name: b.name, date: next, days: daysUntil(next, now), amount: b.amount, currency: b.currency, page: 'money', kind: 'bill' });
  const priced = items.filter((i) => i.amount != null);
  return { items: items.sort((a, b) => a.days - b.days), totals: priced.length ? priced.reduce((o, i) => plus(o, i.currency || 'INR', i.amount), {}) : null, unpriced: items.filter((i) => i.amount == null).map((i) => i.name), undated: live(state.bills).filter((b) => !b.due).map((b) => b.name) };
}

// ---------- goals and revenue ----------
export function goals(state, snap, now = Date.now()) {
  return (state.goals || []).map((g, i) => {
    const have = Number(g.manual) || 0;
    const out = { i, name: g.name, target: g.target, currency: g.currency, from: g.from, to: g.to, source: 'Typed in', at: state.goalsAt };
    if (g.manual == null) return { ...out, have: null, status: 'unknown', text: 'Type in the amount received so far on Today' };
    const elapsed = -daysUntil(g.from, now) + 1, total = daysUntil(g.to, now) + elapsed, left = daysUntil(g.to, now);
    const o = { ...out, have, elapsed, left, pace: elapsed > 0 ? have / elapsed : null, needed: left > 0 ? Math.max(0, g.target - have) / (left / 30.4) : null };
    if (have >= g.target) return { ...o, status: 'reached', text: 'Reached' };
    if (elapsed <= 0) return { ...o, status: 'waiting', text: 'Has not started yet' };
    if (left < 0) return { ...o, status: 'behind', text: 'Ended before the target was reached' };
    if (!have) return { ...o, status: 'behind', text: 'Nothing received yet, so there is no date' };
    const days = Math.ceil((g.target - have) / o.pace), reach = days > 3650 ? null : shift(now, days);
    return { ...o, reach, status: have / g.target >= Math.min(1, elapsed / total) ? 'ahead' : 'behind', text: reach ? null : 'More than 10 years away at this pace' };
  });
}
export function pipeline(state, now = Date.now()) {
  const open = live(state.leads).filter((l) => WEIGHTS[l.stage]), priced = open.filter((l) => l.value);
  return { open, weighted: priced.reduce((o, l) => plus(o, l.currency, l.value * WEIGHTS[l.stage]), {}), full: priced.reduce((o, l) => plus(o, l.currency, l.value), {}), unpriced: open.length - priced.length,
    due: open.filter((l) => l.followUp && daysUntil(l.followUp, now) <= 7).sort((a, b) => a.followUp.localeCompare(b.followUp)) };
}

// ---------- risk ----------
export function risks(state, snap, now = Date.now()) {
  const gh = snap?.github?.data, repos = gh?.repos || [], acc = live(state.accounts);
  const count = (pick) => { const known = repos.filter((r) => pick(r) != null); return gh && known.length ? known.reduce((n, r) => n + pick(r), 0) : null; };
  return {
    critical: count((r) => r.vulns?.critical), high: count((r) => r.vulns?.high), secrets: count((r) => r.secrets), repos,
    noVulnScan: repos.filter((r) => !r.vulns).map((r) => r.name), noSecretScan: repos.filter((r) => r.secrets == null).map((r) => r.name),
    twofaOff: acc.filter((a) => a.twofa === 'No'), twofaUnknown: acc.filter((a) => !a.twofa || a.twofa === 'Not checked'), accounts: acc.length,
    expiring: obligations(state, snap, now).filter((o) => o.kind === 'renewal' && o.days <= LIMITS.expiryDays),
  };
}

// ---------- decisions ----------
const firstSeen = (history, key, fallback) => {
  let d = null;
  for (const r of [...(history?.rows || [])].reverse()) { const v = r.v[key]; if (v == null) continue; if (v > 0) d = r.d; else break; }
  return d || fallback;
};
// Security first, then money that is late or expiring, then revenue. Within each: deadline, then amount.
export function decisions(state, snap, history, now = Date.now()) {
  const all = [], today = dayOf(now), r = risks(state, snap, now), ghAt = snap?.github?.at, fx = rate(state);
  const add = (id, tier, title, cost, deadline, page, more = {}) => all.push({ id, tier, title, cost, deadline, page, days: daysUntil(deadline, now), ...more });
  const seen = (key) => firstSeen(history, key, ghAt ? dayOf(ghAt) : today);
  if (r.secrets) add('secrets', 1, `Replace ${plural(r.secrets, 'leaked secret')}`, 'Anyone who finds it can use it. Cost not known.', addDays(seen('secrets'), LIMITS.secretFixDays), 'code', { at: ghAt, src: 'GitHub', rule: `${LIMITS.secretFixDays} day after it was first seen` });
  if (r.critical) { const w = [...r.repos].sort((a, b) => (b.vulns?.critical || 0) - (a.vulns?.critical || 0))[0]; add('critical', 1, `Fix ${plural(r.critical, 'critical vulnerability', 'critical vulnerabilities')}, starting with ${w.name}`, 'Attackers look for known holes like this. Cost not known.', addDays(seen('critical'), LIMITS.criticalFixDays), 'code', { at: ghAt, src: 'GitHub', rule: `${LIMITS.criticalFixDays} days after it was first seen` }); }
  for (const a of r.twofaOff) add(`2fa:${a.id}`, 1, `Turn on 2FA for ${a.name}`, 'One stolen password is enough to take this account. Cost not known.', a.updatedAt ? addDays(dayOf(a.updatedAt), LIMITS.twofaFixDays) : today, 'accounts', { src: 'Accounts', rule: `${LIMITS.twofaFixDays} days after it was marked as off`, does: 'twofa', ref: a.id });
  const left = cashLeft(state, snap);
  if (left.months != null && left.months < LIMITS.cashMonths) add('cash', 1, `Extend your cash: ${left.months.toFixed(1)} months left`, `At this spend, cash runs out around ${shift(now, Math.floor(left.months * 30.4))}.`, addDays(today, 7), 'money', { src: 'Cash and bills', rule: '7 days from today' });
  for (const b of live(state.bills)) { const n = daysUntil(b.due, now); if (n != null && n <= 7) add(`bill:${b.id}:${b.due}`, 2, `Pay ${b.name}`, `${b.amount != null ? `${money(b.amount, b.currency)} ${n < 0 ? 'is late' : 'falls due'}.` : 'Amount not recorded.'} Late fees not known.`, b.due, 'money', { amount: b.amount, currency: b.currency, src: 'Bills', rule: 'the due date', does: 'bill', ref: b.id }); }
  for (const x of r.expiring) if (x.name === 'AWS free plan ends') add(`aws:${x.date}`, 2, 'Decide what to do when the AWS free plan ends', 'AWS may close the account or bill the card. Cost not known.', x.date, 'money', { at: snap.aws.at, src: 'AWS', rule: 'the end date' });
    else if (!x.auto) add(`renew:${x.name}:${x.date}`, 2, `Renew ${x.name}`, `${x.auto === false ? 'Auto-renewal is off.' : 'Auto-renewal is not confirmed.'} You could lose it${x.amount ? `; renewing costs ${money(x.amount, x.currency)}` : ''}.`, x.date, 'money', { amount: x.amount, currency: x.currency, at: snap.hostinger.at, src: 'Hostinger', rule: 'the expiry date' });
  const aws = snap?.aws?.data;
  if (aws?.spike) add('spike', 2, `Find out why ${aws.spike.service} cost jumped`, `${money(aws.spike.day, 'USD')} in a day, against ${money(aws.spike.avg, 'USD')} on a normal day.`, addDays(dayOf(snap.aws.at), 1), 'money', { amount: aws.spike.day, currency: 'USD', at: snap.aws.at, src: 'AWS', rule: '1 day after the sync that found it' });
  const f = snap?.razorpay?.data;
  if (f?.mode === 'live' && f.failed7?.count) add('failed', 3, `Recover ${plural(f.failed7.count, 'failed payment')}`, `${money(f.failed7.amount)} may be lost.`, addDays(dayOf(f.failed7.last || snap.razorpay.at), 3), 'money', { amount: f.failed7.amount, currency: 'INR', at: f.failed7.last || snap.razorpay.at, src: 'Razorpay', rule: '3 days after the last failure' });
  for (const l of pipeline(state, now).due) if (daysUntil(l.followUp, now) <= 0) add(`lead:${l.id}:${l.followUp}`, 3, `Follow up with ${l.name}`, l.value ? `A ${money(l.value, l.currency)} deal at “${l.stage}” could go cold.` : 'The deal could go cold. No value recorded.', l.followUp, 'clients', { amount: l.value, currency: l.currency, src: 'Clients', rule: 'the follow-up date', does: 'lead', ref: l.id });

  const size = (x, y) => { if (!x.amount || !y.amount) return (y.amount ? 1 : 0) - (x.amount ? 1 : 0); if (x.currency === y.currency) return y.amount - x.amount; const v = (z) => z.currency === 'INR' ? z.amount : z.currency === 'USD' && fx ? z.amount * fx.rate : null; return v(x) != null && v(y) != null ? v(y) - v(x) : 0; };
  all.sort((x, y) => x.tier - y.tier || x.days - y.days || size(x, y));
  const marks = new Map(live(state.decisions).map((d) => [d.id, d])), open = [], cto = [], snoozed = [];
  for (const x of all) {
    const m = marks.get(x.id);
    if (m && ['snoozed', 'cto'].includes(m.status) && today < m.until) { (m.status === 'cto' ? cto : snoozed).push({ ...x, until: m.until }); continue; }
    if (m?.status === 'done') { if (x.at ? x.at <= m.doneAt : today < m.until) continue; x.back = 'Marked done, but still found since'; }
    else if (m?.status === 'cto') x.back = 'Back from the CTO: not finished by the deadline';
    open.push(x);
  }
  return { top: open.slice(0, 3), more: open.slice(3), open, cto, snoozed };
}
// Returns the saved mark, or null when a snooze would pass the deadline.
export function mark(d, status, now = Date.now(), days = 0) {
  if (status === 'done') return { id: d.id, status, doneAt: now, until: shift(now, 7) };
  if (status === 'cto') return { id: d.id, status, until: d.days > 0 ? d.deadline : shift(now, 1) };
  return days > 0 && days <= d.days ? { id: d.id, status: 'snoozed', until: shift(now, days) } : null;
}

// ---------- the verdict ----------
export function verdict(state, snap, history, now = Date.now()) {
  const bad = [], blind = [], r = risks(state, snap, now), left = cashLeft(state, snap), d = decisions(state, snap, history, now);
  const say = (list, text, key) => list.push({ text, key });
  if (r.secrets) say(bad, `${plural(r.secrets, 'leaked secret')} in GitHub`, 'secrets');
  if (r.critical) say(bad, `${plural(r.critical, 'critical vulnerability', 'critical vulnerabilities')} open`, 'critical');
  for (const b of live(state.bills)) { const n = daysUntil(b.due, now); if (n != null && n < -LIMITS.billLateDays) say(bad, `${b.name} is ${-n} days late`, 'bills'); }
  if (left.months != null && left.months < LIMITS.cashMonths) say(bad, `${left.months.toFixed(1)} months of cash left`, 'left');
  if (!Object.keys(cashNow(state)).length) say(blind, 'No cash figure yet', 'cash');
  for (const [k, n] of [['github', 'GitHub'], ['razorpay', 'Razorpay']]) {
    const s = snap?.[k];
    if (!s) say(blind, `${n} is not connected`, 'sources'); else if (s.error || !s.data) say(blind, `${n} did not sync`, 'sources');
    else if (now - s.at > LIMITS.staleHours * 3600e3) say(blind, `${n} was last read ${Math.round((now - s.at) / DAY)} days ago`, 'sources');
    else if (k === 'razorpay' && s.data.mode === 'test') say(blind, 'Razorpay is using a test key', 'sources');
    else if (k === 'github' && (r.critical == null || r.secrets == null)) say(blind, 'GitHub scanning is off', 'sources');
  }
  const n = d.open.length, need = `${plural(n, 'thing')} ${n === 1 ? 'needs' : 'need'} you`;
  const wait = n ? [{ text: `${plural(n, 'decision')} waiting`, key: 'decisions' }] : [];
  if (bad.length) return { level: 'bad', word: 'Not okay', title: `Not okay: ${plural(bad.length, 'serious problem')} open`, reasons: [...bad, ...blind] };
  if (blind.length) return { level: 'blind', word: "Can't say yet", title: `Can't say yet${n ? `, but ${need}` : ': some facts are missing'}`, reasons: [...blind, ...wait] };
  if (n) return { level: 'warn', word: 'On track, but', title: `On track, but ${need}`, reasons: d.top.map((x) => ({ text: x.title, key: `dec:${x.id}` })) };
  return { level: 'good', word: 'On track', title: 'On track. Nothing needs you today', reasons: [{ text: 'No serious risk, late bill or waiting decision', key: 'sources' }] };
}

// ---------- history ----------
export const METRICS = {
  recINR: ['Received this month', 'INR', 1, 'month'], recUSD: ['Received this month', 'USD', 1, 'month'],
  spendINR: ['Monthly spend', 'INR', -1], spendUSD: ['Monthly spend', 'USD', -1],
  cashINR: ['Cash in bank', 'INR', 1], cashUSD: ['Cash in bank', 'USD', 1], months: ['Months of cash left', 'n1', 1],
  pipeINR: ['Weighted pipeline', 'INR', 1], pipeUSD: ['Weighted pipeline', 'USD', 1], clients: ['Open clients', 'n', 1],
  critical: ['Critical vulnerabilities', 'n', -1], high: ['High vulnerabilities', 'n', -1], secrets: ['Leaked secrets', 'n', -1], twofaOff: ['Accounts without 2FA', 'n', -1], expiring: ['Renewals within 30 days', 'n', -1], open: ['Decisions waiting', 'n', -1],
};
export const metric = (key) => METRICS[key] || (key.startsWith('goal:') ? [key.slice(8), key.slice(5, 8), 1] : null);
export const show = (key, v) => { const u = metric(key)?.[1]; return v == null ? '–' : u === 'n' ? String(v) : u === 'n1' ? v.toFixed(1) : money(v, u); };
export function keyRow(state, snap, history, now = Date.now()) {
  const c = cashNow(state), s = spend(state, snap).totals, p = pipeline(state, now), r = risks(state, snap, now), rec = received(state, snap, now).month, gh = good(snap, 'github');
  const two = (n) => n == null ? null : Math.round(n * 100) / 100, bad = (k) => snap?.[k]?.error;
  const v = {
    recINR: bad('razorpay') ? null : two(rec?.INR), recUSD: two(rec?.USD), spendINR: bad('hostinger') ? null : two(s?.INR), spendUSD: bad('aws') ? null : two(s?.USD),
    cashINR: two(c.INR?.amount), cashUSD: two(c.USD?.amount), months: bad('aws') || bad('hostinger') ? null : two(cashLeft(state, snap).months), pipeINR: two(p.weighted.INR), pipeUSD: two(p.weighted.USD), clients: p.open.length,
    critical: gh ? r.critical : null, high: gh ? r.high : null, secrets: gh ? r.secrets : null, twofaOff: r.accounts && r.twofaUnknown.length < r.accounts ? r.twofaOff.length : null,
    expiring: good(snap, 'hostinger') ? r.expiring.length : null, open: decisions(state, snap, history, now).open.length,
  };
  for (const g of goals(state, snap, now)) v[`goal:${g.currency}${g.name}`] = two(g.have);
  return { d: dayOf(now), at: now, v };
}
// One row a day. A second sync on the same day replaces the first.
export function addRow(history, row) {
  return { rows: [...(history?.rows || []).filter((r) => r.d !== row.d), row].sort((a, b) => a.d.localeCompare(b.d)).slice(-1100) };
}
export function trend(history, key, points = 30) {
  const all = (history?.rows || []).filter((r) => r.v[key] != null).slice(-points).map((r) => ({ d: r.d, v: r.v[key] }));
  return all.length >= LIMITS.trendPoints ? all : null;
}
export function changes(history, cur, back) {
  const now = new Date(cur.d + 'T12:00:00').getTime(), to = shift(now, -back), from = shift(now, back === 1 ? -4 : -14);
  const old = (history?.rows || []).filter((r) => r.d <= to && r.d >= from).at(-1);
  if (!old) return null;
  const items = [];
  for (const [k, v] of Object.entries(cur.v)) {
    const p = old.v[k], m = metric(k);
    if (v == null || p == null || v === p || !m) continue;
    if (m[3] === 'month' && old.d.slice(0, 7) !== cur.d.slice(0, 7)) continue; // the count restarts each month
    items.push({ key: k, label: m[0], from: p, to: v, good: (v > p) === (m[2] > 0) });
  }
  return { date: old.d, items: items.sort((a, b) => a.good - b.good) };
}

// ---------- Monday review ----------
export function reviewWeek(now = Date.now()) {
  const monday = shift(now, -((new Date(now).getDay() + 6) % 7));
  return { id: `r-${monday}`, monday, from: addDays(monday, -7), to: addDays(monday, -1) };
}
export function draftReview(state, snap, history, now = Date.now()) {
  const w = reviewWeek(now), inWeek = (d) => d >= w.from && d <= w.to, wins = [], misses = [], notes = [];
  const rec = received(state, snap, now), moneyIn = rec.between(w.from, w.to);
  const paid = live(state.payments).filter((p) => inWeek(p.date)), moneyOut = paid.some((p) => p.amount != null) ? paid.reduce((o, p) => p.amount == null ? o : plus(o, p.currency, p.amount), {}) : null;
  if (moneyIn && Object.values(moneyIn).some((v) => v > 0)) wins.push(`Received ${amounts(moneyIn)}`);
  for (const l of live(state.leads)) if (l.stage === 'Won' && inWeek(l.stageAt || '')) wins.push(`Won ${l.name}${l.value ? ` (${money(l.value, l.currency)})` : ''}`);
    else if (l.stage === 'Lost' && inWeek(l.stageAt || '')) misses.push(`Lost ${l.name}`);
  for (const p of paid) if (p.due && p.date > p.due) misses.push(`${p.name} was paid ${plural(daysUntil(p.date, new Date(p.due + 'T12:00:00').getTime()), 'day')} late`);
  for (const b of live(state.bills)) if (b.due && b.due <= w.to) misses.push(`${b.name} is ${inDays(daysUntil(b.due, now))}`);
  for (const l of pipeline(state, now).due) if (l.followUp <= w.to) misses.push(`Follow-up with ${l.name} is late`);
  const rows = history?.rows || [], a = rows.filter((r) => r.d >= addDays(w.from, -3) && r.d <= addDays(w.from, 1)).at(-1), z = rows.filter((r) => r.d <= w.to && r.d > addDays(w.from, 1)).at(-1);
  if (a && z) for (const k of ['critical', 'secrets', 'twofaOff']) { const n = z.v[k] - a.v[k]; if (a.v[k] == null || z.v[k] == null || !n) continue; (n < 0 ? wins : misses).push(`${METRICS[k][0]} went from ${a.v[k]} to ${z.v[k]}`); }
  else notes.push('There is not enough history yet to compare security over the week.');
  for (const g of goals(state, snap, now)) if (g.status === 'ahead' || g.status === 'reached') wins.push(`${g.name} is ${g.status === 'ahead' ? 'on pace' : 'reached'}`); else if (g.status === 'behind') misses.push(`${g.name} is behind pace`);
  if (rec.missing.length) notes.push(`Money in leaves out ${rec.missing.join(' and ')}.`);
  notes.push(...rec.notes, 'Money out counts only bills you marked as paid.');
  return { ...w, wins, misses, moneyIn, moneyOut, notes, priorities: decisions(state, snap, history, now).open.slice(0, 3).map((d) => d.title) };
}

// ---------- setup checklist ----------
// Every item the company asked for: whether it works now, and what is left to do.
export function checklist(state, snap, claude, vault) {
  const src = (name, k, extra) => { const s = snap?.[k]; return { name, ok: !!(s?.data && !s.error) && !extra, text: !s ? 'Not connected. Run npm run connect' : s.error || extra || 'Working', auto: true, page: { github: 'code' }[k] || 'money' }; };
  const bill = (name, re) => { const b = live(state.bills).find((x) => re.test(x.name)), gap = !b ? 'Add this bill' : [!b.due && 'due date', b.amount == null && 'amount'].filter(Boolean).join(' and '); return { name, ok: !!b && !gap, text: !b ? gap : gap ? `Type in the ${gap}` : `Next date ${fmt(b.due)}, ${inDays(daysUntil(b.due))}`, auto: !!b?.autoDate, page: 'money' }; };
  const tools = live(state.tools).filter((t) => t.kind === 'Internal'), acc = live(state.accounts), saved = vault && acc.filter((a) => inVault(vault, a)).length, repos = snap?.github?.data?.repos, off = repos?.filter((r) => !r.vulns || r.secrets == null).length;
  return [
    { name: 'Internal tools in use', ok: tools.length > 0, text: tools.length ? plural(tools.length, 'tool') + ' listed' : 'Add your tools', auto: false, page: 'tools' },
    src('AWS usage', 'aws'), src('AWS cost analysis', 'aws'), src('Hostinger expiry', 'hostinger'),
    src('Razorpay logs', 'razorpay', snap?.razorpay?.data?.mode === 'test' && 'Connected with a test key. Use a live key'),
    src('GitHub vulnerabilities', 'github', off ? `Scanning is off in ${off} of ${repos.length} repositories` : ''),
    bill('Claude expiry', /claude/i), bill('Airtel bill', /airtel/i),
    { name: 'Average Claude tokens a day', ok: !!claude, text: claude ? 'Working' : 'Run npm run connect claude', auto: true, page: 'code' },
    { name: 'Credential storage', ok: !!vault && saved === acc.length && saved > 0, text: vault ? `${saved} of ${plural(acc.length, 'account')} saved in this browser` : 'Open the vault to check', auto: false, page: 'vault' },
  ];
}
const plain = (s) => String(s || '').trim().toLowerCase();
export const inVault = (vault, a) => (vault?.items || []).some((x) => x.account === a.id || plain(x.name) === plain(a.name));

// ---------- search ----------
// The vault is left out on purpose.
export function searchIndex(state, snap, pages) {
  return [
    ...pages.map(([id, name]) => ({ type: 'Page', name, sub: '', page: id })),
    ...live(state.accounts).map((a) => ({ type: 'Account', name: a.name, sub: a.login, page: 'accounts', row: `accounts:${a.id}` })),
    ...live(state.bills).map((b) => ({ type: 'Bill', name: b.name, sub: b.due ? `${inDays(daysUntil(b.due))}` : 'No due date', page: 'money', row: `bills:${b.id}` })),
    ...(snap?.hostinger?.data?.items || []).map((x) => ({ type: 'Renewal', name: x.name, sub: x.expires ? `expires ${inDays(daysUntil(x.expires))}` : '', page: 'money' })),
    ...live(state.leads).map((l) => ({ type: 'Client', name: l.name, sub: l.stage, page: 'clients', row: `leads:${l.id}` })),
  ];
}
export function search(index, q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return index.filter((x) => x.type === 'Page');
  return index.filter((x) => words.every((w) => `${x.type} ${x.name} ${x.sub}`.toLowerCase().includes(w)))
    .sort((a, b) => b.name.toLowerCase().startsWith(words[0]) - a.name.toLowerCase().startsWith(words[0])).slice(0, 12);
}
