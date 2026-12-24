import { spawnSync } from 'node:child_process';
import { scoreLead, serviceOf, isShady, demand } from './score.js';
const DAY = 86_400_000;
const basic = (u, p) => 'Basic ' + Buffer.from(`${u}:${p}`).toString('base64');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const iso = (d) => new Date(d).toISOString().slice(0, 10);
export class SourceError extends Error {}

async function get(url, headers = {}, { soft = [], explain, head } = {}) {
  for (let i = 0; ; i++) {
    let r;
    try { r = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'ptpl-command-centre', ...headers }, signal: AbortSignal.timeout(30_000) }); }
    catch { if (i < 2) { await sleep(1500 * (i + 1)); continue; } throw new SourceError('Could not reach the service.'); }
    if (r.ok) { head?.(r.headers); return r.json(); }
    if (soft.includes(r.status)) return { softStatus: r.status };
    if ((r.status === 429 || r.status >= 500) && i < 3) { await sleep(Math.min(60, Number(r.headers.get('retry-after')) || 5 * (i + 1)) * 1000); continue; }
    if (r.status === 401) throw new SourceError('The key was rejected. Check it and save it again.');
    const why = explain && await explain(r); if (why) throw new SourceError(why);
    if (r.status === 403) throw new SourceError('The key works but lacks permission.');
    throw new SourceError(`The service answered with error ${r.status}.`);
  }
}
async function pool(items, n, fn) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

const QUERIES = ['penetration testing', 'web security', 'cyber security', 'api security', 'aws security', 'devsecops', 'iso 27001', 'soc 2', 'siem', 'digital forensics'];
const strip = (s) => String(s || '').replace(/<p>/g, '\n').replace(/<[^>]+>/g, ' ').replace(/&#x2F;/g, '/').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
export async function leads(env, now = Date.now()) {
  const items = new Map(), notes = [];
  try {
    const h = env.FREELANCER_TOKEN ? { 'freelancer-oauth-v1': env.FREELANCER_TOKEN } : {};
    for (const q of QUERIES) {
      const r = await get(`https://www.freelancer.com/api/projects/0.1/projects/active/?query=${encodeURIComponent(q)}&limit=50&sort_field=time_updated&job_details=true&full_description=true`, h);
      for (const p of r.result?.projects || []) {
        const text = `${p.title} ${p.description || p.preview_description || ''} ${(p.jobs || []).map((j) => j.name).join(' ')}`;
        const service = serviceOf(text), posted = (p.time_submitted || p.submitdate || 0) * 1000;
        if (!service || isShady(text) || !posted) continue;
        const max = p.budget?.maximum || p.budget?.minimum, cur = p.currency?.code || 'USD', hourly = p.type === 'hourly';
        items.set('f' + p.id, { id: 'f' + p.id, source: 'Freelancer', title: p.title, service, posted, bids: p.bid_stats?.bid_count ?? null,
          // Hourly rates are compared as a 40-hour job.
          usd: max ? Math.round(max * (p.currency?.exchange_rate || 1) * (hourly ? 40 : 1)) : null,
          budget: max ? `${cur} ${p.budget.minimum ?? 0}–${max}${hourly ? ' per hour' : ''}` : null,
          snippet: strip(p.description || p.preview_description).slice(0, 260), url: `https://www.freelancer.com/projects/${p.seo_url || p.id}` });
      }
      await sleep(300);
    }
  } catch (e) { notes.push(`Freelancer.com: ${e.message}`); }
  try {
    const A = 'https://hn.algolia.com/api/v1';
    const threads = (await get(`${A}/search_by_date?tags=story,author_whoishiring&hitsPerPage=8`)).hits.filter((t) => now - t.created_at_i * 1000 < 40 * DAY);
    for (const t of threads.filter((t) => /who is hiring|seeking freelancer/i.test(t.title))) {
      const seekers = /freelancer/i.test(t.title);
      for (const c of (await get(`${A}/search?tags=comment,story_${t.objectID}&query=security&hitsPerPage=200`)).hits) {
        if (String(c.parent_id) !== String(t.objectID)) continue;
        const text = strip(c.comment_text).trim(), service = serviceOf(text);
        if (!service || (seekers && !/^\s*SEEKING FREELANCER/i.test(text))) continue;
        items.set('h' + c.objectID, { id: 'h' + c.objectID, source: seekers ? 'Hacker News freelance' : 'Startup hiring', title: text.split('\n')[0].slice(0, 110), service, posted: c.created_at_i * 1000, bids: null, usd: null, budget: null,
          snippet: text.split('\n').slice(1).join(' ').trim().slice(0, 260), url: `https://news.ycombinator.com/item?id=${c.objectID}` });
      }
    }
  } catch (e) { notes.push(`Hacker News: ${e.message}`); }
  if (!items.size && notes.length) throw new SourceError(notes.join(' '));
  const all = [...items.values()].map((l) => ({ ...l, score: scoreLead(l, now) })).sort((a, b) => b.score - a.score);
  return { items: all.slice(0, 40), demand: demand(all), notes };
}

// Razorpay says why it refused a call. The reason is only shown on the encrypted site.
const rzWhy = async (r) => {
  const t = r.status === 400 && (await r.json().catch(() => null))?.error?.description; if (!t) return null;
  return /\bIP\b|whitelist|access denied/i.test(t) ? 'Razorpay refused this computer. Its internet address may not be on your IP whitelist.' : `Razorpay said: ${String(t).slice(0, 160)}`;
};
export async function razorpay(env, now = Date.now()) {
  const h = { authorization: basic(env.RAZORPAY_KEY_ID, env.RAZORPAY_KEY_SECRET) }, B = 'https://api.razorpay.com/v1';
  const IST = 5.5 * 3600e3, d = new Date(now + IST), start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1) - IST; // midnight IST, first of last month
  const month = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - IST, all = [];
  let capped = true;
  for (let skip = 0; skip < 2000; skip += 100) {
    const r = await get(`${B}/payments?from=${Math.floor(start / 1000)}&count=100&skip=${skip}`, h, { explain: rzWhy });
    all.push(...r.items); if (r.items.length < 100) { capped = false; break; }
  }
  const st = await get(`${B}/settlements?count=10`, h, { soft: [400, 404] });
  // Customer names, emails and phone numbers are deliberately not copied.
  const pays = all.map((p) => ({ id: p.id, amount: p.amount / 100, currency: p.currency, status: p.status, method: p.method, at: p.created_at * 1000, refunded: (p.amount_refunded || 0) / 100, error: p.error_description || null }));
  const inr = pays.filter((p) => p.currency === 'INR'), got = (a, b) => inr.filter((p) => ['captured', 'refunded'].includes(p.status) && p.at >= a && p.at < b).reduce((n, p) => n + p.amount - p.refunded, 0);
  const daily = {}, other = {};
  for (const p of pays) if (['captured', 'refunded'].includes(p.status)) {
    if (p.currency !== 'INR') { other[p.currency] = (other[p.currency] || 0) + p.amount - p.refunded; continue; }
    const day = iso(p.at + IST); daily[day] = Math.round(((daily[day] || 0) + p.amount - p.refunded) * 100) / 100;
  }
  const failed = inr.filter((p) => p.status === 'failed' && now - p.at < 7 * DAY);
  return { mode: env.RAZORPAY_KEY_ID.startsWith('rzp_test') ? 'test' : 'live', thisMonth: got(month, Infinity), lastMonth: got(start, month), daily, other, capped,
    failed7: { count: failed.length, amount: failed.reduce((n, p) => n + p.amount, 0), last: failed.length ? Math.max(...failed.map((p) => p.at)) : null }, recent: pays.slice(0, 50),
    settlements: (st.items || []).map((s) => ({ id: s.id, amount: s.amount / 100, fees: (s.fees || 0) / 100, status: s.status, at: s.created_at * 1000 })) };
}

export async function hostinger(env) {
  const h = { authorization: `Bearer ${env.HOSTINGER_TOKEN}` }, B = 'https://developers.hostinger.com/api';
  const subs = await get(`${B}/billing/v1/subscriptions`, h), doms = await get(`${B}/domains/v1/portfolio`, h, { soft: [403, 404] });
  const list = (x) => Array.isArray(x) ? x : Array.isArray(x?.data) ? x.data : [];
  const items = list(subs).filter((s) => !/cancel|expired/i.test(s.status || '')).map((s) => ({ name: s.name || 'Hostinger plan', expires: (s.expires_at || s.next_billing_at || '').slice(0, 10) || null,
    price: s.renewal_price != null ? s.renewal_price / 100 : null, currency: s.currency_code || 'INR', months: s.billing_period > 0 ? { month: 1, year: 12 }[String(s.billing_period_unit || '').toLowerCase().replace(/s$/, '')] * s.billing_period || null : null, autoRenew: s.is_auto_renewed ?? s.auto_renew ?? null, status: s.status }));
  for (const d of list(doms)) if (d.domain && !/deleted|expired|failed/i.test(d.status || '')) items.push({ name: d.domain, expires: (d.expires_at || '').slice(0, 10) || null, price: null, currency: 'INR', autoRenew: null, status: d.status });
  return { items };
}

export async function github(env) {
  const h = { authorization: `Bearer ${env.GH_SCAN_TOKEN}`, 'x-github-api-version': '2022-11-28' }, B = 'https://api.github.com';
  const repos = []; let expires = null;
  // GitHub says when a token ends, for example "2027-03-24 08:00:00 UTC".
  const head = (x) => { expires = x.get('github-authentication-token-expiration')?.match(/^\d{4}-\d\d-\d\d/)?.[0] || expires; };
  for (let n = 1; n <= 5; n++) { const r = await get(`${B}/user/repos?affiliation=owner,organization_member&per_page=100&page=${n}&sort=pushed`, h, { head }); repos.push(...r); if (r.length < 100) break; }
  const soft = { soft: [403, 404, 410, 422] };
  return { expires, repos: await pool(repos.filter((r) => !r.archived && !r.fork), 4, async (r) => {
    const a = `${B}/repos/${r.full_name}`;
    const alerts = async (path) => { const x = await get(`${a}/${path}?state=open&per_page=100`, h, soft); return Array.isArray(x) ? x : null; };
    const [dep, code, sec] = [await alerts('dependabot/alerts'), await alerts('code-scanning/alerts'), await alerts('secret-scanning/alerts')];
    // null means the scan is off or refused, which is not the same as zero.
    const vulns = dep || code ? { critical: 0, high: 0, medium: 0, low: 0 } : null;
    for (const x of dep || []) vulns[x.security_advisory?.severity] !== undefined && vulns[x.security_advisory.severity]++;
    for (const x of code || []) { const s = x.rule?.security_severity_level; if (vulns[s] !== undefined) vulns[s]++; }
    const top = (dep || []).filter((x) => ['critical', 'high'].includes(x.security_advisory?.severity)).slice(0, 5).map((x) => ({ pkg: x.dependency?.package?.name, severity: x.security_advisory.severity, summary: x.security_advisory.summary, fix: x.security_vulnerability?.first_patched_version?.identifier || null, url: x.html_url }));
    return { name: r.name, url: r.html_url, isPrivate: r.private, language: r.language, pushed: r.pushed_at, vulns, secrets: sec ? sec.length : null, scanning: { dependencies: !!dep, code: !!code, secrets: !!sec }, top, capped: dep?.length === 100 };
  }) };
}

function awsCli(args, env, optional) {
  const r = spawnSync('aws', [...args, '--output', 'json', '--region', 'us-east-1'], { env: { ...process.env, AWS_ACCESS_KEY_ID: env.AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY: env.AWS_SECRET_ACCESS_KEY, AWS_PAGER: '' }, encoding: 'utf8', maxBuffer: 5e7 });
  if (r.status === 0) return JSON.parse(r.stdout || '{}');
  if (optional) return null;
  const e = r.stderr || '';
  throw new SourceError(/AccessDenied|not authorized/i.test(e) ? 'The key lacks permission. Attach the policy in docs/aws-policy.json.' : /InvalidClientToken|SignatureDoesNotMatch|UnrecognizedClient/i.test(e) ? 'The key was rejected. Check it and save it again.' : /DataUnavailable|not enabled/i.test(e) ? 'Cost Explorer is not ready. Open it once in the AWS console, then wait a day.' : 'AWS did not answer.');
}
export async function aws(env, now = Date.now(), run = awsCli) {
  const d = new Date(now), first = iso(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)), thisMonth = iso(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)), next = iso(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)), today = iso(now);
  const days = []; let token;
  for (let i = 0; i < 6; i++) { // each request costs $0.01
    const r = run(['ce', 'get-cost-and-usage', '--time-period', `Start=${first},End=${today}`, '--granularity', 'DAILY', '--metrics', 'UnblendedCost', '--group-by', 'Type=DIMENSION,Key=SERVICE', 'Type=DIMENSION,Key=RECORD_TYPE', ...(token ? ['--next-page-token', token] : [])], env);
    days.push(...r.ResultsByTime); token = r.NextPageToken; if (!token) break;
  }
  const daily = {}, svc = {}, lastSvc = {}, byDaySvc = {}; let credits = 0;
  for (const x of days) {
    const date = x.TimePeriod.Start; daily[date] ??= 0;
    for (const g of x.Groups || []) {
      const [s, type] = g.Keys, v = Number(g.Metrics.UnblendedCost.Amount);
      if (/credit|refund/i.test(type)) { if (date >= thisMonth) credits += v; continue; }
      daily[date] += v; const t = date >= thisMonth ? svc : lastSvc; t[s] = (t[s] || 0) + v; (byDaySvc[date] ??= {})[s] = (byDaySvc[date][s] || 0) + v;
    }
  }
  const list = Object.entries(daily).sort().map(([date, usd]) => ({ date, usd: +usd.toFixed(4) })), tot = (m) => Object.values(m).reduce((a, b) => a + b, 0);
  const last = list.at(-1), prev = list.slice(-8, -1), avg = prev.reduce((n, x) => n + x.usd, 0) / (prev.length || 1);
  const spike = last && last.usd > 1 && last.usd > 2 * avg ? { day: last.usd, avg, service: Object.entries(byDaySvc[last.date] || {}).sort((a, b) => b[1] - a[1])[0]?.[0] || 'unknown' } : null;
  const f = run(['ce', 'get-cost-forecast', '--time-period', `Start=${today},End=${next}`, '--granularity', 'MONTHLY', '--metric', 'UNBLENDED_COST', '--filter', '{"Dimensions":{"Key":"RECORD_TYPE","Values":["Usage"]}}'], env, true);
  const plan = run(['freetier', 'get-account-plan-state'], env, true), free = run(['freetier', 'get-free-tier-usage'], env, true);
  return { thisMonth: tot(svc), lastMonth: tot(lastSvc), credits, forecast: f ? tot(svc) + Number(f.Total.Amount) : null, daily: list.slice(-30), spike,
    services: [...new Set([...Object.keys(svc), ...Object.keys(lastSvc)])].map((name) => ({ name, usd: svc[name] || 0, last: lastSvc[name] || 0 })).filter((s) => s.usd > 0.004 || s.last > 0.004).sort((a, b) => b.usd - a.usd || b.last - a.last).slice(0, 12),
    plan: plan ? { type: plan.accountPlanType, credits: plan.accountPlanRemainingCredits?.amount ?? null, expires: plan.accountPlanExpirationDate ? new Date(plan.accountPlanExpirationDate).toISOString().slice(0, 10) : null } : null,
    freeTier: (free?.freeTierUsages || []).filter((u) => u.limit).map((u) => ({ service: u.service, usage: u.usageType, used: u.actualUsageAmount, limit: u.limit, unit: u.unit, pct: Math.round(100 * u.actualUsageAmount / u.limit) })).sort((a, b) => b.pct - a.pct).slice(0, 8) };
}
