// Pure manifest helpers (docs/audio/SOUND_ARCHITECTURE.md §3.4, §5). No DOM, no JSON imports:
// audio.js passes the manifest and the generated asset index in; node tests read them with fs.

export const BUSES = ['music', 'ambience', 'sfx', 'ui', 'voice'];
export const GROUPS = {
  music: ['music'],
  ambience: ['ambience'],
  sfx: ['player', 'engine', 'world', 'items'],
  ui: ['ui'],
  voice: ['voice'],
};
/** Legacy race-fx tone names a sound may fall back to. */
export const LEGACY_TONE_NAMES = ['count', 'go', 'click', 'boost', 'bump', 'launch', 'cell', 'mega', 'tier', 'crash', 'final'];
export const SYNTH_FALLBACKS = ['engine-synth', 'wind-synth'];
/** audio.tone(name) → trigger (§5.2). event-map.js (WP4) carries the same table as LEGACY_TONES. */
export const LEGACY_TONE_TRIGGERS = {
  count: 'race.countdown.3', go: 'race.go', click: 'ui.confirm', boost: 'kart.drift.release.good',
  bump: 'kart.wall.heavy', launch: 'sky.catapult', cell: 'sky.cell', mega: 'sky.mega',
  tier: 'sky.tier.up', crash: 'sky.crash', final: 'race.lap.final',
};

const SCOPE_RE = /^(boot|menu|race|circuit:track\d\d)$/;
const EXT_RE = /\.([a-z0-9]+)$/i;

/** Every file the asset index lists, as a Set. Accepts {id:[files]}, {files:[...]} or a Set. */
export function assetFileSet(assetIndex) {
  if (!assetIndex) return new Set();
  if (assetIndex instanceof Set) return assetIndex;
  if (Array.isArray(assetIndex.files)) return new Set(assetIndex.files);
  return new Set(Object.values(assetIndex).flat());
}

export function scopesOf(entry) {
  const s = entry?.scope;
  return Array.isArray(s) ? s : s ? [s] : [];
}

export function indexManifest(json, assetIndex) {
  const entries = json?.sounds ?? [];
  const byId = new Map(), byTrigger = new Map(), byScope = new Map();
  for (const e of entries) {
    byId.set(e.id, e);
    for (const t of e.triggers ?? []) if (!byTrigger.has(t)) byTrigger.set(t, e);
    for (const s of scopesOf(e)) {
      if (!byScope.has(s)) byScope.set(s, []);
      byScope.get(s).push(e);
    }
  }
  return { entries, byId, byTrigger, byScope, assetFiles: assetFileSet(assetIndex) };
}

/** A trigger string, 'id:<id>', or a bare id (engine layers and songs are addressed by id). */
export function resolveTrigger(index, trigger) {
  if (!index || typeof trigger !== 'string') return null;
  if (trigger.startsWith('id:')) return index.byId.get(trigger.slice(3)) ?? null;
  return index.byTrigger.get(trigger) ?? index.byId.get(trigger) ?? null;
}

function codecOrder(codec) {
  return codec === 'ogg' ? ['ogg', 'm4a', 'mp3'] : ['m4a', 'mp3', 'ogg'];
}
const extOf = (f) => (EXT_RE.exec(f)?.[1] ?? '').toLowerCase();
const stem = (f) => f.replace(EXT_RE, '');

/**
 * Indexed files of each variant, best codec first. Variants are the distinct file stems in file
 * order (`<id>_01`, `<id>_02`, …). A variant with no indexed file has an empty list.
 */
export function variantFiles(entry, codec, assetIndex) {
  const have = assetFileSet(assetIndex);
  const order = codecOrder(codec);
  const rank = (f) => { const i = order.indexOf(extOf(f)); return i < 0 ? order.length : i; };
  const groups = new Map();
  for (const f of entry?.files ?? []) {
    const key = stem(f);
    if (!groups.has(key)) groups.set(key, []);
    if (have.has(f)) groups.get(key).push(f);
  }
  return [...groups.values()].map((list) => list.sort((a, b) => rank(a) - rank(b)));
}

/** Indexed files of an entry, best codec first within each variant. */
export function filesFor(entry, codec, assetIndex) {
  return variantFiles(entry, codec, assetIndex).flat();
}

/** True when at least one file of the entry is in the asset index. */
export function isIndexed(entry, assetIndex) {
  const have = assetFileSet(assetIndex);
  return (entry?.files ?? []).some((f) => have.has(f));
}

/** Mixer input for an entry (§5.1). `local` false sends sfx to the rival bus. */
export function busPathOf(entry, local = true) {
  if (!entry) return 'sfx.player';
  if (entry.bus === 'music') return entry.kind === 'layer' ? 'music.layer' : entry.kind === 'stinger' ? 'music.stinger' : 'music.song';
  if (entry.bus === 'sfx') {
    if (!local) return 'sfx.rival';
    return GROUPS.sfx.includes(entry.group) ? 'sfx.' + entry.group : 'sfx.player';
  }
  if (entry.bus === 'ambience') return 'ambience';
  if (entry.bus === 'ui') return 'ui';
  if (entry.bus === 'voice') return 'voice';
  return 'sfx.player';
}

/** Problems with a manifest, as readable strings; [] when clean. */
export function validateManifest(json) {
  const out = [];
  const sounds = json?.sounds;
  if (!Array.isArray(sounds)) return ['manifest has no sounds array'];
  const ids = new Set(), triggers = new Map();
  for (const s of sounds) {
    const id = s?.id;
    if (typeof id !== 'string' || !/^[a-z0-9_]+$/.test(id)) { out.push(`bad id ${id}`); continue; }
    if (ids.has(id)) out.push(`duplicate id ${id}`);
    ids.add(id);
    if (!BUSES.includes(s.bus)) out.push(`${id}: unknown bus ${s.bus}`);
    else if (!GROUPS[s.bus].includes(s.group)) out.push(`${id}: group ${s.group} is not on bus ${s.bus}`);
    if (!Array.isArray(s.files)) out.push(`${id}: files is not an array`);
    else for (const f of s.files) if (typeof f !== 'string' || f.startsWith('/') || !EXT_RE.test(f)) out.push(`${id}: bad file ${f}`);
    if (!Array.isArray(s.triggers)) out.push(`${id}: triggers is not an array`);
    else for (const t of s.triggers) {
      if (triggers.has(t)) out.push(`trigger ${t} on both ${triggers.get(t)} and ${id}`);
      triggers.set(t, id);
    }
    const scopes = scopesOf(s);
    if (!scopes.length) out.push(`${id}: no scope`);
    for (const sc of scopes) if (!SCOPE_RE.test(sc)) out.push(`${id}: bad scope ${sc}`);
    if (s.fallback != null && !LEGACY_TONE_NAMES.includes(s.fallback) && !SYNTH_FALLBACKS.includes(s.fallback)) {
      out.push(`${id}: unknown fallback ${s.fallback}`);
    }
    if (!Number.isInteger(s.variants) || s.variants < 1) out.push(`${id}: variants must be a positive integer`);
    else if (Array.isArray(s.files) && s.files.length) {
      const stems = new Set(s.files.map(stem));
      if (stems.size !== s.variants) out.push(`${id}: ${s.variants} variants but ${stems.size} distinct file names`);
    }
    for (const k of ['priority', 'maxInstances', 'gainDb']) if (typeof s[k] !== 'number') out.push(`${id}: ${k} is not a number`);
    if (s.pitchJitter != null && !(s.pitchJitter >= 0 && s.pitchJitter < .5)) out.push(`${id}: pitchJitter out of range`);
    if ((s.kind === 'song' || s.kind === 'layer') && !(s.bpm > 0 && s.beatsPerBar > 0)) out.push(`${id}: ${s.kind} needs bpm and beatsPerBar`);
    if (id.startsWith('eng_') && !(s.family && s.layer && typeof s.rpmNative === 'number')) out.push(`${id}: engine entry needs family, layer and rpmNative`);
  }
  return out;
}
