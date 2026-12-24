// Saves API keys into GitHub's encrypted secrets. Most go straight to GitHub's own tool.
// Razorpay's is tested first and kept in this Mac's Keychain, because its IP whitelist blocks GitHub. Keys are never shown or written to a file.
// "npm run connect" goes through everything; "npm run connect razorpay claude" does only those.
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { SOURCES } from '../site/brief.js';
import { ROOT } from './lib/files.js';
import { razorpay, SourceError } from './lib/sources.js';
import { loadKey, publishRazorpay, saveKey } from './lib/razorpay-mac.mjs';
import { publishRecords } from './lib/records.mjs';
import { installDaily } from './lib/daily.mjs';
const ask = async (q, hidden) => {
  const output = hidden ? new Writable({ write: (c, e, done) => done() }) : process.stdout;
  if (hidden) process.stdout.write(q);
  const rl = createInterface({ input: process.stdin, output, terminal: hidden ? true : undefined });
  rl.on('SIGINT', () => { rl.close(); console.log(); process.exit(130); });
  const a = await rl.question(hidden ? '' : q); rl.close(); if (hidden) console.log(); return a.trim();
};
const yes = async (q) => /^y(es)?$/i.test(await ask(`${q} (y/N) `));
const gh = (args, stdio = 'inherit', input) => spawnSync('gh', args, { cwd: ROOT, stdio, input, encoding: 'utf8' });
const HELP = {
  leads: 'Works without a key. A Freelancer.com token only helps if anonymous requests get blocked.',
  aws: 'Create an IAM user with only the policy in docs/aws-policy.json, then an access key for it. Never use root keys.',
  razorpay: 'Kept in this Mac\'s Keychain and read by the 9 pm job. This Mac\'s internet address must be on your IP whitelist.\n  Use the key ID and key secret. Razorpay keys can also move money, so rotate this one every 90 days.\n  If your website takes payments, reuse its live key. Making a new one can stop the old one.',
  hostinger: 'Create an API token with an expiry date. It has the same powers as your account.',
  github: 'Fine-grained token, all repositories, read-only: Metadata, Dependabot alerts, Code scanning alerts, Secret scanning alerts.',
};
async function connectRazorpay() {
  if (process.platform !== 'darwin') return console.log('  Razorpay is read from a Mac only.');
  console.log('  Nothing shows while you paste. Press Enter on its own to stop.');
  for (;;) {
    const id = await ask('  Key ID (starts with rzp_live_): ', true); if (!id) return console.log('  Stopped. Nothing changed.');
    if (!/^rzp_(live|test)_\w+$/.test(id)) { console.log('  That is not a key ID. It starts with rzp_live_. Try again.'); continue; }
    const secret = await ask('  Key secret: ', true); if (!secret) return console.log('  Stopped. Nothing changed.');
    console.log('  Testing with Razorpay...');
    try { await razorpay({ RAZORPAY_KEY_ID: id, RAZORPAY_KEY_SECRET: secret }); }
    catch (e) { console.log(`  Not saved. ${e instanceof SourceError ? e.message : 'Razorpay answered in an unexpected format.'}\n  If the address is on the whitelist, check that the ID and secret were created together, then try again.`); continue; }
    if (!saveKey(id, secret)) return console.log('  Razorpay accepted the key, but the Keychain did not save it. Unlock your Mac\'s Keychain and run this again.');
    try { await publishRazorpay(); } catch (e) { return console.log(`  The key is saved, but the figures were not published. ${e.message}`); }
    // The copies on GitHub are no longer used.
    for (const k of ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET']) if (have.has(k)) gh(['secret', 'delete', k], 'pipe');
    return console.log(`  Razorpay accepted the key. It is in this Mac's Keychain, and the figures are on their way to the site.${id.startsWith('rzp_test_') ? ' This is a test key, so real payments will not appear.' : ''}`);
  }
}
const only = process.argv.slice(2).map((x) => x.toLowerCase()), known = [...Object.keys(SOURCES), 'claude', 'telegram'], odd = only.filter((x) => !known.includes(x));
if (odd.length) { console.error(`Unknown service: ${odd.join(', ')}. Choose from ${known.join(', ')}.`); process.exit(1); }
try { const added = await publishRecords(); if (added.length) console.log(`Updated on the site: ${added.join(', ')}.`); } catch (e) { console.log(`New accounts were not added. ${e.message}`); }
const want = (x) => !only.length || only.includes(x);
const have = new Set((gh(['secret', 'list', '--json', 'name', '-q', '.[].name'], 'pipe').stdout || '').split('\n').filter(Boolean));
for (const [id, s] of Object.entries(SOURCES)) {
  if (!want(id)) continue;
  const names = [...s.secrets, ...(s.optional || [])], done = s.mac ? !!loadKey() : names.every((n) => have.has(n));
  console.log(`\n${s.name}${done ? ' (already connected)' : ''}\n  ${HELP[id]}\n  ${s.where}`);
  if (!only.length && !(await yes(done ? '  Replace the key?' : '  Connect it now?'))) continue;
  if (id === 'razorpay') await connectRazorpay();
  else for (const n of names) { console.log(`  ${n}`); gh(['secret', 'set', n]); }
}
if (want('claude')) {
  console.log('\nClaude: tokens, renewal date and a daily plan\n  Reads token counts and your plan\'s start date from Claude Code on this Mac, every day at 9 pm.\n  It then asks Claude who to contact, using your Claude plan. For that, public leads,\n  your open clients (name, stage, value, follow-up) and your goals are sent to Claude.\n  Your prompts and your sign-in are never read. A copy of the project and the passphrase is kept in your Library folder for this.');
  if (only.length || await yes('  Turn it on?')) try { installDaily(); console.log('  Claude is connected and will update every day.'); } catch (e) { console.log(`  Not turned on. ${e.message}`); }
}
if (want('telegram')) {
  console.log('\nMorning brief on Telegram (optional)\n  Create a bot with @BotFather, then get your chat ID from @userinfobot.\n  The brief is readable by Telegram, so skip this if that is a concern.');
  if (only.length || await yes('  Set it up now?')) for (const n of ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID']) { console.log(`  ${n}`); gh(['secret', 'set', n]); }
}
console.log('\nStarting a sync.');
gh(['workflow', 'run', 'sync.yml']);
console.log('The site updates in about six minutes.');
