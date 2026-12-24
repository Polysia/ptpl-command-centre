// Draws the CEO page, its detail panels, the print page and the Monday review. The rules are in ceo.js.
import { h, ext, fmtDate, ago } from './html.js';
import { SOURCES, live, daysUntil, inDays, isoDay, money } from './brief.js';
import * as C from './ceo.js';

const list = (xs) => xs.join(', ');
const when = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const n = (key, text, cls = '') => h`<button type="button" class="n ${cls}" data-detail="${key}">${text}</button>`;
const need = (text, act) => h`<span class="need">${text}</span>${act || ''}`;
const connect = (names) => `Connect ${names.join(' and ')} with npm run connect`;
const cashLines = (state) => Object.entries(C.cashNow(state));

export function spark(points, label) {
  if (!points) return '';
  const W = 120, H = 28, t = (d) => new Date(d + 'T00:00:00').getTime(), a = t(points[0].d), span = t(points.at(-1).d) - a || 1, vs = points.map((p) => p.v), lo = Math.min(...vs), hi = Math.max(...vs);
  const xy = points.map((p) => [3 + (W - 6) * (t(p.d) - a) / span, hi === lo ? H / 2 : 3 + (H - 6) * (1 - (p.v - lo) / (hi - lo))]);
  // A gap in the history is left as a gap.
  const path = xy.map(([x, y], i) => `${i && t(points[i].d) - t(points[i - 1].d) < 3 * 864e5 ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(''), [ex, ey] = xy.at(-1);
  return h`<svg class="spark" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}, trend since ${when(points[0].d)}"><path d="${path}"/><circle cx="${ex.toFixed(1)}" cy="${ey.toFixed(1)}" r="3"/></svg>`;
}
const stat = (x, key, label, value, small, trendKey, act) => h`<div class="stat"><dt>${label}</dt><dd>${value == null ? '' : n(key, value)}${trendKey ? spark(C.trend(x.history, trendKey), label) : ''}<small>${small}</small>${act || ''}</dd></div>`;

// ---------- parts ----------
function moneyFacts(x) {
  const r = C.received(x.state, x.snap, x.now), s = C.spend(x.state, x.snap), cash = cashLines(x.state), left = C.cashLeft(x.state, x.snap), b = C.billsAhead(x.state, x.snap, x.now), fx = C.rate(x.state);
  const both = (o) => { const v = C.combined(o, fx); return v == null ? '' : ` About ${money(v)} together.`; };
  const gaps = [...r.missing.length ? [`${connect(r.missing)}.`] : [], ...r.notes.filter((t) => /test key/.test(t)), ...(r.at.filter(([, t]) => x.now - t > C.LIMITS.staleHours * 3600e3).map(([k, t]) => `${k} was last read ${ago(t)}.`))].join(' ');
  return {
    received: [r.month && C.amounts(r.month), r.month ? h`${C.amounts(r.lastSame)} by ${when(r.sameDay)} last month, ${C.amounts(r.last)} in all of it.${both(r.month)} ${gaps && need(gaps)}` : need(gaps)],
    spend: [s.totals && C.amounts(s.totals), s.totals ? h`${both(s.totals)} ${s.missing.length ? need(`Add amounts: ${list(s.missing)}.`) : 'Bills, tools, Hostinger and AWS after credits'}` : need('Add amounts to your bills on Money.')],
    cash: [cash.length ? C.amounts(Object.fromEntries(cash.map(([k, c]) => [k, c.amount]))) : null, cash.length ? `As of ${cash.map(([k, c]) => `${when(c.date)}${cash.length > 1 ? ` (${k})` : ''}`).join(', ')}` : need('Type in your bank balance.')],
    left: [left.months == null ? null : left.months > 120 ? 'Over 10 years' : `${left.months.toFixed(1)} months`, left.months == null ? need(left.why + '.') : 'If no money comes in' + (left.notes.some((t) => /salary/.test(t)) ? '. No salary or rent is in Bills' : '')],
    bills30: [b.totals ? C.amounts(b.totals) : b.items.length ? `${b.items.length} due` : b.undated.length ? null : 'None', h`${b.items.length ? `${b.items.length} payment${b.items.length > 1 ? 's' : ''}. Next: ${b.items[0].name}, ${inDays(b.items[0].days)}.` : ''} ${b.undated.length ? need(`Add dates: ${list(b.undated)}.`) : ''}`],
  };
}
const moneyPart = (x) => { const f = moneyFacts(x); return h`<section class="card wide"><h2>Money</h2><dl class="stats">
  ${stat(x, 'received', 'Received this month', ...f.received, 'recINR')}${stat(x, 'spend', 'Monthly spend', ...f.spend, 'spendINR')}
  ${stat(x, 'cash', 'Cash in bank', ...f.cash, 'cashINR', h`<button type="button" class="link noprint" data-add="cash">Update</button>`)}${stat(x, 'left', 'Cash will last', ...f.left, 'months')}
  ${stat(x, 'bills30', 'Bills, next 30 days', ...f.bills30)}</dl>${C.rate(x.state) ? '' : h`<p class="soft noprint">INR and USD are kept apart. <button type="button" class="link" data-fx>Add an exchange rate</button> to see them together.</p>`}</section>`; };

const goalLine = (g) => g.reach ? h`At this pace: <b>${fmtDate(g.reach)}</b>` : g.text;
const goalPart = (x) => { const gs = C.goals(x.state, x.snap, x.now); return h`<section class="card"><h2>Goals</h2>${gs.length ? gs.map((g) => h`<div class="goal"><div class="row between"><h3>${g.name}</h3>${{ ahead: h`<span class="good">✓ On pace</span>`, reached: h`<span class="good">✓ Reached</span>`, behind: h`<span class="warn">! Behind pace</span>` }[g.status] || ''}</div>
  ${g.have == null ? h`<p>${need(g.text)}</p>` : h`<meter min="0" max="${g.target}" value="${g.have}" aria-label="${g.name} progress"></meter><p>${n('goal:' + g.i, money(g.have, g.currency))} of ${money(g.target, g.currency)} ${spark(C.trend(x.history, `goal:${g.currency}${g.name}`), g.name)}</p><p class="soft">${goalLine(g)}. Target date ${fmtDate(g.to)}.</p>`}</div>`) : h`<p>${need('No goals are recorded.')}</p>`}</section>`; };

const revenuePart = (x) => {
  const p = C.pipeline(x.state, x.now), ls = x.snap.leads?.data?.items;
  return h`<section class="card wide"><h2>Revenue ahead</h2><dl class="stats">${stat(x, 'pipe', 'Likely from clients', p.open.length && Object.keys(p.weighted).length ? C.amounts(p.weighted) : null, p.open.length ? `${p.open.length} open client${p.open.length > 1 ? 's' : ''}, weighted by stage${p.unpriced ? `. ${p.unpriced} without a value` : ''}` : need('Add clients on the Clients page.'), 'pipeINR')}
    ${stat(x, 'due', 'Follow-ups this week', String(p.due.length), p.due.length ? `Next: ${p.due[0].name}, ${inDays(daysUntil(p.due[0].followUp, x.now))}` : 'None due')}</dl>
    <h3>Best client leads</h3>${ls ? ls.length ? h`<ol class="best">${ls.slice(0, 3).map((l) => h`<li>${n('lead:' + l.id, l.score, 'pt')}<span>${ext(l.url, l.title)}<br><span class="soft">${[l.budget, l.bids != null && `${l.bids} bids`].filter(Boolean).join(', ') || l.service}</span></span></li>`)}</ol>` : h`<p class="soft">No matching leads today.</p>` : h`<p>${need('No leads yet. They arrive with the first sync.')}</p>`}</section>`;
};
function riskFacts(x) {
  const r = C.risks(x.state, x.snap, x.now), gh = x.snap.github, off = (names) => names.length ? `${names.length} of ${r.repos.length} repositories not scanned` : `${r.repos.length} repositories scanned`;
  const none = need(gh ? gh.data ? 'Scanning is off in GitHub.' : 'GitHub did not sync.' : connect(['GitHub scanning']) + '.');
  return [
    ['critical', 'Critical vulnerabilities', r.critical, r.critical == null ? none : off(r.noVulnScan)],
    ['secrets', 'Leaked secrets', r.secrets, r.secrets == null ? none : off(r.noSecretScan)],
    ['twofaOff', 'Accounts without 2FA', r.accounts && r.twofaUnknown.length < r.accounts ? r.twofaOff.length : null, r.twofaUnknown.length ? need(`${r.twofaUnknown.length} of ${r.accounts} not checked yet.`) : r.accounts ? `${r.accounts} accounts checked` : need('Add your accounts.')],
    ['expiring', 'Expiring in 30 days', x.snap.hostinger?.data || r.expiring.length ? r.expiring.length : null, x.snap.hostinger?.data ? r.expiring[0] ? `${r.expiring[0].name}, ${inDays(r.expiring[0].days)}` : 'Hostinger and AWS checked' : need(connect(['Hostinger']) + '.')],
  ];
}
const riskPart = (x) => h`<section class="card"><h2>Risk</h2><dl class="stats small">${riskFacts(x).map(([k, label, v, small]) => h`<div class="stat ${v ? k === 'expiring' ? 'is-warn' : 'is-bad' : ''}"><dt>${label}</dt><dd>${v == null ? '' : n(k, v ? `! ${v}` : '0')}${spark(C.trend(x.history, k), label)}<small>${small}</small></dd></div>`)}</dl></section>`;

const changeList = (x, back, none) => { const c = C.changes(x.history, x.row, back); return !c ? h`<p class="soft">${none}</p>` : h`<p class="soft">Compared with ${fmtDate(c.date)}</p>${c.items.length ? h`<ul class="chg">${c.items.map((i) => h`<li><span class="${i.good ? 'good' : 'bad'}">${i.to > i.from ? '▲' : '▼'}<span class="sr">${i.good ? 'Better' : 'Worse'}</span></span> ${i.label}: ${n('hist:' + i.key, `${C.show(i.key, i.from)} → ${C.show(i.key, i.to)}`)}</li>`)}</ul>` : h`<p>Nothing changed.</p>`}`; };
const changePart = (x) => h`<section class="card wide"><h2>What changed</h2><div class="two"><div><h3>Since yesterday</h3>${changeList(x, 1, 'Shows after two days of syncs.')}</div><div><h3>Since last week</h3>${changeList(x, 7, 'Shows after a week of syncs.')}</div></div></section>`;

const mini = (xs, head) => xs.length ? h`<details class="mini"><summary>${head}</summary><ul>${xs.map((d) => h`<li>${d.title}, back ${fmtDate(d.until)} <button type="button" class="link" data-dec="${d.id}" data-act="open">Bring back</button></li>`)}</ul></details>` : '';
function decisionPart(x) {
  const d = C.decisions(x.state, x.snap, x.history, x.now);
  return h`<section class="decide"><h2>${d.open.length > 3 ? `Decide these 3 first, of ${d.open.length}` : 'Decide'}</h2>${d.top.length ? h`<ol>${d.top.map((t) => h`<li class="${t.days <= 0 ? 'late' : ''}"><div><h3>${t.title}</h3><p>If ignored: ${n('dec:' + t.id, t.cost, 'txt')}</p><p class="${t.days < 0 ? 'bad' : t.days <= 2 ? 'warn' : 'soft'}">Decide by ${fmtDate(t.deadline)}, ${inDays(t.days)}</p>${t.back ? h`<p class="warn">${t.back}</p>` : ''}</div>
    <div class="row noprint"><button type="button" class="primary" data-dec="${t.id}" data-act="done">Done</button><button type="button" data-dec="${t.id}" data-act="snooze">Snooze</button><button type="button" data-dec="${t.id}" data-act="cto">Assign to CTO</button></div></li>`)}</ol>` : h`<p class="soft">Nothing is waiting for a decision.</p>`}
    <div class="noprint">${d.more.length ? h`<details class="mini"><summary>${d.more.length} more waiting</summary><ul>${d.more.map((t) => h`<li>${n('dec:' + t.id, t.title, 'txt')}, ${inDays(t.days)}</li>`)}</ul></details>` : ''}${mini(d.cto, `${d.cto.length} with the CTO`)}${mini(d.snoozed, `${d.snoozed.length} snoozed`)}</div></section>`;
}
const ICON = { bad: '✕', blind: '?', warn: '!', good: '✓' };
const today = (x) => new Date(x.now).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
function verdictPart(x) {
  const v = C.verdict(x.state, x.snap, x.history, x.now), at = Object.values(x.snap).map((s) => s?.at || 0), last = Math.max(0, ...at);
  return h`<header class="verdict v-${v.level}"><div class="mark" aria-hidden="true">${ICON[v.level]}</div><div><p class="soft">${today(x)}. ${last ? `Synced ${ago(last)}` : 'Not synced yet'}</p><h1>${v.title}</h1><ul>${v.reasons.map((r) => h`<li>${n(r.key, r.text, 'txt')}</li>`)}</ul><details class="noprint"><summary>How this is decided</summary><ol>${C.RULES.map((r) => h`<li>${r}</li>`)}</ol><p class="soft">The first rule that matches wins.</p></details></div></header>`;
}
export function ceoPage(x) {
  const w = C.reviewWeek(x.now), ready = !live(x.state.reviews).some((r) => r.id === w.id);
  return h`<div class="ceo">${verdictPart(x)}<div class="row tools noprint"><button type="button" data-view="meeting">Meeting view</button><button type="button" data-view="print">Print</button>${ready ? h`<a class="btn" href="#review">Monday review is ready</a>` : ''}</div>
    ${decisionPart(x)}<div class="grid">${moneyPart(x)}${goalPart(x)}${riskPart(x)}${revenuePart(x)}${changePart(x)}</div></div>`;
}

// ---------- one printed page ----------
export function printPage(x) {
  const v = C.verdict(x.state, x.snap, x.history, x.now), d = C.decisions(x.state, x.snap, x.history, x.now), f = moneyFacts(x), p = C.pipeline(x.state, x.now), day = C.changes(x.history, x.row, 1), week = C.changes(x.history, x.row, 7);
  const line = ([label, [val, small]]) => h`<tr><th>${label}</th><td><b>${val ?? '–'}</b> ${small}</td></tr>`;
  const ch = (c) => !c ? 'Not enough history yet.' : c.items.length ? `${list(c.items.slice(0, 6).map((i) => `${i.label} ${C.show(i.key, i.from)} → ${C.show(i.key, i.to)}`))}${c.items.length > 6 ? `, and ${c.items.length - 6} more` : ''}.` : 'Nothing changed.';
  return h`<article class="sheet"><p>PTPL Command Centre. ${today(x)}. Confidential.</p><h1>${v.title}</h1><p>${v.reasons.slice(0, 5).map((r) => r.text).join('. ')}.</p>
    <h2>Decisions</h2>${d.top.length ? h`<ol>${d.top.map((t) => h`<li><b>${t.title}</b>, by ${fmtDate(t.deadline)}. ${t.cost}</li>`)}</ol>` : h`<p>None waiting.</p>`}
    <h2>Money</h2><table>${[['Received this month', f.received], ['Monthly spend', f.spend], ['Cash in bank', f.cash], ['Cash will last', f.left], ['Bills, next 30 days', f.bills30]].map(line)}</table>
    <h2>Goals</h2><table>${C.goals(x.state, x.snap, x.now).map((g) => line([g.name, [g.have == null ? null : `${money(g.have, g.currency)} of ${money(g.target, g.currency)}`, h`${goalLine(g)}`]]))}</table>
    <h2>Revenue ahead</h2><p>Likely from clients: <b>${p.open.length ? C.amounts(p.weighted) : '–'}</b>. Follow-ups this week: ${p.due.length ? list(p.due.slice(0, 4).map((l) => l.name)) : 'none'}.</p>
    <h2>Risk</h2><table>${riskFacts(x).map(([, label, val, small]) => line([label, [val, small]]))}</table>
    <h2>What changed</h2><p><b>Since yesterday:</b> ${ch(day)}</p><p><b>Since last week:</b> ${ch(week)}</p></article>`;
}

// ---------- Monday review ----------
export function reviewPage(x) {
  const r = C.draftReview(x.state, x.snap, x.history, x.now), old = live(x.state.reviews).sort((a, b) => b.id.localeCompare(a.id)), mine = old.find((o) => o.id === r.id);
  const lines = (t) => String(t || '').split('\n').filter(Boolean), ul = (xs, none) => xs.length ? h`<ul>${xs.map((t) => h`<li>${t}</li>`)}</ul>` : h`<p class="soft">${none}</p>`;
  const body = (o) => h`<div class="two"><div><h3>Wins</h3>${ul(lines(o.wins), 'None recorded.')}</div><div><h3>Misses</h3>${ul(lines(o.misses), 'None recorded.')}</div><div><h3>Money</h3><p>In: ${o.in}</p><p>Out: ${o.out}</p></div><div><h3>Priorities</h3><ol>${[o.p1, o.p2, o.p3].filter(Boolean).map((t) => h`<li>${t}</li>`)}</ol></div></div>`;
  const draft = { wins: r.wins.join('\n'), misses: r.misses.join('\n'), in: r.moneyIn ? C.amounts(r.moneyIn) : 'Not known. ' + connect(['Razorpay']), out: r.moneyOut ? C.amounts(r.moneyOut) : 'No bill was marked as paid', p1: r.priorities[0], p2: r.priorities[1], p3: r.priorities[2] };
  return { draft: { id: r.id, from: r.from, to: r.to, ...draft, ...mine, in: draft.in, out: draft.out }, html: h`<div class="head"><div><h1>Monday review</h1><p>${fmtDate(r.from)} to ${fmtDate(r.to)}</p></div><div class="row"><button type="button" class="primary" data-review>${mine ? 'Edit review' : 'Finish this review'}</button></div></div>
    <section><h2>${mine ? 'This week, saved' : 'This week, draft from your records'}</h2><div class="panel">${body(mine || draft)}</div>${r.notes.map((t) => h`<p class="soft">${t}</p>`)}</section>
    ${old.filter((o) => o !== mine).length ? h`<section><h2>Earlier reviews</h2>${old.filter((o) => o !== mine).map((o) => h`<details class="panel"><summary>${fmtDate(o.from)} to ${fmtDate(o.to)}</summary>${body(o)}</details>`)}</section>` : ''}` };
}

// ---------- details behind each number ----------
export function detail(x, key) {
  const [kind, arg] = key.split(/:(.*)/s), { state, snap, now } = x, at = (k) => snap[k]?.at ? `${ago(snap[k].at)}${snap[k].error ? ', and the last sync failed' : ''}` : 'never read', typed = (t) => t ? `typed in ${ago(t)}` : 'typed in, date not recorded';
  if (kind === 'received') { const r = C.received(state, snap, now); return { title: 'Received this month', value: r.month && C.amounts(r.month), source: [...r.at.map(([k]) => k), ...(r.rows.some((q) => q.manual) ? ['typed-in payments'] : [])].join(', ') || 'None connected', age: r.at.map(([k]) => `${k} ${at(k.toLowerCase())}`).join('; ') || '–', how: `Captured payments minus refunds, plus typed-in payments. Compared with the same days last month (to ${fmtDate(r.sameDay)}): ${C.amounts(r.lastSame)}. All of last month: ${C.amounts(r.last)}.`, rows: r.rows.slice(0, 40).map((q) => [`${q.name}, ${when(q.date)}`, money(q.amount, q.currency)]), notes: [...r.notes, ...r.missing.map((m) => `${m} is not available, so it is not counted.`), 'Bank transfers do not reach Razorpay. Add them on Money.'], page: 'money', trend: ['recINR', 'recUSD'] }; }
  if (kind === 'spend') { const s = C.spend(state, snap), ats = s.lines.map((l) => l.at).filter(Boolean); return { title: 'Monthly spend', value: s.totals && C.amounts(s.totals), source: [...new Set(s.lines.map((l) => l.from))].join(', ') || 'None', age: ats.length ? `Oldest figure ${ago(Math.min(...ats))}` : '–', how: 'Each regular cost as a monthly amount. Quarterly is divided by 3 and yearly by 12. One-time bills are left out.', rows: s.lines.map((l) => [`${l.name} (${l.from})${l.note ? `. ${l.note}` : ''}`, money(l.monthly, l.currency)]), notes: [...s.skipped.map((t) => `Not counted twice: ${t}.`), ...(s.missing.length ? [`Amount or billing period not known: ${list(s.missing)}.`] : [])], page: 'money', trend: ['spendINR', 'spendUSD'] }; }
  if (kind === 'cash') { const c = cashLines(state); return { title: 'Cash in bank', value: c.length ? C.amounts(Object.fromEntries(c.map(([k, v]) => [k, v.amount]))) : null, source: 'Typed in by hand', age: c.map(([, v]) => `Balance on ${fmtDate(v.date)}`).join('; ') || 'Never entered', how: 'The newest balance you typed in for each currency.', rows: live(state.cash).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12).map((v) => [fmtDate(v.date), money(v.amount, v.currency)]), notes: [], page: 'money', trend: ['cashINR', 'cashUSD'] }; }
  if (kind === 'left') { const l = C.cashLeft(state, snap), c = cashLines(state), s = C.spend(state, snap); return { title: 'Months of cash left', value: l.months == null ? null : l.months.toFixed(1), source: 'Your cash figure and monthly spend', age: c.map(([, v]) => `Balance on ${fmtDate(v.date)}`).join('; ') || 'Never entered', how: 'Cash in bank divided by monthly spend, as if no money comes in.', rows: [...c.map(([k, v]) => [`Cash (${k})`, money(v.amount, k)]), ...C.sums(s.totals).map(([k, v]) => [`Monthly spend (${k})`, money(v, k)])], notes: l.notes || [l.why + '.'], page: 'money', trend: ['months'] }; }
  if (kind === 'bills30' || kind === 'bills') { const b = C.billsAhead(state, snap, now); return { title: 'Bills in the next 30 days', value: b.totals ? C.amounts(b.totals) : String(b.items.length), source: 'Bills and Hostinger', age: snap.hostinger ? `Hostinger ${at('hostinger')}` : 'Bills are typed in', how: 'Every bill or renewal that is late or due within 30 days.', rows: b.items.map((i) => [`${i.name}, ${fmtDate(i.date)}`, i.amount != null ? money(i.amount, i.currency) : 'No amount']), notes: b.undated.length ? [`No date: ${list(b.undated)}.`] : [], page: 'money' }; }
  if (kind === 'goal') { const g = C.goals(state, snap, now)[arg]; if (!g) return null; return { title: g.name, value: g.have == null ? null : money(g.have, g.currency), source: g.source, age: typed(g.at), how: 'Pace is the amount received divided by the days since the goal started. The finish date assumes that pace continues.', rows: [['Target', money(g.target, g.currency)], ['Started', fmtDate(g.from)], ['Target date', fmtDate(g.to)], ...(g.pace != null ? [['Pace, per 30 days', money(g.pace * 30, g.currency)]] : []), ...(g.needed != null ? [['Needed, per month', money(g.needed, g.currency)]] : []), ['Reached at this pace', g.reach ? fmtDate(g.reach) : g.text]], notes: [], page: 'today', trend: [`goal:${g.currency}${g.name}`] }; }
  if (kind === 'pipe') { const p = C.pipeline(state, now); return { title: 'Likely from clients', value: C.amounts(p.weighted), source: 'Clients page', age: p.open.length ? typed(Math.max(...p.open.map((l) => l.updatedAt || 0))) : '–', how: `Each value times the chance for its stage: ${Object.entries(C.WEIGHTS).map(([k, v]) => `${k} ${v * 100}%`).join(', ')}. These chances are set by hand. Full value: ${C.amounts(p.full)}.`, rows: p.open.map((l) => [`${l.name}, ${l.stage}`, l.value ? `${money(l.value * C.WEIGHTS[l.stage], l.currency)} of ${money(l.value, l.currency)}` : 'No value']), notes: [], page: 'clients', trend: ['pipeINR', 'pipeUSD'] }; }
  if (kind === 'due') { const p = C.pipeline(state, now); return { title: 'Follow-ups this week', value: String(p.due.length), source: 'Clients page', age: 'Typed in', how: 'Open clients with a follow-up that is late or due within 7 days.', rows: p.due.map((l) => [l.name, `${fmtDate(l.followUp)}, ${inDays(daysUntil(l.followUp, now))}`]), notes: [], page: 'clients' }; }
  if (kind === 'lead') { const l = snap.leads?.data?.items.find((i) => i.id === arg); return l && { title: l.title, value: `${l.score} of 100`, source: l.source, age: `${at('leads')}; posted ${ago(l.posted)}`, how: '40 points for budget, 20 for few bids, 20 for being recent and 20 for matching a service you sell.', rows: [['Service', l.service], ['Budget', l.budget || 'Not given'], ['Bids', l.bids ?? 'Not given']], notes: [], page: 'clients' }; }
  if (kind === 'critical' || kind === 'secrets') { const r = C.risks(state, snap, now), crit = kind === 'critical', off = crit ? r.noVulnScan : r.noSecretScan, half = crit ? r.repos.filter((q) => q.vulns && (!q.scanning?.dependencies || !q.scanning?.code)).map((q) => q.name) : []; return { title: crit ? 'Critical vulnerabilities' : 'Leaked secrets', value: r[kind] == null ? null : String(r[kind]), source: crit ? 'GitHub Dependabot and code scanning' : 'GitHub secret scanning', age: at('github'), how: 'Open alerts across your repositories.', rows: r.repos.filter((q) => crit ? q.vulns?.critical : q.secrets).map((q) => [q.name, crit ? q.vulns.critical : q.secrets]), notes: [...(off.length ? [`Not scanned: ${list(off)}.`] : []), ...(half.length ? [`Only partly scanned: ${list(half)}.`] : [])], page: 'code', trend: [kind] }; }
  if (kind === 'twofaOff') { const r = C.risks(state, snap, now); return { title: 'Accounts without 2FA', value: String(r.twofaOff.length), source: 'Accounts page', age: 'Typed in', how: 'Accounts marked “No” for two-factor sign-in.', rows: r.twofaOff.map((a) => [a.name, 'Off']), notes: r.twofaUnknown.length ? [`Not checked: ${list(r.twofaUnknown.map((a) => a.name))}.`] : [], page: 'accounts', trend: ['twofaOff'] }; }
  if (kind === 'expiring') { const r = C.risks(state, snap, now); return { title: 'Expiring in 30 days', value: String(r.expiring.length), source: 'Hostinger and AWS', age: `Hostinger ${at('hostinger')}; AWS ${at('aws')}`, how: 'Renewals and plans that end within 30 days. Bills are counted under Money.', rows: r.expiring.map((e) => [e.name, `${fmtDate(e.date)}${e.auto ? ', renews automatically' : ''}`]), notes: [], page: 'money', trend: ['expiring'] }; }
  if (kind === 'dec' || kind === 'decisions') { const d = C.decisions(state, snap, x.history, now); if (kind === 'decisions') return { title: 'Decisions waiting', value: String(d.open.length), source: 'All sources', age: '–', how: 'Security first, then late or expiring payments, then revenue. Within each: deadline, then amount.', rows: d.open.map((t) => [t.title, inDays(t.days)]), notes: [], page: 'ceo', trend: ['open'] };
    const t = [...d.open, ...d.cto, ...d.snoozed].find((i) => i.id === arg); return t && { title: t.title, value: inDays(t.days), source: t.src, age: t.at ? ago(t.at) : 'Typed in', how: `Ranked in group ${t.tier} of 3: ${['security and survival', 'late or expiring payments', 'revenue'][t.tier - 1]}. The deadline is ${t.rule}.`, rows: [['Decide by', fmtDate(t.deadline)], ['If ignored', t.cost]], notes: [], page: t.page }; }
  if (kind === 'sources') return { title: 'What this is based on', value: null, source: 'All sources', age: 'Listed below', how: `A source counts as old after ${C.LIMITS.staleHours} hours.`, rows: Object.entries(SOURCES).map(([k, s]) => [s.name, !snap[k] ? 'Not connected' : `${at(k)}`]), notes: [], page: 'setup' };
  if (kind === 'hist') { const m = C.metric(arg); return m && { title: m[0], value: C.show(arg, x.row.v[arg]), source: 'Daily history, saved by each sync', age: 'Calculated now', how: 'One value is saved each day. Days when the source failed are left blank.', rows: [], notes: [], page: 'ceo', trend: [arg] }; }
  return null;
}
export function detailPanel(x, key, pageName) {
  const d = detail(x, key); if (!d) return null;
  const hist = (d.trend || []).map((k) => [k, (x.history?.rows || []).filter((r) => r.v[k] != null).slice(-14).reverse()]).filter(([, r]) => r.length);
  return h`<div class="detail"><div class="row between"><h2>${d.title}</h2><button type="button" data-x="close">Close</button></div>${d.value != null ? h`<p class="big num">${d.value}</p>` : ''}<dl><div><dt>Source</dt><dd>${d.source}</dd></div><div><dt>Age</dt><dd>${d.age}</dd></div><div><dt>How it is worked out</dt><dd>${d.how}</dd></div></dl>
    ${d.rows.length ? h`<table>${d.rows.map(([a, b]) => h`<tr><td>${a}</td><td class="r num">${b}</td></tr>`)}</table>` : ''}${d.notes.map((t) => h`<p class="soft">${t}</p>`)}
    ${hist.map(([k, rows]) => h`<details><summary>History${d.trend.length > 1 ? `, ${C.metric(k)[1]}` : ''}: ${rows.length} day${rows.length > 1 ? 's' : ''}</summary>${spark(C.trend(x.history, k), d.title)}<table>${rows.map((r) => h`<tr><td>${fmtDate(r.d)}</td><td class="r num">${C.show(k, r.v[k])}</td></tr>`)}</table></details>`)}
    ${d.page !== 'ceo' ? h`<a class="btn" href="#${d.page}" data-x="close">Open ${pageName(d.page)}</a>` : ''}</div>`;
}
