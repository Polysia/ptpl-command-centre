// Which accounts could be suspended or are breaking a rule. Facts come from your data; the rules come from each
// service's own terms, read in December 2026. No service reports its own suspension risk, so some items are for you to confirm.
import { live, daysUntil, inDays, keyList, money } from './brief.js';
import { fmtDate } from './html.js';
export const CONFIRM_DAYS = 90, RULES_READ = '2026-12-24';
// id, name, matching names, what to confirm, the terms it comes from
export const SERVICES = [
  ['razorpay', 'Razorpay', /razorpay/i, 'KYC and business details are true and up to date, and your website sells what Razorpay approved, with prices, a refund policy and contact details. Razorpay can suspend an account at once over wrong details.', 'https://razorpay.com/terms/'],
  ['aws', 'AWS', /^(aws|amazon web)/i, 'Security tests never target AWS itself and never include denial-of-service, and AWS is not used to send bulk email.', 'https://aws.amazon.com/security/penetration-testing/'],
  ['hostinger', 'Hostinger and Hostinger Mail', /hostinger/i, 'Marketing email goes only to people who agreed to receive it, even one at a time. Hostinger treats the rest as spam. Your account details are correct.', 'https://www.hostinger.com/legal/universal-terms-of-service-agreement'],
  ['github', 'GitHub', /github/i, 'You have only one free personal account, plus one machine account at most. This site stays an internal page, not a shop or a paid service.', 'https://docs.github.com/en/site-policy/github-terms/github-terms-of-service'],
  ['linkedin', 'LinkedIn', /linkedin/i, 'You have one account, in your real name, and nobody shares it. No bots or browser add-ons collect profiles, add contacts or send messages.', 'https://www.linkedin.com/legal/user-agreement'],
  ['claude', 'Claude', /claude/i, 'The login is not shared. Security testing with Claude is only on systems you own or have permission to test.', 'https://www.anthropic.com/legal/consumer-terms'],
  ['openai', 'ChatGPT', /chatgpt|openai/i, 'The login is not shared, the payment method works, and it is never used to attack a system you have no permission to test.', 'https://openai.com/policies/row-terms-of-use/'],
  ['instagram', 'Instagram', /instagram/i, 'You have read Instagram\'s rules. They could not be read automatically for this page.', 'https://help.instagram.com/581066165581870'],
];
const n = (k, one, many = one + 's') => `${k} ${k === 1 ? one : many}`;
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
// level 0: act now. 1: check. 2: no problem found.
export function accountRisk(state, snap, now = Date.now()) {
  const acc = live(state?.accounts), tools = live(state?.tools), bills = live(state?.bills), keys = keyList(state, snap), repos = snap?.github?.data?.repos || [], done = new Map(live(state?.checks).map((c) => [c.id, c]));
  const rows = SERVICES.filter(([, , re]) => [...acc, ...tools].some((x) => re.test(x.name))).map(([id, name, re, confirm, url]) => {
    const out = [], add = (level, text, fix, page) => out.push({ level, text, fix, page }), data = snap?.[id]?.data;
    for (const a of acc.filter((x) => re.test(x.name))) if (a.twofa !== 'Yes') add(1, `${a.name}: two-factor sign-in is ${a.twofa === 'No' ? 'off' : 'not checked'}`, a.twofa === 'No' ? 'Turn it on, then mark it here.' : 'Check it, then mark it here.', 'accounts');
    for (const b of bills.filter((x) => re.test(x.name))) { const d = daysUntil(b.due, now); if (d != null && d < 0) add(0, `${b.name} is ${inDays(d)}`, 'Pay it, or mark it paid.', 'money'); }
    for (const k of keys.filter((x) => x.expires && x.ends !== 'Never ends' && re.test(x.name))) { const d = daysUntil(k.expires, now); if (d <= 14) add(1, `${k.name} ${d < 0 ? 'has expired' : 'expires ' + inDays(d)}`, 'Create a new one.', 'links'); }
    if (snap?.[id]?.error) add(1, 'The last sync failed', snap[id].error, 'setup');
    if (id === 'aws' && data?.plan?.expires) { const d = daysUntil(data.plan.expires, now); add(d <= 30 ? 0 : 1, `The free plan ends ${inDays(d)}, on ${fmtDate(data.plan.expires)}`, 'AWS closes the account then unless you upgrade to a paid plan. It can end sooner if the credits run out.', 'money'); }
    if (id === 'razorpay' && data?.failed7?.count) add(1, `${n(data.failed7.count, 'payment')} failed in the last 7 days`, `Worth ${money(data.failed7.amount)}. Check the reasons in Razorpay.`, 'money');
    if (id === 'hostinger') for (const x of data?.items || []) { const d = daysUntil(x.expires, now); if (d != null && d <= 30) add(d <= 7 && x.autoRenew !== true ? 0 : 1, `${x.name} ${d < 0 ? 'has expired' : 'expires ' + inDays(d)}`, x.autoRenew ? 'It renews by itself. Check that the card works.' : 'Renew it, or turn on auto-renewal.', 'money'); }
    const c = done.get(id), age = c ? -daysUntil(c.date, now) : null, fresh = age != null && age <= CONFIRM_DAYS;
    return { id, name, url, confirm, problems: out.sort((a, b) => a.level - b.level), confirmed: fresh ? c.date : null, stale: !!c && !fresh, level: Math.min(fresh ? 2 : 1, ...out.map((x) => x.level)) };
  });
  // Problems found in one repository.
  const scan = (r) => { const out = [], add = (level, text, fix) => out.push({ level, text, fix, page: 'code' });
    if (r.secrets) add(0, n(r.secrets, 'leaked secret'), 'Replace it, then remove it from the code.');
    if (r.vulns?.critical) add(0, n(r.vulns.critical, 'critical vulnerability', 'critical vulnerabilities'), 'Update the affected package.');
    if (r.vulns?.high) add(1, n(r.vulns.high, 'high vulnerability', 'high vulnerabilities'), 'Plan the updates.');
    if (!r.vulns) add(1, 'Package scanning is off or could not be read', 'Turn on Dependabot alerts in GitHub.');
    return out; };
  // A tool is matched to its repository by name, then by what it is for, then by one similar name.
  const used = new Set(), own = tools.filter((t) => t.kind === 'Internal').map((t) => {
    const same = (v) => norm(v).length > 5 && repos.find((x) => norm(x.name) === norm(v)), near = repos.filter((x) => norm(x.name).includes(norm(t.name)) && norm(t.name).length > 5);
    const r = same(t.name) || same(t.purpose) || (near.length === 1 ? near[0] : null); if (r) used.add(r.name);
    const out = r ? scan(r) : [{ level: 1, text: 'No repository with this name was scanned', fix: 'Name the tool the same as its repository, or check it by hand.', page: 'code' }];
    return { id: t.id, name: t.name, repo: r?.name, problems: out, level: Math.min(2, ...out.map((x) => x.level)) };
  });
  // Code that belongs to no listed tool is shown when something is wrong with it.
  for (const r of repos) if (!used.has(r.name)) { const out = scan(r); if (out.length) own.push({ id: 'repo-' + r.name, name: r.name, repo: r.name, problems: out, level: Math.min(...out.map((x) => x.level)) }); }
  const order = (a, b) => a.level - b.level || a.name.localeCompare(b.name);
  return { services: rows.sort(order), own: own.sort(order) };
}
