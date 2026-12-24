// Adds new accounts and tools from private/company.json to the encrypted records.
// Anything already on the site, or removed there, is left as it is.
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { ROOT, dataFile, readBox, useGhLogin, writeBox } from './files.js';
export function addRecords(state, file, now = Date.now()) {
  const names = [], same = (a, b) => a.toLowerCase() === b.toLowerCase();
  for (const k of ['accounts', 'tools']) for (const x of file[k] || []) {
    if ((state[k] ||= []).some((y) => y.id === x.id || (!y.deleted && same(y.name, x.name)))) continue;
    state[k].push({ ...x, updatedAt: now }); names.push(x.name);
  }
  // A patch changes named fields once, so a later edit on the site is not undone.
  for (const p of file.patches || []) { const y = (state[p.list] || []).find((x) => x.id === p.item && !x.deleted); if (!y || (y.patched || []).includes(p.id)) continue; Object.assign(y, p.set, { patched: [...(y.patched || []), p.id], updatedAt: now }); names.push(y.name); }
  return names;
}
export async function publishRecords() {
  const path = join(ROOT, 'private', 'company.json'); if (!existsSync(path)) return [];
  const git = (...a) => { const r = spawnSync('git', a, { cwd: ROOT, encoding: 'utf8' }); if (r.status) throw new Error((r.stderr || r.stdout || 'git failed.').trim()); };
  useGhLogin(ROOT); git('pull', '-q', '--rebase', '--autostash');
  const state = await readBox('state'), names = state ? addRecords(state, JSON.parse(readFileSync(path, 'utf8'))) : [];
  if (!names.length) return [];
  await writeBox('state', state); git('add', dataFile('state')); git('commit', '-q', '-m', 'Update records'); git('push', '-q');
  return names;
}
