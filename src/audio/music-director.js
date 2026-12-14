// Music director (docs/audio/SOUND_ARCHITECTURE.md §12): a pure state machine that turns race and menu
// moments into a list of commands for the music player. It never touches the DOM or Web Audio, and the
// clock is whatever `now` the caller passes in (the AudioContext time at runtime, a fake clock in tests).
//
//   const d = createMusicDirector({ meta, position });
//   d.menu(now); d.race({ trackId, songId, mode }, now); d.frame({ now, countdown, finalLap, … });
//   for (const c of d.drain()) player.run(c);
//   setTimeout(() => d.advance(ctx.currentTime), (d.nextDue() - now) * 1000);
//
// meta(id)       → { bpm, beatsPerBar, bars, kind, durationS, loopS } from the manifest (durationS for stingers;
//                  loopS, when known, is the loaded loop length in seconds: the element's or the decoded buffer's).
// position(slot) → { pos, rate, len? } | null: the song position in seconds on that slot, from the player's anchor
//                  (len = the loop length the element wraps at, 0 or absent when unknown).
//
// Bar lines come from the real loop: a song is a whole number of bars (meta.bars), so its bar is loopS / bars
// (loopGrid). The manifest bpm alone is a rounded figure on some songs and would drift over a long loop.
//
// Commands (times are absolute, in the caller's clock):
//   { cmd:'stream', slot, id, at, offset, gainDb, fadeS }   start `id` on a slot at `at` from `offset` s (rate 1)
//   { cmd:'fade', slot, gainDb, fadeS, at }                  move a slot's gain
//   { cmd:'stop', slot, fadeS, at }                          fade a slot out and pause it
//   { cmd:'preload', slot, id }                              point the idle slot at a song so it is ready
//   { cmd:'rate', slot, rate, at }                           song playback rate (pitch follows)
//   { cmd:'layer', id, slot, at, offset, rate, gainDb, fadeS, songBar, layerBar, layerLoop }   final-lap layer
//                                                            (layerLoop: its whole-bar loop length, 0 when unknown)
//   { cmd:'layerStop', fadeS, at }
//   { cmd:'filter', hz, tcS }                                music lowpass
//   { cmd:'presence', on, fadeS }                            music presence EQ (battle / final push)
//   { cmd:'modifier', name, on }                             mixer modifier (§12.3)
//   { cmd:'duck', id, levels:{music?, ambience?, sfx?, rival?}, attack, hold, release }   §13
//   { cmd:'stinger', id, trigger, at }                       a music stinger (play the trigger: it has a fallback)
//   { cmd:'sfx', trigger, at }                               a one-shot that belongs to the moment (finish cross, flash)
//
// Stingers and one-shots due more than CUE_AHEAD s later are held on a timer and emitted CUE_LEAD s before they
// are due, so a restart or leaving the race (which clears the timers) cancels the ones that have not started.
// Position stings (race.position.gain / .lose) are race-sfx's: the director never plays them.

import { FINAL_LAP_LAYER, MENU_SONG } from '../race-music.js';

export const MUSIC = Object.freeze({
  menuFadeIn: 2.0,        // silent → menu
  menuFadeOut: 1.0,       // menu → loading
  countdownDb: -14,       // pre-roll under the countdown
  countdownLpHz: 1200,
  openLpHz: 20000,
  startFade: 0.8,         // loading → countdown / race
  goFade: 0.6,            // countdown → race gain
  goTc: 0.12,             // countdown → race filter time constant
  finalRate: 1.03,        // final-lap tempo lift
  finalLead: 0.1,         // the layer starts on the first bar line at least this far after the final-lap edge (§9)
  beatAfter: 2.5,         // … or on the next beat when that bar line is further away than this (§9)
  layerDb: -3,
  layerBpm: 150,
  finalStingDb: -8,
  finalStingAttack: 0.05,
  finalStingRelease: 0.5, // §9 stinger duck: −8 dB, 50 ms attack, held for the stinger, 500 ms release
  leaveLayerFade: 0.4,
  // Rivals pass the sfx duck too, so the finish ducks set no separate rival depth.
  finishGap: { levels: { music: -24, ambience: -10, sfx: -10 }, attack: 0.02, hold: 0.15, release: 0.25 },
  finishCrossDelay: 0.15,
  finishHoldDb: -10,
  finishLayerFade: 0.4,
  resultFade: 0.4,        // song and layer fade before the result stinger
  finishSting: { levels: { ambience: -6, sfx: -6 }, attack: 0.1, release: 0.8 },
  recordGap: 0.2,
  resultsGap: 0.5,        // after the last stinger, the menu theme returns
  resultsDb: -3,
  resultsFadeIn: 2.0,
  resultsToMenu: 1.0,
  restartFade: 0.3,
  leaveFade: 1.5,
  storyDb: -8,
  storyAttack: 0.05,
  storyRelease: 0.5,
  stingerS: 4,            // stinger length when the file is not loaded yet
  battleIn: 1.0, battleOut: 2.0, pushFade: 1.5,
});

const CUE_AHEAD = 0.5;   // cues due within this are emitted at once (with their exact time)
const CUE_LEAD = 0.25;   // later cues are emitted this long before they are due
const WHOLE_BAR_TOL = 0.25;  // a loop within ¼ bar of `bars` whole bars is a whole-bar loop
const EXACT_TOL = 0.02;      // within 20 ms the manifest tempo is exact (the rest is codec padding)
const EMPTY = Object.freeze([]);

/** Music stingers: manifest id and the trigger that plays it (the trigger carries the legacy fallback tone). */
export const STINGERS = Object.freeze({
  final: { id: 'stg_final_lap', trigger: 'race.lap.final' },
  win: { id: 'stg_finish_win', trigger: 'race.results.win' },
  podium: { id: 'stg_finish_podium', trigger: 'race.results.podium' },
  other: { id: 'stg_finish_other', trigger: 'race.results.other' },
  record: { id: 'stg_new_record', trigger: 'race.record' },
  clockpart: { id: 'stg_clock_part', trigger: 'story.clockpart' },
  spacetime: { id: 'stg_spacetime_car', trigger: 'story.spacetime' },
});

/** Paddock cutscene → story stinger. Triggers are accepted too. */
export const STORY_STINGERS = Object.freeze({
  c3: 'clockpart', c5: 'clockpart', c7: 'clockpart', c9: 'spacetime',
  'story.clockpart': 'clockpart', 'story.spacetime': 'spacetime',
});

/** Triggers the director emits besides the stingers (for the coverage test). */
export const DIRECTOR_TRIGGERS = Object.freeze(['race.finish.cross', 'ui.story.flash']);

const RACING = new Set(['countdown', 'race', 'final_lap']);
const IN_RACE = new Set(['loading', 'countdown', 'race', 'final_lap', 'finish_hold']);
const FINISHED = new Set(['finish_win', 'finish_podium', 'finish_other']);
const MODIFIERS = ['paused', 'onlineMenu', 'panel', 'battle', 'finalPush'];
const other = (slot) => (slot === 'A' ? 'B' : 'A');

/** Bar length in seconds at rate 1 for a song's meta (4/4 at 150 BPM when unknown). */
export function barSeconds(m) {
  const bpm = m?.bpm > 0 ? m.bpm : 150;
  const beats = m?.beatsPerBar > 0 ? m.beatsPerBar : 4;
  return (beats * 60) / bpm;
}

/**
 * The bar grid of a loop: { bar, bars, loopS, whole }. With the loaded length `lenS` and the manifest's bar
 * count, a loop that is `bars` whole bars (within ¼ bar) gets bar = lenS / bars, so bar lines stay on the
 * music across every wrap even when the manifest bpm is rounded. Within 20 ms of the manifest figure the
 * manifest tempo is kept (the difference is codec padding). Otherwise (no bar count, unknown length, or a
 * file that is not a whole-bar loop) the manifest tempo is used and loopS is the file length (0 unknown).
 */
export function loopGrid(m, lenS = m?.loopS) {
  const nominal = barSeconds(m);
  const bars = m?.bars > 0 ? Math.round(m.bars) : 0;
  const len = lenS > 0 ? lenS : 0;
  if (!bars) return { bar: nominal, bars: 0, loopS: len, whole: false };
  const expected = bars * nominal;
  if (!len) return { bar: nominal, bars, loopS: expected, whole: true };
  const off = Math.abs(len - expected);
  if (off <= EXACT_TOL) return { bar: nominal, bars, loopS: expected, whole: true };
  if (off <= WHOLE_BAR_TOL * nominal) return { bar: len / bars, bars, loopS: len, whole: true };
  return { bar: nominal, bars: 0, loopS: len, whole: false };
}

/** Offset into a song so that a countdown of C seconds ends on a downbeat: ceil(C/bar)·bar − C. */
export function preRollOffset(countdown, bar) {
  if (!(countdown > 0) || !(bar > 0)) return 0;
  const p = Math.ceil(countdown / bar - 1e-9) * bar - countdown;
  return p < 1e-9 ? 0 : p;
}

/**
 * The first bar line at least `lead` seconds (real time) after `now`, given the song is at `pos` s
 * moving at `rate`. Returns { at, line } (context time, song time at `at`). With the loop length `len`, the
 * wrap is a downbeat (the grid restarts at 0), so a file that is not a whole number of bars still lands on
 * the music after it wraps.
 */
export function nextBarLine(now, pos, rate, bar, lead = 0, len = 0) {
  const r = rate > 0 ? rate : 1;
  let target = pos + lead * r;
  let base = 0;
  if (len > 0 && target >= len - 1e-9) { base = len; target -= len; }
  let line = Math.ceil(target / bar - 1e-9) * bar;
  if (len > 0 && !base && line > len - 1e-6) line = len;
  const at = now + (base + line - pos) / r;
  return { at, line: len > 0 && line >= len - 1e-6 ? 0 : line };
}

export function createMusicDirector({ meta = () => null, position = () => null, onState = null } = {}) {
  let state = 'silent';
  /** Every state change goes through here, so `onState(from, to, reason)` sees each one (§9 audio log). */
  const setState = (to, reason) => {
    if (to === state) return;
    const from = state;
    state = to;
    if (onState) { try { onState(from, to, reason); } catch { /* a logger never breaks the music */ } }
  };
  let active = null;          // the slot holding the audible stream
  let songId = '';
  let mode = 'race';
  let online = false;
  let prevFinalLap = false;
  let queue = [];
  let timers = [];
  const mods = { paused: false, onlineMenu: false, panel: false, battle: false, finalPush: false };
  let presence = false;

  const push = (c) => { queue.push(c); };
  /** A stinger or one-shot at `at`: at once when it is close, else on a timer that a restart clears. */
  const cue = (c, now) => {
    if (!(c.at - now > CUE_AHEAD)) { push(c); return; }
    schedule(c.at - CUE_LEAD, () => push(c));
  };
  const stingerLength = (id) => {
    const d = meta(id)?.durationS;
    return d > 0 ? d : MUSIC.stingerS;
  };
  const schedule = (at, run) => { timers.push({ at, run }); };
  const clearTimers = () => { timers = []; };

  function setModifier(name, on) {
    on = !!on;
    if (mods[name] === on) return;
    mods[name] = on;
    push({ cmd: 'modifier', name, on });
    if (name === 'battle' || name === 'finalPush') {
      const want = mods.battle || mods.finalPush;
      if (want !== presence) {
        presence = want;
        const fadeS = name === 'finalPush' ? MUSIC.pushFade : on ? MUSIC.battleIn : MUSIC.battleOut;
        push({ cmd: 'presence', on: want, fadeS });
      }
    }
  }
  const raceModifiersOff = () => { setModifier('battle', false); setModifier('finalPush', false); };

  function startMenu(now, fadeS, gainDb = 0) {
    const slot = active ? other(active) : 'A';
    push({ cmd: 'stream', slot, id: MENU_SONG, at: now, offset: 0, gainDb, fadeS });
    active = slot;
  }

  function stopActive(now, fadeS) {
    if (active) push({ cmd: 'stop', slot: active, fadeS, at: now });
  }

  function leaveRace(now) {
    clearTimers();
    raceModifiersOff();
    push({ cmd: 'layerStop', fadeS: MUSIC.leaveLayerFade, at: now });
    push({ cmd: 'filter', hz: MUSIC.openLpHz, tcS: 0.3 });
  }

  const api = {
    get state() { return state; },
    get modifiers() { return { ...mods }; },
    get active() { return active; },
    get songId() { return songId; },

    /** Paddock: the menu theme (from silence, after a race, or quietly back up from the results). */
    menu(now) {
      if (state === 'menu') return;
      if (state === 'silent') {
        startMenu(now, MUSIC.menuFadeIn);
      } else if (state === 'results') {
        clearTimers();
        push({ cmd: 'fade', slot: active, gainDb: 0, fadeS: MUSIC.resultsToMenu, at: now });
      } else {
        leaveRace(now);
        stopActive(now, MUSIC.leaveFade);
        startMenu(now, MUSIC.leaveFade);
      }
      setState('menu', 'menu');
      prevFinalLap = false;
    },

    /** A race was set up (also a restart). The song waits on the idle slot for the first frame. */
    race(setup = {}, now) {
      clearTimers();
      raceModifiersOff();
      push({ cmd: 'layerStop', fadeS: MUSIC.restartFade, at: now });
      if (state === 'menu' || state === 'results') stopActive(now, MUSIC.menuFadeOut);
      else if (state !== 'silent' && state !== 'loading') stopActive(now, MUSIC.restartFade);
      songId = setup.songId || '';
      mode = setup.mode || 'race';
      online = !!setup.online;
      const slot = state === 'loading' && active ? active : active ? other(active) : 'A';
      if (songId) push({ cmd: 'preload', slot, id: songId });
      active = slot;
      setState('loading', 'race setup');
      prevFinalLap = false;
    },

    /** One race frame. */
    frame(f = {}) {
      const now = f.now ?? 0;
      if ('paused' in f) setModifier('paused', f.paused);
      if ('onlineMenu' in f) setModifier('onlineMenu', f.onlineMenu);
      if ('panel' in f) setModifier('panel', f.panel);
      const countdown = f.countdown ?? 0;
      if (state === 'loading' && !f.waiting && !f.done) {
        if (countdown > 0) {
          const bar = loopGrid(meta(songId)).bar;
          push({ cmd: 'filter', hz: MUSIC.countdownLpHz, tcS: 0 });
          push({ cmd: 'stream', slot: active, id: songId, at: now, offset: preRollOffset(countdown, bar),
            gainDb: MUSIC.countdownDb, fadeS: MUSIC.startFade });
          setState('countdown', 'first frame, countdown ' + countdown.toFixed(2) + ' s');
        } else {
          push({ cmd: 'filter', hz: MUSIC.openLpHz, tcS: 0 });
          push({ cmd: 'stream', slot: active, id: songId, at: now, offset: 0, gainDb: 0, fadeS: MUSIC.startFade });
          setState('race', 'first frame, no countdown');
        }
      } else if (state === 'countdown' && countdown <= 0) {
        push({ cmd: 'filter', hz: MUSIC.openLpHz, tcS: MUSIC.goTc });
        push({ cmd: 'fade', slot: active, gainDb: 0, fadeS: MUSIC.goFade, at: now });
        setState('race', 'GO');
      }
      const racing = (state === 'race' || state === 'final_lap') && !f.done;
      const finalLap = !!f.finalLap && mode !== 'test';
      if (state === 'race' && finalLap && !prevFinalLap && countdown <= 0) api.finalLap(now);
      prevFinalLap = finalLap;
      setModifier('battle', racing && !!f.battle);
      setModifier('finalPush', racing && finalLap && !!f.lastSector);
    },

    /** Final lap: stinger + song duck now, then tempo lift and the percussion layer on the next bar line. */
    finalLap(now) {
      if (mode === 'test' || !RACING.has(state) || state === 'final_lap') return;
      setState('final_lap', 'final lap');
      const sting = STINGERS.final;
      push({ cmd: 'stinger', id: sting.id, trigger: sting.trigger, at: now });
      push({ cmd: 'duck', id: 'final_sting', levels: { music: MUSIC.finalStingDb }, attack: MUSIC.finalStingAttack,
        hold: stingerLength(sting.id), release: MUSIC.finalStingRelease });
      const p = position(active);
      const len = p?.len > 0 ? p.len : 0;
      const song = loopGrid(meta(songId), len || undefined);
      const bar = song.bar;
      let at = now + MUSIC.finalLead;
      if (p) {
        at = nextBarLine(now, p.pos, p.rate, bar, MUSIC.finalLead, len).at;
        // A very slow bar: the next beat instead (never with these songs, whose bars are under 1.8 s).
        if (at - now > MUSIC.beatAfter) {
          const beats = meta(songId)?.beatsPerBar > 0 ? meta(songId).beatsPerBar : 4;
          at = nextBarLine(now, p.pos, p.rate, bar / beats, MUSIC.finalLead, len).at;
        }
      }
      const layer = loopGrid(meta(FINAL_LAP_LAYER)); // 150 BPM 4/4 when the manifest has no tempo
      // The layer runs bar-for-bar with the song: its rate is the ratio of the two real bars, times the lift
      // (songBpm/150 × 1.03 for two 4/4 loops).
      push({ cmd: 'rate', slot: active, rate: MUSIC.finalRate, at });
      push({ cmd: 'layer', id: FINAL_LAP_LAYER, slot: active, at, offset: 0, rate: (layer.bar / bar) * MUSIC.finalRate,
        gainDb: MUSIC.layerDb, fadeS: bar / MUSIC.finalRate, songBar: bar, layerBar: layer.bar,
        layerLoop: layer.whole ? layer.loopS : 0 });
    },

    /** The local kart crossed the line: a short near-silence, the finish hit, then the song waits at −10 dB. */
    finishLine(now) {
      if (mode === 'test' || !RACING.has(state)) return;
      setState('finish_hold', 'local finish');
      raceModifiersOff();
      const g = MUSIC.finishGap;
      push({ cmd: 'duck', id: 'finish_gap', levels: { ...g.levels }, attack: g.attack, hold: g.hold, release: g.release });
      cue({ cmd: 'sfx', trigger: 'race.finish.cross', at: now + MUSIC.finishCrossDelay }, now);
      push({ cmd: 'fade', slot: active, gainDb: MUSIC.finishHoldDb, fadeS: MUSIC.finishLayerFade, at: now });
      push({ cmd: 'layerStop', fadeS: MUSIC.finishLayerFade, at: now });
    },

    /** Results are in: song out, the place stinger (+ record), then the menu theme softly. */
    result(r = {}, now) {
      const m = r.mode ?? mode;
      if (m === 'test' || mode === 'test') return;
      if (!IN_RACE.has(state)) return;
      clearTimers();
      raceModifiersOff();
      const kind = m === 'trial' ? 'other' : r.place === 1 ? 'win' : r.place === 2 || r.place === 3 ? 'podium' : 'other';
      stopActive(now, MUSIC.resultFade);
      push({ cmd: 'layerStop', fadeS: MUSIC.resultFade, at: now });
      push({ cmd: 'filter', hz: MUSIC.openLpHz, tcS: 0.1 });
      const sting = STINGERS[kind];
      let at = now + MUSIC.resultFade;
      const len = stingerLength(sting.id);
      cue({ cmd: 'stinger', id: sting.id, trigger: sting.trigger, at }, now);
      const s = MUSIC.finishSting;
      push({ cmd: 'duck', id: 'finish_sting', levels: { ...s.levels }, attack: s.attack, hold: MUSIC.resultFade + len, release: s.release });
      let end = at + len;
      if (r.record) {
        at = end + MUSIC.recordGap;
        cue({ cmd: 'stinger', id: STINGERS.record.id, trigger: STINGERS.record.trigger, at }, now);
        end = at + stingerLength(STINGERS.record.id);
      }
      const flashes = Array.isArray(r.flashes) ? r.flashes.length : +r.flashes || 0;
      if (flashes > 0) cue({ cmd: 'sfx', trigger: 'ui.story.flash', at: end }, now);
      setState('finish_' + kind, m === 'trial' ? 'trial result' : 'result, place ' + (r.place ?? '?'));
      schedule(end + MUSIC.resultsGap, (t) => {
        if (!FINISHED.has(state)) return;
        // The race song is out by now; the menu theme takes the other slot.
        startMenu(t, MUSIC.resultsFadeIn, MUSIC.resultsDb);
        setState('results', 'stingers done');
      });
    },

    /** Paddock story stinger (c3/c5/c7 → clock part, c9 → spacetime car), with the menu music ducked. */
    story(id, now) {
      const key = STORY_STINGERS[id];
      if (!key) return;
      const sting = STINGERS[key];
      push({ cmd: 'stinger', id: sting.id, trigger: sting.trigger, at: now });
      push({ cmd: 'duck', id: 'story_sting', levels: { music: MUSIC.storyDb }, attack: MUSIC.storyAttack,
        hold: stingerLength(sting.id), release: MUSIC.storyRelease });
    },

    /** Lobby/race overlays: { paused, onlineMenu, panel } (each optional). */
    overlay(o = {}) {
      for (const name of ['paused', 'onlineMenu', 'panel']) if (name in o) setModifier(name, o[name]);
    },

    /** Run every timer that is due. */
    advance(now) {
      for (;;) {
        let next = -1;
        for (let i = 0; i < timers.length; i++) if (timers[i].at <= now + 1e-9 && (next < 0 || timers[i].at < timers[next].at)) next = i;
        if (next < 0) return;
        const [t] = timers.splice(next, 1);
        t.run(t.at);
      }
    },

    /** When the next timer is due (Infinity when none). */
    nextDue() {
      let at = Infinity;
      for (const t of timers) if (t.at < at) at = t.at;
      return at;
    },

    /** Commands since the last drain, in order (a shared empty array on the frames that have none). */
    drain() {
      if (!queue.length) return EMPTY;
      const out = queue;
      queue = [];
      return out;
    },

    debug() {
      return { state, active, songId, mode, online, modifiers: { ...mods }, timers: timers.map((t) => t.at) };
    },
  };
  return api;
}

export const DIRECTOR_MODIFIERS = MODIFIERS;
