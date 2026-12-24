// Opens the site on this computer with invented data. Passphrase: demo
// With --empty it shows the first day: your starting records and nothing connected.
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, normalize, extname } from 'node:path';
import { ROOT } from './lib/files.js';
import { sample } from '../test/sample.js';
const port = Number(process.env.PORT) || 4173, dir = join(ROOT, '.demo', String(port)); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
process.env.CC_DATA_DIR = dir; process.env.CC_PASSPHRASE = 'demo';
const { writeBox } = await import('./lib/files.js');
const s = sample(), empty = process.argv.includes('--empty');
const start = JSON.parse(readFileSync(join(ROOT, 'private', 'company.json'), 'utf8')), state = empty ? start : s.patch(start);
await writeBox('state', state);
if (!empty) { await writeBox('history', s.past(state, s.snap)); await writeBox('snapshot', s.snap); await writeBox('claude', s.claude); await writeBox('plan', s.plan); } await writeBox('razorpay', null);
const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json' };
createServer((q, r) => {
  const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)).replace(/^([/\\]|\.\.)+/, '') || 'index.html';
  const f = p.startsWith('data') ? join(dir, p.slice(5)) : join(ROOT, 'site', p);
  try { const b = readFileSync(f); r.writeHead(200, { 'content-type': type[extname(f)] || 'application/octet-stream' }); r.end(b); } catch { r.writeHead(404); r.end(); }
}).listen(port, '127.0.0.1', () => console.log(`Open http://localhost:${port} and unlock with: demo`));
