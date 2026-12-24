import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { seal, open } from '../site/crypto.js';
import { mergeState, rollForward, buildBrief, daysUntil } from '../site/brief.js';
import { serviceOf, isShady } from '../scripts/lib/score.js';
import * as S from '../scripts/lib/sources.js';
import { readUsage } from '../scripts/claude-usage.mjs';
const NOW = Date.parse('2026-12-23T12:00:00Z'), D = 86_400_000;
const mock = (fn) => { globalThis.fetch = async (u, o) => { const r = fn(String(u), o); return r?.status ? new Response('{}', { status: r.status }) : new Response(JSON.stringify(r)); }; };

test('encryption: round trip, wrong phrase, swapped file, tampering', async () => {
  const b = await seal({ a: '₹' }, 'p', 'state');
  assert.deepEqual(await open(b, 'p', 'state'), { a: '₹' });
  await assert.rejects(open(b, 'q', 'state')); await assert.rejects(open(b, 'p', 'claude')); await assert.rejects(open({ ...b, iter: 1 }, 'p', 'state'));
});
test('merge keeps the newest edit and deletions', () => {
  const m = mergeState({ bills: [{ id: 1, n: 'old', updatedAt: 1 }, { id: 2, updatedAt: 5 }] }, { bills: [{ id: 1, n: 'new', updatedAt: 2 }, { id: 2, updatedAt: 9, deleted: true }] });
  assert.equal(m.bills[0].n, 'new'); assert.equal(m.bills[1].deleted, true);
});
test('bill dates roll forward without skipping short months', () => {
  assert.equal(rollForward('2027-01-31', 'monthly'), '2027-02-28'); assert.equal(rollForward('2026-12-05', 'monthly'), '2027-01-05'); assert.equal(rollForward('2026-12-05', 'once'), null);
  assert.equal(daysUntil('2026-12-25', new Date(2026, 11, 23, 23, 0).getTime()), 2);
});
test('brief puts overdue bills first and reports broken sources', () => {
  const b = buildBrief({ bills: [{ id: 1, name: 'Airtel', due: '2026-12-20', amount: 999, currency: 'INR' }] }, { razorpay: { error: 'The key was rejected.' } }, NOW);
  assert.match(b[0].title, /Airtel is overdue/); assert.ok(b.some((x) => /Razorpay did not sync/.test(x.title)));
});
test('job filters', () => {
  assert.equal(serviceOf('Need a pentest of our REST API'), 'API and web app testing'); assert.equal(serviceOf('Logo design'), null);
  assert.ok(isShady('hack into my girlfriend instagram')); assert.ok(isShady('recover stolen bitcoin')); assert.ok(!isShady('Penetration testing of our mobile app and API'));
});
test('leads: one blocked site does not lose the other', async () => {
  mock((u) => u.includes('freelancer') ? { status: 403 } : u.includes('search_by_date') ? { hits: [{ objectID: '9', title: 'Ask HN: Who is hiring? (December 2026)', created_at_i: NOW / 1000 - 1000 }] } : { hits: [{ objectID: '10', parent_id: 9, created_at_i: NOW / 1000 - 500, comment_text: 'Acme | Application Security Engineer | Remote<p>We build &amp; ship' }, { objectID: '11', parent_id: 10, comment_text: 'reply about security', created_at_i: 1 }] });
  const r = await S.leads({}, NOW); assert.equal(r.items.length, 1); assert.equal(r.items[0].title, 'Acme | Application Security Engineer | Remote'); assert.equal(r.notes.length, 1);
});
test('Freelancer projects are priced in USD and filtered', async () => {
  mock((u) => u.includes('freelancer') ? { result: { projects: [{ id: 1, title: 'Web app penetration testing', seo_url: 'x', currency: { code: 'INR', exchange_rate: 0.012 }, budget: { minimum: 10000, maximum: 50000 }, bid_stats: { bid_count: 4 }, type: 'fixed', time_submitted: NOW / 1000 }, { id: 2, title: 'hack whatsapp security', time_submitted: NOW / 1000 }] } } : { hits: [] });
  const r = await S.leads({}, NOW); assert.equal(r.items.length, 1); assert.equal(r.items[0].usd, 600);
});
test('Razorpay: refunds and failures handled, customer details dropped', async () => {
  mock((u) => u.includes('payments') ? { items: [{ id: 'p1', amount: 100000, amount_refunded: 20000, currency: 'INR', status: 'captured', created_at: NOW / 1000 - 60, email: 'someone@example.com', contact: '999' }, { id: 'p2', amount: 5000, currency: 'INR', status: 'failed', created_at: NOW / 1000 - 60 }] } : { items: [] });
  const r = await S.razorpay({ RAZORPAY_KEY_ID: 'rzp_test_1', RAZORPAY_KEY_SECRET: 's' }, NOW);
  assert.deepEqual(r.daily, { '2026-12-23': 800 }); assert.equal(r.failed7.last, NOW - 60_000); assert.equal(r.capped, false);
  assert.equal(r.thisMonth, 800); assert.equal(r.failed7.count, 1); assert.equal(r.mode, 'test'); assert.ok(!JSON.stringify(r).includes('someone@'));
});
test('AWS: credits are separated and a spike is found', async () => {
  const days = Array.from({ length: 22 }, (_, i) => ({ TimePeriod: { Start: `2026-12-${String(i + 1).padStart(2, '0')}` }, Groups: [{ Keys: ['EC2', 'Usage'], Metrics: { UnblendedCost: { Amount: i === 21 ? '5' : '1' } } }, { Keys: ['EC2', 'Credit'], Metrics: { UnblendedCost: { Amount: '-1' } } }] }));
  const r = await S.aws({}, NOW, (a) => a[1] === 'get-cost-and-usage' ? { ResultsByTime: days } : a[1] === 'get-cost-forecast' ? { Total: { Amount: '9' } } : null);
  assert.equal(r.thisMonth, 26); assert.equal(r.credits, -22); assert.equal(r.forecast, 35); assert.equal(r.spike.service, 'EC2');
});
test('Hostinger and GitHub', async () => {
  mock((u) => u.includes('subscriptions') ? [{ name: 'Email', status: 'active', renewal_price: 142800, billing_period: 1, billing_period_unit: 'year', currency_code: 'INR', is_auto_renewed: true, expires_at: '2027-01-30T00:00:00Z' }] : [{ domain: 'x.example', expires_at: '2027-02-01T00:00:00Z' }, { domain: 'gone.example', status: 'deleted', expires_at: '2027-02-01T00:00:00Z' }]);
  const r = await S.hostinger({ HOSTINGER_TOKEN: 't' }); assert.equal(r.items[0].price, 1428); assert.equal(r.items[0].months, 12); assert.equal(r.items[1].months, undefined); assert.equal(r.items.length, 2); assert.equal(r.items[1].expires, '2027-02-01');
  mock((u) => u.includes('/user/repos') ? [{ name: 'r', full_name: 'o/r', html_url: 'https://github.com/o/r' }] : u.includes('dependabot') ? [{ security_advisory: { severity: 'critical', summary: 's' }, dependency: { package: { name: 'p' } } }] : { status: 404 });
  const g = await S.github({ GH_SCAN_TOKEN: 't' }); assert.equal(g.repos[0].vulns.critical, 1); assert.equal(g.repos[0].scanning.code, false); assert.equal(g.repos[0].secrets, null);
});
test('Claude usage counts each reply once', async () => {
  const d = mkdtempSync(join(tmpdir(), 'cc-')); mkdirSync(join(d, 'p'));
  const l = (id, out) => JSON.stringify({ type: 'assistant', timestamp: '2026-12-20T06:00:00Z', message: { id, model: 'm', usage: { input_tokens: 10, output_tokens: out, cache_read_input_tokens: 100 } } });
  writeFileSync(join(d, 'p', 'a.jsonl'), [l('1', 5), l('1', 50), l('2', 7), 'broken "usage"'].join('\n'));
  const v = Object.values(await readUsage(d))[0]; assert.equal(v.in, 20); assert.equal(v.out, 57); assert.equal(v.read, 200);
});
test('collector prints no company data and keeps old data on failure', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cc-')), env = { PATH: process.env.PATH, CC_DATA_DIR: dir, CC_PASSPHRASE: 'pp' };
  writeFileSync(join(dir, 'snapshot.enc.json'), JSON.stringify(await seal({ hostinger: { at: 5, data: { items: [] } } }, 'pp', 'snapshot')));
  const pre = join(dir, 'pre.mjs'); writeFileSync(pre, `globalThis.fetch = async () => new Response('{"secret":"polysia"}', { status: 401 });`);
  const r = spawnSync(process.execPath, ['--import', pre, 'scripts/collect.mjs'], { env: { ...env, HOSTINGER_TOKEN: 'tok' }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /hostinger: failed/); assert.ok(!/polysia|tok/.test(r.stdout + r.stderr));
  const s = await open(JSON.parse(readFileSync(join(dir, 'snapshot.enc.json'), 'utf8')), 'pp', 'snapshot'); assert.match(r.stdout, /history: saved/); const past = await open(JSON.parse(readFileSync(join(dir, 'history.enc.json'), 'utf8')), 'pp', 'history'); assert.equal(past.rows.length, 1); assert.equal(past.rows[0].v.critical, null); assert.equal(past.rows[0].v.recINR, null);
  assert.equal(s.hostinger.at, 5); assert.match(s.hostinger.error, /rejected/);
});
test('every key a service needs is passed to the sync', async () => {
  const { readFileSync } = await import('node:fs'), { SOURCES } = await import('../site/brief.js'), yml = readFileSync('.github/workflows/sync.yml', 'utf8');
  for (const s of Object.values(SOURCES).filter((x) => !x.mac)) for (const n of [...s.secrets, ...(s.optional || [])]) assert.ok(yml.includes(`secrets.${n} `), n);
  assert.ok(!yml.includes('RAZORPAY'));
});
test('phone codes match the published examples and tolerate one step of drift', async () => {
  const T = await import('../site/totp.js'), k = T.b32(new TextEncoder().encode('12345678901234567890'));
  assert.equal(await T.codeAt(k, 59_000), '287082'); assert.equal(await T.codeAt(k, 1111111109_000), '081804'); assert.equal(await T.codeAt(k, 20000000000_000), '353130');
  assert.ok(await T.checkCode(k, '287 082', 80_000)); assert.ok(!(await T.checkCode(k, '287082', 150_000))); assert.ok(!(await T.checkCode(k, '', 59_000)));
  assert.equal(T.qr(T.setupLink(T.newSecret())).length, 37);
});
test("Claude's plan keeps only real ids and short text", async () => {
  const { clean, facts } = await import('../scripts/lib/plan.mjs'), f = facts({ leads: [{ id: 'a', name: 'A', stage: 'New' }, { id: 'w', name: 'W', stage: 'Won' }] }, {}, NOW);
  assert.deepEqual(f.clients.map((c) => c.id), ['client:a']); assert.equal(f.months.length, 6);
  const r = clean({ headline: 'x'.repeat(999), now: [{ id: 'client:a', why: 'y', step: 'z' }, { id: 'client:a', why: 'again' }, { id: 'lead:made-up', why: 'n' }], months: [{ month: f.months[1], who: 'w' }, { month: '1999-01', who: 'n' }] }, f);
  assert.equal(r.headline.length, 220); assert.deepEqual(r.now.map((x) => x.id), ['client:a']); assert.deepEqual(r.months.map((m) => m.month), [f.months[1]]);
});
test('keys that run out are flagged two weeks ahead', async () => {
  const { buildBrief, keyList } = await import('../site/brief.js'), day = (n) => new Date(Date.now() + n * D).toISOString().slice(0, 10);
  const st = { keys: [{ id: 'razorpay', name: 'Razorpay key', expires: day(5) }, { id: 'aws', name: 'AWS access key', expires: day(2), ends: 'Never ends' }, { id: 'hostinger', name: 'Hostinger token', expires: day(60) }] }, snap = { github: { at: 1, data: { expires: day(3), repos: [] } } };
  const t = buildBrief(st, snap).map((x) => x.title).filter((x) => /expires/.test(x)); assert.equal(t.length, 2); assert.ok(t.some((x) => /Razorpay/.test(x)) && t.some((x) => /GitHub scanning/.test(x)));
  assert.ok(keyList(st, snap).find((k) => k.id === 'github').auto);
});
test('account risk uses real signals and never clears a service on its own', async () => {
  const { accountRisk } = await import('../site/account-risk.js'), day = (k) => new Date(NOW + k * D).toISOString().slice(0, 10), lv = (r) => Object.fromEntries([...r.services, ...r.own].map((x) => [x.name, x.level]));
  const st = { accounts: ['AWS Console', 'Razorpay', 'LinkedIn', 'Claude'].map((name) => ({ id: name, name, twofa: 'Yes' })), bills: [{ id: 'c', name: 'Claude subscription', due: day(-3) }], tools: [{ id: 't', name: 'My Tool', kind: 'Internal' }, { id: 'u', name: 'Other', kind: 'Internal' }] };
  const snap = { aws: { at: 1, data: { plan: { expires: day(20) } } }, github: { at: 1, data: { repos: [{ name: 'my-tool', secrets: 0, vulns: { critical: 0, high: 0 } }] } } };
  assert.deepEqual(lv(accountRisk(st, snap, NOW)), { AWS: 0, Claude: 0, LinkedIn: 1, Razorpay: 1, Other: 1, 'My Tool': 2 });
  assert.equal(lv(accountRisk({ ...st, checks: [{ id: 'linkedin', date: day(-5) }] }, snap, NOW)).LinkedIn, 2); assert.equal(lv(accountRisk({ ...st, checks: [{ id: 'linkedin', date: day(-95) }] }, snap, NOW)).LinkedIn, 1);
  assert.deepEqual(accountRisk({}, {}, NOW), { services: [], own: [] });
});
test('new private records are added once and never undo a later edit', async () => {
  const { addRecords } = await import('../scripts/lib/records.mjs'), file = { accounts: [{ id: 'n', name: 'New' }, { id: 'gone', name: 'Gone' }, { id: 'x2', name: 'aws' }], patches: [{ id: 'p', list: 'accounts', item: 'a', set: { method: 'Google' } }] };
  const st = { accounts: [{ id: 'a', name: 'AWS', twofa: 'Yes' }, { id: 'gone', name: 'Gone', deleted: true }] };
  assert.deepEqual(addRecords(st, file, 9), ['New', 'AWS']); assert.equal(st.accounts[0].method, 'Google'); assert.equal(st.accounts[0].twofa, 'Yes'); assert.equal(st.accounts.length, 3);
  st.accounts[0].method = 'Password'; assert.deepEqual(addRecords(st, file, 10), []); assert.equal(st.accounts[0].method, 'Password');
});
test('a refused Razorpay call says why', async () => {
  const say = (t) => { globalThis.fetch = async () => new Response(JSON.stringify({ error: { description: t } }), { status: 400 }); return S.razorpay({ RAZORPAY_KEY_ID: 'a', RAZORPAY_KEY_SECRET: 'b' }, NOW); };
  for (const t of ['Request from this IP is not allowed', 'Access Denied']) await assert.rejects(say(t), /may not be on your IP whitelist/); await assert.rejects(say('Something else'), /Razorpay said: Something else/);
});
test('HackerOne and Bugcrowd are gone from the site, the sync and the commands', async () => {
  const { readdirSync } = await import('node:fs');
  const files = [...['site', 'scripts', 'scripts/lib'].flatMap((d) => readdirSync(d).filter((f) => /\.(m?js|html|css)$/.test(f)).map((f) => `${d}/${f}`)), '.github/workflows/sync.yml', 'README.md'];
  for (const f of files) assert.ok(!/hackerone|bugcrowd|bount(y|ies)(?! platforms)|H1_TOKEN/i.test(readFileSync(f, 'utf8')), f);
});
test('the Razorpay key stays in the Keychain and a failure keeps the last figures', async () => {
  const M = await import('../scripts/lib/razorpay-mac.mjs'), { SourceError } = S, calls = []; let kept = null;
  const run = (args, input) => { calls.push(args.join(' ')); if (input) { kept = input.match(/-w "([^"]+)"/)[1]; return { status: 0, stdout: '' }; } return kept ? { status: 0, stdout: kept + '\n' } : { status: 44, stdout: '' }; };
  if (process.platform === 'darwin') {
    assert.equal(M.loadKey(run), null); assert.equal(M.saveKey('rzp_live_fake', 'FAKEsecret', run), true); assert.equal(M.loadKey(run).RAZORPAY_KEY_SECRET, 'FAKEsecret');
    assert.ok(!calls.join().includes('FAKEsecret'), 'the secret is never on a command line'); assert.equal(M.saveKey('rzp_live_fake', 'x" ; delete', run), false);
  }
  const old = { ...process.env }; process.env.CC_DATA_DIR = mkdtempSync(join(tmpdir(), 'rz-')); process.env.CC_PASSPHRASE = 'pp';
  try {
    assert.equal(await M.refreshRazorpay(null), null); const a = await M.refreshRazorpay({}, async () => ({ thisMonth: 7 })); assert.equal(a.data.thisMonth, 7);
    const b = await M.refreshRazorpay({}, async () => { throw new SourceError('no'); }); assert.deepEqual([b.data.thisMonth, b.at, b.error], [7, a.at, 'no']);
  } finally { process.env = old; }
});
test('risky code is listed once, apart from suspension risk, and matched by purpose', async () => {
  const { accountRisk } = await import('../site/account-risk.js'), repo = (name, critical) => ({ name, secrets: 0, vulns: { critical, high: 0 } });
  const r = accountRisk({ accounts: [{ id: 'g', name: 'GitHub', twofa: 'Yes' }], tools: [{ id: 't', name: 'Wave', purpose: 'Threat map', kind: 'Internal' }] }, { github: { at: 1, data: { repos: [repo('ThreatMap', 2), repo('ThreatMap-Old', 1), repo('fine', 0)] } } }, NOW);
  assert.equal(r.services[0].problems.length, 0); assert.deepEqual(r.own.map((x) => [x.name, x.repo, x.level]), [['ThreatMap-Old', 'ThreatMap-Old', 0], ['Wave', 'ThreatMap', 0]]);
});
