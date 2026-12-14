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

/** The menu theme's manifest id (src/audio/sound_manifest.json). */
export const MENU_SONG = 'mus_menu_paddock';

/** The shared final-lap percussion layer's manifest id: 150 BPM, 32 bars, played under every circuit song. */
export const FINAL_LAP_LAYER = 'mus_layer_final_lap_perc';

/** The manifest id of a song file name: 'green-light-shuffle' → 'mus_song_green_light_shuffle'; '' for none. */
export function songId(song) {
  return song ? 'mus_song_' + String(song).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') : '';
}

/** The manifest id of a circuit's song, or '' when it has none. */
export function songIdFor(circuitId) {
  return songId(songFor(circuitId));
}
