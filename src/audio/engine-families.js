// Pure: which engine family each car uses, the layer points of each family, and how loud
// each engine loop measured. docs/audio/SOUND_ARCHITECTURE.md §10.1. No DOM, no three, no JSON.
import {conceptCarById} from '../concept-roster.js';

// Every engine loop is gain-compensated to this loudness before the mix gains.
export const TARGET_LUFS = -18;

// Measured loudness of the processed loops (LUFS). Takes precedence over the manifest `lufs`.
export const ENGINE_LUFS = {
  eng_kart_idle: -18.6, eng_kart_low: -20.4, eng_kart_mid: -16.9, eng_kart_high: -16.7,
  eng_heavy_idle: -15.7, eng_heavy_low: -17.4, eng_heavy_mid: -15.5, eng_heavy_high: -16,
  eng_electric_low: -17.1, eng_electric_mid: -19.8, eng_electric_high: -15.6,
  eng_hover_cushion: -15.3,
  eng_marine_low: -19.9, eng_marine_high: -14.8,
  eng_steam_chuff: -18.3,
  eng_cart_rattle: -21.4,
};

/** dB that brings loop `id` to TARGET_LUFS. Unknown ids get 0. */
export function compDb(id) {
  const lufs = ENGINE_LUFS[id];
  return lufs == null ? 0 : TARGET_LUFS - lufs;
}

const point = (id, rpm) => Object.freeze({id, rpm});

// Layer points (each loop's manifest `rpmNative`), sorted by rpm.
export const FAMILY_LAYERS = Object.freeze({
  kart: [point('eng_kart_idle', .12), point('eng_kart_low', .35), point('eng_kart_mid', .60), point('eng_kart_high', .85)],
  heavy: [point('eng_heavy_idle', .12), point('eng_heavy_low', .35), point('eng_heavy_mid', .60), point('eng_heavy_high', .85)],
  electric: [point('eng_electric_low', .35), point('eng_electric_mid', .60), point('eng_electric_high', .85)],
  marine: [point('eng_marine_low', .35), point('eng_marine_high', .85)],
  cart: [point('eng_cart_rattle', .60)],
  steam: [point('eng_steam_chuff', .60)],
  sail: [],
});

// The air-cushion loop: an extra layer on hover cars, and the only engine sound of the sail car.
export const HOVER_LAYER = point('eng_hover_cushion', .60);

// S = semitones per 1.0 of r; clamp = playbackRate limits; gears = audio gear edges in u (null = gearless).
// `single` families play one loop with their own rate/gain curves; `rpmFrom` names the shape r is computed with.
export const FAMILY_SHAPE = Object.freeze({
  kart: {S: 14, clamp: [.78, 1.30], gears: [0, .42, .80, 1.45]},
  heavy: {S: 12, clamp: [.80, 1.25], gears: [0, .30, .58, .90, 1.45]},
  electric: {S: 16, clamp: [.75, 1.35], gears: null},
  marine: {S: 13, clamp: [.78, 1.30], gears: null},
  cart: {single: true, S: 0, clamp: [.5, 1.6], gears: null},
  steam: {single: true, S: 14, clamp: [.78, 1.30], gears: [0, .42, .80, 1.45], rpmFrom: 'kart'},
  sail: {single: true, S: 0, clamp: [.5, 1.6], gears: null},
});

export const FAMILIES = Object.freeze(Object.keys(FAMILY_LAYERS));

const MEMBERS = {
  kart: ['apex', 'needle', 'pogo', 'gecko', 'relay', 'geep', 'barrage', 'track-formula', 'track-rally',
    'track-prototype', 'track-drift', 'ringrunner', 'sunny-sidecar', 'amber-beetle', 'groove-racer', 'bumper-bolt',
    'tiki-barrel', 'bamboo-trike', 'bone-wyrm', 'spacetime', 'bronze-bell'],
  heavy: ['ironhide', 'crestline', 'track-hot-rod', 'market-dragster', 'mud-marauder', 'ice-cream-van', 'ramp-tug',
    'tarmac-press', 'quarry-dumper', 'vermilion-loader', 'sky-mixer', 'boom-crane', 'mint-digger', 'forklift-rat'],
  electric: ['saucer', 'violet-orbit', 'arctic-skip', 'volt-fork', 'rail-ghost', 'solar-cushion', 'hexshift', 'manta',
    'track-electric', 'twin-current', 'violet-marble'],
  marine: ['skipper', 'reed-skimmer'],
  cart: ['shopping-cart'],
  steam: ['steam-sprint'],
  sail: ['windskiff'],
};
const CAR_FAMILY = new Map();
for (const [family, cars] of Object.entries(MEMBERS)) for (const car of cars) CAR_FAMILY.set(car, family);

/** The engine family of a car id. Unknown cars use the kart family. */
export function familyOf(carId) {
  return CAR_FAMILY.get(carId) ?? 'kart';
}

/** Whether a car gets the hover cushion as an extra layer. */
export function hasHover(carId) {
  return carId === 'saucer' || !!conceptCarById(carId)?.hover;
}

/** The loops that carry a family's sound: the hand-off from the synth waits on these. */
export function primaryLayers(family) {
  if (family === 'sail') return [HOVER_LAYER];
  return FAMILY_LAYERS[family] ?? FAMILY_LAYERS.kart;
}

/** How many primary layers must be decoded before the legacy synth hands over. */
export function requiredReady(family) {
  return FAMILY_SHAPE[family]?.single ? 1 : Math.min(2, primaryLayers(family).length);
}

/** Every loop id a car's engine voice may play, in load-priority order. */
export function voiceLayerIds(carId) {
  const family = familyOf(carId);
  const ids = primaryLayers(family).map(p => p.id);
  if (family === 'steam') for (const p of FAMILY_LAYERS.kart) ids.push(p.id);
  if (hasHover(carId) && !ids.includes(HOVER_LAYER.id)) ids.push(HOVER_LAYER.id);
  return ids;
}

/** The manifest trigger of an engine loop id, e.g. eng_kart_idle → engine.kart.idle. */
export function engineTrigger(id) {
  const m = /^eng_([a-z]+)_([a-z]+)$/.exec(id);
  return m ? `engine.${m[1]}.${m[2]}` : null;
}

/** Manifest triggers of every engine loop (for the coverage test). */
export const ENGINE_TRIGGERS = Object.freeze(Object.keys(ENGINE_LUFS).map(engineTrigger));
