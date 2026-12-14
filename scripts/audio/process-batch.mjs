#!/usr/bin/env node
// Run ~/games/audio-overhaul/scripts/process-audio.mjs over a batch, 4 at a time.
// Usage: node scripts/audio/process-batch.mjs <batch.tsv> [--raw <dir>]
// Each line: <id> <kind> <outdir> <url|file> [extra process-audio args...]
// Writes <outdir>/<id>.report.json is NOT done (reports go to stdout summary); prints one line per id.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
const [, , list, ...rest] = process.argv;
const raw = rest.includes('--raw') ? rest[rest.indexOf('--raw') + 1] : null;
const script = os.homedir() + '/games/audio-overhaul/scripts/process-audio.mjs';
const jobs = fs.readFileSync(list, 'utf8').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(l => l.split(/\s+/));
const results = {};
async function run([id, kind, out, src, ...extra]) {
  const args = [script, '--id', id, '--kind', kind, '--out', out, ...(src.startsWith('http') ? ['--url', src] : ['--in', src]), ...extra];
  if (raw && src.startsWith('http')) args.push('--keep-raw', raw);
  return new Promise(res => {
    const p = spawn('node', args); let o = '', e = '';
    p.stdout.on('data', d => o += d); p.stderr.on('data', d => e += d);
    p.on('close', code => {
      let j = null; try { j = JSON.parse(o); } catch {}
      results[id] = j ?? { error: e.trim() };
      const a = j?.after;
      console.log(`${code === 0 ? 'OK ' : 'BAD'} ${id.padEnd(28)} ${a ? `${a.duration?.toFixed(2)}s lufs=${a.lufs} tp=${a.truePeak} seam=${a.seamJumpDb ?? '-'} ${(j.files || []).map(f => f.bytes).join('/')}B ${a.problems.join('; ')}` : e.trim().split('\n').pop()}`);
      res();
    });
  });
}
const queue = [...jobs];
await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) await run(queue.shift()); }));
const repDir = new URL('../../docs/audio/reports/', import.meta.url);
fs.mkdirSync(repDir, { recursive: true });
for (const [id, r] of Object.entries(results)) if (!r.error) fs.writeFileSync(new URL(id + '.json', repDir), JSON.stringify(r, null, 2) + '\n');
