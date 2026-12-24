import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { ACHIEVED_FLAGS, PARTS, SEEN_FLAGS, STORY_FLAGS } from '../src/story-flags.js';
import { commitCutscene } from '../src/dialogue.js';

// An account takes the progress of a device once. So each story flag is either something the player achieved,
// which is a reason to ask, or something they only saw or heard, which goes along when there is a reason.

const SOURCE = new URL('../src/', import.meta.url);
const source = readdirSync(SOURCE, { recursive: true }).filter((file) => file.endsWith('.js'))
  .map((file) => readFileSync(new URL(file, SOURCE), 'utf8')).join('\n');

/** Every flag the game can turn on, read from the calls that do it. */
function granted() {
  const flags = new Set(['c1', 'c9', 'c10'].flatMap(commitCutscene));
  for (const [, args] of source.matchAll(/\bgrant(?:Story)?\(([^()]*)\)/g)) {
    for (const [, flag] of args.matchAll(/'([^']+)'/g)) flags.add(flag);
  }
  for (const [, flag] of source.matchAll(/\bflag: '([^']+)'/g)) flags.add(flag);
  for (const id of ['track01', 'track02', 'track03']) flags.add(`grid_${id}`).add(`beat_ghost_${id}`);
  return [...flags].sort();
}

describe('the two groups of story flags', () => {
  it('every flag the game turns on is in one of them, and in one only', () => {
    const all = [...ACHIEVED_FLAGS, ...SEEN_FLAGS];
    assert.deepEqual(all.filter((flag, i) => all.indexOf(flag) !== i), [], 'in both groups, or twice');
    assert.ok(granted().length > 60, 'the calls were found');
    assert.deepEqual(granted().filter((flag) => !all.includes(flag)), [], 'put it into ACHIEVED_FLAGS or SEEN_FLAGS in src/story-flags.js');
    assert.deepEqual([...STORY_FLAGS].sort(), all.sort());
  });

  it('what a player would miss is an achievement', () => {
    const missed = [
      'won_track01', 'won_track02', 'won_track03', ...PARTS.map((part) => part.flag),
      'beat_ghost_track01', 'beat_ghost_track02', 'beat_ghost_track03',
      'rook_awake', 'pip_awake', 'miso_awake', 'awakened_pack', 'miso_beaten', 'r2_beat', 'assembled_spacetime_car', 'left_via_unmapped_lane',
      'p1_done', 'p2_done', 'fourth_lap_seen',
    ];
    assert.deepEqual(missed.filter((flag) => !ACHIEVED_FLAGS.includes(flag)), []);
  });

  it('a line, a hint or an opened page is not', () => {
    const heard = [
      'visited_paddock', 'c1_done', 'test_drive_warned', 'sprotel_hint_heard', 'trial_intro', 'ghost_intro', 'off_course_heard',
      'clock_nag', 'podium_prod', 'r1_radio', 'garage_faces', 'rook_stirs', 'miso_exchange', ...STORY_FLAGS.filter((flag) => /^(grid_track|said_t)/.test(flag)),
    ];
    assert.ok(heard.length >= 34);
    assert.deepEqual(heard.filter((flag) => !SEEN_FLAGS.includes(flag)), []);
  });
});
