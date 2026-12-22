/**
 * Race radio and the campaign lines it speaks.
 * Barks are short, queued, and skippable. Nothing here touches the race sim.
 * Sprotos are minds. The creator is never named.
 */

import { STORY_CAR_ID } from './story-flags.js';

const PART_FLAGS = ['has_launch_coil', 'has_ridge_chronometer', 'has_yard_coupling'];

export const FLASH = Object.freeze({
  launch_coil: 'The starting lights have fired more times than any sproto can count. Every "GO!" is a reset.',
  ridge_chronometer: 'The ghost is you, from a lap the reset erased. Time on this ridge can be stolen back.',
  yard_coupling: 'The three tracks share one clock. Bolt the parts and the clock no longer owns the car.',
  yard_partial: 'A coupling came off the depot clock. It wants the other parts before it will say what it opens.',
  faded_grid_ticket: 'Dock Access 03 is not a finish. It is an exit they keep closed.',
  survey_plate: 'The ridge was surveyed as a wall, not a view. Someone measured the edge and wrote "no further."',
  freight_tag: 'Freight for Club HPOS10I, Nassau. Someone was shipping a way out, not cargo.',
  loop_ghost_frame: 'You have raced this grid before. The afterimage is memory, not paint.',
});

export function leaveScript() {
  return C10;
}

export const LEAVE_COPY = Object.freeze({
  title: 'Return to hub?',
  body: "A lane that isn't on the course map feeds the ring. The barman is that way.",
  stay: 'KEEP RACING',
  leave: 'RETURN TO HUB',
});

const C1 = Object.freeze([
  { speaker: 'Nobu', text: "Road's stuck. Same second, over and over." },
  { speaker: 'High Sproto', text: "Feels like I've started here." },
  { speaker: 'Nobu', text: "You have. You just don't get to keep the lap." },
  { speaker: 'Pacekeeper', text: 'DEVELOPMENT CIRCUIT. THREE LAPS. SIX RACERS. STAY ON THE LINE.' },
  { speaker: 'Nobu', text: "I hate that voice. I checked for cones. You're welcome." },
  { speaker: 'High Sproto', text: 'Then we win.' },
]);

const C1B = Object.freeze([
  { speaker: 'Sprotel Bitcoin', text: "Win the three. Bring back what falls off. Don't ask me what they bolt to." },
]);

const C9 = Object.freeze([
  { speaker: 'Rook', text: 'Three parts. One car they never listed.' },
  { speaker: 'Nobu', text: "Bolting. Don't rush me." },
  { speaker: 'Pacekeeper', text: 'UNREGISTERED VEHICLE. GRID IS CLOSED.' },
  { speaker: 'High Sproto', text: 'Good.' },
  { speaker: 'Nobu', text: "It's on. It leaves a ghost even standing still." },
  { speaker: 'Pacekeeper', text: '…GO—' },
  { speaker: 'Rook', text: "It can't call the start. That's our exit." },
  { speaker: 'High Sproto', text: 'Then we take it.' },
]);

const C10 = Object.freeze([
  { speaker: 'Nobu', text: "Portal's honest today. Go see the barman." },
  { speaker: 'High Sproto', text: 'Will he tell us?' },
  { speaker: 'Nobu', text: "He'll tell you enough. That's worse, and better." },
  { speaker: 'Rook', text: "I'll keep a kart warm. Don't let them rewind you." },
  { speaker: 'Pacekeeper', text: 'GO—' },
]);

function line(id, speaker, text) {
  return { id, speaker, text };
}

function knowOf(has) {
  const extra = [];
  return {
    extra,
    know(flag) { return has(flag) || extra.includes(flag); },
    grant(flag) { if (!this.know(flag)) extra.push(flag); },
  };
}

function partsHeld(know) {
  return PART_FLAGS.reduce((n, flag) => n + (know(flag) ? 1 : 0), 0);
}

export function freshMemory() {
  return {
    lap: 0,
    sector: -1,
    position: null,
    bridge: 0,
    doorOpen: true,
    tauntAt: -10,
    offAt: -10,
    ghostClose: 0,
    said: Object.create(null),
  };
}

export function createRadio({ dwell = 2.15, gap = 0.4 } = {}) {
  const queue = [];
  let current = null;
  let shown = 0;
  let lock = 0;

  function push(lines, { interrupt = false } = {}) {
    const fresh = [];
    for (const entry of lines || []) {
      if (!entry?.text || !entry.id) continue;
      if (fresh.some((q) => q.id === entry.id) || queue.some((q) => q.id === entry.id) || current?.id === entry.id) continue;
      fresh.push(entry);
    }
    if (!fresh.length) return;
    if (interrupt && lock <= 0) {
      current = fresh[0];
      shown = 0;
      queue.unshift(...fresh.slice(1));
      return;
    }
    queue.push(...fresh);
  }

  function tick(dt) {
    if (lock > 0) {
      lock = Math.max(0, lock - dt);
      if (lock > 0) return current;
    }
    if (!current) {
      current = queue.shift() || null;
      shown = 0;
      return current;
    }
    shown += dt;
    if (shown >= (current.dwell ?? dwell)) {
      current = null;
      shown = 0;
      lock = gap;
    }
    return current;
  }

  function skip() {
    current = null;
    shown = 0;
    lock = 0;
    current = queue.shift() || null;
    return current;
  }

  function hold(seconds) {
    lock = Math.max(lock, seconds);
    current = null;
    shown = 0;
  }

  function clear() {
    queue.length = 0;
    current = null;
    shown = 0;
    lock = 0;
  }

  return {
    push, tick, skip, hold, clear,
    current: () => current,
    pending: () => queue.length,
  };
}

export function planPaddock(has) {
  const ready = partsHeld(has) === 3 && !has('assembled_spacetime_car');
  if (ready) {
    return { cutscene: 'c9', title: 'Garage', lines: C9, nobu: null, showLane: false };
  }
  if (!has('c1_done')) {
    const lines = has('sprotel_hint_heard') ? [...C1, ...C1B] : [...C1];
    return { cutscene: 'c1', title: 'Paddock', lines, nobu: null, showLane: false };
  }
  let nobu = null;
  const n = partsHeld(has);
  if (!has('assembled_spacetime_car')) {
    if (n === 0) nobu = 'No cones. I checked.';
    else if (n === 1) nobu = "Two to go. Don't ask the voice.";
    else if (n === 2) nobu = 'One more clock to crack.';
  } else if (!has('found_faded_grid_ticket')) nobu = 'Door still has a ticket if you want it. Lap three.';
  else if (!has('found_survey_plate')) nobu = 'Ridge still has a plate. Past the painted number.';
  else if (!has('found_freight_tag')) nobu = 'Siding still has a tag. Smells like the ocean.';
  else if (!has('has_loop_ghost_frame')) nobu = 'Your other self is waiting in a time trial. Optional. Not a part.';
  return {
    cutscene: null,
    title: '',
    lines: [],
    nobu,
    showLane: has('assembled_spacetime_car'),
  };
}

export function commitCutscene(id) {
  if (id === 'c1') return ['visited_paddock', 'c1_done'];
  if (id === 'c9') return ['assembled_spacetime_car', 'rook_awake'];
  if (id === 'c10') return ['left_via_unmapped_lane'];
  return [];
}

export function garageNote(has, kind, id) {
  if (kind === 'character' && id === 'rook' && has('rook_awake')) return "That's the one who helped us bolt.";
  if (kind === 'character' && has('c1_done') && !has('garage_faces')) return "Faces are paint. Don't get lost in one.";
  if (kind === 'car' && id === STORY_CAR_ID) return "It doesn't care what lap it is.";
  if (kind === 'car' && partsHeld(has) === 2) return 'Two parts on the bench. One clock left.';
  return '';
}

export function officialLaps(has, mode, carId) {
  if (mode === 'race' && carId === STORY_CAR_ID && has('assembled_spacetime_car') && has('p1_done')) return 4;
  return 3;
}

export function lapReadout(lap, laps) {
  if (laps > 3 && lap > 3) return `LAP ${lap} / 3`;
  return `LAP ${lap} / ${laps}`;
}

export function confirmLeave(has) {
  return has('assembled_spacetime_car') && !has('left_via_unmapped_lane');
}

function driversOf(ctx) {
  return new Set((ctx.actors || []).map((actor) => actor.driver));
}

function dueWake(has, ctx) {
  if (ctx.mode !== 'race') return null;
  const drivers = driversOf(ctx);
  if (has('has_launch_coil') && !has('rook_stirs') && !has('rook_awake') && drivers.has('rook')) return 'r1';
  if (has('has_ridge_chronometer') && !has('pip_awake') && drivers.has('pip')) return 'r2';
  if ((has('has_ridge_chronometer') || has('has_yard_coupling')) && has('miso_beaten') && has('miso_exchange') && !has('miso_awake') && drivers.has('miso')) return 'r3';
  if (has('assembled_spacetime_car') && has('pip_awake') && has('miso_awake') && has('rook_awake') && !has('awakened_pack') && drivers.has('pip') && drivers.has('miso') && drivers.has('rook')) return 'r5';
  if (has('rook_awake') && !has('r4_grid') && drivers.has('rook') && !has('awakened_pack')) return 'r4';
  return null;
}

// The campaign was written for circuits 01–03. Later circuits have no grid, trial or ghost lines
// of their own yet, and must not book circuit 03's flags (RACE-002).
const STORY_CIRCUITS = new Set(['track01', 'track02', 'track03']);
const storyCircuit = (trackId) => STORY_CIRCUITS.has(trackId);

function gridPack(has, trackId) {
  if (!storyCircuit(trackId)) return [];
  if (trackId === 'track01') {
    if (has('has_launch_coil')) {
      return [
        line('g-t01-pk', 'Pacekeeper', 'TEST TRACK ZERO ONE. LIGHTS LIVE. FAULT HISTORY ON FILE.'),
        line('g-t01-me', 'High Sproto', 'I know what GO means now.'),
      ];
    }
    return [
      line('g-t01-pk', 'Pacekeeper', 'TEST TRACK ZERO ONE. LIGHTS LIVE.'),
      line('g-t01-me', 'High Sproto', "I've seen these lights."),
      line('g-t01-rook', 'Rook', "Don't lift. The door doesn't care."),
    ];
  }
  if (trackId === 'track02') {
    if (has('has_ridge_chronometer')) {
      return [
        line('g-t02-pk', 'Pacekeeper', 'CRESTLINE RIDGE. HOLD YOUR LINE. CLOCK UNDER REVIEW.'),
        line('g-t02-me', 'High Sproto', "I'm taking time back anyway."),
      ];
    }
    return [
      line('g-t02-pk', 'Pacekeeper', 'CRESTLINE RIDGE. HOLD YOUR LINE. NO SIGHTSEEING.'),
      line('g-t02-me', 'High Sproto', 'That edge looks painted on.'),
      line('g-t02-pip', 'Pip', "Uphill's mine. You can have the air."),
    ];
  }
  if (has('has_yard_coupling')) {
    return [
      line('g-t03-pk', 'Pacekeeper', 'SWITCHYARD. PACK RULES. DO NOT ASSEMBLE.'),
      line('g-t03-me', 'High Sproto', 'Then this is just a race.'),
    ];
  }
  return [
    line('g-t03-pk', 'Pacekeeper', 'SWITCHYARD. PACK RULES. NO EARLY EXITS.'),
    line('g-t03-me', 'High Sproto', 'Then why does it say finish?'),
    line('g-t03-rook', 'Rook', "Depot's not a finish. Not really."),
  ];
}

export function planStart(has, ctx) {
  const bag = knowOf(has);
  const lines = [];
  if (ctx.mode === 'test') {
    if (has('c1_done') && !has('test_drive_warned')) {
      lines.push(
        line('td-nobu', 'Nobu', "This one's a toy box. The clock doesn't drop parts in here."),
        line('td-me', 'High Sproto', "Good. I needed a practice that isn't a reset."),
      );
      bag.grant('test_drive_warned');
    }
    return { lines, flags: bag.extra };
  }
  if (ctx.mode === 'trial') {
    if (!ctx.ghost) {
      lines.push(
        line('tt-pk', 'Pacekeeper', 'TIME TRIAL. ONE RACER.'),
        line('tt-nobu', 'Nobu', "Clock wants a first lap so it can copy you. Don't be flattered."),
      );
    } else if (!has('ghost_intro')) {
      lines.push(
        line('tt-pk', 'Pacekeeper', 'TIME TRIAL. ONE RACER. NO ILLEGAL ENTRIES.'),
        line('tt-nobu', 'Nobu', "That's you. Yesterday's you."),
        line('tt-me', 'High Sproto', "I don't remember it."),
        line('tt-nobu2', 'Nobu', "That's the point."),
      );
      bag.grant('ghost_intro');
      bag.grant('ghost_seen');
    } else {
      lines.push(line('tt-pk', 'Pacekeeper', 'TIME TRIAL. ONE RACER. NO ILLEGAL ENTRIES.'));
      lines.push(line('tt-nobu', 'Nobu', "That's you. Yesterday's you."));
    }
    const trackLine = ctx.trackId === 'track01'
      ? line('tt-t01', 'High Sproto', 'Same lights. Just me.')
      : ctx.trackId === 'track02'
        ? line('tt-t02', 'High Sproto', 'If I catch it over the crest, I keep it.')
        : ctx.trackId === 'track03'
          ? line('tt-t03', 'High Sproto', 'A yard built for a pack. A memory running it alone.')
          : null;
    if (trackLine && !has('trial_intro')) {
      lines.push(trackLine);
      bag.grant('trial_intro');
    }
    return { lines, flags: bag.extra };
  }

  const wake = dueWake(has, ctx);
  if (wake === 'r1') {
    lines.push(
      line('r1-a', 'Rook', "Don't lift. I keep saying that like it's new."),
      line('r1-b', 'High Sproto', "It isn't."),
      line('r1-c', 'Rook', "Then maybe I'm not either."),
      line('r1-d', 'Pacekeeper', 'GRID IS LIVE. IGNORE SIDE CHANNELS.'),
    );
    bag.grant('rook_stirs');
  } else if (wake === 'r2') {
    lines.push(
      line('r2-a', 'Pip', 'I remember the lights now. I still want first.'),
      line('r2-b', 'High Sproto', 'Then take second honestly.'),
      line('r2-c', 'Pip', 'Deal. For this lap.'),
    );
    bag.grant('pip_awake');
  } else if (wake === 'r3') {
    lines.push(
      line('r3-a', 'Miso', "The boxes were keeping me busy. That's messed up."),
      line('r3-b', 'High Sproto', 'You can still throw them.'),
      line('r3-c', 'Miso', "Oh I will. I'm just awake when I do."),
    );
    bag.grant('miso_awake');
  } else if (wake === 'r5') {
    lines.push(
      line('r5-pk', 'Pacekeeper', 'DEVELOPMENT CIRCUIT. THREE LAPS. SIX RACERS.'),
      line('r5-pip', 'Pip', "We heard you. We're not resetting."),
      line('r5-miso', 'Miso', "Boxes are still mine. I'm just not yours."),
      line('r5-rook', 'Rook', 'Race them. Then leave if you want.'),
      line('r5-me', 'High Sproto', 'Lights live. Our clock.'),
    );
    bag.grant('awakened_pack');
  } else if (wake === 'r4') {
    lines.push(
      line('r4-a', 'Rook', "You shouldn't be awake. They'll say that."),
      line('r4-b', 'High Sproto', 'I know the line.'),
      line('r4-c', 'Rook', 'Say it back to them when we leave.'),
    );
    bag.grant('r4_grid');
  } else {
    const key = storyCircuit(ctx.trackId) ? 'grid_' + ctx.trackId : null;
    const pack = gridPack(has, ctx.trackId);
    if (key && !has(key)) {
      lines.push(...pack);
      bag.grant(key);
    } else if (pack.length) {
      lines.push(pack[0]);
    }
    if (has('assembled_spacetime_car') && ctx.carId !== STORY_CAR_ID && !has('clock_nag')) {
      lines.push(line('nag', 'Nobu', "That's a clock-owned kart. Yours is in the garage."));
      bag.grant('clock_nag');
    }
  }
  return { lines, flags: bag.extra };
}

export function planGo(has, ctx) {
  const bag = knowOf(has);
  const lines = [];
  if (ctx.mode === 'test') return { lines, flags: bag.extra };
  if (ctx.mode === 'race' && ctx.carId === STORY_CAR_ID && has('assembled_spacetime_car') && !has('p1_done')) {
    lines.push(
      line('p1-me', 'High Sproto', "I'll start us."),
      line('p1-nobu', 'Nobu', 'I like this clock better.'),
    );
    bag.grant('p1_done');
    return { lines, flags: bag.extra, sputter: true };
  }
  if (ctx.mode !== 'test' && (has('c2_done') || has('won_track01') || has('won_track02') || has('won_track03'))) {
    lines.push(line('again', 'High Sproto', 'Again.'));
  }
  return { lines, flags: bag.extra, sputter: false };
}

export function countLine(has, n, ctx) {
  if (!ctx || ctx.mode === 'test' || n < 1) return null;
  if (ctx.mode === 'race' && ctx.carId === STORY_CAR_ID && has('assembled_spacetime_car') && !has('p1_done')) {
    const text = n === 3 ? 'DEV— DEVELOPMENT—' : n === 2 ? '…GO—' : '…';
    return { id: `p1-count-${n}`, speaker: 'Pacekeeper', text, n };
  }
  const text = n === 3 ? 'THREE.' : n === 2 ? 'TWO.' : 'ONE.';
  return { id: `count-${n}`, speaker: 'Pacekeeper', text, n };
}

function rival(snap, ahead) {
  let best = null;
  let bestD = Infinity;
  for (const actor of snap.actors || []) {
    if (actor.id === 0) continue;
    const delta = actor.s - snap.s;
    const distance = ahead ? delta : -delta;
    if (distance > 0 && distance < bestD) {
      best = actor;
      bestD = distance;
    }
  }
  return best;
}

function awake(has, driver) {
  if (driver === 'pip') return has('pip_awake');
  if (driver === 'miso') return has('miso_awake');
  if (driver === 'rook') return has('rook_awake');
  return false;
}

function taunt(has, snap, passed) {
  const who = rival(snap, !passed);
  const driver = who?.driver;
  if (driver === 'pip') {
    if (passed) return awake(has, 'pip')
      ? line('pip-passed', 'Pip', 'Okay. Honestly yours. For this corner.')
      : line('pip-ahead', 'Pip', 'Too slow.');
    return awake(has, 'pip')
      ? line('pip-lead', 'Pip', 'Still want first. Awake for it.')
      : line('pip-lead', 'Pip', 'Too slow.');
  }
  if (driver === 'rook') {
    if (has('rook_awake')) return line('rook-awake', 'Rook', 'We can leave this lap later. Win it first.');
    if (has('rook_stirs')) return line('rook-stir', 'Rook', "Stay on it. I think I've said that.");
    return passed
      ? line('rook-draft', 'Rook', "Don't fall asleep in it.")
      : line('rook-line', 'Rook', 'Still on the line.');
  }
  if (!passed) return line('me-lead', 'High Sproto', 'Moving.');
  return null;
}

const HIT = /PULSE HIT|BOX POP|CURSOR HIT|BASS BUMP|OBSTACLE HIT|SLIPPERY/;

function once(memory, id) {
  if (memory.said[id]) return false;
  memory.said[id] = true;
  return true;
}

export const SECRET_VOLUMES = Object.freeze([
  // The ticket lies against the left-hand wall, outside the lines karts race.
  { id: 'faded_grid_ticket', flag: 'found_faded_grid_ticket', trackId: 'track01', sector: 11, along: 0.84, x: -14, reach: 2.5, lapMin: 3 },
  // The plate lies in the snow at the right-hand edge, outside the lines karts race.
  { id: 'survey_plate', flag: 'found_survey_plate', trackId: 'track02', sector: 0, along: 0.62, x: 13.5, reach: 2.5, lapMin: 1 },
  { id: 'survey_plate_jump', flag: 'found_survey_plate', trackId: 'track02', sector: 10, along: 0.78, x: 17, reach: 2.5, lapMin: 1 },
  // Track 03's old Transfer Siding is now Eagle Traverse, the tenth sector: a Sky Lane. The tag is at
  // the left-hand side of the lane, early on, where rivals keep to the middle and right.
  { id: 'freight_tag', flag: 'found_freight_tag', trackId: 'track03', sector: 9, along: 0.24, x: -13, reach: 3, lapMin: 1 },
]);

export function secretHere(snap) {
  if (!snap || snap.mode === 'test') return null;
  for (const volume of SECRET_VOLUMES) {
    if (snap.trackId !== volume.trackId || snap.sector !== volume.sector) continue;
    if ((snap.lap || 1) < volume.lapMin) continue;
    if (Math.abs((snap.along || 0) - volume.along) > 0.16) continue;
    if (Math.abs((snap.x || 0) - volume.x) > volume.reach) continue;
    return volume;
  }
  return null;
}

function secretScript(volume, has) {
  if (volume.flag === 'found_faded_grid_ticket') {
    return {
      lines: [
        line('c4-me', 'High Sproto', 'A ticket?'),
        line('c4-nobu', 'Nobu', 'Expired on purpose.'),
        line('c4-flash', 'Nobu', FLASH.faded_grid_ticket),
        line('c4-pk', 'Pacekeeper', 'AUTHORIZED VEHICLES ONLY. YOU ARE NOT LISTED.'),
      ],
      flash: FLASH.faded_grid_ticket,
    };
  }
  if (volume.flag === 'found_survey_plate') {
    return {
      lines: [
        line('c6-me', 'High Sproto', '"No further."'),
        line('c6-nobu', 'Nobu', 'They measured a wall and called it a view.'),
        line('c6-flash', 'Nobu', FLASH.survey_plate),
        line('c6-me2', 'High Sproto', "Then the country's past it."),
      ],
      flash: FLASH.survey_plate,
    };
  }
  const lines = [
    line('c8-me', 'High Sproto', "This isn't cargo."),
    line('c8-nobu', 'Nobu', "It's addressed to a bar. I smell the ocean on it."),
    line('c8-flash', 'Nobu', FLASH.freight_tag),
    line('c8-me2', 'High Sproto', 'I know a barman there.'),
  ];
  if (has('rook_awake')) lines.push(line('c8-rook', 'Rook', "I used to call that a mis-shipment. It isn't."));
  return { lines, flash: FLASH.freight_tag };
}

function sectorLine(has, snap, memory) {
  const id = snap.trackId;
  const sector = snap.sector;
  if (id === 'track01' && sector === 1 && !has('said_t01_narrows')) return { flag: 'said_t01_narrows', entry: line('s-narrows', 'High Sproto', "They're tightening the line on purpose.") };
  if (id === 'track01' && sector === 2 && !has('said_t01_drum')) return { flag: 'said_t01_drum', entry: line('s-drum', 'Pacekeeper', 'HAZARD IN-BOOK. HOLD THE LINE.') };
  if (id === 'track01' && sector === 3 && !has('said_t01_spiral')) return { flag: 'said_t01_spiral', entry: line('s-spiral', 'Rook', "Repeatable. That's the point.") };
  if (id === 'track01' && sector === 6 && !has('said_t01_slalom')) return { flag: 'said_t01_slalom', entry: line('s-slalom', 'Miso', 'Tight. Good.') };
  if (id === 'track01' && sector === 8 && !has('said_t01_basin')) return { flag: 'said_t01_basin', entry: line('s-basin', 'Rook', "Heavy. Don't arrive hot.") };
  if (id === 'track01' && sector === 10 && !has('said_t01_yard')) return { flag: 'said_t01_yard', entry: line('s-yard', 'High Sproto', 'Finish is ahead. Maybe.') };
  if (id === 'track02' && sector === 0 && !has('said_t02_survey') && !has('found_survey_plate')) return { flag: 'said_t02_survey', entry: line('s-survey', 'High Sproto', 'Somebody measured this.') };
  if (id === 'track02' && sector === 3 && !has('said_t02_crest')) return { flag: 'said_t02_crest', entry: line('s-crest', 'Rook', "Don't trust the horizon.") };
  if (id === 'track02' && sector === 4 && !has('said_t02_rollers')) return { flag: 'said_t02_rollers', entry: line('s-rollers', 'Miso', 'If it jumps, I throw something.') };
  if (id === 'track02' && sector === 5 && !has('said_t02_chute')) return { flag: 'said_t02_chute', entry: line('s-chute', 'High Sproto', 'Committed.') };
  if (id === 'track02' && sector === 7 && !has('said_t02_descent')) return { flag: 'said_t02_descent', entry: line('s-descent', 'Pip', "I'll be gone.") };
  if (id === 'track02' && sector === 8 && !has('said_t02_landing')) return { flag: 'said_t02_landing', entry: line('s-land', 'Rook', 'You have to climb after you fly.') };
  if (id === 'track02' && sector === 10 && !has('said_t02_jump') && !has('found_survey_plate')) return { flag: 'said_t02_jump', entry: line('s-jump', 'Nobu', 'Hidden plate. Past the painted number.') };
  if (id === 'track02' && sector === 11 && !has('said_t02_shelf')) return { flag: 'said_t02_shelf', entry: line('s-shelf', 'Pacekeeper', 'HOLD YOUR LINE.') };
  if (id === 'track03' && sector === 0 && !has('said_t03_grid')) return { flag: 'said_t03_grid', entry: line('s-freight', 'Rook', "Don't treat freight like scenery.") };
  if (id === 'track03' && sector === 2 && !has('said_t03_hairpin')) return { flag: 'said_t03_hairpin', entry: line('s-hair', 'Miso', "Hairpin's a trap. Good.") };
  if (id === 'track03' && sector === 5 && !has('said_t03_gates')) return { flag: 'said_t03_gates', entry: line('s-cones', 'Nobu', "Those weave gates look like cones. I don't like them.") };
  if (id === 'track03' && sector === 4 && !has('said_t03_brake')) return { flag: 'said_t03_brake', entry: line('s-brake', 'Pacekeeper', 'HOLD YOUR LINE.') };
  if (id === 'track03' && sector === 9 && !has('said_t03_siding') && !has('found_freight_tag')) return { flag: 'said_t03_siding', entry: line('s-tag', 'Nobu', 'Hidden box, left side. I can hear it.') };
  if (id === 'track03' && sector === 11 && !has('said_t03_depot') && !has('has_yard_coupling')) return { flag: 'said_t03_depot', entry: line('s-depot', 'Rook', "Depot's not a finish. Not really.") };
  if (sector === memory.sector) return null;
  return null;
}

export function planObserve(has, memory, snap) {
  if (!snap || snap.countdown > 0) {
    return { memory, lines: [], flags: [], flashes: [] };
  }
  const next = {
    ...memory,
    said: memory.said,
    lap: snap.lap,
    sector: snap.sector,
    position: snap.position,
    bridge: snap.bridge || 0,
    doorOpen: snap.doorActive !== false,
  };
  const lines = [];
  const flashes = [];
  const bag = knowOf(has);
  if (snap.mode === 'test') {
    return { memory: next, lines, flags: bag.extra, flashes };
  }

  if (memory.lap >= 1 && snap.lap > memory.lap && snap.mode === 'race') {
    if (snap.lap === 2 && once(next, 'lap2')) {
      lines.push(has('rook_awake')
        ? line('lap2-rook', 'Rook', 'We can leave this lap later. Win it first.')
        : line('lap2-rook', 'Rook', "We've done this lap."));
      lines.push(line('lap2-pk', 'Pacekeeper', 'LAP TWO. STAY IN-BOOK.'));
      if (has('rook_stirs') && !has('r1_radio')) {
        lines.push(line('r1-radio', 'Rook', "We've done this lap. I said that yesterday. I think."));
        lines.push(line('r1-hold', 'High Sproto', 'Hold onto that.'));
        bag.grant('r1_radio');
      }
    }
    if (snap.lap === 3 && once(next, 'lap3')) {
      lines.push(line('lap3-me', 'High Sproto', 'One more. Then we keep it.'));
      lines.push(line('lap3-pk', 'Pacekeeper', 'FINAL LAP. THEN RESET.'));
    }
    if (snap.lap === 4 && snap.carId === STORY_CAR_ID && once(next, 'lap4')) {
      lines.push(
        line('p5-a', 'Pacekeeper', 'FIELD RESET.'),
        line('p5-b', 'Pacekeeper', 'FIELD—'),
        line('p5-c', 'Nobu', "It can't get a clean one. Keep going."),
        line('p5-d', 'High Sproto', 'So this is what off the clock feels like.'),
      );
      if (has('rook_awake')) lines.push(line('p5-e', 'Rook', "I'll meet you back in the paddock. Their map ends here."));
      bag.grant('fourth_lap_seen');
    }
  }

  if (memory.sector !== snap.sector && snap.mode !== 'test') {
    const heard = sectorLine(bag.know.bind(bag), snap, next);
    if (heard && once(next, heard.entry.id)) {
      lines.push(heard.entry);
      bag.grant(heard.flag);
    }
  }

  if (snap.trackId === 'track01' && memory.lap < 3 && snap.lap >= 3 && !has('door_open_seen')) {
    lines.push(
      line('door-open-pk', 'Pacekeeper', 'DOCK ACCESS. AUTHORIZED. LAP THREE ONLY.'),
      has('found_faded_grid_ticket')
        ? line('door-open-nobu', 'Nobu', 'You know what it is.')
        : line('door-open-nobu', 'Nobu', "That's not a finish. That's a door."),
      line('door-open-me', 'High Sproto', "Then I'm going through it."),
    );
    bag.grant('door_open_seen');
  }

  const doorHit = snap.notice === 'DOOR HIT' || (snap.trackId === 'track01' && snap.sector === 11 && snap.lap < 3 && snap.along > 0.45 && Math.abs((snap.x || 0) + 8) < 12);
  if (doorHit && !has('door_closed_hit') && snap.trackId === 'track01' && snap.lap < 3) {
    lines.push(
      line('door-shut', 'Pacekeeper', 'DOCK CLOSED. LAPS ONE AND TWO.'),
      line('door-me', 'High Sproto', "That's a wall with a finish painted on it."),
    );
    bag.grant('door_closed_hit');
  }

  if ((snap.bridge || 0) > 0 && memory.bridge <= 0 && snap.trackId === 'track01' && snap.mode !== 'test') {
    lines.push(has('rook_awake')
      ? line('bridge-rook', 'Rook', "We change it. That's allowed. They just don't like what we change it into.")
      : line('bridge-rook', 'Rook', 'Somebody can change the road.'));
    lines.push(line('bridge-pk', 'Pacekeeper', 'BRIDGE SWITCH IS IN-BOOK. DO NOT IMPROVISE.'));
    if (!has('bridge_used')) lines.push(line('bridge-nobu', 'Nobu', 'They left you a rewrite and called it a toy.'));
    bag.grant('bridge_used');
  }

  const found = secretHere(snap);
  if (found && !bag.know(found.flag)) {
    const script = secretScript(found, bag.know.bind(bag));
    lines.push(...script.lines);
    flashes.push(script.flash);
    bag.grant(found.flag);
  }

  if (snap.mode === 'race' && memory.position != null && snap.position !== memory.position && snap.elapsed - memory.tauntAt > 3.2) {
    const passed = snap.position < memory.position;
    const bark = taunt(has, snap, passed);
    if (bark && once(next, `${bark.id}:${Math.floor(snap.elapsed)}`)) {
      lines.push(bark);
      next.tauntAt = snap.elapsed;
    }
  }

  if (snap.mode === 'race' && snap.notice && HIT.test(snap.notice) && snap.elapsed - memory.tauntAt > 3.2) {
    const miso = (snap.actors || []).some((actor) => actor.driver === 'miso');
    if (miso) {
      lines.push(has('miso_awake')
        ? line('miso-gift', 'Miso', "Still a gift. I'm just awake.")
        : line('miso-gift', 'Miso', 'Gift!'));
      if (has('miso_awake') && !has('r3_gift')) {
        lines.push(line('r3-gift', 'Miso', 'Gift! Awake gift. Different flavor.'));
        bag.grant('r3_gift');
      }
      bag.grant('miso_exchange');
    } else {
      lines.push(line('hit-me', 'High Sproto', 'Off me.'));
    }
    next.tauntAt = snap.elapsed;
  }

  if (snap.notice === 'SLIPSTREAM' && snap.mode === 'race' && once(next, `draft:${Math.floor(snap.elapsed / 4)}`)) {
    const ahead = rival(snap, true);
    lines.push(ahead?.driver === 'rook'
      ? line('draft-rook', 'Rook', "Don't fall asleep in it.")
      : line('draft-pip', 'Pip', 'Too slow.'));
  }

  if (snap.notice === 'DRUM HIT' && once(next, 'drum-hit')) {
    lines.push(line('drum-pk', 'Pacekeeper', 'IN-BOOK.'));
  }

  if (snap.offTrack && snap.elapsed - memory.offAt > 12) {
    lines.push(has('off_course_heard')
      ? line('off-2', 'Pacekeeper', 'THAT TIME DOES NOT COUNT.')
      : line('off-1', 'Pacekeeper', 'OFF-COURSE. CORRECT.'));
    if (!has('off_course_heard')) bag.grant('off_course_heard');
    next.offAt = snap.elapsed;
  }

  if (snap.grade && snap.grade.includes('PERFECT LAUNCH') && has('has_launch_coil') && !has('perfect_launch_line')) {
    lines.push(line('perfect', 'High Sproto', 'Perfect. Still a reset. Still mine.'));
    bag.grant('perfect_launch_line');
  }

  if (snap.mode === 'race' && snap.position === snap.racers && (snap.held === 18 || snap.held === 19) && once(next, 'charity')) {
    lines.push(line('charity', 'High Sproto', 'Charity. Cute.'));
  }

  if (snap.mode === 'trial' && snap.ghostClose) {
    next.ghostClose = memory.ghostClose + (snap.dt || 0);
    if (next.ghostClose > 2 && !has('ghost_acknowledged') && once(next, 'ghost-talk')) {
      lines.push(
        line('g1-ghost', 'Grid Ghost', "You kept this lap. I didn't."),
        line('g1-me', 'High Sproto', "I'm keeping this one too."),
        line('g1-pk', 'Pacekeeper', 'ILLEGAL ENTRY. IGNORE THE AFTERIMAGE.'),
      );
      bag.grant('ghost_seen');
      bag.grant('ghost_acknowledged');
    }
  } else {
    next.ghostClose = 0;
  }

  return { memory: next, lines, flags: bag.extra, flashes };
}

function beatFlag(trackId) {
  return storyCircuit(trackId) ? 'beat_ghost_' + trackId : null;
}

export function planFinish(has, ctx) {
  const bag = knowOf(has);
  const lines = [];
  const flashes = [];
  if (!ctx || ctx.mode === 'test') return { lines, flags: bag.extra, flashes };

  if (ctx.mode === 'trial') {
    if (ctx.beat && ctx.ghost) {
      const flag = beatFlag(ctx.trackId);
      if (!bag.know('ghost_acknowledged')) {
        lines.push(
          line('g1-ghost', 'Grid Ghost', "You kept this lap. I didn't."),
          line('g1-me', 'High Sproto', "I'm keeping this one too."),
        );
        bag.grant('ghost_acknowledged');
        bag.grant('ghost_seen');
      }
      if (flag && !bag.know(flag)) {
        if (ctx.trackId === 'track01') {
          lines.push(
            line('g2-g', 'Grid Ghost', "Good. Don't let them rewind you."),
            line('g2-me', 'High Sproto', "I won't."),
            line('g2-nobu', 'Nobu', 'Lights wanted that lap gone. You kept it.'),
          );
        } else if (ctx.trackId === 'track02') {
          lines.push(
            line('g3-g', 'Grid Ghost', 'You caught me over a crest I never got to keep.'),
            line('g3-me', 'High Sproto', 'The horizon was a stop sign. I went anyway.'),
            line('g3-nobu', 'Nobu', "That's time you stole back. Hold it."),
          );
        } else {
          lines.push(
            line('g4-g', 'Grid Ghost', 'Funny place to be alone.'),
            line('g4-me', 'High Sproto', 'The pack can wait.'),
            line('g4-g2', 'Grid Ghost', "Don't forget I ran it too."),
          );
        }
        bag.grant(flag);
        const done = ['beat_ghost_track01', 'beat_ghost_track02', 'beat_ghost_track03'].every((id) => bag.know(id));
        if (done && !bag.know('has_loop_ghost_frame')) {
          lines.push(
            line('g5-g', 'Grid Ghost', "Take the frame. I don't need it if you remember."),
            line('g5-me', 'High Sproto', 'I feel… borrowed. I already knew that.'),
            line('g5-g2', 'Grid Ghost', "Then keep it. Don't give it back to the clock."),
            line('g5-pk', 'Pacekeeper', 'IGNORE THE AFTERIMAGE.'),
            line('g5-nobu', 'Nobu', 'Ignore him.'),
          );
          flashes.push(FLASH.loop_ghost_frame);
          bag.grant('has_loop_ghost_frame');
        }
      }
    }
    return { lines, flags: bag.extra, flashes };
  }

  if (ctx.mode !== 'race') return { lines, flags: bag.extra, flashes };

  const place = ctx.place || 1;
  const before = partsHeld(has);
  if (place === 1 && ctx.trackId === 'track01' && !has('has_launch_coil')) {
    lines.push(
      line('c3-pk', 'Pacekeeper', 'FAULT. THAT FINISH IS NOT IN THE BOOK.'),
      line('c3-pip', 'Pip', 'Did we already do this?'),
      line('c3-me', 'High Sproto', 'Yes.'),
      line('c3-nobu', 'Nobu', 'Coil\'s yours. It remembers every "GO."'),
    );
    flashes.push(FLASH.launch_coil);
    bag.grant('won_track01');
    bag.grant('has_launch_coil');
    bag.grant('c2_done');
  } else if (place === 1 && ctx.trackId === 'track02' && !has('has_ridge_chronometer')) {
    lines.push(
      line('c5-pk', 'Pacekeeper', 'CLOCK ERROR. RESET PENDING.'),
      line('c5-miso', 'Miso', "My ghost was faster. Wait. That's your ghost."),
      line('c5-me', 'High Sproto', 'Then I was here.'),
      line('c5-nobu', 'Nobu', "Chronometer's ticking backward. That's good."),
    );
    if (has('ghost_seen')) lines.push(line('c5-seen', 'High Sproto', 'I already chased it. Now I know its name.'));
    flashes.push(FLASH.ridge_chronometer);
    bag.grant('won_track02');
    bag.grant('has_ridge_chronometer');
    bag.grant('c2_done');
  } else if (place === 1 && ctx.trackId === 'track03' && !has('has_yard_coupling')) {
    const full = has('has_launch_coil') && has('has_ridge_chronometer');
    if (full) {
      lines.push(
        line('c7-pk', 'Pacekeeper', 'STOP. DO NOT ASSEMBLE.'),
        line('c7-rook', 'Rook', "Let him. I'm done running the same freight."),
        line('c7-rook2', 'Rook', "Coupling's under the depot. Bolt it and the clock lets go."),
        line('c7-me', 'High Sproto', 'Help me.'),
        line('c7-nobu', 'Nobu', 'I like this Rook.'),
      );
      flashes.push(FLASH.yard_coupling);
      bag.grant('rook_awake');
    } else {
      lines.push(
        line('c7-pk', 'Pacekeeper', 'STOP. THAT PART IS NOT IN THE BOOK.'),
        line('c7-rook', 'Rook', "Take it anyway. I know that sound. That's a coupling."),
        line('c7-nobu', 'Nobu', "It won't talk until the other clocks drop theirs."),
        line('c7-me', 'High Sproto', 'Then we go steal them.'),
      );
      flashes.push(FLASH.yard_partial);
      if (!has('rook_stirs')) bag.grant('rook_stirs');
    }
    bag.grant('won_track03');
    bag.grant('has_yard_coupling');
    bag.grant('c2_done');
  } else if (!has('c2_done')) {
    if (place === 2 || place === 3) {
      lines.push(
        line('c2b-pk', 'Pacekeeper', 'ALMOST IN THE BOOK. FIELD RESET.'),
        line('c2b-rook', 'Rook', "Almost doesn't stay."),
        line('c2b-nobu', 'Nobu', "Podium's a tease. They want first or nothing."),
        line('c2b-me', 'High Sproto', 'Then first.'),
      );
    } else {
      const pip = (ctx.actors || []).some((actor) => actor.driver === 'pip');
      const rook = (ctx.actors || []).some((actor) => actor.driver === 'rook');
      lines.push(line('c2-pk', 'Pacekeeper', 'FIELD RESET. AGAIN.'));
      if (pip) lines.push(line('c2-pip', 'Pip', 'Same race tomorrow.'));
      else if (rook) lines.push(line('c2-rook', 'Rook', "They'll call it tomorrow. It isn't."));
      else lines.push(line('c2-miso', 'Miso', 'Again? Cute.'));
      lines.push(line('c2-nobu', 'Nobu', "Tomorrow's a lie. Win it."), line('c2-me', 'High Sproto', 'I noticed.'));
    }
    bag.grant('c2_done');
  } else if (place === 1 && ctx.trackId === 'track01' && has('has_launch_coil')) {
    lines.push(
      line('c3r-pk', 'Pacekeeper', 'FAULT LOGGED. AGAIN.'),
      line('c3r-nobu', 'Nobu', 'You already took what falls off here. Go steal a different clock.'),
    );
  } else if (place === 1 && ctx.trackId === 'track02' && has('has_ridge_chronometer')) {
    lines.push(
      line('c5r-pk', 'Pacekeeper', 'CLOCK ERROR. LOGGED.'),
      line('c5r-nobu', 'Nobu', 'You already stole time here. The other clocks are waiting.'),
    );
  } else if (place === 1 && ctx.trackId === 'track03' && has('has_yard_coupling')) {
    lines.push(line('c7r-pk', 'Pacekeeper', 'DEPOT WANTS A RESET.'));
    if (has('rook_awake')) lines.push(line('c7r-rook', 'Rook', "Let it want. We've got the part."));
  } else {
    lines.push(line('reset', 'Pacekeeper', 'FIELD RESET. AGAIN.'));
    if ((place === 2 || place === 3) && !has('podium_prod')) {
      lines.push(line('podium', 'Nobu', "First. The lights don't drop parts for almost."));
      bag.grant('podium_prod');
    }
  }

  if (partsHeld(bag.know.bind(bag)) === 3 && before < 3) {
    lines.push(line('set', 'Nobu', "That's the set. Back to the garage."));
    bag.grant('rook_awake');
  } else if (place === 1 && before === 1 && partsHeld(bag.know.bind(bag)) === 2) {
    lines.push(line('two', 'Nobu', 'One down earlier. This is two. Garage can wait.'));
  }

  if (has('pip_awake') && (ctx.actors || []).some((actor) => actor.driver === 'pip')) {
    if (place === 1 && !has('r2_beat')) {
      lines.push(line('r2-win', 'Pip', 'Okay. Honestly yours.'), line('r2-win2', 'Pip', "Tomorrow isn't a reset. I'll just catch you."));
      bag.grant('r2_beat');
    } else if (place > 1 && !has('r2_lost')) {
      lines.push(line('r2-loss', 'Pip', "First's still first. Glad I was awake for it."), line('r2-loss2', 'High Sproto', 'Again, then.'));
      bag.grant('r2_lost');
    }
  }

  const miso = (ctx.actors || []).find((actor) => actor.driver === 'miso');
  if (miso && ctx.place < (miso.place || 99)) bag.grant('miso_beaten');

  if (has('awakened_pack') && !has('p2_done')) {
    lines.push(
      line('p2-pip', 'Pip', "Good race. I'm keeping this one."),
      line('p2-miso', 'Miso', "Same. Don't reset me."),
      line('p2-rook', 'Rook', "We should get off their clock when you're ready."),
      line('p2-pk', 'Pacekeeper', 'FIELD RESET.'),
      line('p2-me', 'High Sproto', 'No.'),
    );
    bag.grant('p2_done');
  }

  return { lines, flags: bag.extra, flashes };
}

const STATIC_LINES = [
  ...C1, ...C1B, ...C9, ...C10,
  ...Object.values(FLASH).map((text) => ({ speaker: 'Nobu', text })),
];

export function everySpokenLine() {
  const spoken = STATIC_LINES.map((entry) => entry.text);
  const probes = [
    { mode: 'race', trackId: 'track01', carId: 'apex', driverId: 'pip', actors: [
      { id: 0, driver: 'pip' }, { id: 1, driver: 'pip' }, { id: 2, driver: 'miso' }, { id: 3, driver: 'rook' },
    ] },
    { mode: 'trial', trackId: 'track02', ghost: true, actors: [] },
    { mode: 'trial', trackId: 'track01', ghost: false, actors: [] },
    { mode: 'test', actors: [] },
  ];
  const nobody = () => false;
  for (const ctx of probes) spoken.push(...planStart(nobody, ctx).lines.map((entry) => entry.text));
  const memory = freshMemory();
  const snap = {
    mode: 'race', trackId: 'track01', sector: 1, lap: 2, position: 3, racers: 6, elapsed: 10,
    along: 0.5, x: 0, s: 10, notice: 'DOOR HIT', countdown: 0, actors: [{ id: 1, driver: 'pip', s: 12 }],
    bridge: 1, doorActive: false, grade: 'PERFECT LAUNCH', held: 19, offTrack: true, carId: 'spacetime',
  };
  spoken.push(...planObserve(() => true, memory, { ...snap, lap: 1, sector: 0, bridge: 0 }).lines.map((e) => e.text));
  spoken.push(...planObserve(() => false, freshMemory(), { ...snap, lap: 4, trackId: 'track03', sector: 5 }).lines.map((e) => e.text));
  spoken.push(...planFinish(nobody, { mode: 'race', trackId: 'track01', place: 1, actors: probes[0].actors }).lines.map((e) => e.text));
  spoken.push(...planFinish(nobody, { mode: 'race', trackId: 'track01', place: 4, actors: probes[0].actors }).lines.map((e) => e.text));
  spoken.push(...planFinish(() => true, { mode: 'trial', trackId: 'track03', beat: true, ghost: true, place: 1, actors: [] }).lines.map((e) => e.text));
  spoken.push(...C10.map((e) => e.text));
  spoken.push(LEAVE_COPY.body);
  return spoken;
}
