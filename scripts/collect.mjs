// Runs in GitHub Actions. The logs of a public repo are public, so only source names and ok/failed are printed.
import * as sources from './lib/sources.js';
import { SOURCES, buildBrief, withClaude } from '../site/brief.js';
import { addRow, keyRow } from '../site/ceo.js';
import { readBox, writeBox } from './lib/files.js';

const env = process.env;
const prev = (await readBox('snapshot')) || {};
const snap = {};
await Promise.all(Object.keys(SOURCES).filter((k) => !SOURCES[k].mac).map(async (name) => {
  if (SOURCES[name].secrets.some((s) => !env[s])) { snap[name] = null; console.log(`${name}: not connected`); return; }
  try { snap[name] = { at: Date.now(), data: await sources[name](env) }; console.log(`${name}: ok`); }
  catch (e) {
    // Keep the last good data and say it is old.
    snap[name] = { at: prev[name]?.at || null, data: prev[name]?.data || null, error: e instanceof sources.SourceError ? e.message : 'The answer had an unexpected format.' };
    console.log(`${name}: failed`);
  }
}));
await writeBox('snapshot', snap);
snap.razorpay = await readBox('razorpay'); // saved by the Mac
const state = withClaude((await readBox('state')) || {}, await readBox('claude')), history = await readBox('history');
await writeBox('history', addRow(history, keyRow(state, snap, history)));
console.log('history: saved');

if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
  const items = buildBrief(state, snap).slice(0, 7);
  const text = ['PTPL today', ...items.map((i, n) => `${n + 1}. ${i.title}${i.detail ? `\n   ${i.detail}` : ''}`)].join('\n');
  const r = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text }) }).catch(() => null);
  console.log(`telegram: ${r?.ok ? 'ok' : 'failed'}`);
}
