// Music director (docs/audio/SOUND_ARCHITECTURE.md §12): a pure state machine that turns race and menu
// moments into a list of commands for the music player. It never touches the DOM or Web Audio, and the
// clock is whatever `now` the caller passes in (the AudioContext time at runtime, a fake clock in tests).
//
//   const d = createMusicDirector({ meta, position });
//   d.menu(now); d.race({ trackId, songId, mode }, now); d.frame({ now, countdown, finalLap, … });
//   for (const c of d.drain()) player.run(c);
//   setTimeout(() => d.advance(ctx.currentTime), (d.nextDue() - now) * 1000);
//
// meta(id)       → { bpm, beatsPerBar, bars, kind, durationS } from the manifest (durationS for stingers).
// position(slot) → { pos, rate } | null: the song position in seconds on that slot, from the player's anchor.
//
// Commands (times are absolute, in the caller's clock):
//   { cmd:'stream', slot, id, at, offset, gainDb, fadeS }   start `id` on a slot at `at` from `offset` s (rate 1)
//   { cmd:'fade', slot, gainDb, fadeS, at }                  move a slot's gain
//   { cmd:'stop', slot, fadeS, at }                          fade a slot out and pause it
//   { cmd:'preload', slot, id }                              point the idle slot at a song so it is ready
//   { cmd:'rate', slot, rate, at }                           song playback rate (pitch follows)
//   { cmd:'layer', id, slot, at, offset, rate, gainDb, fadeS, songBar, layerBar }   final-lap layer
//   { cmd:'layerStop', fadeS, at }
//   { cmd:'filter', hz, tcS }                                music lowpass
//   { cmd:'presence', on, fadeS }                            music presence EQ (battle / final push)
//   { cmd:'modifier', name, on }                             mixer modifier (§12.3)
//   { cmd:'duck', id, levels:{music?, ambience?, sfx?, rival?}, attack, hold, release }   §13
//   { cmd:'stinger', id, trigger, at }                       a music stinger (play the trigger: it has a fallback)
//   { cmd:'sfx', trigger, at }                               a one-shot that belongs to the moment (finish cross, flash)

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
  finalLead: 0.5,         // the layer starts on the first bar line at least this far after the final-lap edge
  layerDb: -3,
  layerBpm: 150,
  finalStingDb: -8,
  finalStingAttack: 0.05,
  finalStingRelease: 0.4,
  finishGap: { levels: { music: -24, ambience: -10, sfx: -10, rival: -10 }, attack: 0.02, hold: 0.15, release: 0.25 },
  finishCrossDelay: 0.15,
  finishHoldDb: -10,
  finishLayerFade: 0.4,
  resultFade: 0.4,        // song and layer fade before the result stinger
  finishSting: { levels: { ambience: -6, sfx: -6, rival: -6 }, attack: 0.1, release: 0.8 },
  recordGap: 0.2,
  resultsGap: 0.5,        // after the last stinger, the menu theme returns
  resultsDb: -3,
  resultsFadeIn: 2.0,
  resultsToMenu: 1.0,
  restartFade: 0.3,
  leaveFade: 1.5,
  storyDb: -6,
  storyAttack: 0.1,
  storyRelease: 0.6,
  stingerS: 4,            // stinger length when the file is not loaded yet
  battleIn: 1.0, battleOut: 2.0, pushFade: 1.5,
});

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

/** Offset into a song so that a countdown of C seconds ends on a downbeat: ceil(C/bar)·bar − C. */
export function preRollOffset(countdown, bar) {
  if (!(countdown > 0) || !(bar > 0)) return 0;
  const p = Math.ceil(countdown / bar - 1e-9) * bar - countdown;
  return p < 1e-9 ? 0 : p;
}

/**
 * The first bar line at least `lead` seconds (real time) after `now`, given the song is at `pos` s
 * moving at `rate`. Returns { at, line } (context time, song time).
 */
export function nextBarLine(now, pos, rate, bar, lead = 0) {
  const r = rate > 0 ? rate : 1;
  const target = pos + lead * r;
  const line = Math.ceil(target / bar - 1e-9) * bar;
  return { at: now + (line - pos) / r, line };
}

export function createMusicDirector({ meta = () => null, position = () => null } = {}) {
  let state = 'silent';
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
    push({ cmd: 'layerStop', fadeS: MUSIC.finalStingRelease, at: now });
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
      state = 'menu';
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
      state = 'loading';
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
          const bar = barSeconds(meta(songId));
          push({ cmd: 'filter', hz: MUSIC.countdownLpHz, tcS: 0 });
          push({ cmd: 'stream', slot: active, id: songId, at: now, offset: preRollOffset(countdown, bar),
            gainDb: MUSIC.countdownDb, fadeS: MUSIC.startFade });
          state = 'countdown';
        } else {
          push({ cmd: 'filter', hz: MUSIC.openLpHz, tcS: 0 });
          push({ cmd: 'stream', slot: active, id: songId, at: now, offset: 0, gainDb: 0, fadeS: MUSIC.startFade });
          state = 'race';
        }
      } else if (state === 'countdown' && countdown <= 0) {
        push({ cmd: 'filter', hz: MUSIC.openLpHz, tcS: MUSIC.goTc });
        push({ cmd: 'fade', slot: active, gainDb: 0, fadeS: MUSIC.goFade, at: now });
        state = 'race';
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
      state = 'final_lap';
      const sting = STINGERS.final;
      push({ cmd: 'stinger', id: sting.id, trigger: sting.trigger, at: now });
      push({ cmd: 'duck', id: 'final_sting', levels: { music: MUSIC.finalStingDb }, attack: MUSIC.finalStingAttack,
        hold: stingerLength(sting.id), release: MUSIC.finalStingRelease });
      const songMeta = meta(songId);
      const bar = barSeconds(songMeta);
      const p = position(active);
      const at = p ? nextBarLine(now, p.pos, p.rate, bar, MUSIC.finalLead).at : now + MUSIC.finalLead;
      const layerMeta = meta(FINAL_LAP_LAYER);
      const layerBpm = layerMeta?.bpm > 0 ? layerMeta.bpm : MUSIC.layerBpm;
      const songBpm = songMeta?.bpm > 0 ? songMeta.bpm : layerBpm;
      push({ cmd: 'rate', slot: active, rate: MUSIC.finalRate, at });
      push({ cmd: 'layer', id: FINAL_LAP_LAYER, slot: active, at, offset: 0, rate: (songBpm / layerBpm) * MUSIC.finalRate,
        gainDb: MUSIC.layerDb, fadeS: bar / MUSIC.finalRate, songBar: bar, layerBar: barSeconds(layerMeta ?? { bpm: layerBpm }) });
    },

    /** The local kart crossed the line: a short near-silence, the finish hit, then the song waits at −10 dB. */
    finishLine(now) {
      if (mode === 'test' || !RACING.has(state)) return;
      state = 'finish_hold';
      raceModifiersOff();
      const g = MUSIC.finishGap;
      push({ cmd: 'duck', id: 'finish_gap', levels: { ...g.levels }, attack: g.attack, hold: g.hold, release: g.release });
      push({ cmd: 'sfx', trigger: 'race.finish.cross', at: now + MUSIC.finishCrossDelay });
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
      push({ cmd: 'stinger', id: sting.id, trigger: sting.trigger, at });
      const s = MUSIC.finishSting;
      push({ cmd: 'duck', id: 'finish_sting', levels: { ...s.levels }, attack: s.attack, hold: MUSIC.resultFade + len, release: s.release });
      let end = at + len;
      if (r.record) {
        at = end + MUSIC.recordGap;
        push({ cmd: 'stinger', id: STINGERS.record.id, trigger: STINGERS.record.trigger, at });
        end = at + stingerLength(STINGERS.record.id);
      }
      const flashes = Array.isArray(r.flashes) ? r.flashes.length : +r.flashes || 0;
      if (flashes > 0) push({ cmd: 'sfx', trigger: 'ui.story.flash', at: end });
      state = 'finish_' + kind;
      schedule(end + MUSIC.resultsGap, (t) => {
        if (!FINISHED.has(state)) return;
        startMenu(t, MUSIC.resultsFadeIn, MUSIC.resultsDb);
        state = 'results';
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

    /** Commands since the last drain, in order. */
    drain() {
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
