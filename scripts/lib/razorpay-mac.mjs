// Reads Razorpay from this Mac, because Razorpay's IP whitelist blocks GitHub's servers.
// The key lives only in the Mac's Keychain. It is never written to a file, a log or a command line.
import { spawnSync } from 'node:child_process';
import { ROOT, dataFile, readBox, useGhLogin, writeBox } from './files.js';
import { razorpay, SourceError } from './sources.js';
const ITEM = 'ptpl-command-centre-razorpay', tool = (args, input) => spawnSync('/usr/bin/security', args, { encoding: 'utf8', input });
export function loadKey(run = tool, item = ITEM) {
  if (process.platform !== 'darwin') return null;
  const r = run(['find-generic-password', '-s', item, '-a', 'razorpay', '-w']), m = r.status === 0 && r.stdout.trim().match(/^(rzp_\w+):(\S+)$/);
  return m ? { RAZORPAY_KEY_ID: m[1], RAZORPAY_KEY_SECRET: m[2] } : null;
}
// The key goes in through standard input, so other programs cannot see it in the process list. It is read back to be sure.
export function saveKey(id, secret, run = tool, item = ITEM) {
  if (!/^rzp_(live|test)_\w+$/.test(id) || !/^[\w+/=-]+$/.test(secret)) return false;
  run(['-i'], `add-generic-password -U -s ${item} -a razorpay -w "${id}:${secret}"\n`);
  const k = loadKey(run, item); return k?.RAZORPAY_KEY_ID === id && k.RAZORPAY_KEY_SECRET === secret;
}
// Returns null when no key is saved. A failure keeps the last good figures and says why.
export async function refreshRazorpay(key = loadKey(), read = razorpay) {
  if (!key) return null;
  let box; try { box = { at: Date.now(), data: await read(key) }; }
  catch (e) { const old = await readBox('razorpay'); box = { at: old?.at || null, data: old?.data || null, error: e instanceof SourceError ? e.message : 'The answer had an unexpected format.' }; }
  await writeBox('razorpay', box); return box;
}
export async function publishRazorpay() {
  const git = (...a) => { const r = spawnSync('git', a, { cwd: ROOT, encoding: 'utf8' }); if (r.status) throw new Error((r.stderr || r.stdout || 'git failed.').trim()); };
  useGhLogin(ROOT); git('pull', '-q', '--rebase', '--autostash');
  const box = await refreshRazorpay(); if (!box) throw new Error('No Razorpay key is saved on this Mac.');
  git('add', dataFile('razorpay')); git('commit', '-q', '-m', 'Update payments'); git('push', '-q');
  if (box.error) throw new Error(box.error);
}
