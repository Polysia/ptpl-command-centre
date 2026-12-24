// Ranking rules. These are heuristics for where to spend time, not predictions of income.
const DAY = 86_400_000;
const clamp = (x) => Math.max(0, Math.min(1, x));
const logScale = (x, max) => clamp(Math.log10(1 + x) / Math.log10(1 + max));

export const SERVICES = [
  ['API and web app testing', /\b(vapt|pen(etration)?[ -]?test\w*|web app(lication)? (security|test)|api security|appsec|application security|owasp|burp)\b/i],
  ['Cloud security', /\b((aws|gcp|azure|cloud)[\w ,/-]{0,30}(security|hardening|iam)|security[\w ]{0,20}(aws|gcp|azure|cloud)|cspm)\b/i],
  ['DevSecOps and automation', /\b(devsecops|sast|dast|sbom|security automation|(pipeline|ci\/?cd)[\w ]{0,20}security)\b/i],
  ['Monitoring and SIEM', /\b(siem|soc analyst|wazuh|splunk|sentinel|incident response|threat (hunting|detection))\b/i],
  ['Compliance documents', /\b(iso ?27001|soc ?2|gdpr|dpdp|hipaa|pci[ -]?dss|security polic\w+|risk assessment)\b/i],
  ['Digital forensics', /\b(digital forensic\w*|malware (analysis|removal)|computer forensic\w*)\b/i],
  ['Security training', /\b((security|cyber\w*|hacking)[\w ]{0,20}(train(ing|er)|course|instructor|workshop))\b/i],
  ['General security', /\b(cyber ?security|information security|infosec|security (audit|engineer|consultant|review|assessment|expert))\b/i],
];
export const serviceOf = (t) => SERVICES.find(([, re]) => re.test(t))?.[0] || null;
// Jobs that ask for unauthorised access are dropped, whatever they pay.
export const isShady = (t) => /\b(hack|crack|break|get|spy|bypass)\w*\b[\w ']{0,25}\b(into|facebook|instagram|insta|whatsapp|gmail|snapchat|wife|husband|girlfriend|boyfriend|ex|someone|phone|account)\b/i.test(t) || /\b(recover|retrieve)\w*\b[\w ]{0,20}\b(crypto|bitcoin|usdt|stolen)\b/i.test(t);

export function scoreLead(l, now = Date.now()) {
  const budget = l.usd ? logScale(l.usd, 5000) : 0.4;
  const quiet = l.bids == null ? 0.7 : clamp(1 - l.bids / 50);
  const fresh = clamp(1 - (now - l.posted) / (21 * DAY));
  const fit = l.service === 'General security' ? 0.5 : 1;
  return Math.round(100 * (0.4 * budget + 0.2 * quiet + 0.2 * fresh + 0.2 * fit));
}
export function demand(items) {
  const g = {};
  for (const l of items) (g[l.service] ||= []).push(l);
  return Object.entries(g).map(([service, ls]) => {
    const usd = ls.map((l) => l.usd).filter(Boolean).sort((a, b) => a - b), bids = ls.map((l) => l.bids).filter((b) => b != null);
    return { service, count: ls.length, medianUsd: usd.length ? usd[Math.floor(usd.length / 2)] : null,
      avgBids: bids.length ? Math.round(bids.reduce((a, b) => a + b, 0) / bids.length) : null,
      weight: ls.reduce((n, l) => n + l.score, 0) };
  }).sort((a, b) => b.weight - a.weight);
}
