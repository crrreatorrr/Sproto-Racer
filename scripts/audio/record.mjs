#!/usr/bin/env node
// Append generation records (id, generation, node, credits, prompt, settings) to docs/audio/generations.json
// and log each spend to the shared ledger. Usage: node scripts/audio/record.mjs <batch.json>
// batch.json: [{ id, kind, node, generation, credits, seconds, prompt, settings, model, note }]
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
const FLOW = 'pnHCtTh50rq6vxwflZwj';
// Several sessions may record at once: hold a directory lock around the read-modify-write.
const lock = new URL('../../docs/audio/.generations.lock', import.meta.url);
for (let i = 0; ; i++) {
  try { fs.mkdirSync(lock); break; } catch { if (i > 600) throw new Error('generations.json lock held >60 s: remove docs/audio/.generations.lock'); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100); }
}
process.on('exit', () => { try { fs.rmdirSync(lock); } catch {} });
const file = new URL('../../docs/audio/generations.json', import.meta.url);
const db = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { flow_id: FLOW, generations: [] };
const batch = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
for (const g of batch) {
  execFileSync('node', [os.homedir() + '/games/audio-overhaul/scripts/ledger.mjs', 'add', '--game', 'sproto-racing',
    '--id', g.id, '--credits', String(g.credits), '--kind', g.kind === 'music' ? 'music' : 'sfx',
    '--seconds', String(g.seconds ?? ''), '--generation', g.generation, '--flow', FLOW, '--note', g.note ?? ''], { stdio: 'inherit' });
  db.generations.push({ at: new Date().toISOString(), flow_id: FLOW, model: g.model ?? 'eleven_text_to_sound_v3', ...g });
}
fs.writeFileSync(file, JSON.stringify(db, null, 2) + '\n');
console.log('recorded', batch.length);
