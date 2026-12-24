import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as C from '../site/ceo.js';
import { mergeState, withClaude } from '../site/brief.js';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readPlan } from '../scripts/claude-usage.mjs';
import { plist } from '../scripts/lib/daily.mjs';
import { BOXES } from '../scripts/lib/files.js';
import { ceoPage, detail, detailPanel, printPage, reviewPage } from '../site/ceo-page.js';
import { sample } from './sample.js';
const NOW = new Date(2026, 11, 23, 12).getTime(), D = 86_400_000, H = 3600e3;
const ok = (data, at = NOW - H) => ({ at, data });
const repo = (critical = 0, secrets = 0) => ({ name: 'r', url: 'https://github.com/o/r', vulns: { critical, high: 0, medium: 0, low: 0 }, secrets, scanning: { dependencies: true, code: true, secrets: true }, top: [] });
const rz = (more = {}) => ok({ mode: 'live', daily: {}, other: {}, failed7: { count: 0, amount: 0 }, ...more });
const calm = () => ({ github: ok({ repos: [repo()] }), razorpay: rz() });
const cash = (amount, currency = 'INR') => ({ id: 'c' + currency, amount, currency, date: '2026-12-20', updatedAt: 1 });
const bill = (id, due, amount, more = {}) => ({ id, name: id, due, amount, currency: 'INR', cycle: 'monthly', updatedAt: 1, ...more });
const safe = (more = {}) => ({ cash: [cash(1200000)], bills: [bill('Rent', '2027-01-20', 100000)], ...more });
const level = (st, sn, hist = null, now = NOW) => C.verdict(st, sn, hist, now).level;

test('verdict: each rule', () => {
  assert.equal(level(safe(), calm()), 'good');
  assert.equal(level(safe({ leads: [{ id: 'l', name: 'L', stage: 'New', followUp: '2026-12-22' }] }), calm()), 'warn');
  assert.equal(level({ ...safe(), cash: [] }, calm()), 'blind');
  assert.equal(level(safe(), { ...calm(), razorpay: undefined }), 'blind');
  assert.equal(level(safe(), { ...calm(), github: { ...calm().github, error: 'x' } }), 'blind');
  assert.equal(level(safe(), { ...calm(), github: ok({ repos: [repo()] }, NOW - 49 * H) }), 'blind');
  assert.equal(level(safe(), { ...calm(), github: ok({ repos: [{ ...repo(), secrets: null }] }) }), 'blind');
  assert.equal(level(safe(), { ...calm(), github: ok({ repos: [repo(0, 1)] }) }), 'bad');
  assert.equal(level(safe(), { ...calm(), github: ok({ repos: [repo(1)] }) }), 'bad');
  assert.equal(level({ ...safe(), cash: [cash(290000)] }, calm()), 'bad');
  assert.equal(level({ ...safe(), cash: [cash(300000)] }, calm()), 'good');
  assert.equal(level(safe({ bills: [bill('Rent', '2026-12-16', 1000)] }), calm()), 'warn');
  assert.equal(level(safe({ bills: [bill('Rent', '2026-12-15', 1000)] }), calm()), 'bad');
});
test('decisions: at most 3, security first, then deadline, then amount', () => {
  const st = safe({ bills: [bill('Small', '2026-12-24', 10), bill('Big', '2026-12-24', 5000), bill('Late', '2026-12-22', 1)], leads: [{ id: 'l', name: 'L', stage: 'New', value: 9e6, currency: 'INR', followUp: '2026-12-01' }] });
  const d = C.decisions(st, { ...calm(), github: ok({ repos: [repo(1)] }) }, null, NOW);
  assert.deepEqual(d.open.map((x) => x.id.split(':')[1] || x.id), ['critical', 'Late', 'Big', 'Small', 'l']);
  assert.equal(d.top.length, 3); assert.equal(d.more.length, 2);
});
test('decisions: deadlines count from when history first saw the problem', () => {
  const rows = [['2026-12-10', 1], ['2026-12-11', 0], ['2026-12-15', 1], ['2026-12-16', null], ['2026-12-20', 2]].map(([d, critical]) => ({ d, v: { critical } }));
  assert.equal(C.decisions(safe(), { ...calm(), github: ok({ repos: [repo(1)] }) }, { rows }, NOW).top[0].deadline, '2026-12-22');
});
test('done, snooze and assign', () => {
  const st = safe(), sn = { ...calm(), github: ok({ repos: [repo(1)] }) }, get = (now = NOW, s = sn) => C.decisions(st, s, null, now), x = get().top[0];
  assert.equal(C.mark(x, 'snoozed', NOW, 8), null); assert.equal(C.mark({ ...x, days: 0 }, 'snoozed', NOW, 1), null);
  st.decisions = [C.mark(x, 'snoozed', NOW, 3)]; assert.equal(get().open.length, 0); assert.equal(get().snoozed.length, 1); assert.equal(get(NOW + 3 * D).open.length, 1);
  st.decisions = [C.mark(x, 'cto', NOW)]; assert.equal(get().cto[0].until, x.deadline); assert.match(get(NOW + 8 * D).open[0].back, /CTO/);
  st.decisions = [C.mark(x, 'done', NOW)]; assert.equal(get().open.length, 0);
  assert.match(get(NOW + D, { ...sn, github: ok({ repos: [repo(1)] }, NOW + D) }).open[0].back, /still found/);
  assert.equal(level(st, sn), 'bad'); // hiding a decision does not hide the fact
});
test('currencies stay apart without a rate', () => {
  const st = safe({ bills: [bill('Rent', '2027-01-20', 100000), bill('Tool', '2027-01-20', 1000, { currency: 'USD' })] });
  assert.deepEqual(C.spend(st, {}).totals, { INR: 100000, USD: 1000 });
  let l = C.cashLeft(st, {}); assert.equal(l.months, 12); assert.ok(l.notes.some((t) => /Leaves out \$1,000/.test(t)));
  st.settings = [{ id: 'fx', rate: 100, date: '2026-12-01' }]; assert.equal(C.cashLeft(st, {}).months, 6);
  assert.equal(C.combined({ INR: 5, USD: 1 }, null), null); assert.equal(C.combined({ INR: 5, USD: 1 }, { rate: 100 }), 105);
  assert.equal(C.cashLeft({ cash: [cash(1000)], bills: [bill('Tool', null, 5, { currency: 'USD' })] }, {}).months, null);
});
test('missing data is null, never zero', () => {
  const row = C.keyRow({ accounts: [{ id: 1, name: 'a', twofa: 'Not checked' }], goals: [{ name: 'B', target: 5, currency: 'USD', from: '2026-04-01', to: '2027-03-31' }] }, {}, null, NOW).v;
  for (const k of ['recINR', 'recUSD', 'spendINR', 'cashINR', 'months', 'critical', 'secrets', 'twofaOff', 'expiring', 'goal:USDB']) assert.equal(row[k], null, k);
  assert.equal(C.received({}, {}, NOW).month, null); assert.equal(C.keyRow({}, { github: { error: 'x', at: 1, data: { repos: [repo(2)] } } }, null, NOW).v.critical, null);
  assert.equal(C.received({}, { razorpay: rz() }, NOW).month.INR, 0);
});
test('money received: same days last month, test keys ignored', () => {
  const daily = { '2026-12-05': 100, '2026-11-10': 30, '2026-11-28': 70, '2026-10-31': 999 }, r = C.received({ income: [{ id: 1, name: 'x', amount: 5, currency: 'INR', date: '2026-12-01' }, { id: 2, name: 'y', amount: 9, currency: 'USD', date: '2026-12-02' }] }, { razorpay: rz({ daily }) }, NOW);
  assert.deepEqual(r.month, { INR: 105, USD: 9 }); assert.equal(r.lastSame.INR, 30); assert.equal(r.last.INR, 100);
  assert.equal(C.received({}, { razorpay: rz({ mode: 'test', daily }) }, NOW).month, null);
  assert.equal(C.received({}, { razorpay: rz() }, new Date(2026, 2, 31, 12).getTime()).sameDay, '2026-02-28');
});
test('spend: cycles, duplicates, AWS credits and unknown amounts', () => {
  const st = { bills: [bill('Claude renewal', '2027-01-01', 1200, { cycle: 'yearly' }), bill('Airtel', '', null), bill('Laptop', '2027-01-01', 9e4, { cycle: 'once' })], tools: [{ id: 1, name: 'Claude', cost: 100, currency: 'INR' }, { id: 2, name: 'AWS', cost: 50, currency: 'USD' }] };
  const aws = (credits) => ({ aws: ok({ thisMonth: 20, credits: -20, forecast: 30, plan: { credits } }), hostinger: ok({ items: [{ name: 'Mail', price: 1200, months: 12, currency: 'INR' }] }) });
  const s = C.spend(st, aws(50)); assert.deepEqual(s.totals, { INR: 200, USD: 0 }); assert.deepEqual(s.missing, ['Airtel']); assert.equal(s.skipped.length, 2);
  assert.equal(C.spend(st, aws(4)).totals.USD, 6);
});
test('bills ahead include the next round of a late monthly bill', () => {
  const b = C.billsAhead({ bills: [bill('Rent', '2026-12-21', 10), bill('No date', '', 5)] }, {}, NOW);
  assert.equal(b.items.length, 2); assert.equal(b.totals.INR, 20); assert.deepEqual(b.undated, ['No date']);
});
test('goal pace and finish date', () => {
  const g = (manual, from = '2026-12-14', to = '2027-03-23') => C.goals({ goals: [{ name: 'T', target: 100, currency: 'INR', from, to, manual }] }, {}, NOW)[0];
  assert.equal(g(10).pace, 1); assert.equal(g(10).reach, '2027-03-23'); assert.equal(g(10).status, 'ahead'); assert.equal(g(5).status, 'behind');
  assert.equal(g(0).reach, undefined); assert.equal(g(undefined).have, null); assert.equal(g(100).status, 'reached'); assert.equal(g(1, '2027-01-01').status, 'waiting');
});
test('pipeline is weighted by stage', () => {
  const p = C.pipeline({ leads: [['New', 100], ['Contacted', 100], ['Proposal sent', 100], ['Won', 100]].map(([stage, value], id) => ({ id, stage, value, currency: 'INR' })) }, NOW);
  assert.equal(p.weighted.INR, 85); assert.equal(p.open.length, 3);
});
test('history: one row a day, trends need 3 points, months are not compared', () => {
  let hst = null; for (const [d, recINR, critical] of [['2026-12-01', 5, 1], ['2026-12-16', 50, 2], ['2026-12-22', 80, null], ['2026-12-22', 90, 1]]) hst = C.addRow(hst, { d, v: { recINR, critical } });
  assert.equal(hst.rows.length, 3); assert.equal(C.trend(hst, 'recINR').length, 3); assert.equal(C.trend({ rows: hst.rows.slice(1) }, 'recINR'), null);
  const cur = { d: '2026-12-23', v: { recINR: 90, critical: 0 } };
  assert.deepEqual(C.changes(hst, cur, 1).items.map((i) => [i.key, i.good]), [['critical', true]]); assert.equal(C.changes(hst, cur, 7).items.length, 2);
  assert.deepEqual(C.changes({ rows: [{ d: '2026-12-31', v: { recINR: 90 } }] }, { d: '2027-01-01', v: { recINR: 0 } }, 1).items, []); assert.equal(C.changes(null, cur, 1), null);
});
test('Monday review covers last Monday to Sunday', () => {
  const w = C.reviewWeek(NOW); assert.deepEqual([w.monday, w.from, w.to], ['2026-12-21', '2026-12-14', '2026-12-20']);
  const r = C.draftReview(safe({ leads: [{ id: 1, name: 'Acme', stage: 'Won', stageAt: '2026-12-15' }], payments: [{ id: 1, name: 'Net', amount: 7, currency: 'INR', due: '2026-12-13', date: '2026-12-15' }] }), { razorpay: rz({ daily: { '2026-12-14': 5, '2026-12-21': 9 } }) }, null, NOW);
  assert.equal(r.moneyIn.INR, 5); assert.equal(r.moneyOut.INR, 7); assert.ok(r.wins.includes('Won Acme')); assert.ok(r.misses.includes('Net was paid 2 days late'));
});
test('edits to the new lists merge by newest', () => {
  for (const k of ['cash', 'income', 'payments', 'decisions', 'reviews', 'settings']) assert.equal(mergeState({ [k]: [{ id: 1, updatedAt: 1, v: 'old' }] }, { [k]: [{ id: 1, updatedAt: 2, v: 'new' }, { id: 2 }] })[k].length, 2);
  assert.equal(mergeState({ cash: [{ id: 1, updatedAt: 3, v: 'a' }] }, { cash: [{ id: 1, updatedAt: 2, v: 'b' }] }).cash[0].v, 'a');
});
test('search finds records and never the vault', () => {
  const ix = C.searchIndex({ accounts: [{ id: 'a', name: 'Bank', login: 'x@example.com' }], vault: [{ name: 'hidden' }] }, {}, [['money', 'Money']]);
  assert.equal(C.search(ix, 'bank')[0].row, 'accounts:a'); assert.equal(C.search(ix, 'hidden').length, 0);
});
test('setup checklist shows what is ready and what is left', () => {
  const st = { accounts: [{ id: 'a', name: 'AWS' }, { id: 'b', name: 'Bank' }], bills: [bill('Airtel bill', '', null), bill('Claude plan', '2027-01-01', 20)], tools: [{ id: 1, kind: 'Internal' }] };
  const get = (snap, claude, vault) => Object.fromEntries(C.checklist(st, snap, claude, vault).map((x) => [x.name, x])), none = get({}, null, null);
  assert.equal(Object.keys(none).length, 10); assert.equal(none['AWS usage'].ok, false); assert.match(none['Airtel bill'].text, /due date and amount/); assert.equal(none['Claude expiry'].ok, true);
  const x = get({ razorpay: rz({ mode: 'test' }), github: ok({ repos: [repo(), { ...repo(), secrets: null }] }), aws: ok({}) }, {}, { items: [{ name: 'other', account: 'a' }] });
  assert.equal(x['Razorpay logs'].ok, false); assert.match(x['GitHub vulnerabilities'].text, /1 of 2/); assert.equal(x['AWS usage'].ok, true); assert.match(x['Credential storage'].text, /1 of 2/);
});
test('rotation covers every encrypted file', () => {
  const src = readdirSync('scripts').filter((f) => f.endsWith('.mjs')).map((f) => readFileSync('scripts/' + f, 'utf8')).join();
  for (const [, name] of src.matchAll(/writeBox\('(\w+)'/g)) assert.ok(BOXES.includes(name), name);
  assert.match(readFileSync('.github/workflows/sync.yml', 'utf8'), /git add .*history\.enc\.json/);
});
test('pages draw with full and empty data, escape text and use no inline styles', () => {
  const s = sample(NOW), full = s.patch({ goals: [{ name: 'B', target: 5000, manual: 500, currency: 'USD', from: '2026-04-01', to: '2027-03-31' }], accounts: [{ id: 'a', name: '<img src=x>', twofa: 'No' }], bills: [bill('A', '', null), bill('B', '', null)], tools: [] });
  const make = (state, snap, history) => ({ state, snap, history, now: NOW, row: C.keyRow(state, snap, history, NOW) });
  for (const x of [make(full, s.snap, s.past(full, s.snap)), make({}, {}, null)]) {
    const html = [ceoPage(x), printPage(x), reviewPage(x).html].join('');
    assert.ok(!/<img|style=|NaN|undefined|Infinity|\[object/.test(html), html.match(/.{40}(<img|style=|NaN|undefined|Infinity|\[object).{20}/)?.[0]);
    for (const [, key] of html.matchAll(/data-detail="([^"]+)"/g)) { const d = detail(x, key); assert.ok(d, key); assert.ok(d.source && d.age, key); assert.ok(!/NaN|undefined|Infinity/.test(detailPanel(x, key, String)), key); }
  }
});

test('Claude renewal comes from the plan start date unless typed in', () => {
  const claude = { plan: { started: '2026-01-31' } }, go = (b, now = NOW) => withClaude({ bills: [{ name: 'Claude subscription', cycle: 'monthly', due: '', updatedAt: 1, ...b }] }, claude, now).bills[0];
  assert.equal(go({}).due, '2026-12-31'); assert.equal(go({}).updatedAt, 1);
  assert.equal(go({}, new Date(2027, 1, 10).getTime()).due, '2027-02-28');
  assert.equal(go({}, new Date(2027, 2, 1).getTime()).due, '2027-03-31');
  assert.equal(go({ cycle: 'yearly' }).due, '2027-01-31');
  assert.equal(go({ due: '2026-12-01', autoDate: true }).due, '2026-12-31');
  assert.equal(go({ due: '2027-01-31', autoDate: true }).due, '2027-01-31');
  assert.equal(go({ due: '2027-01-05' }).due, '2027-01-05');
  assert.equal(go({ name: 'Airtel bill' }).due, '');
  assert.equal(withClaude(null, claude), null);
});
test('only the plan and start date are read from the Claude settings', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'cc-')), 'c.json');
  writeFileSync(f, JSON.stringify({ oauthAccount: { emailAddress: 'x@example.com', organizationType: 'some_plan', subscriptionCreatedAt: '2026-01-31T10:00:00Z' } }));
  assert.deepEqual(readPlan(f), { plan: 'some_plan', started: '2026-01-31' });
  writeFileSync(f, '{}'); assert.equal(readPlan(f), null); assert.equal(readPlan(f + 'x'), null);
});
test('daily job file escapes its paths', () => { assert.match(plist('/a & b/node', '/h', '/bin'), /\/a &amp; b\/node/); });
