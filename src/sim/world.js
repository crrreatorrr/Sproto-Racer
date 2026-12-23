import {conceptCarById} from '../concept-roster.js';
// Pure Three.js-free deterministic 60 Hz race simulation world (1..12 seats).
// Supports local, AI, remote, and replay seats identically in browser, Node, and Nakama Goja.

import { skipperAxles, skipperHalfTrack } from '../skipper-layout.js';
import { cartAxles, cartHalfTrack } from '../shopping-cart-layout.js';
import { mantaAxles, mantaHalfTrack } from '../manta-layout.js';
import { crestlineAxles, crestlineHalfTrack } from '../crestline-layout.js';
import { ironhideAxles, ironhideHalfTrack } from '../ironhide-layout.js';
import { geepAxles, geepScale, geepHalfTrack } from '../geep-layout.js';
import { barrageAxles, barrageHalfTrack } from '../barrage-layout.js';
import { hasShapedBody, kartFootprint, footprintBox, footprintContact, laneBounds } from '../kart-footprint.js';
import { ITEMS, startPickup, settlePickup, hasItemRoom, swapItems } from '../items.js';
import { carById, driverById, racerSetup } from '../roster.js';
import {
  createKart,
  stepKart,
  launchFromRamp,
  CRUISE_SPEED,
  HALF_KART_WIDTH,
  HALF_KART_LENGTH,
  KART_CONTACT_HEIGHT,
  settleInSky,
} from '../driving.js';
import { createBoost, stepBoost, grantBoost, updateRevs, gradeLaunch } from '../boost.js';
import { atan2, mod } from './math.js';
import { createRng } from './rng.js';
import { CIRCUITS, courseById, createTrackCore, createTrackSample, gridSlot } from './track-core.js';
import { grabSkyBox } from './sky.js';
import { createGameplayCore } from './gameplay-core.js';
import { intentFrameToControls } from './intent.js';
import { createRoadIndex, itemsAhead } from './road-index.js';

export const SIM_HZ = 60;
export const SIM_DT = 1 / SIM_HZ;
export const MAX_SEATS = 12;
// The longest step a kart takes in one call (see stepKart). The race clock uses the same cap.
export const MAX_STEP_DT = 0.12;
// A race run under a multi-seat finish rule ('all_humans', 'all_racers') ends this long after
// the start even if nobody finishes, so an online race of idle players still produces results
// before the hub closes the room (15 minutes).
export const RACE_TIME_LIMIT_SECONDS = 600;
// How far a kart held flush against a fixture backs off the face to slide clear (metres).
export const ESCAPE_STEP = 0.05;
// A kart held in a corner that moves less than this in a tick (metres, on both axes) is pinned.
const STILL_STEP = 0.02;
// blockFixture's result for a kart that was already touching the face and could not slide.
const PINNED = 2;
// A kart stopped by a face below this speed (m/s) is pressing on it, not crashing into it:
// each recoil lets it roll back about a metre and it meets the face again at walking pace.
const PRESS_SPEED = 12;
// Forward speed (m/s) of a kart creeping sideways along a face that stops all its forward travel.
const CREEP_SPEED = 8;
// Sideways speed (m/s) toward the side a driver steers for, so steering off a face stays quick.
const STEER_PUSH = 9;

function legacyContactMetrics(id) {
  const geep = id === 'geep';
  if (id === 'shopping-cart') return { halfTrack: cartHalfTrack, front: -cartAxles[0][0], rear: cartAxles[1][0] };
  if (id === 'skipper') return { halfTrack: skipperHalfTrack, front: -skipperAxles[0][0], rear: skipperAxles[1][0] };
  if (id === 'manta') return { halfTrack: mantaHalfTrack, front: -mantaAxles[0][0], rear: mantaAxles[1][0] };
  if (id === 'crestline') return { halfTrack: crestlineHalfTrack, front: -crestlineAxles[0][0], rear: crestlineAxles[1][0] };
  if (id === 'ironhide') return { halfTrack: ironhideHalfTrack, front: -ironhideAxles[0][0], rear: ironhideAxles[1][0] };
  if (geep) return { halfTrack: geepHalfTrack * geepScale, front: -geepAxles[0][0] * geepScale, rear: geepAxles[1][0] * geepScale };
  if (id === 'barrage') return { halfTrack: barrageHalfTrack, front: -barrageAxles[0][0], rear: barrageAxles[1][0] };
  return { halfTrack: 0.8, front: 1.1, rear: 1.1 };
}

// One record per car, built on first use (after Nakama's post-init freeze) and then shared:
// this is read for every grounded kart on every tick. Callers must not change what it returns.
let contactMetrics = null;

export function chassisContactMetrics(kart) {
  const id = kart.tuning?.id;
  const concept = conceptCarById(id);
  if (concept) return concept.contact;
  if (!contactMetrics) contactMetrics = Object.create(null);
  return contactMetrics[id] || (contactMetrics[id] = legacyContactMetrics(id));
}

export function overlapsTrackHazard(track, sampleScratch, heightAt, k, h) {
  const ds = mod(k.s - h.s + track.length / 2, track.length) - track.length / 2;
  if (hasShapedBody(k)) {
    if (Math.abs(ds) > (h.depth / 2 + 3) / 0.55 || Math.abs(k.x - h.x) > h.width / 2 + 3) return false;
    const road = track.sampleInto ? track.sampleInto(k.s, k.x, sampleScratch) : track.sample(k.s, k.x);
    const bottom = k.y + road.position.y - heightAt(h.s, h.x) - (h.base || 0);
    if (bottom >= h.height) return false;
    const shape = kartFootprint(k);
    const along = ds * Math.max(0.55, Math.min(1.65, 1 - (k.x + h.x) * 0.5 * road.curvature));
    for (let i = 0; i < shape.bands.length; i++) {
      // Height first: a band's outline is only turned to the kart's heading when it is read.
      const band = shape.bands[i];
      const low = bottom + band.low;
      const high = bottom + band.high;
      if (low >= h.height || high <= 0) continue;
      let width = h.width / 2;
      if (h.type === 'rollingDrum') {
        const r = h.height / 2;
        const dy = Math.max(0, low - r, r - high);
        width = Math.sqrt(Math.max(0, r * r - dy * dy));
      }
      if (footprintContact(band.hull, footprintBox(h.depth / 2, width), -along, h.x - k.x)) return true;
    }
    return false;
  }
  if (Math.abs(ds) > HALF_KART_LENGTH + h.depth / 2) return false;
  const dx = Math.max(0, Math.abs(k.x - h.x) - HALF_KART_WIDTH);
  if (dx > h.width / 2) return false;
  const bottom = k.y + heightAt(k.s, k.x) - heightAt(h.s, h.x) - (h.base || 0);
  if (h.type === 'rollingDrum') {
    const radius = h.height / 2;
    const dy = Math.max(0, bottom - radius, radius - (bottom + KART_CONTACT_HEIGHT));
    return dx * dx + dy * dy <= radius * radius;
  }
  return bottom < h.height && bottom + KART_CONTACT_HEIGHT > 0;
}

export function crossedTrackRamp(track, startS, startX, endS, endX) {
  const distance = endS - startS;
  if (distance <= 0) return 0;
  const ramps = track.ramps || [];
  for (let i = 0; i < ramps.length; i++) {
    const ramp = ramps[i];
    const offset = mod(ramp.s - startS, track.length);
    if (offset <= 0 || offset > distance) continue;
    const x = startX + ((endX - startX) * offset) / distance;
    if (Math.abs(x - ramp.x) < ramp.width / 2) return ramp.power;
  }
  return 0;
}

function normalizeSeats(seats, settings = {}, mode = 'race') {
  if (Array.isArray(seats) && seats.length > 0) {
    return seats.slice(0, MAX_SEATS).map((s, idx) => {
      const fallback = racerSetup(idx, settings);
      const car = s.car ? carById(s.car) : fallback.car;
      const driver = s.driver ? driverById(s.driver) : fallback.driver;
      return {
        id: idx,
        kind: s.kind || (idx === 0 ? 'local' : 'ai'),
        car: car.id,
        driver: driver.id,
        gridIndex: Number.isInteger(s.gridIndex) ? s.gridIndex : undefined,
      };
    });
  }
  if (mode === 'trial') {
    const { car, driver } = racerSetup(0, settings);
    return [{ id: 0, kind: 'local', car: car.id, driver: driver.id, gridIndex: 0 }];
  }
  if (mode === 'test') {
    const offsets = {
      pack: 5,
      ahead: 1,
      behind: 1,
      alongside: 1,
      solo: 0,
    };
    const count = 1 + (offsets[settings.rivals] ?? 0);
    return Array.from({ length: count }, (_, i) => {
      const { car, driver } = racerSetup(i, settings);
      return { id: i, kind: i === 0 ? 'local' : 'ai', car: car.id, driver: driver.id };
    });
  }
  // Default 6-kart Quick Race: seat 0 starts at grid[5] (back of pack) and AI karts 1..5 at grid[0..4].
  return Array.from({ length: 6 }, (_, i) => {
    const { car, driver } = racerSetup(i, settings);
    return {
      id: i,
      kind: i === 0 ? 'local' : 'ai',
      car: car.id,
      driver: driver.id,
      gridIndex: i === 0 ? 5 : i - 1,
    };
  });
}

export function createSimWorld(options = {}) {
  const course = options.course ?? courseById(options.courseId ?? CIRCUITS[0].id);
  const track = options.track ?? createTrackCore(course);
  const play = options.play ?? createGameplayCore(track);
  const rng = createRng(options.seed ?? 1);
  // Three official laps. A story race can ask for one unofficial fourth lap.
  let laps = options.laps ?? 3;
  const finishRule = options.finishRule ?? 'primary'; // 'primary' | 'all_humans' | 'all_racers'
  const finishGraceSeconds = options.finishGraceSeconds ?? 25;
  // null: no limit. Single player ('primary') has none: the player ends their own race.
  const timeLimitSeconds = options.timeLimitSeconds !== undefined
    ? options.timeLimitSeconds
    : (finishRule === 'primary' ? null : RACE_TIME_LIMIT_SECONDS);

  const state = {
    seed: (options.seed ?? 1) >>> 0,
    tick: 0,
    mode: options.mode || 'race',
    laps,
    actors: [],
    seats: [],
    player: null,
    elapsed: 0,
    countdown: 0,
    beep: 3,
    lap: 1,
    sector: 0,
    done: false,
    firstFinishAt: null,
    events: [],
  };

  const sampleScratch = createTrackSample();
  const roadScratch = createTrackSample();
  // Reused every tick, so a step allocates nothing for bookkeeping: decoded controls per seat,
  // one move record per kart, and each kart's boost pips before the step.
  const controlScratch = [];
  const moves = [];
  const oldPips = [];
  let stepDt = SIM_DT;
  // Test Drive can switch track hazards off. Set at reset; every other mode has them on.
  let hazardsOn = true;
  const pickupIndex = createRoadIndex(track.pickups, track.length);
  const heightAt = (s, x) => (
    track.heightAt ? track.heightAt(s, x) : (track.sampleInto ? track.sampleInto(s, x, sampleScratch) : track.sample(s, x)).position.y
  );
  const crossedRamp = (s0, x0, s1, x1) => crossedTrackRamp(track, s0, x0, s1, x1);

  function makeActor(seatDef, s, x, entrySpeed) {
    const car = carById(seatDef.car);
    const driver = driverById(seatDef.driver);
    const isHuman = seatDef.kind !== 'ai';
    return {
      id: seatDef.id,
      kind: seatDef.kind,
      car: car.id,
      driver: driver.id,
      isPlayer: seatDef.id === 0,
      isHuman,
      // The AI drives for a player who has gone quiet for a moment: the race still waits for this kart.
      awaited: false,
      kart: { ...createKart(car), s, x, speed: entrySpeed * car.speed },
      boost: createBoost(car.boostGain),
      held: null,
      roulette: null,
      charges: 0,
      reserve: null,
      reserveCharges: 0,
      unlimited: seatDef.id === 0 && state.mode === 'test',
      finish: null,
      finishUs: null,
      hazardCooldown: 0,
      touchingMask: 0,
      shield: 0,
      draft: 0,
      incoming: '',
      notice: '',
      noticeTime: 0,
      splitStart: 0,
      pickupDistance: -Infinity,
    };
  }

  function reset(startOpts = {}) {
    const mode = startOpts.mode ?? state.mode;
    const seed = (startOpts.seed ?? state.seed) >>> 0;
    const settings = {
      sector: 0,
      speed: 'standstill',
      rivals: 'solo',
      item: 0,
      lap: 1,
      hazards: true,
      ...options.settings,
      ...startOpts.settings,
    };
    rng.setState(createRng(seed).getState());
    state.seed = seed;
    state.tick = 0;
    state.mode = mode;
    hazardsOn = mode !== 'test' || !!settings.hazards;
    state.elapsed = 0;
    state.done = false;
    state.firstFinishAt = null;
    state.events.length = 0;

    const test = mode === 'test';
    const base = test ? track.sections[settings.sector].start + (settings.lap - 1) * track.length : 0;
    const speed = test ? CRUISE_SPEED * ({ standstill: 0, cruise: 1, turbo: 1.2, super: 1.4 }[settings.speed] ?? 0) : 0;
    const seatDefs = normalizeSeats(startOpts.seats ?? options.seats, settings, mode);
    state.seats = seatDefs;
    state.actors = [];

    if (mode === 'race') {
      for (let i = 0; i < seatDefs.length; i++) {
        const seat = seatDefs[i];
        const gIdx = seat.gridIndex ?? i;
        const slot = gIdx < track.grid.length ? track.grid[gIdx] : gridSlot(gIdx);
        state.actors.push(makeActor(seat, slot.s, slot.x, speed));
      }
    } else if (test) {
      state.actors.push(makeActor(seatDefs[0], base, 0, speed));
      const offsets = {
        pack: [[0, 3], [8, -2.6], [8, 3], [14, -2.6], [14, 3]],
        ahead: [[12, 0]],
        behind: [[-12, 0]],
        alongside: [[0, 3.25]],
      }[settings.rivals] ?? [];
      for (let i = 0; i < offsets.length && i + 1 < seatDefs.length; i++) {
        const [d, x] = offsets[i];
        state.actors.push(makeActor(seatDefs[i + 1], base + d, x, speed));
      }
    } else {
      state.actors.push(makeActor(seatDefs[0], 0, 0, 0));
    }

    state.player = state.actors[0] || null;
    // Build each car's collision outline now. The shape tables are made on first use, which
    // takes tens of milliseconds on the server and would otherwise land on the first race tick.
    for (let i = 0; i < state.actors.length; i++) kartFootprint(state.actors[i].kart);
    // A Test Drive sector inside a main Sky Lane starts in flight: its road is gone.
    if (test) {
      const road = { sky: track.sky, length: track.length, heightAt };
      for (let i = 0; i < state.actors.length; i++) settleInSky(state.actors[i].kart, road);
    }
    if (test && state.player) {
      state.player.inventoryCharges = ITEMS.map((it) => it.charges ?? 1);
      state.player.held = mod(settings.item, ITEMS.length);
      state.player.charges = state.player.inventoryCharges[state.player.held];
      if (['turbo', 'super'].includes(settings.speed)) {
        for (let i = 0; i < state.actors.length; i++) {
          grantBoost(state.actors[i].boost, 5, settings.speed === 'super' ? 2 : 1, false);
        }
      }
    }

    play.reset();
    track.reset();
    for (let i = 0; i < track.pickups.length; i++) {
      track.pickups[i].hidden = mode === 'trial';
      track.pickups[i].readyAt = Infinity;
    }
    state.laps = laps;
    state.countdown = test && !(settings.sector === 0 && speed === 0) ? 0 : 3;
    state.beep = 3;
    state.sector = test ? settings.sector : 0;
    state.lap = test ? settings.lap : 1;
    track.update(0, 0, base, state.lap);
    return state;
  }

  // Did a kart that moved `dist` metres forward from `oldS` pass over `o`, in its lane?
  function crossed(o, oldS, dist, x) {
    const length = track.length;
    const offset = (((o.s - oldS) % length) + length) % length;
    return offset > 0 && offset <= dist && Math.abs(x - o.x) < (o.width ?? 3.2) / 2 + 0.45;
  }

  // A post can meet a closed door. Resolve starting penetration against the
  // union so clearing the post cannot push the nose back into the door leaf.
  function clearFixtureOverlap(k, hazards) {
    const endS=k.s, endX=k.x;
    const nearby=hazards.filter(h => h.active!==false &&
      Math.abs(mod(k.s-h.s+track.length/2,track.length)-track.length/2) < (h.depth/2+3)/.55 &&
      Math.abs(k.x-h.x) < h.width/2+3);
    const overlaps=() => nearby.some(h => overlapsTrackHazard(track,sampleScratch,heightAt,k,h));
    const reach=nearby.reduce((v,h)=>Math.max(v,h.width,h.depth),0);
    let shortest = Infinity, safeS = endS, safeX = endX;
    for (const [along, across] of [[-1,0],[1,0],[0,-1],[0,1]]) {
      let lo = 0, hi = (reach + 8) / .55;
      for (let j = 0; j < 13; j++) {
        const m = (lo + hi) * .5;
        k.s = endS + along*m;
        k.x = endX + across*m;
        if (overlaps()) lo=m; else hi=m;
      }
      if (hi >= shortest) continue;
      k.s = endS + along*(hi+.003);
      k.x = endX + across*(hi+.003);
      const bounds = laneBounds(k,track,HALF_KART_WIDTH);
      if (k.x < bounds.min || k.x > bounds.max) continue;
      shortest=hi;
      safeS=k.s;
      safeX=k.x;
    }
    k.s=safeS;
    k.x=safeX;
  }

  // A kart held flush against a fixture face cannot slide along it one axis at a time: with a
  // yawed outline (or the road's curve changing how far along the face is) every sideways step
  // touches again, and the kart stays put at full speed. Back off the face by ESCAPE_STEP and
  // take the sideways part of the move; failing that, edge away from the fixture's centre;
  // failing that, just back off. Each candidate must be clear of the fixture and inside the
  // road. Only for a kart already touching on the tick before (`held`), so a first contact
  // (a plain approach) resolves exactly as it always has.
  function escapeFixture(k, h, overlaps, endX, dx) {
    const safeS = k.s, safeX = k.x;
    const away = mod(safeS - h.s + track.length / 2, track.length) - track.length / 2 < 0 ? -1 : 1;
    const side = safeX !== h.x ? (safeX > h.x ? 1 : -1) : (dx < 0 ? -1 : 1);
    const backS = safeS + away * ESCAPE_STEP;
    const candidates = [[backS, endX], [backS, safeX + side * ESCAPE_STEP], [backS, safeX]];
    for (let i = 0; i < candidates.length; i++) {
      k.s = candidates[i][0];
      k.x = candidates[i][1];
      const bounds = laneBounds(k, track, HALF_KART_WIDTH);
      if (k.x >= bounds.min && k.x <= bounds.max && !overlaps()) return;
    }
    k.s = safeS;
    k.x = safeX;
  }

  // A collision effect can be on cooldown while the surface remains solid. Sweep
  // the movement from before driving (including subsequent kart-to-kart pushes).
  // Use the same height-banded, oriented outlines as item and contact detection.
  // Returns false when the move is clear, PINNED when a kart already touching the face (`held`)
  // could not slide along it at all, and true for any other blocked move.
  function blockFixture(k, move, h, held) {
    const endS = k.s, endX = k.x, endY = k.y;
    const ds = endS - move.old, dx = endX - move.oldX, dy = endY - move.oldY;
    const gap = mod(move.old - h.s + track.length / 2, track.length) - track.length / 2;
    if (Math.abs(gap) > Math.abs(ds) + (h.depth / 2 + 3) / .55 ||
        Math.abs(move.oldX - h.x) > Math.abs(dx) + h.width / 2 + 3) return false;
    const overlaps = () => overlapsTrackHazard(track, sampleScratch, heightAt, k, h);
    function place(t) {
      k.s = move.old + ds*t; k.x = move.oldX + dx*t; k.y = move.oldY + dy*t;
    }
    place(0);
    if (overlaps()) {
      // A moving drum, closing door, spawn or rotating chassis can begin the
      // tick penetrating. Find the nearest clear face, including either side.
      k.s = endS; k.x = endX; k.y = endY;
      if (!overlaps()) return false;
      clearFixtureOverlap(k, track.hazards);
      return true;
    }
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(ds),Math.abs(dx),Math.abs(dy))/.30));
    for (let i=1; i<=steps; i++) {
      place(i/steps);
      if (!overlaps()) continue;
      let lo=(i-1)/steps, hi=i/steps;
      for (let j=0; j<10; j++) {
        const m=(lo+hi)*.5;
        place(m);
        if (overlaps()) hi=m; else lo=m;
      }
      place(lo);
      const safeS=k.s, safeX=k.x, safeY=k.y;
      // Advance alongside the face. Walk the remaining path so a long step
      // cannot skip across the back of a thin obstacle while sliding.
      for (const [field,start,end] of [['y',safeY,endY],['x',safeX,endX],['s',safeS,endS]]) {
        const n=Math.max(1,Math.ceil(Math.abs(end-start)/.30));
        for (let j=1;j<=n;j++) {
          const last=k[field];
          k[field]=start+(end-start)*j/n;
          if (overlaps()) { k[field]=last; break; }
        }
      }
      // Still pressed on the face from an earlier tick, and no slide was free: the outline is
      // flush with the face, so any sideways step meets it again. Step clear (see escapeFixture).
      if (held && k.s===safeS && k.x===safeX) {
        if (Math.abs(endS-safeS) > ESCAPE_STEP || Math.abs(endX-safeX) > ESCAPE_STEP) escapeFixture(k, h, overlaps, endX, dx);
        return PINNED;
      }
      return true;
    }
    k.s=endS; k.x=endX; k.y=endY;
    return false;
  }

  // A frontal impact has stopped the normal component of travel.
  // Recoil opens steering room beside recessed doors and their frames.
  function recoil(k, stopped) {
    k.speed = Math.min(k.speed, 5 + Math.abs(k.lateralSpeed)*.35);
    k.reverseSpeed = Math.min(k.reverseSpeed,3);
    k.bumpVelocityS = -Math.sign(stopped)*12;
  }

  function features(a, move, dt, checkHazards = true) {
    const k = a.kart, oldS = move.old;
    a.hazardCooldown = Math.max(0, a.hazardCooldown - dt);
    const heldBefore = a.touchingMask, triedS = k.s, triedX = k.x, hitSpeed = k.speed;
    let stoppedByFace = false;
    if (checkHazards) {
      const hazards = track.hazards || [];
      for (let i = 0; i < hazards.length; i++) {
        const h = hazards[i];
        const bit = 1 << i;
        const intendedS = k.s;
        const held = (a.touchingMask & bit) !== 0;
        const contact = h.active !== false && blockFixture(k, move, h, held);
        if (!contact) {
          a.touchingMask &= ~bit;
        } else {
          a.touchingMask |= bit;
          const stopped = intendedS - k.s;
          // First contact, as always; and every later tick on which the kart is pinned flat on
          // the face. Before, a kart that met a face gently (or side-on) and then pressed on kept
          // full speed into it for ever and the HUD showed it. A kart that slides along the face
          // keeps its speed as it always has.
          if ((!held || contact === PINNED) && Math.abs(stopped) > .04) {
            recoil(k, stopped);
            stoppedByFace = true;
          }
          if (!held && !a.hazardCooldown) {
            play.hitHazard(a, h.type);
            a.hazardCooldown = 1.2;
          }
        }
      }
    }
    // A second face can constrain a slide along the first. Reconcile their
    // shared corner after all candidate movements have been applied.
    if (a.touchingMask & (a.touchingMask-1)) {
      if (track.hazards.some(h => h.active!==false && overlapsTrackHazard(track,sampleScratch,heightAt,k,h))) {
        clearFixtureOverlap(k,track.hazards);
      }
    }
    // Held: it still touches a face it touched on the tick before, and it got nowhere this tick.
    // Judged from where the kart ended up, not from how each contact was resolved: the tiny
    // sideways steps of a driver holding a line, or a second face, can make a pinned kart look
    // like one sliding along the face. A real slide or a glancing contact moves, and keeps its speed.
    const held = checkHazards ? heldBefore & a.touchingMask : 0;
    if (held && Math.max(Math.abs(triedS - oldS), Math.abs(triedX - move.oldX)) > .04 &&
        Math.abs(k.s - oldS) < STILL_STEP && Math.abs(k.x - move.oldX) < STILL_STEP) {
      // Rivals have their own recovery on a single face (see unstick in gameplay-core.js), so
      // only a corner (two faces, or one face and the road edge) takes their speed away.
      let stop = (a.isHuman && k.grounded) || (held & (held - 1)) !== 0;
      if (!stop) {
        const edge = laneBounds(k, track, HALF_KART_WIDTH);
        stop = k.x <= edge.min + .01 || k.x >= edge.max - .01;
      }
      if (stop) {
        recoil(k, triedS - oldS);
        stoppedByFace = true;
      }
    } else if (held && a.isHuman && k.grounded && triedS - oldS > .04 && k.s - oldS < STILL_STEP) {
      // Nose on the face and creeping along it: no way forward yet, so no forward speed builds up.
      const steer = move.controls.steer || 0;
      k.speed = Math.min(k.speed, CREEP_SPEED);
      if (Math.abs(steer) > .5) {
        k.bumpVelocityX = Math.sign(steer) * STEER_PUSH;
      } else if (move.controls.throttle > 0) {
        a.notice = 'RELEASE GAS · REVERSE TO CLEAR';
        a.noticeTime = 1.3;
      }
    }
    if (stoppedByFace && a.isHuman && k.grounded && move.controls.throttle > 0 && (held || hitSpeed < PRESS_SPEED)) {
      // Pressing on is a rocking at walking pace, not a string of crashes: enough to steer clear.
      k.speed = Math.min(k.speed, 2);
      k.bumpVelocityS = Math.max(-8, Math.min(8, k.bumpVelocityS));
      // Only a driver who steers firmly is helped off the face, and only the way they steer.
      const steer = move.controls.steer || 0;
      if (Math.abs(steer) > .5) k.bumpVelocityX = Math.sign(steer) * STEER_PUSH;
      a.notice = 'RELEASE GAS · REVERSE TO CLEAR';
      a.noticeTime = 1.3;
    }
    const dist = k.s - oldS;
    if (dist <= 0) return;
    if (!k.stunRemaining && k.y < 1.4) {
      const pads = track.pads || [];
      for (let i = 0; i < pads.length; i++) {
        const p = pads[i];
        if (crossed(p, oldS, dist, k.x)) grantBoost(a.boost, p.tier === 2 ? 2.2 : 1.35, p.tier);
      }
    }
    // Floating item boxes in a Sky Lane draw from the same seeded roulette.
    if (k.flying && state.mode !== 'trial' && a.finish == null && !a.roulette && (hasItemRoom(a) || a.unlimited)) {
      if (grabSkyBox(track.sky, track.length, k)) {
        if (!a.unlimited) startPickup(a, state.actors, state.elapsed, rng.nextFloat);
        state.events.push({ type: 'skyBox', seat: a.id });
      }
    }
    if (k.y < 2.5 && state.mode !== 'trial' && a.finish == null && !a.roulette && (hasItemRoom(a) || a.unlimited)) {
      // Only the pickups on the stretch of road covered this tick, lowest array position first,
      // each put through the same exact test a full scan would use.
      const pickups = track.pickups || [];
      const near = itemsAhead(pickupIndex, oldS, dist);
      const found = pickupIndex.found;
      for (let j = 0; j < near; j++) {
        const i = found[j];
        const p = pickups[i];
        if (!p.hidden && crossed(p, oldS, dist, k.x)) {
          if (!a.unlimited) startPickup(a, state.actors, state.elapsed, rng.nextFloat);
          p.hidden = true;
          p.readyAt = state.elapsed + 1.8;
          state.events.push({ type: 'pickup', seat: a.id, pickupIndex: i });
          break;
        }
      }
    }
    if (track.switchTrigger && crossed(track.switchTrigger, oldS, dist, k.x)) track.triggerSwitch();
  }

  function driveActor(a, controls, dt, move) {
    const k = a.kart;
    const old = k.s;
    move.oldX = k.x; move.oldY = k.y;
    const road = track.sampleInto ? track.sampleInto(old, k.x, roadScratch) : Object.assign(roadScratch, track.sample(old, k.x));
    road.heightAt = heightAt;
    road.widthAt = track.widthAt;
    road.edgeAt = track.edgeAt;
    road.edgesAt = track.edgesAt;
    road.dropAt = track.dropAt;
    road.length = track.length;
    const wasFalling = !!k.fall;
    if (k.grounded) {
      const { halfTrack, front, rear } = chassisContactMetrics(k);
      road.bank = atan2(heightAt(old, k.x + halfTrack) - heightAt(old, k.x - halfTrack), 2 * halfTrack);
      const rise = heightAt(old + front, k.x) - heightAt(old - rear, k.x);
      road.grade = rise / ((front + rear) * Math.max(0.55, 1 - k.x * road.curvature));
    }
    road.crossedRamp = crossedRamp;
    road.sky = track.sky;
    stepKart(k, controls, road, a.boost, dt);
    if (k.fall && !wasFalling) {
      Object.assign(a.boost, createBoost(a.boost.gain));
      play.withdraw(a);
    }
    move.a = a;
    move.recovering = wasFalling || !!k.fall;
    if (move.recovering) return;
    stepBoost(a.boost, k, controls, dt);
    // No copy of the controls: each seat's are its own object for the whole tick (see
    // resolveSeatControls and the gameplay core's decide), and nothing here writes to them.
    move.controls = controls;
    move.old = old;
    move.s = k.s;
    move.x = k.x;
  }

  function resolveSeatControls(a, seatInputs) {
    if (a.kart.fall) return {};
    const provided = seatInputs ? seatInputs[a.id] : undefined;
    if (a.kind === 'ai' && provided === undefined) {
      return play.decide(a, state.player, SIM_DT);
    }
    if (provided && typeof provided.tick === 'number' && typeof provided.buttons === 'number') {
      return intentFrameToControls(provided, controlScratch[a.id] || (controlScratch[a.id] = {}));
    }
    return provided || {};
  }

  function evaluateRaceDone() {
    if (state.mode === 'test' || state.done) return;
    if (finishRule === 'primary') {
      // A world with no player (no actors) is not finished just because nobody is in it.
      if (state.player && state.player.finish !== null) state.done = true;
      return;
    }
    // The epsilon absorbs the rounding of a clock built by adding 1/60 per tick.
    if (timeLimitSeconds != null && state.elapsed >= timeLimitSeconds - 1e-6) {
      state.done = true;
      return;
    }
    const actors = state.actors;
    let humansOnly = false;
    if (finishRule === 'all_humans') {
      for (let i = 0; i < actors.length && !humansOnly; i++) humansOnly = actors[i].isHuman;
    }
    let allFinished = true;
    for (let i = 0; i < actors.length && allFinished; i++) {
      if (humansOnly && !actors[i].isHuman && !actors[i].awaited) continue;
      allFinished = actors[i].finish !== null;
    }
    if (allFinished) {
      state.done = true;
      return;
    }
    if (state.firstFinishAt !== null && state.elapsed - state.firstFinishAt >= finishGraceSeconds) {
      state.done = true;
    }
  }

  // Runs inside play.update once kart-to-kart contacts are settled: ramps, pads, pickups,
  // hazards, item use and the finish line for every kart that drove this tick.
  function afterContacts() {
    const dt = stepDt;
    const line = track.length * laps;
    for (let i = 0; i < moves.length; i++) {
      const move = moves[i];
      if (move.recovering) continue;
      const a = move.a;
      const controls = move.controls;
      const old = move.old;
      const s = move.s;
      const x = move.x;
      const k = a.kart;
      if (k.s > s && k.grounded) {
        const ramp = crossedRamp(s, x, k.s, k.x);
        if (ramp) launchFromRamp(k, ramp, controls, controls.steer || 0);
      }
      if (k.kartImpact > 3 || k.wallImpact > 0.15) {
        state.events.push({ type: 'bump', seat: a.id });
      }
      features(a, move, dt, hazardsOn);
      if (a.car === 'barrage' && state.mode !== 'trial' && (controls.blasters || controls.blastersPressed)) {
        play.fireBlasters(a);
      }
      if (controls.itemSwapPressed && state.mode !== 'trial') swapItems(a);
      if (controls.itemPressed && state.mode !== 'trial') {
        play.use(a, a.held, state.actors, controls.itemBackward ?? (controls.brake > 0.25 || controls.reverse > 0.5));
      }
      if (state.mode !== 'test' && a.finish === null && old < line && k.s >= line) {
        a.finish = state.elapsed - (dt * (k.s - line)) / (k.s - old);
        a.finishUs = Math.round(a.finish * 1e6);
        if (state.firstFinishAt === null) state.firstFinishAt = a.finish;
        state.events.push({ type: 'finish', seat: a.id, finish: a.finish, finishUs: a.finishUs });
      }
    }
  }

  function step(seatInputs = {}, dt = SIM_DT) {
    state.events.length = 0;
    if (state.done) return state.events;
    // stepKart never moves a kart more than MAX_STEP_DT at once. Cap dt here too so the race
    // clock, countdown, boosts and fixtures advance exactly as far as the karts do.
    if (dt > MAX_STEP_DT) dt = MAX_STEP_DT;
    const currentTick = state.tick++;

    if (state.countdown > 0) {
      for (let i = 0; i < state.actors.length; i++) {
        const a = state.actors[i];
        if (a.kind === 'ai' && seatInputs[a.id] === undefined) {
          updateRevs(a.boost, state.countdown < 0.52 + a.id * 0.027 ? 1 : 0, dt);
        } else {
          const c = resolveSeatControls(a, seatInputs);
          updateRevs(a.boost, c.throttle || 0, dt);
        }
      }
      state.countdown = state.countdown <= dt + 1e-9 ? 0 : state.countdown - dt;
      if (Math.ceil(state.countdown) < state.beep) {
        state.beep = Math.ceil(state.countdown);
        state.events.push({ type: 'tone', name: state.beep ? 'count' : 'go', tick: currentTick });
      }
      if (state.countdown === 0) {
        for (let i = 0; i < state.actors.length; i++) gradeLaunch(state.actors[i].boost);
      }
      return state.events;
    }

    state.elapsed += dt;
    const pickups = track.pickups || [];
    for (let i = 0; i < pickups.length; i++) {
      if (pickups[i].hidden && state.elapsed >= pickups[i].readyAt) pickups[i].hidden = false;
    }

    // Track fixtures follow the leading active lap so loading doors open for the front-runner in MP too.
    // Test Drive is the exception: its lap counter wraps and the player chose which lap to
    // practise, so there the fixtures follow the player and rivals cannot shut the door.
    let maxS = state.player ? (state.player.kart.fall?.exitS ?? state.player.kart.s) : 0;
    if (state.mode !== 'test') {
      for (let i = 0; i < state.actors.length; i++) {
        const s = state.actors[i].kart.fall?.exitS ?? state.actors[i].kart.s;
        if (s > maxS) maxS = s;
      }
    }
    const leadLap = state.mode === 'test'
      ? 1 + mod(Math.floor(maxS / track.length), laps)
      : Math.max(1, Math.min(laps, Math.floor(maxS / track.length) + 1));
    track.update(state.elapsed, dt, maxS, leadLap);

    const actors = state.actors;
    for (let i = 0; i < actors.length; i++) oldPips[i] = actors[i].boost.pips;
    for (let i = 0; i < actors.length; i++) {
      const a = actors[i];
      driveActor(a, resolveSeatControls(a, seatInputs), dt, moves[i] || (moves[i] = { a: null, controls: null, old: 0, s: 0, x: 0, recovering: false }));
    }
    moves.length = actors.length;
    stepDt = dt;
    play.update(dt, state.actors, afterContacts);

    for (let i = 0; i < state.actors.length; i++) {
      const actor = state.actors[i];
      settlePickup(actor, state.elapsed);
      if (actor.boost.pips > oldPips[i]) state.events.push({ type: 'boost', seat: actor.id });
    }

    if (state.player) {
      const k = state.player.kart;
      const raceS = k.fall?.exitS ?? k.s;
      const f = track.sampleInto ? track.sampleInto(raceS, k.x, sampleScratch) : track.sample(raceS, k.x);
      state.lap = state.mode === 'test'
        ? 1 + mod(Math.floor(raceS / track.length), laps)
        : Math.max(1, Math.min(laps, Math.floor(raceS / track.length) + 1));
      if ((state.mode === 'test' || k.s >= 0) && f.section !== state.sector) {
        state.sector = f.section;
      }
    }

    evaluateRaceDone();
    return state.events;
  }

  function progressOf(a) {
    return a.kart.fall?.exitS ?? a.kart.s;
  }

  function positionOf(seatId = 0) {
    const me = state.actors[seatId] ?? state.player;
    if (!me) return 1;
    let ahead = 0;
    const myS = progressOf(me);
    for (let i = 0; i < state.actors.length; i++) {
      const other = state.actors[i];
      if (other === me) continue;
      // Same order as `standings()`: equal progress (karts side by side on the grid) is
      // broken by id, so two karts never share a place.
      if (other.finish !== null) {
        if (me.finish === null || other.finishUs < me.finishUs || (other.finishUs === me.finishUs && other.id < me.id)) ahead++;
      } else if (me.finish === null) {
        const otherS = progressOf(other);
        if (otherS > myS || (otherS === myS && other.id < me.id)) ahead++;
      }
    }
    return 1 + ahead;
  }

  function standings() {
    return state.actors
      .slice()
      .sort((a, b) => {
        if (a.finish !== null && b.finish !== null) return a.finishUs - b.finishUs || a.id - b.id;
        if (a.finish !== null) return -1;
        if (b.finish !== null) return 1;
        return progressOf(b) - progressOf(a) || a.id - b.id;
      })
      .map((a, index) => ({
        place: index + 1,
        seat: a.id,
        car: a.car,
        driver: a.driver,
        kind: a.kind,
        s: progressOf(a),
        finish: a.finish,
        finishUs: a.finishUs,
      }));
  }

  // `deferReset` builds the world without starting a race, for a caller that owns a track and
  // gameplay object which are not ready to reset yet. Call `reset` before the first `step`.
  if (options.deferReset !== true) reset(options);

  return {
    course,
    track,
    play,
    rng,
    state,
    reset,
    step,
    positionOf,
    standings,
    setRaceLaps(count) {
      laps = count === 4 ? 4 : 3;
      state.laps = laps;
    },
  };
}
