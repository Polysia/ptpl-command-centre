// Records Claude usage every day on a Mac. macOS stops background jobs from reading Downloads,
// Documents and Desktop, so the job runs from its own copy of the project in the Library folder.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { ROOT, passphrase, useGhLogin } from './files.js';
export const LABEL = 'tech.polysia.command-centre.usage';
export const HOME = join(homedir(), 'Library', 'Application Support', 'ptpl-command-centre');
const PLIST = join(homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`);
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const plist = (node, home, path) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array><string>${xml(node)}</string><string>${xml(join(home, 'scripts', 'claude-usage.mjs'))}</string></array>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>${xml(path)}</string></dict>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>21</integer><key>Minute</key><integer>0</integer></dict>
  <key>StandardOutPath</key><string>${xml(join(home, 'daily.log'))}</string>
  <key>StandardErrorPath</key><string>${xml(join(home, 'daily.log'))}</string>
</dict></plist>
`;
export const savePassphraseCopy = (p) => { if (existsSync(HOME)) writeFileSync(join(HOME, '.passphrase'), p + '\n', { mode: 0o600 }); };
export function installDaily() {
  if (process.platform !== 'darwin') throw new Error('The daily job is set up for Macs only. See README.md for Linux.');
  const git = (args, cwd = ROOT) => { const r = spawnSync('git', args, { cwd, encoding: 'utf8' }); if (r.status) throw new Error((r.stderr || 'git failed.').trim()); return r.stdout.trim(); };
  // The copy always becomes exactly what is on GitHub, even when the repository was started again with a new history.
  const from = git(['remote', 'get-url', 'origin']);
  if (!existsSync(join(HOME, '.git'))) { mkdirSync(HOME, { recursive: true }); git(['init', '-q', '-b', 'main'], HOME); }
  git(['config', 'remote.origin.url', from], HOME); git(['config', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/origin/*'], HOME);
  useGhLogin(HOME);
  for (const k of ['user.name', 'user.email']) git(['config', k, git(['config', k])], HOME);
  git(['fetch', '-q', 'origin'], HOME); git(['reset', '-q', '--hard', 'origin/main'], HOME); git(['branch', '-q', '--set-upstream-to=origin/main', 'main'], HOME);
  savePassphraseCopy(passphrase());
  // Run it once now, so a problem shows here and not silently at night.
  const first = spawnSync(process.execPath, [join(HOME, 'scripts', 'claude-usage.mjs')], { cwd: HOME, stdio: 'inherit' });
  if (first.status) throw new Error('The first run failed, so the daily job was not turned on.');
  mkdirSync(dirname(PLIST), { recursive: true });
  writeFileSync(PLIST, plist(process.execPath, HOME, process.env.PATH));
  const me = `gui/${process.getuid()}`;
  spawnSync('launchctl', ['bootout', `${me}/${LABEL}`]);
  spawnSync('launchctl', ['enable', `${me}/${LABEL}`]);
  const on = spawnSync('launchctl', ['bootstrap', me, PLIST], { encoding: 'utf8' });
  if (on.status) throw new Error(`macOS did not accept the daily job. ${on.stderr}`);
}
