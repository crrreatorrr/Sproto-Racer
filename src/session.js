// Single player: Quick Race, Time Trial and Test Drive.
//
// The race itself runs on `createSimWorld` (src/sim/world.js), the same engine an online
// race runs on, driven through the local race runner (src/race-runner.js). This file adds
// only what belongs to one player on one machine: the Time Trial ghost and stored best,
// the Test Drive item picker and the split text for the HUD. The game loop drives the race
// through `session.runner`, the same RaceRunner interface an online race offers; the
// extras hang on the runner's per-tick hooks, so they run whoever asks for a tick.

import { ITEMS } from './items.js';
import { acceptTrial, noteTrial, pageRecords } from './hub/records.js';
import { trialRecordId } from './hub/config.js';
import { lerpAngle, mod } from './sim/math.js';
import { createSimWorld, SIM_DT } from './sim/world.js';
import { lapOf } from './sim/sky.js';
import { createLocalRaceRunner } from './race-runner.js';
import { createCuePlayer } from './race-cues.js';

export const DEFAULT_TEST = { sector: 0, speed: 'standstill', rivals: 'solo', item: 0, lap: 1, hazards: true };

export const timeText = (n) => {
  const ms = Math.max(0, Math.floor(n * 1000));
  return (
    String(Math.floor(ms / 60000)).padStart(2, '0') +
    ':' +
    String(Math.floor(ms / 1000) % 60).padStart(2, '0') +
    '.' +
    String(ms % 1000).padStart(3, '0')
  );
};

// Item draws are seeded. A new seed per start keeps single-player races from repeating.
const freshSeed = () => (Math.random() * 0x100000000) >>> 0;

/** The HUD line for a finished sector, from `runner.hud().split`. */
export const splitText = (split) => 'S' + String(split.sector + 1).padStart(2, '0') + '   ' + timeText(split.seconds);
/** How long a split stays on the HUD, in race seconds. */
export const SPLIT_SHOWN = 2.2;

/**
 * onEvents (optional) receives each tick's drained engine events after the cue player, for the audio layer.
 * It is read-only and wrapped so audio can never break a tick.
 */
export function createSession(track, play, fx, records = pageRecords, onVisualCue, onEvents) {
  const world = createSimWorld({ track, play, finishRule: 'primary', deferReset: true });
  const runner = createLocalRaceRunner({ world, onBeforeTick, onAfterTick });
  // The engine's own state object, so the HUD, the camera and tools read the race directly.
  const state = world.state;
  // Sounds and pickup sparkles for what the engine reports each tick.
  const cues = createCuePlayer({ fx, cue: onVisualCue, localSeat: () => runner.localSeat, track: () => track });
  let settings = { ...DEFAULT_TEST };
  let rec = [];
  let best = null;
  let nextSample = 0;
  let ghostCursor = 0;
  let counting = false;
  let ended = false;

  // Records are kept per layout of a circuit, so times set before a layout change are kept apart.
  const recordId = trialRecordId(track.id);
  const readBest = () => acceptTrial(records.get(recordId, track.length), track.length);
  function reloadBest() {
    best = readBest();
    ghostCursor = 0;
  }
  reloadBest();

  function start(mode, options = {}) {
    settings = { ...DEFAULT_TEST, ...options };
    runner.restart({ mode, seed: options.seed ?? freshSeed(), settings });
    fx.reset();
    rec = [];
    nextSample = 0;
    ghostCursor = 0;
    // The Sky Lane obstacle course drawn is the player's lap, not the race leader's.
    track.setViewLap?.(skyLap());
    return state;
  }

  // The lap whose Sky Lane layout the simulation collides with (`lapOf`). Test Drive's HUD
  // lap wraps round, but the lanes keep the lap-3 layout, so draw from the same number.
  const skyLap = () => lapOf(runner.localActor?.kart.s ?? 0, track.length);

  function select(index) {
    if (state.mode !== 'test') return;
    const a = runner.localActor;
    index = mod(index, ITEMS.length);
    if (a.held !== index) {
      if (a.held !== null) a.inventoryCharges[a.held] = a.charges;
      a.held = index;
      a.charges = a.inventoryCharges[index];
    }
    settings.item = index;
  }

  function useItem(a, backwards = false) {
    if (a.held == null) return;
    return play.use(a, a.held, state.actors, backwards);
  }

  function recordGhost() {
    const me = runner.localActor;
    if (state.mode !== 'trial' || (state.elapsed < nextSample && me.finish === null)) return;
    let { s, x, y, yaw } = me.kart;
    const { rescues, flying } = me.kart;
    let time = state.elapsed;
    if (me.finish !== null) {
      // The run ends as the kart crosses the line, part of the way through this tick.
      const from = runner.previousKart(runner.localSeat);
      const line = track.length * state.laps;
      const f = s > from.s ? Math.max(0, Math.min(1, (line - from.s) / (s - from.s))) : 1;
      s = from.s + (s - from.s) * f;
      x = from.x + (x - from.x) * f;
      y = from.y + (y - from.y) * f;
      yaw = lerpAngle(from.yaw, yaw, f);
      time = me.finish;
    }
    const frame = [time, s, x, y, yaw, rescues].map((v) => Math.round(v * 1000) / 1000);
    // The last sample may be from the tick before. Two frames cannot share a time.
    if (rec.length && rec[rec.length - 1][0] >= frame[0]) rec.pop();
    // Local ghost pose only. The cloud leaderboard save still contains no frames.
    rec.push([...frame, flying ? 1 : 0]);
    nextSample = state.elapsed + 0.095;
  }

  function ghost() {
    if (state.mode !== 'trial' || !best?.frames || state.elapsed > best.time) return null;
    const frames = best.frames;
    while (ghostCursor < frames.length - 2 && frames[ghostCursor + 1][0] < state.elapsed) ghostCursor++;
    const a = frames[ghostCursor];
    const b = frames[ghostCursor + 1];
    const f = (a[5] ?? 0) !== (b[5] ?? 0) ? 0 : Math.max(0, Math.min(1, (state.elapsed - a[0]) / (b[0] - a[0] || 1)));
    return {
      s: a[1] + (b[1] - a[1]) * f,
      x: a[2] + (b[2] - a[2]) * f,
      y: a[3] + (b[3] - a[3]) * f,
      yaw: lerpAngle(a[4], b[4], f),
      rescues: a[5] ?? 0,
      // Old recordings do not distinguish ground ramps from Sky Lanes.
      flying: (state.elapsed >= b[0] ? b[6] : a[6]) === 1,
      speed: 0,
    };
  }

  // The runner calls these around every tick, whether the game loop asked for it
  // (`runner.advance`) or a tool did (`tick` below).
  function onBeforeTick(_world, _tick, input) {
    if (state.mode === 'test' && input) {
      const held = runner.localActor.held;
      if (input.slot !== null && input.slot !== undefined) select(input.slot);
      else if (input.prevPressed) select(held - 1);
      else if (input.nextPressed) select(held + 1);
    }
    counting = state.countdown > 0;
    ended = state.done;
  }

  function onAfterTick() {
    const events = runner.drainEvents();
    cues.playAll(events);
    if (onEvents) { try { onEvents(events); } catch { /* audio never breaks a tick */ } }
    // A tick asked for after the finish changes nothing.
    if (counting || ended) return;
    track.setViewLap?.(skyLap());
    recordGhost();
    const me = runner.localActor;
    // The record book keeps the better run, or adds this ghost to an equal time.
    if (state.done && state.mode === 'trial') {
      best = noteTrial(records, recordId, best, {
        time: me.finish,
        length: track.length,
        car: me.car,
        driver: me.driver,
        frames: rec,
      }) ?? best;
    }
  }

  /** One tick now, for tools and tests. The game loop uses `runner.advance`. */
  function tick(input, dt = SIM_DT) {
    if (state.done) return;
    runner.tick(input, dt);
  }

  return {
    state,
    runner,
    start,
    tick,
    select,
    useItem,
    ghost,
    position: () => world.positionOf(runner.localSeat),
    setLaps(count) { world.setRaceLaps?.(count); },
    reloadBest,
    get ghostSetup() { return { car: best?.car, driver: best?.driver }; },
    get settings() { return { ...settings }; },
    get best() { return best?.time ?? null; },
    get hasGhostFrames() { return !!best?.frames; },
  };
}
