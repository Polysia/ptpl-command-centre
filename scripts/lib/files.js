import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { seal, open } from '../../site/crypto.js';
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const dataFile = (name) => join(process.env.CC_DATA_DIR || join(ROOT, 'site', 'data'), `${name}.enc.json`);
// Every encrypted file the company passphrase opens. Rotation re-encrypts all of them.
export const BOXES = ['state', 'snapshot', 'claude', 'history', 'plan', 'razorpay'];
// Makes git use the GitHub CLI's sign-in for one folder. A computer may have another account's password saved.
export function useGhLogin(cwd) {
  const git = (...a) => spawnSync('git', ['config', '--local', ...a], { cwd }).status, k = 'credential.https://github.com.helper';
  git('--unset-all', k); git('--add', k, ''); // the empty entry switches off saved passwords
  if (git('--add', k, '!gh auth git-credential')) throw new Error('Could not set the GitHub sign-in for this project.');
}
export function passphrase() {
  const p = process.env.CC_PASSPHRASE || (existsSync(join(ROOT, '.passphrase')) && readFileSync(join(ROOT, '.passphrase'), 'utf8'));
  if (!p?.trim()) throw new Error('No passphrase. Run "npm run setup" first, or set CC_PASSPHRASE.');
  return p.trim();
}
export const readBox = async (name) => existsSync(dataFile(name)) ? open(JSON.parse(readFileSync(dataFile(name), 'utf8')), passphrase(), name) : null;
export const writeBox = async (name, obj) => writeFileSync(dataFile(name), JSON.stringify(await seal(obj, passphrase(), name)) + '\n');
