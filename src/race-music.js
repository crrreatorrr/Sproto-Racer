/**
 * The song each circuit plays, from public/music/. Only five songs exist, written for circuits
 * 01–05; circuits 06–09 reuse one of them each until their own tracks are made (RACE-009).
 */
export const CIRCUIT_SONGS = Object.freeze({
  track01: 'green-light-shuffle',
  track02: 'black-ice-relay',
  track03: 'granite-hairpin',
  track04: 'gargoyle-gallop',
  track05: 'low-gravity-pocket',
  // Reused for now. Neon Grid takes Selene Station's song, the other night-lit future circuit.
  track06: 'low-gravity-pocket',
  track07: 'black-ice-relay',
  track08: 'granite-hairpin',
  track09: 'gargoyle-gallop',
});

/** The song file name for a circuit, or '' when it has none. */
export function songFor(circuitId) {
  return Object.hasOwn(CIRCUIT_SONGS, circuitId) ? CIRCUIT_SONGS[circuitId] : '';
}
