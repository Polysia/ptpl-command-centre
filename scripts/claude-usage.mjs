// Reads Claude Code's own logs on this computer and publishes daily token totals, encrypted.
// Only dates, model names and token counts are read, plus the plan's name and start date.
// Prompts, code and the Claude sign-in never leave the machine.
import { readdirSync, createReadStream, existsSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { createHash } from 'node:crypto';
import { homedir, hostname } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { isoDay } from '../site/brief.js';
import { ROOT, dataFile, readBox, writeBox } from './lib/files.js';
import { refreshRazorpay } from './lib/razorpay-mac.mjs';
import { askClaude, facts } from './lib/plan.mjs';

export async function readUsage(dir) {
  const seen = new Map();
  const files = readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith('.jsonl'));
  for (const f of files) for await (const line of createInterface({ input: createReadStream(join(dir, String(f))), crlfDelay: Infinity })) {
    if (!line.includes('"usage"')) continue;
    let r; try { r = JSON.parse(line); } catch { continue; }
    const m = r.message, u = m?.usage;
    if (!u || !r.timestamp || m.model === '<synthetic>') continue;
    // The same reply is logged on several lines; keep its fullest record.
    const id = m.id || r.uuid, old = seen.get(id);
    if (!old || (u.output_tokens || 0) >= old.out) seen.set(id, { day: old?.day || isoDay(new Date(r.timestamp)), model: m.model, in: u.input_tokens || 0, out: u.output_tokens || 0, write: u.cache_creation_input_tokens || 0, read: u.cache_read_input_tokens || 0 });
  }
  const days = {};
  for (const x of seen.values()) {
    const d = (days[x.day] ||= { in: 0, out: 0, write: 0, read: 0, models: {} });
    for (const k of ['in', 'out', 'write', 'read']) d[k] += x[k];
    d.models[x.model] = (d.models[x.model] || 0) + x.in + x.out + x.write + x.read;
  }
  return days;
}
// Claude Code keeps the plan's start date in its settings. There is no renewal date or price there.
export function readPlan(file) {
  let a; try { a = JSON.parse(readFileSync(file, 'utf8')).oauthAccount; } catch { return null; }
  const d = new Date(a?.subscriptionCreatedAt || NaN);
  return isNaN(d) ? null : { plan: String(a.organizationType || ''), started: isoDay(d) };
}
// A Mac's network name can change, which would count the same computer twice.
function machine() {
  const r = process.platform === 'darwin' && spawnSync('/usr/sbin/ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'], { encoding: 'utf8' });
  return (r && r.stdout?.match(/IOPlatformUUID" = "([^"]+)/)?.[1]) || hostname();
}
const total = (d) => d.in + d.out + d.write + d.read;

if (process.argv[1]?.endsWith('claude-usage.mjs')) {
  const dir = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'projects');
  if (!existsSync(dir)) { console.error(`No Claude Code logs found in ${dir}.`); process.exit(1); }
  const git = (...a) => spawnSync('git', a, { cwd: ROOT, encoding: 'utf8' });
  const push = !process.argv.includes('--no-push');
  if (push && git('pull', '--rebase', '--autostash').status) { console.error('Could not pull the latest version. Run "git pull" and look at the message.'); process.exit(1); }
  const days = await readUsage(dir), store = (await readBox('claude')) || { machines: {} };
  const id = createHash('sha256').update(machine()).digest('hex').slice(0, 10), mine = (store.machines[id] ||= {});
  // Claude Code deletes old logs, so keep days already recorded if they were fuller.
  for (const [d, v] of Object.entries(days)) if (!mine[d] || total(v) >= total(mine[d])) mine[d] = v;
  const plan = readPlan(process.env.CLAUDE_CONFIG_DIR ? join(process.env.CLAUDE_CONFIG_DIR, '.claude.json') : join(homedir(), '.claude.json'));
  if (plan) store.plan = plan;
  store.at = Date.now();
  await writeBox('claude', store);
  console.log(`Recorded ${Object.keys(days).length} days of usage.`);
  const pay = await refreshRazorpay(); console.log(`razorpay: ${!pay ? 'not connected' : pay.error ? 'failed' : 'ok'}`);
  // The plan is a bonus: if Claude cannot answer, the usage is still saved and yesterday's plan stays.
  try {
    console.log('Asking Claude for today\'s plan. This can take a few minutes.');
    const snap = { ...await readBox('snapshot'), razorpay: await readBox('razorpay') }, state = await readBox('state');
    await writeBox('plan', { at: Date.now(), ...askClaude(facts(state, snap)) }); console.log('Plan saved.');
  } catch (e) { console.error(`No new plan. ${e.message}`); }
  if (push) {
    for (const n of ['claude', 'plan', 'razorpay']) if (existsSync(dataFile(n))) git('add', dataFile(n));
    if (git('commit', '-m', 'Update Claude usage').status || git('push').status) { console.error('Saved here but not pushed. Run "git push".'); process.exit(1); }
    console.log('Pushed. The site updates in about a minute.');
  }
}
