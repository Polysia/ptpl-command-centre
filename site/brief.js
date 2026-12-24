// Turns every source into one ranked list. Used by the Today page and by the optional Telegram brief.
export const DAY = 86_400_000;
export const LISTS = ['accounts', 'bills', 'tools', 'leads', 'cash', 'income', 'payments', 'decisions', 'reviews', 'settings', 'keys', 'checks'];
export const live = (list) => (list || []).filter((x) => !x.deleted);
export function daysUntil(date, now = Date.now()) {
  if (!date) return null;
  const d = new Date(String(date).length === 10 ? date + 'T00:00:00' : date);
  if (isNaN(d)) return null;
  const a = new Date(now); a.setHours(0, 0, 0, 0); d.setHours(0, 0, 0, 0);
  return Math.round((d - a) / DAY);
}
export const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function rollForward(date, cycle) {
  const step = { monthly: 1, quarterly: 3, yearly: 12 }[cycle];
  if (!step || !date) return null;
  const [y, m, d] = date.split('-').map(Number);
  const last = new Date(y, m - 1 + step + 1, 0).getDate();
  return isoDay(new Date(y, m - 1 + step, Math.min(d, last)));
}
// Fills in the Claude renewal from the plan's start date. A date someone typed in is left alone.
export function withClaude(state, claude, now = Date.now()) {
  const from = claude?.plan?.started; if (!state || !from) return state;
  const step = { monthly: 1, quarterly: 3, yearly: 12 }, [y, m, d] = from.split('-').map(Number), today = isoDay(new Date(now));
  return { ...state, bills: (state.bills || []).map((b) => {
    if (b.deleted || !/claude/i.test(b.name) || !step[b.cycle] || (b.due && !b.autoDate)) return b;
    // Count from the start each time, so a plan begun on the 31st returns to the 31st.
    let due; for (let n = step[b.cycle]; !due || due < today; n += step[b.cycle]) due = isoDay(new Date(y, m - 1 + n, Math.min(d, new Date(y, m + n, 0).getDate())));
    return { ...b, due: b.due > due ? b.due : due, autoDate: true };
  }) };
}
export function money(n, cur = 'INR') {
  if (n == null || isNaN(n)) return '–';
  try { return new Intl.NumberFormat(cur === 'INR' ? 'en-IN' : 'en-US', { style: 'currency', currency: cur, maximumFractionDigits: Math.abs(n) < 100 && n % 1 ? 2 : 0 }).format(n); }
  catch { return `${cur} ${n}`; }
}
export const inDays = (d) => d < -1 ? `${-d} days overdue` : d === -1 ? '1 day overdue' : d === 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days`;

// Newest edit of each item wins, so two people can edit from different devices.
export function mergeState(a, b) {
  if (!a) return b; if (!b) return a;
  const out = { ...a, ...b, goals: (b.goalsAt || 0) > (a.goalsAt || 0) ? b.goals : a.goals, goalsAt: Math.max(a.goalsAt || 0, b.goalsAt || 0) };
  for (const k of LISTS) {
    const m = new Map((a[k] || []).map((x) => [x.id, x]));
    for (const x of b[k] || []) { const p = m.get(x.id); if (!p || (x.updatedAt || 0) > (p.updatedAt || 0)) m.set(x.id, x); }
    out[k] = [...m.values()];
  }
  return out;
}

// Every key the Command Centre relies on. Only names, links and end dates are kept here, never the keys.
export const KEYS = [['github', 'GitHub scanning token', 'https://github.com/settings/personal-access-tokens'], ['ghsave', 'GitHub saving token', 'https://github.com/settings/personal-access-tokens'], ['hostinger', 'Hostinger token', 'https://hpanel.hostinger.com/profile/api'], ['aws', 'AWS access key', 'https://console.aws.amazon.com/iam/home#/users'], ['razorpay', 'Razorpay key', 'https://dashboard.razorpay.com/app/website-app-settings/api-keys']];
export function keyList(state, snap) {
  const mine = new Map((state?.keys || []).map((k) => [k.id, k])), seen = snap?.github?.data?.expires;
  const base = KEYS.map(([id, name, url]) => ({ id, name, url, expires: '', ends: 'Has an end date', ...mine.get(id), ...(id === 'github' && seen ? { expires: seen, ends: 'Has an end date', auto: true } : {}) }));
  return [...base, ...live(state?.keys).filter((k) => !KEYS.some(([id]) => id === k.id))];
}
export function obligations(state, snap, now = Date.now()) {
  const out = [];
  for (const b of live(state.bills)) if (b.due) out.push({ name: b.name, date: b.due, days: daysUntil(b.due, now), amount: b.amount, currency: b.currency, page: 'money', kind: 'bill' });
  for (const h of snap?.hostinger?.data?.items || []) if (h.expires) out.push({ name: h.name, date: h.expires, days: daysUntil(h.expires, now), amount: h.price, currency: h.currency, auto: h.autoRenew, page: 'money', kind: 'renewal' });
  for (const l of live(state.leads)) if (l.followUp && !['Won', 'Lost'].includes(l.stage)) out.push({ name: `Follow up: ${l.name}`, date: l.followUp, days: daysUntil(l.followUp, now), page: 'clients', kind: 'follow-up' });
  const x = snap?.aws?.data?.plan?.expires; if (x) out.push({ name: 'AWS free plan ends', date: x, days: daysUntil(x, now), page: 'money', kind: 'renewal' });
  for (const k of keyList(state, snap)) if (k.expires && k.ends !== 'Never ends') out.push({ name: k.name, date: k.expires, days: daysUntil(k.expires, now), page: 'links', kind: 'token' });
  return out.filter((o) => o.days != null).sort((p, q) => p.days - q.days);
}

export function buildBrief(state, snap, now = Date.now()) {
  const out = [], add = (level, title, detail, page) => out.push({ level, title, detail, page });
  for (const o of obligations(state, snap, now)) {
    const amt = o.amount ? `${money(o.amount, o.currency)}. ` : '';
    const window = o.kind === 'renewal' ? 30 : o.kind === 'bill' ? 7 : o.kind === 'token' ? 14 : 0;
    if (o.days <= window) {
      const autoSafe = o.auto && o.days >= 0;
      add(autoSafe ? 2 : o.days <= 2 ? 0 : 1, o.kind === 'token' ? `${o.name} ${o.days < 0 ? 'has expired' : 'expires ' + inDays(o.days)}` : `${o.name} ${o.kind === 'follow-up' ? (o.days < 0 ? 'is overdue' : 'is due today') : o.days < 0 ? 'is overdue' : 'is due ' + inDays(o.days)}`, o.kind === 'token' ? 'Create a new one, then run npm run connect.' : `${amt}${o.auto === false ? 'Auto-renewal is off.' : o.auto ? 'Auto-renewal is on; check the card.' : o.days < 0 ? inDays(o.days) + '.' : ''}`.trim(), o.page);
    }
  }
  const undated = live(state.bills).filter((b) => !b.due);
  if (undated.length) add(1, `Add a due date for ${undated.map((b) => b.name).join(', ')}`, 'Reminders start once there is a date.', 'money');

  const repos = snap?.github?.data?.repos || [];
  const sum = (k) => repos.reduce((n, r) => n + (r.vulns?.[k] || 0), 0);
  const crit = sum('critical'), high = sum('high'), secrets = repos.reduce((n, r) => n + (r.secrets || 0), 0);
  const worst = [...repos].sort((a, b) => (b.vulns?.critical || 0) * 10 + (b.vulns?.high || 0) - (a.vulns?.critical || 0) * 10 - (a.vulns?.high || 0))[0];
  if (secrets) add(0, `${secrets} leaked secret${secrets > 1 ? 's' : ''} found in GitHub`, 'Rotate the key first, then remove it from the code.', 'code');
  if (crit || high) add(crit ? 0 : 1, `${crit} critical and ${high} high vulnerabilities open`, `Start with ${worst.name}.`, 'code');

  const pay = snap?.razorpay?.data;
  if (pay?.failed7?.count) add(1, `${pay.failed7.count} Razorpay payment${pay.failed7.count > 1 ? 's' : ''} failed this week`, `${money(pay.failed7.amount)} may be recoverable with a new payment link.`, 'money');
  const aws = snap?.aws?.data;
  if (aws?.spike) add(1, `AWS spend jumped to ${money(aws.spike.day, 'USD')} in a day`, `The week before averaged ${money(aws.spike.avg, 'USD')} a day. Biggest service: ${aws.spike.service}.`, 'money');
  if (aws?.plan?.credits != null && aws.plan.credits < 20) add(1, `AWS credits are down to ${money(aws.plan.credits, 'USD')}`, 'Usage is billed to the card once they run out.', 'money');

  for (const a of live(state.accounts)) if (a.twofa === 'No') add(0, `Turn on 2FA for ${a.name}`, 'This account is marked as having no second factor.', 'accounts');
  const unk = live(state.accounts).filter((a) => !a.twofa || a.twofa === 'Not checked');
  if (unk.length) add(2, `Confirm 2FA on ${unk.length} account${unk.length > 1 ? 's' : ''}`, unk.map((a) => a.name).join(', '), 'accounts');
  const rot = live(state.accounts).filter((a) => a.rotated && daysUntil(a.rotated, now) < -180);
  if (rot.length) add(2, `${rot.length} password${rot.length > 1 ? 's are' : ' is'} older than 180 days`, rot.map((a) => a.name).join(', '), 'accounts');

  const lead = snap?.leads?.data?.items?.[0];
  if (lead) add(2, `Best new client lead: ${lead.title}`, [lead.budget, lead.bids != null ? `${lead.bids} bids so far` : null].filter(Boolean).join(', '), 'clients');

  for (const [k, s] of Object.entries(snap || {})) if (s && s.error) add(1, `${SOURCES[k]?.name || k} did not sync`, s.error, 'setup');
  return out.sort((a, b) => a.level - b.level);
}
export const SOURCES = {
  leads: { name: 'Client leads', secrets: [], optional: ['FREELANCER_TOKEN'], where: 'https://accounts.freelancer.com/settings/develop' },
  aws: { name: 'AWS', secrets: ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY'], where: 'https://console.aws.amazon.com/iam/home#/users' },
  razorpay: { name: 'Razorpay', mac: true, secrets: ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET'], where: 'https://dashboard.razorpay.com/app/website-app-settings/api-keys' },
  hostinger: { name: 'Hostinger', secrets: ['HOSTINGER_TOKEN'], where: 'https://hpanel.hostinger.com/profile/api' },
  github: { name: 'GitHub scanning', secrets: ['GH_SCAN_TOKEN'], where: 'https://github.com/settings/personal-access-tokens/new' },
};
