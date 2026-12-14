// Scoped fetch + decode cache (docs/audio/SOUND_ARCHITECTURE.md §3.4, §6).
// Only files listed in the asset index are ever requested; anything else is 'missing' and silent.
// Songs (kind 'song') stream through <audio> elements and are never fetched here.
import { assetUrl } from './env.js';
import { variantFiles } from './manifest.js';

// Order the race scope loads in (§6): engines, wind, the asphalt roll, countdown/impacts/boosts, the rest,
// items, sky, then the big buffers.
function raceRank(e) {
  const t = (e.triggers ?? []).join(' ');
  if (e.group === 'engine') return 0;
  if (/kart\.wind|sky\.wind/.test(t)) return 1;
  if (/kart\.surface\.(asphalt|concrete)/.test(t)) return 2;
  if (/race\.countdown|race\.go|kart\.(wall|bonk|boost|drift\.release|launch)/.test(t)) return 3;
  if (e.kind === 'layer') return 9;
  if (e.kind === 'stinger') return 8;
  if (/^item\.| item\./.test(t)) return 6;
  if (/^sky\.| sky\./.test(t)) return 7;
  return 5;
}

export function createLoader({ ctx, index, codec = 'ogg', fetchImpl = null, concurrency = 4, urlOf = assetUrl, log = () => {} } = {}) {
  let sessionCodec = codec;
  let switchedCodec = false;
  const doFetch = fetchImpl ?? ((...a) => globalThis.fetch(...a));
  const records = new Map();   // id → {entry, scopes:Set, variants:[{files, status, buffer, tried}], ctrl}
  const waiters = new Map();   // id → Set(cb)
  const queue = [];            // [{id, v}]
  let running = 0;
  let missingAsked = 0;
  const missingSeen = new Set();

  function record(entry) {
    let r = records.get(entry.id);
    if (!r) {
      const variants = variantFiles(entry, sessionCodec, index.assetFiles).map((files) => ({
        files, status: files.length ? 'idle' : 'missing', buffer: null, tried: 0,
      }));
      r = { entry, scopes: new Set(), variants, ctrl: null };
      records.set(entry.id, r);
    }
    return r;
  }

  const entryOf = (id) => index.byId.get(id) ?? null;
  const loadable = (e) => e && e.kind !== 'song' && (e.files ?? []).some((f) => index.assetFiles.has(f));

  function status(id) {
    const e = entryOf(id);
    if (!e || !(e.files ?? []).some((f) => index.assetFiles.has(f))) return 'missing';
    const r = records.get(id);
    if (!r) return 'idle';
    const v = r.variants.filter((x) => x.status !== 'missing');
    if (v.some((x) => x.status === 'ready')) return 'ready';
    if (v.some((x) => x.status === 'loading' || x.queued)) return 'loading';
    if (v.length && v.every((x) => x.status === 'failed')) return 'failed';
    return 'idle';
  }

  function enqueue(r, front = false) {
    const items = [];
    r.variants.forEach((v, i) => {
      if (v.status !== 'idle' || v.queued) return;
      v.queued = true;
      items.push({ id: r.entry.id, v: i });
    });
    if (front) queue.unshift(...items); else queue.push(...items);
  }

  function add(entries, scope, front) {
    for (const e of entries) {
      if (!e) continue;
      if (!loadable(e)) {
        if (e.kind !== 'song' && !missingSeen.has(e.id)) { missingSeen.add(e.id); missingAsked++; }
        continue;
      }
      const r = record(e);
      r.scopes.add(scope);
      if (front) {
        // Move this id's queued variants to the front.
        for (let i = queue.length - 1; i >= 0; i--) if (queue[i].id === e.id) queue.splice(i, 1);
        r.variants.forEach((v) => { if (v.status === 'idle') v.queued = false; });
      }
      enqueue(r, front);
    }
    pumpQueue();
  }

  function request(scope, { ids = null } = {}) {
    let entries = ids ? ids.map(entryOf) : (index.byScope.get(scope) ?? []).slice();
    if (!ids && scope === 'race') entries.sort((a, b) => raceRank(a) - raceRank(b));
    add(entries, scope, false);
    if (missingAsked) log('loader: sounds without files (skipped)', { scope, missing: missingAsked });
    missingAsked = 0;
  }

  /** Load these ids next (ahead of the queue), counted under `scope`. */
  function want(ids, scope = 'race') {
    add((ids ?? []).map(entryOf), scope, true);
  }

  function drop(r) {
    r.ctrl?.abort?.();
    r.ctrl = null;
    for (const v of r.variants) {
      if (v.status === 'loading' || v.status === 'ready' || v.queued) { v.status = v.files.length ? 'idle' : 'missing'; }
      v.buffer = null; v.queued = false; v.tried = 0;
    }
    for (let i = queue.length - 1; i >= 0; i--) if (queue[i].id === r.entry.id) queue.splice(i, 1);
  }

  function release(scope) {
    for (const r of records.values()) {
      if (!r.scopes.delete(scope)) continue;
      if (!r.scopes.size) drop(r);
    }
  }

  // A context the browser closed decodes nothing: fetching for it would only fail every file.
  const dead = () => ctx?.state === 'closed';

  function pumpQueue() {
    if (dead()) return;
    while (running < concurrency && queue.length) {
      const job = queue.shift();
      const r = records.get(job.id);
      const v = r?.variants[job.v];
      if (!v || !v.queued || v.status !== 'idle' || !r.scopes.size) { if (v) v.queued = false; continue; }
      v.queued = false;
      v.status = 'loading';
      running++;
      load(r, v).finally(() => { running--; pumpQueue(); });
    }
  }

  function candidates(v) {
    // After the session switched away from .ogg, try the other codecs first.
    if (!switchedCodec) return v.files;
    return v.files.filter((f) => !/\.ogg$/i.test(f)).concat(v.files.filter((f) => /\.ogg$/i.test(f)));
  }

  function decode(data) {
    return new Promise((resolve, reject) => {
      try {
        const p = ctx.decodeAudioData(data, resolve, reject);
        if (p && typeof p.then === 'function') p.then(resolve, reject);
      } catch (e) { reject(e); }
    });
  }

  async function load(r, v) {
    if (!r.ctrl) r.ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const ctrl = r.ctrl;
    const files = candidates(v);
    // One file, plus one retry in another codec after a decode failure (§3.4).
    for (let i = 0; i < files.length && v.tried < 2; i++) {
      const file = files[i];
      v.tried++;
      let decoding = false;
      try {
        const res = await doFetch(urlOf(file), ctrl ? { signal: ctrl.signal } : undefined);
        if (!res || res.ok === false) throw new Error('http ' + (res?.status ?? '?'));
        const data = await res.arrayBuffer();
        if (ctrl?.signal?.aborted || v.status !== 'loading') return;
        decoding = true;
        const buffer = await decode(data);
        if (ctrl?.signal?.aborted || v.status !== 'loading') return;
        v.buffer = buffer; v.status = 'ready';
        log('loaded', { id: r.entry.id, file });
        const cbs = waiters.get(r.entry.id);
        if (cbs) for (const cb of [...cbs]) { try { cb(r.entry.id); } catch { /* a waiter's own problem */ } }
        return;
      } catch (e) {
        if (ctrl?.signal?.aborted || e?.name === 'AbortError') { if (v.status === 'loading') v.status = 'idle'; return; }
        if (dead()) { if (v.status === 'loading') v.status = 'idle'; return; }
        if (decoding && /\.ogg$/i.test(file) && !switchedCodec) {
          switchedCodec = true; sessionCodec = 'm4a';
          log('loader: .ogg failed, switching to m4a', { file });
        }
        log('loader: failed', { file, error: String(e?.message ?? e) });
      }
    }
    if (v.status === 'loading') v.status = 'failed';
  }

  function readyVariants(id) {
    const r = records.get(id);
    if (!r) return [];
    const out = [];
    r.variants.forEach((v, i) => { if (v.status === 'ready' && v.buffer) out.push(i + 1); });
    return out;
  }

  function buffer(id, variant = 1) {
    const v = records.get(id)?.variants[variant - 1];
    return v?.status === 'ready' ? v.buffer : null;
  }

  /** cb(id) once the id has a ready buffer (now, if it already has). Returns an unsubscribe. */
  function onReady(id, cb) {
    if (status(id) === 'ready') { try { cb(id); } catch { /* a waiter's own problem */ } return () => {}; }
    if (!waiters.has(id)) waiters.set(id, new Set());
    const set = waiters.get(id);
    const wrapped = (x) => { set.delete(wrapped); cb(x); };
    set.add(wrapped);
    return () => set.delete(wrapped);
  }

  /** Stream URLs for an id (songs), best codec first. */
  function urls(id) {
    const e = entryOf(id);
    return e ? variantFiles(e, sessionCodec, index.assetFiles).flat().map(urlOf) : [];
  }

  function scopes() {
    const out = {};
    for (const r of records.values()) for (const s of r.scopes) out[s] = (out[s] ?? 0) + 1;
    return out;
  }

  function stats() {
    let ready = 0, loading = 0, failed = 0;
    for (const id of records.keys()) {
      const s = status(id);
      if (s === 'ready') ready++; else if (s === 'loading') loading++; else if (s === 'failed') failed++;
    }
    return { ready, loading, failed, queued: queue.length, missing: missingSeen.size, codec: sessionCodec };
  }

  function dispose() {
    for (const r of records.values()) drop(r);
    records.clear(); waiters.clear(); queue.length = 0;
  }

  return { request, want, release, buffer, readyVariants, status, onReady, urls, scopes, stats, dispose,
    get codec() { return sessionCodec; } };
}
