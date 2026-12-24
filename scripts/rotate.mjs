// Replaces the passphrase. Run it when someone leaves, or if the passphrase may have leaked.
import { spawnSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BOXES, ROOT, readBox, writeBox } from './lib/files.js';
import { randomInt } from 'node:crypto';
import { savePassphraseCopy } from './lib/daily.mjs';
const run = (c, a, o = {}) => spawnSync(c, a, { cwd: ROOT, encoding: 'utf8', ...o });
if (run('git', ['pull', '--rebase', '--autostash']).status) { console.error('Run "git pull" first.'); process.exit(1); }
const names = BOXES, boxes = {};
for (const n of names) boxes[n] = await readBox(n);
const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', next = Array.from({ length: 6 }, () => Array.from({ length: 4 }, () => abc[randomInt(32)]).join('')).join('-');
writeFileSync(join(ROOT, '.passphrase.new'), next + '\n', { mode: 0o600 });
if (run('gh', ['secret', 'set', 'CC_PASSPHRASE'], { input: next }).status) { console.error('GitHub did not accept the new passphrase. Nothing changed.'); process.exit(1); }
process.env.CC_PASSPHRASE = next;
for (const n of names) if (boxes[n]) await writeBox(n, boxes[n]);
writeFileSync(join(ROOT, '.passphrase'), next + '\n', { mode: 0o600 });
savePassphraseCopy(next);
rmSync(join(ROOT, '.passphrase.new'), { force: true });
run('git', ['add', 'site/data']); run('git', ['commit', '-m', 'Rotate encryption']);
console.log(`New passphrase:\n\n    ${next}\n`);
console.log(run('git', ['push']).status ? 'Not pushed yet. Run "git push".' : 'Pushed.');
console.log('Older versions in the git history still open with the old passphrase, so also replace any API keys it protected.');
