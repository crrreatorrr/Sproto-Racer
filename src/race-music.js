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

/**
 * Bars in each circuit song's .ogg loop (the loops are whole bars; measured from the files). The manifest has
 * `bars` for the newer songs only, so the music runtime takes the count from here when it is missing: the
 * real bar is then loop length / bars, which keeps bar lines on the music for the whole loop.
 * low-gravity-pocket's loop (133.153 s) is 82 bars at 147.8 BPM; the manifest's 148 is rounded.
 */
export const SONG_BARS = Object.freeze({
  'green-light-shuffle': 83,
  'black-ice-relay': 83,
  'granite-hairpin': 85,
  'gargoyle-gallop': 83,
  'low-gravity-pocket': 82,
  'neon-overdrive': 48,
  'harbor-slipstream': 48,
  'canopy-cascade': 48,
  'wonders-wide-open': 48,
});

const BARS_BY_ID = new Map(Object.entries(SONG_BARS).map(([song, bars]) => [songId(song), bars]));

/** Bars in a song's loop by manifest id (0 when unknown). */
export function songBars(id) {
  return BARS_BY_ID.get(id) ?? 0;
}
