// Invented data for the local demo and the tests. No real clients or payments.
import { scoreLead, demand } from '../scripts/lib/score.js';
import { isoDay } from '../site/brief.js';
import { addRow, keyRow } from '../site/ceo.js';
const D = 86_400_000;
export function sample(now = Date.now()) {
  const day = (n) => isoDay(new Date(now + n * D)), ok = (data) => ({ at: now - 3 * 3600e3, data });
  const lead = (id, title, service, usd, bids, age, source = 'Freelancer') => { const l = { id, title, service, usd, bids, posted: now - age * D, source, budget: usd ? `USD ${Math.round(usd / 2)}–${usd}` : null, snippet: 'Sample text standing in for the project description.', url: 'https://example.com/' }; return { ...l, score: scoreLead(l, now) }; };
  const leads = [lead('1', 'Sample: API penetration test for a payments app', 'API and web app testing', 3000, 9, 1), lead('2', 'Sample: AWS account hardening', 'Cloud security', 1500, 14, 2), lead('3', 'Sample Startup | Security engineer | Remote', 'General security', null, null, 5, 'Startup hiring'), lead('4', 'Sample: ISO 27001 policy set', 'Compliance documents', 750, 31, 3), lead('5', 'Sample: web app VAPT before launch', 'API and web app testing', 500, 42, 1)].sort((a, b) => b.score - a.score);
  const usd = [0.8, 0.9, 0.7, 1.1, 0.9, 1.0, 1.2, 0.9, 0.8, 1.0];
  // One invented payment every four days, split between this month and last month.
  const daily = Object.fromEntries(Array.from({ length: 15 }, (_, i) => [day(-1 - i * 4), 4999 + (i % 3) * 2500])), first = day(0).slice(0, 8) + '01', add = (f) => Object.entries(daily).filter(([d]) => f(d)).reduce((n, [, v]) => n + v, 0);
  const pay = { daily, thisMonth: add((d) => d >= first), lastMonth: add((d) => d < first && d >= isoDay(new Date(new Date(now).getFullYear(), new Date(now).getMonth() - 1, 1))) };
  return {
    // Forty days of invented history that ends yesterday, with two missed days.
    past(state, snap) {
      const base = keyRow(state, snap, null, now).v; let out = null;
      for (let i = 40; i >= 1; i--) { if (i === 12 || i === 13) continue; const t = 1 - i / 160, v = { ...base, spendINR: base.spendINR, cashINR: Math.round(900000 - (40 - i) * 1500), months: null, pipeINR: i > 20 ? 45000 : 60000, recINR: add((d) => d <= day(-i) && d.slice(0, 7) === day(-i).slice(0, 7)), high: 3 + Math.round(i / 10), critical: i > 5 ? 0 : 1, open: 3 + (i % 3), spendUSD: Math.round(base.spendUSD * t * 100) / 100 }; for (const k of Object.keys(v)) if (k.startsWith('goal:') && v[k]) v[k] = Math.round(v[k] * t); out = addRow(out, { d: day(-i), at: now - i * D, v }); }
      return out;
    },
    snap: {
      leads: ok({ items: leads, demand: demand(leads), notes: [] }),
      aws: ok({ thisMonth: 24.1, lastMonth: 27.9, credits: -24.1, forecast: 38.4, daily: Array.from({ length: 30 }, (_, i) => ({ date: day(i - 30), usd: i === 29 ? 4.6 : usd[i % 10] })), spike: { day: 4.6, avg: 0.9, service: 'Amazon EC2' }, services: [{ name: 'Amazon EC2', usd: 14.2, last: 16.1 }, { name: 'Amazon CloudFront', usd: 5.6, last: 6.2 }, { name: 'Amazon S3', usd: 4.3, last: 5.6 }], plan: { type: 'FREE', credits: 61.5, expires: day(48) }, freeTier: [{ service: 'AWS Lambda', usage: 'Requests', used: 880000, limit: 1000000, unit: 'Requests', pct: 88 }] }),
      razorpay: ok({ mode: 'live', ...pay, other: {}, capped: false, failed7: { count: 2, amount: 9998, last: now - 2 * D }, recent: [{ id: 'pay_sample1', amount: 4999, currency: 'INR', status: 'captured', method: 'upi', at: now - D }, { id: 'pay_sample2', amount: 4999, currency: 'INR', status: 'failed', method: 'card', at: now - 2 * D, error: 'Payment was declined by the bank' }], settlements: [{ id: 'setl_sample', amount: 23500, status: 'processed', at: now - 4 * D }] }),
      hostinger: ok({ items: [{ name: 'Sample domain', expires: day(24), price: 1199, currency: 'INR', months: 12, autoRenew: false }, { name: 'Business email', expires: day(39), price: 1428, currency: 'INR', months: 12, autoRenew: true }] }),
      github: ok({ expires: day(10), repos: [{ name: 'sample-portal', url: 'https://github.com/', isPrivate: true, language: 'TypeScript', vulns: { critical: 1, high: 3, medium: 4, low: 2 }, secrets: 0, scanning: { dependencies: true, code: false, secrets: true }, top: [{ pkg: 'sample-lib', severity: 'critical', summary: 'Sample advisory title', fix: '2.1.4', url: 'https://github.com/' }] }, { name: 'sample-site', url: 'https://github.com/', isPrivate: false, language: 'HTML', vulns: { critical: 0, high: 0, medium: 1, low: 0 }, secrets: 0, scanning: { dependencies: true, code: true, secrets: true }, top: [] }] }),
    },
    claude: { at: now, machines: { demo: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [day(i - 29), i % 7 > 4 ? { in: 0, out: 0, write: 0, read: 0 } : { in: 21000 + i * 900, out: 88000 + (i * 7919) % 60000, write: 640000 + (i * 104729) % 700000, read: 9e6 }])) } },
    plan: { at: now - 3600e3, headline: 'Follow up with Sample Fintech today, then bid on the payments API test.', now: [{ id: 'client:x', why: 'The proposal is sent and the follow-up is due today.', step: 'Ask for a decision and offer a short call.' }, { id: 'lead:1', why: 'Good budget and only 9 bids.', step: 'Send a short scope and timeline.' }],
      months: Array.from({ length: 6 }, (_, i) => { const d = new Date(now); return { month: isoDay(new Date(d.getFullYear(), d.getMonth() + i, 1)).slice(0, 7), who: 'Sample kind of client', service: 'Cloud security', why: 'Sample timing reason.', search: 'sample search words' }; }) },
    patch(state) { state.bills[0].due = day(-2); state.bills[0].amount = 1179; state.bills[1].due = day(9); state.bills[1].amount = 20; state.leads = [{ id: 'x', name: 'Sample Fintech', source: 'LinkedIn', stage: 'Proposal sent', value: 120000, currency: 'INR', followUp: day(0), updatedAt: 1 }, { id: 'y', name: 'Sample Clinic', source: 'Referral', stage: 'Contacted', value: 2400, currency: 'USD', followUp: day(4), updatedAt: 1 }, { id: 'z', name: 'Sample School', source: 'Website', stage: 'Won', value: 40000, currency: 'INR', stageAt: day(-4), updatedAt: 1 }];
      state.cash = [{ id: 'c', amount: 840000, currency: 'INR', date: day(-3), updatedAt: now - 3 * D }]; state.income = [{ id: 'i', name: 'Sample School', amount: 40000, currency: 'INR', date: day(-2), updatedAt: now }];
      state.bills.push({ id: 'sal', name: 'Sample salaries', due: day(6), amount: 95000, currency: 'INR', cycle: 'monthly', url: '', updatedAt: now }); state.payments = [{ id: 'p', name: 'Sample hosting', amount: 1200, currency: 'INR', due: day(-8), date: day(-7), updatedAt: now }];
      for (const g of state.goals) g.manual = Math.round(g.target * 0.3); return state; },
  };
}
