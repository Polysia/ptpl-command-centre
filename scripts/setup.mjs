// First run: creates the repo, encrypts the starting data, turns on GitHub Pages and starts the first sync.
import { spawnSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { join } from 'node:path';
import { ROOT, dataFile, passphrase, useGhLogin, writeBox } from './lib/files.js';
const ask = async (q) => { const rl = createInterface({ input: process.stdin, output: process.stdout }); const a = await rl.question(q); rl.close(); return a.trim(); };
const run = (cmd, args, opt = {}) => spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', ...opt });
const stop = (m) => { console.error(`\n${m}`); process.exit(1); };
const must = (r, m) => { if (r.status) stop(`${m}\n${r.stderr || r.stdout || ''}`); return (r.stdout || '').trim(); };
export function newPassphrase() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no I, O, 0 or 1
  return Array.from({ length: 6 }, () => Array.from({ length: 4 }, () => abc[randomInt(32)]).join('')).join('-'); // 120 bits
}
if (run('git', ['--version']).error) stop('Install git first: https://git-scm.com');
if (run('gh', ['--version']).error) stop('Install the GitHub CLI first: https://cli.github.com');
if (run('gh', ['auth', 'status']).status) stop('Sign in first: gh auth login --scopes repo,workflow');
const login = must(run('gh', ['api', 'user', '-q', '.login']), 'Could not read your GitHub account.');
const uid = must(run('gh', ['api', 'user', '-q', '.id']), 'Could not read your GitHub account.');
console.log(`Signed in to GitHub as ${login}.`);
const name = (await ask('Repository name (ptpl-command-centre): ')) || 'ptpl-command-centre';
if (!/^[\w.-]+$/.test(name)) stop('Use only letters, digits, dots, dashes and underscores.');
const repo = `${login}/${name}`;
console.log(`\nThis creates a PUBLIC repository, ${repo}, and a public site.\nCompany data in it is encrypted. The code, file sizes and update times are visible to anyone.`);
if (!/^y(es)?$/i.test(await ask('Continue? (y/N) '))) stop('Nothing was created.');

if (!existsSync(join(ROOT, '.passphrase'))) {
  writeFileSync(join(ROOT, '.passphrase'), newPassphrase() + '\n', { mode: 0o600 });
}
console.log(`\nYour passphrase:\n\n    ${passphrase()}\n\nSave it in a password manager now. Nobody can recover it for you.`);
await ask('Press Enter once it is saved. ');
if (!existsSync(dataFile('state'))) await writeBox('state', JSON.parse(readFileSync(join(ROOT, 'private', 'company.json'), 'utf8')));

if (!existsSync(join(ROOT, '.git'))) must(run('git', ['init', '-b', 'main']), 'git init failed.');
// GitHub's private address keeps your email out of the public history.
useGhLogin(ROOT);
run('git', ['config', 'user.email', `${uid}+${login}@users.noreply.github.com`]); run('git', ['config', 'user.name', login]);
must(run('git', ['add', '-A']), 'git add failed.');
const tracked = must(run('git', ['ls-files']), 'git failed.').split('\n');
if (tracked.some((f) => f.startsWith('private/') || f === '.passphrase')) stop('Stopped: a private file was about to be published. Check .gitignore.');
if (run('git', ['diff', '--cached', '--quiet']).status) must(run('git', ['commit', '-m', 'PTPL Command Centre [skip ci]']), 'git commit failed.');
if (run('gh', ['repo', 'view', repo]).status) must(run('gh', ['repo', 'create', repo, '--public', '--source', '.', '--remote', 'origin', '--push']), 'Could not create the repository.');
else {
  if (run('git', ['remote', 'get-url', 'origin']).status) stop(`${repo} already exists and is not this project. Run setup again with another name.`);
  must(run('git', ['push', '-u', 'origin', 'main']), 'Could not push.');
}
must(run('gh', ['secret', 'set', 'CC_PASSPHRASE'], { input: passphrase() }), 'Could not save the passphrase secret.');
if (run('gh', ['api', `repos/${repo}/pages`]).status) must(run('gh', ['api', '-X', 'POST', `repos/${repo}/pages`, '-f', 'build_type=workflow']), 'Could not turn on GitHub Pages.');
run('gh', ['api', '-X', 'PUT', `repos/${repo}/vulnerability-alerts`]);
const url = run('gh', ['api', `repos/${repo}/pages`, '-q', '.html_url']).stdout.trim();
console.log(`\nRepository and Pages are ready.\nNow connect your services. Press Enter to skip any of them.`);
spawnSync(process.execPath, [join(ROOT, 'scripts', 'connect.mjs')], { cwd: ROOT, stdio: 'inherit' });
console.log(`\nYour Command Centre will be live in about two minutes:\n\n    ${url}`);
