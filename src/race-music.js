/**
 * The song each circuit plays, from public/music/ (<song>.ogg is a whole-bar loop, <song>.mp3 the fallback).
 * Circuits 01–05 keep their original songs; 06–09 have their own songs since the audio overhaul.
 */
export const CIRCUIT_SONGS = Object.freeze({
  track01: 'green-light-shuffle',
  track02: 'black-ice-relay',
  track03: 'granite-hairpin',
  track04: 'gargoyle-gallop',
  track05: 'low-gravity-pocket',
  track06: 'neon-overdrive',
  track07: 'harbor-slipstream',
  track08: 'canopy-cascade',
  track09: 'wonders-wide-open',
});

/** The song file name for a circuit, or '' when it has none. */
export function songFor(circuitId) {
  return Object.hasOwn(CIRCUIT_SONGS, circuitId) ? CIRCUIT_SONGS[circuitId] : '';
}
