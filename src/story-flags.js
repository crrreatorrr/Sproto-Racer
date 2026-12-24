/**
 * Story flags and clock parts stored beside time-trial records.
 * Flags only ever turn on, except the misbooked ghost flags `repairStory` takes back. Unknown ids are
 * dropped so a bad save cannot invent a grant.
 * These are local knowledge, not hub events.
 */

/**
 * What the player has achieved: wins, parts, tickets, ghosts beaten, who is awake, the car, the endings. An
 * account takes the progress of a device only once, and each of these is a reason to ask about it. They are
 * the "story moments" that the question counts.
 */
export const ACHIEVED_FLAGS = Object.freeze([
  'won_track01', 'has_launch_coil',
  'won_track02', 'has_ridge_chronometer',
  'won_track03', 'has_yard_coupling',
  'found_faded_grid_ticket', 'found_survey_plate', 'found_freight_tag',
  'beat_ghost_track01', 'beat_ghost_track02', 'beat_ghost_track03', 'has_loop_ghost_frame',
  'rook_awake', 'pip_awake', 'miso_awake', 'miso_beaten', 'awakened_pack', 'r2_beat',
  'assembled_spacetime_car', 'left_via_unmapped_lane',
  // Races in the Space-Time Car: from the first one on it drives a fourth lap.
  'p1_done', 'p2_done', 'fourth_lap_seen',
]);

/**
 * What the player has only seen or heard: an opened page, an intro, a hint, a spoken line, a race that was
 * begun or lost. They go along with an import, and alone they are no reason for one: a player who has only
 * looked around would spend the one import of the account on nothing.
 * A new flag belongs in one of the two lists. It belongs in this one only if a player would not miss it.
 */
export const SEEN_FLAGS = Object.freeze([
  'visited_paddock', 'c1_done', 'c2_done',
  'door_closed_hit', 'door_open_seen', 'bridge_used',
  'ghost_seen', 'ghost_acknowledged', 'rook_stirs', 'miso_exchange',
  'test_drive_warned', 'sprotel_hint_heard', 'trial_intro', 'ghost_intro',
  'off_course_heard', 'perfect_launch_line', 'clock_nag', 'podium_prod',
  'r1_radio', 'r3_gift', 'r2_lost', 'r4_grid', 'garage_faces',
  'grid_track01', 'grid_track02', 'grid_track03',
  'said_t01_narrows', 'said_t01_drum', 'said_t01_spiral', 'said_t01_slalom', 'said_t01_basin', 'said_t01_yard',
  'said_t02_survey', 'said_t02_crest', 'said_t02_rollers', 'said_t02_chute', 'said_t02_descent', 'said_t02_landing', 'said_t02_jump', 'said_t02_shelf',
  'said_t03_grid', 'said_t03_hairpin', 'said_t03_gates', 'said_t03_brake', 'said_t03_siding', 'said_t03_depot',
]);

export const STORY_FLAGS = Object.freeze([...ACHIEVED_FLAGS, ...SEEN_FLAGS]);

const FLAG_SET = new Set(STORY_FLAGS);

export const PARTS = Object.freeze([
  { id: 'launch_coil', flag: 'has_launch_coil', name: 'Launch Coil' },
  { id: 'ridge_chronometer', flag: 'has_ridge_chronometer', name: 'Ridge Chronometer' },
  { id: 'yard_coupling', flag: 'has_yard_coupling', name: 'Yard Coupling' },
  { id: 'faded_grid_ticket', flag: 'found_faded_grid_ticket', name: 'Faded Grid Ticket' },
  { id: 'survey_plate', flag: 'found_survey_plate', name: 'Survey Plate' },
  { id: 'freight_tag', flag: 'found_freight_tag', name: 'Freight Tag' },
  { id: 'loop_ghost_frame', flag: 'has_loop_ghost_frame', name: 'Loop Ghost Frame' },
]);

export const STORY_CAR_ID = 'spacetime';

export function emptyStory() {
  return { flags: [] };
}

export function normalizeStory(raw) {
  const src = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.flags) ? raw.flags : []);
  const flags = [];
  for (const id of src) {
    if (typeof id === 'string' && FLAG_SET.has(id) && !flags.includes(id)) flags.push(id);
  }
  flags.sort();
  return { flags };
}

/**
 * Before RACE-002 was fixed, a ghost beaten on circuits 04–09 granted `beat_ghost_track03`, and with
 * the ghosts of 01 and 02 that also gave the Loop Ghost Frame. Beating the circuit-03 ghost needs a
 * circuit-03 time trial on file, and records are never deleted, so without one both flags are wrong.
 * `trialIds` are the record book's trial slots (`track03-crossings`, or an older slot of circuit 03).
 * A save that has a circuit-03 time keeps them: that ghost win cannot be told from a misbooked one.
 */
const TRACK03_TRIAL = /^track03(-crossings)?(-l2)?$/;
export function repairStory(story, trialIds) {
  const clean = normalizeStory(story);
  if (!clean.flags.includes('beat_ghost_track03')) return clean;
  if ([...trialIds].some((id) => TRACK03_TRIAL.test(id))) return clean;
  return { flags: clean.flags.filter((id) => id !== 'beat_ghost_track03' && id !== 'has_loop_ghost_frame') };
}

export function mergeStory(a, b) {
  return normalizeStory([...(a?.flags ?? []), ...(b?.flags ?? [])]);
}

/** Compact cloud list. Empty saves omit the field. */
export function storyToCloud(story) {
  return normalizeStory(story).flags;
}

export function storyFromCloud(raw) {
  return normalizeStory(raw);
}

export function hasFlag(story, flag) {
  return normalizeStory(story).flags.includes(flag);
}
