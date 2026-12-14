// Pure: which surface a kart rolls on, by circuit × sector × lateral position.
// docs/audio/SOUND_ARCHITECTURE.md §11.1. No DOM, no three, no JSON.
import {sectorFinishes} from '../sector-paving.js';

// Each surface plays the manifest trigger `kart.surface.<surface>`.
export const SURFACES = ['asphalt', 'concrete', 'cobble', 'metal', 'wood', 'gravel', 'ice', 'wet'];

const fill = (surface, overrides = {}) => Array.from({length: 12}, (_, i) => overrides[i] ?? surface);

// Twelve sectors per circuit. The "verify" cells of §11.1 were checked against the road art:
// - track06: the 'circuit' road finish is resurfaced asphalt with inset traces; no deck plates → asphalt.
// - track07: the timber pier is a roadside prop (track07-art.js `pier`), not the road → concrete.
// - track08: the 'forest' finish is asphalt under canopy shade; the footbridge is scenery → asphalt.
// - track09: wonders-road.js zones. Small or jittered stones are cobble (Rome 0–1, Great Wall 5–6,
//   Machu Picchu 7–8); large flags are concrete (Petra 2–3, Agra 4, Chichén Itzá 9); Rio 10–11 is asphalt
//   with calçada shoulders (EDGE_METRES below).
export const SURFACE_TABLE = Object.freeze({
  track01: fill('concrete', {2: 'metal', 9: 'metal'}),
  track02: fill('asphalt'),
  track03: fill('asphalt', {4: 'wood', 6: 'wood', 10: 'wood'}),
  track04: fill('cobble'),
  track05: fill('metal'),
  track06: fill('asphalt'),
  track07: fill('concrete', {7: 'metal'}),
  track08: fill('asphalt'),
  track09: ['cobble', 'cobble', 'concrete', 'concrete', 'concrete', 'cobble', 'cobble', 'cobble', 'cobble',
    'concrete', 'asphalt', 'asphalt'],
});

// Road edges (|lateralFrac| > .82) on sectors whose sectorFinishes weight is −1:
// track02 grit at the verges, track03 broken granite curbstones (sector-paving.js).
export const EDGE_SURFACE = Object.freeze({track02: 'gravel', track03: 'cobble'});
export const EDGE_FRACTION = .82;

// Shoulders measured in metres from the centre line: Rio's calçada mosaic (wonders-road.js, |x| > 10.65).
const EDGE_METRES = Object.freeze({track09: {sectors: [10, 11], beyond: 10.65, surface: 'cobble'}});

/**
 * surfaceFor(trackId, sector, lateralFrac, {ice, wet, offroad, x}) → surface. First match wins:
 * offroad → gravel; ice → ice; wet → wet; edge override; table; asphalt.
 * `x` (metres from the centre line) is optional and only used for metre-based shoulders.
 */
export function surfaceFor(trackId, sector, lateralFrac = 0, flags = {}) {
  const {ice = false, wet = false, offroad = false, x = null} = flags ?? {};
  if (offroad) return 'gravel';
  if (ice) return 'ice';
  if (wet) return 'wet';
  const row = SURFACE_TABLE[trackId];
  if (!row) return 'asphalt';
  const i = ((Math.floor(sector) % 12) + 12) % 12;
  const edge = EDGE_SURFACE[trackId];
  if (edge && Math.abs(lateralFrac) > EDGE_FRACTION && sectorFinishes(trackId)?.[i] === -1) return edge;
  const metres = EDGE_METRES[trackId];
  if (metres && x != null && metres.sectors.includes(i) && Math.abs(x) > metres.beyond) return metres.surface;
  return row[i] ?? 'asphalt';
}

// Built once: surfaceTrigger() is called every frame and must not build strings.
const SURFACE_TRIGGERS = Object.freeze(Object.fromEntries(SURFACES.map(s => [s, `kart.surface.${s}`])));

/** The roll trigger for a surface. Gravel from going off-road plays `kart.offroad` (same loop). */
export function surfaceTrigger(surface, offroad = false) {
  if (offroad) return 'kart.offroad';
  return SURFACES.includes(surface) ? SURFACE_TRIGGERS[surface] : SURFACE_TRIGGERS.asphalt;
}

// Every trigger string WP2 code can emit (engines, tyres, wind), for the coverage test.
// Engine loops are addressed by id; their triggers are ENGINE_TRIGGERS in engine-families.js.
// `kart.reverse` is the code-only reverse whine (syn_kart_reverse, status synth).
export const WP2_TRIGGERS = Object.freeze([
  ...SURFACES.map(s => `kart.surface.${s}`), 'kart.offroad', 'kart.splash',
  'kart.drift.start', 'kart.drift.loop', 'kart.drift.charge.loop', 'kart.wall.scrape',
  'kart.boost.loop', 'kart.engine.backfire', 'kart.reverse', 'kart.wind.speed', 'sky.wind',
]);
