// Ambience (docs/audio/SOUND_ARCHITECTURE.md §12.3, SOUND_MAP §11): one bed per circuit (Seven Wonders: one per
// district, cross-faded on district change; Ceiba Run: the Orchid Falls tunnel), the grandstand crowd on 01–03,
// a few spatial emitters, and the flight filter. Beds fade in when the race starts and fade out on leaving.
//
// Missing files are normal: nothing is started for a trigger without an indexed file, and a bed change to a
// place whose bed has no file keeps the bed that is playing (never silent while one exists). Runtime only;
// reads the race through the frame and never writes sim objects. update() allocates nothing per frame: the
// trigger strings are built once, the tunnel span once per race, and file checks are cached.

/** Track 09's twelve sectors, by wonder. */
export const DISTRICTS = Object.freeze(['rome', 'rome', 'petra', 'petra', 'agra', 'greatwall', 'greatwall',
  'machupicchu', 'machupicchu', 'chichenitza', 'rio', 'rio']);

/** Orchid Falls tunnel on track 08, as orchidTunnelSpan() in src/orchid-waterfall.js (sector 9, 34–68 %). */
export function orchidTunnel(sections) {
  const shelf = sections?.[9];
  if (!shelf) return null;
  const length = shelf.end - shelf.start;
  return { start: shelf.start + length * 0.34, end: shelf.start + length * 0.68 };
}

const DISTRICT_TRIGGERS = Object.freeze(DISTRICTS.map((d) => 'amb.track09.district.' + d));
const BED_TRIGGERS = Object.freeze(Object.fromEntries(['01', '02', '03', '04', '05', '06', '07', '08']
  .map((n) => ['track' + n, `amb.track${n}.bed`])));
const TUNNEL = 'amb.track08.tunnel';

/** bedTriggerAt with the tunnel span already worked out (no allocation). */
function bedAt(trackId, sector, lapS, tunnel) {
  if (trackId === 'track09') return DISTRICT_TRIGGERS[sector] ?? DISTRICT_TRIGGERS[0];
  if (trackId === 'track08' && tunnel && lapS >= tunnel.start && lapS <= tunnel.end) return TUNNEL;
  return Object.hasOwn(BED_TRIGGERS, trackId) ? BED_TRIGGERS[trackId] : '';
}

/** The bed trigger for a place on a circuit. lapS is the distance into the lap. */
export function bedTriggerAt(trackId, sector = 0, lapS = 0, sections = null) {
  return bedAt(trackId, sector, lapS, trackId === 'track08' ? orchidTunnel(sections) : null);
}

// Grandstands line the start straight on 01–03 (src/track.js: s 31–139, about 29.5 m left of centre).
const STAND = { from: 31, to: 139, step: 9, x: -29.5, y: 3 };
const CROWD_CIRCUITS = new Set(['track01', 'track02', 'track03']);
// Ceiba Run's twin falls (src/track08-art.js: [sector, u, side, size], lateral side·(size·45+22)).
const FALLS_08 = [[0, 0.50, 1, 1.32], [8, 0.38, -1, 2.25], [10, 0.77, 1, 1.12]];

/** Every trigger this module can play (for the coverage test). */
export const AMBIENCE_TRIGGERS = Object.freeze([
  ...['01', '02', '03', '04', '05', '06', '07', '08'].map((n) => `amb.track${n}.bed`),
  ...[...new Set(DISTRICTS)].map((d) => `amb.track09.district.${d}`),
  'amb.track08.tunnel', 'amb.crowd.grandstand', 'amb.crowd.cheer', 'amb.crowd.finish',
  'amb.track01.drum', 'amb.track08.waterfall', 'amb.track07.gulls', 'amb.track09.rio.gulls', 'amb.track04.bells',
]);

const BED_FADE_IN_TC = 0.6;     // ≈ 2 s to full
const DISTRICT_XFADE = 3;
const TUNNEL_XFADE = 0.8;
const LEAVE_FADE = 1.5;
const CHEER_NEAR = 40, CHEER_RESET = 60, CHEER_COOLDOWN = 6;
const EMITTER_ON = 260, EMITTER_OFF = 300;

const rand = (a, b) => a + Math.random() * (b - a);
const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);

export function createAmbienceSystem(core) {
  if (!core?.ctx || typeof core.loop !== 'function') return {};
  // The asset index does not change while the game runs: ask once per trigger.
  const known = new Map();
  const has = (trigger) => {
    let v = known.get(trigger);
    if (v === undefined) {
      try { v = core.has ? core.has(trigger) !== false : true; } catch { v = false; }
      known.set(trigger, v);
    }
    return v;
  };

  let setup = null;
  let trackId = '';
  let started = false;
  let bed = null, bedTrigger = '';
  let crowd = null, crowdDb = 0;
  let drum = null, drumBase = null;
  let falls = [];                 // {at, loop|null}
  let stand = [];                 // grandstand sample points
  let flight = false;
  let tunnel = null;              // Orchid Falls span on track08, once per race
  const near = { at: null, d: Infinity };
  let finished = false;
  let cheerAt = -Infinity, cheerLatched = false;
  let nextGulls = Infinity, nextBells = Infinity;

  function sample(track, s, x, lift = 0) {
    try {
      const p = track.sampleInto(s, x).position;
      return { x: p.x, y: p.y + lift, z: p.z };
    } catch { return null; }
  }

  function prepare(track) {
    stand = []; falls = []; drumBase = null;
    tunnel = track?.id === 'track08' ? orchidTunnel(track.sections) : null;
    if (!track?.sampleInto) return;
    if (CROWD_CIRCUITS.has(track.id)) {
      for (let s = STAND.from; s <= STAND.to; s += STAND.step) {
        const p = sample(track, s, STAND.x, STAND.y);
        if (p) stand.push(p);
      }
    }
    if (track.id === 'track01') {
      const d = track.hazards?.find?.((h) => h.type === 'rollingDrum');
      if (d) {
        const c = sample(track, d.s, 0, 2.3);
        const r = sample(track, d.s, 1, 2.3);
        if (c && r) drumBase = { c, r: { x: r.x - c.x, y: 0, z: r.z - c.z } };
      }
    }
    if (track.id === 'track08' && track.sections?.length > 10) {
      for (const [i, u, side, size] of FALLS_08) {
        const sec = track.sections[i];
        const p = sample(track, sec.start + (sec.end - sec.start) * u, side * (size * 45 + 22), 15);
        if (p) falls.push({ at: p, loop: null });
      }
    }
  }

  function stopAll(fadeS) {
    for (const h of [bed, crowd, drum, ...falls.map((f) => f.loop)]) { try { h?.stop(fadeS); } catch { /* gone */ } }
    bed = crowd = drum = null;
    bedTrigger = '';
    for (const f of falls) f.loop = null;
    if (flight) { flight = false; core.mixer?.modifier?.('flight', false); }
    started = false;
  }

  /** Start the bed on a trigger that has a file (fading in over tc), or cross-fade to it. */
  function bedTo(want, fadeS, tc) {
    if (!want || want === bedTrigger || !has(want)) return;
    if (!bed) {
      bed = core.loop(want, { gainDb: -40 });
      bed.setGain(0, tc);
    } else {
      bed.swap(want, fadeS);
    }
    bedTrigger = want;
  }

  function start(frame) {
    started = true;
    bedTo(bedAt(trackId, frame.view?.sector ?? 0, lapS(frame), tunnel), 0, BED_FADE_IN_TC);
    if (stand.length && has('amb.crowd.grandstand')) {
      crowd = core.loop('amb.crowd.grandstand', { local: false, preset: 'world', at: stand[0], gainDb: -40 });
      crowd.setGain(0, BED_FADE_IN_TC);
      crowdDb = 0;
    }
    if (drumBase && has('amb.track01.drum')) drum = core.loop('amb.track01.drum', { local: false, preset: 'world', at: drumBase.c });
    const t = frame.elapsed ?? 0;
    nextGulls = trackId === 'track07' || trackId === 'track09' ? t + rand(8, 20) : Infinity;
    nextBells = trackId === 'track04' ? t + rand(10, 30) : Infinity;
  }

  function lapS(frame) {
    const s = frame.local?.kart?.s ?? 0;
    const len = setup?.track?.length ?? 0;
    return len > 0 ? ((s % len) + len) % len : s;
  }

  function nearestStand(p) {
    let best = null, bestD = Infinity;
    for (let i = 0; i < stand.length; i++) { const d = dist(p, stand[i]); if (d < bestD) { bestD = d; best = stand[i]; } }
    near.at = best;
    near.d = bestD;
    return near;
  }

  function finishRoar() {
    if (finished) return;
    finished = true;
    if (CROWD_CIRCUITS.has(trackId)) core.play?.('amb.crowd.finish', { local: true });
  }

  return {
    race(s = {}) {
      stopAll(0.3);
      known.clear();
      setup = s;
      trackId = s.track?.id ?? '';
      finished = false;
      cheerAt = -Infinity; cheerLatched = false;
      prepare(s.track);
    },

    menu() {
      stopAll(LEAVE_FADE);
      setup = null;
      trackId = '';
    },

    events(list, frame) {
      if (!setup || !list?.length) return;
      const seat = frame?.localSeat ?? 0;
      for (const ev of list) if (ev?.type === 'finish' && ev.seat === seat && !ev.cancelled) finishRoar();
    },

    update(frame) {
      if (!setup || !frame) return;
      if (!started) start(frame);
      const k = frame.local?.kart;
      if (!frame.online && frame.local && frame.local.finish != null) finishRoar();

      // Bed: Seven Wonders districts by sector (3 s), the Orchid Falls tunnel by distance (.8 s). A place whose
      // bed has no file keeps the current bed; a first bed that turns up mid-race fades in over the cross-fade.
      const want = bedAt(trackId, frame.view?.sector ?? 0, lapS(frame), tunnel);
      if (want !== bedTrigger) {
        const fade = want === TUNNEL || bedTrigger === TUNNEL ? TUNNEL_XFADE : DISTRICT_XFADE;
        bedTo(want, fade, fade / 3);
      }

      // Flight: ambience muffled while the local kart flies.
      const flying = !!k?.flying;
      if (flying !== flight) { flight = flying; core.mixer?.modifier?.('flight', flying); }

      const ear = frame.camera?.position;
      if (!ear) return;

      // Grandstand crowd: follows the nearest stand; louder in a close battle and on the final push.
      if (stand.length) {
        nearestStand(ear);
        if (crowd && near.at) {
          crowd.setPosition(near.at.x, near.at.y, near.at.z);
          const db = (frame.battleSeat >= 0 ? 3 : 0) + (frame.lastSector ? 6 : 0);
          if (db !== crowdDb) { crowdDb = db; crowd.setGain(db, 0.4); }
        }
        const t = frame.elapsed ?? 0;
        if (near.d > CHEER_RESET) cheerLatched = false;
        else if (!cheerLatched && near.d < CHEER_NEAR && frame.countdown <= 0 && !frame.done && t - cheerAt >= CHEER_COOLDOWN) {
          cheerLatched = true;
          cheerAt = t;
          core.play?.('amb.crowd.cheer', { local: false, preset: 'world', at: near.at });
        }
      }

      // Test Track's rolling drum swings across the road.
      if (drum && drumBase) {
        const x = setup.track.getFixtureState?.()?.drumX ?? 0;
        drum.setPosition(drumBase.c.x + drumBase.r.x * x, drumBase.c.y, drumBase.c.z + drumBase.r.z * x);
      }

      // Ceiba Run waterfalls: loops only while the listener is within reach.
      for (let i = 0; i < falls.length; i++) {
        const f = falls[i];
        const d = dist(ear, f.at);
        if (!f.loop && d < EMITTER_ON && has('amb.track08.waterfall')) {
          f.loop = core.loop('amb.track08.waterfall', { local: false, preset: 'world', at: f.at, gainDb: -30 });
          f.loop.setGain(0, 0.5);
        } else if (f.loop && d > EMITTER_OFF) {
          f.loop.stop(1);
          f.loop = null;
        }
      }

      // Gulls over the harbour and Rio; distant abbey bells on Crown & Cloister.
      const t = frame.elapsed ?? 0;
      if (t >= nextGulls) {
        nextGulls = t + rand(8, 20);
        const rio = trackId === 'track09';
        if (!rio || DISTRICTS[frame.view?.sector ?? 0] === 'rio') {
          const a = Math.random() * Math.PI * 2, r = rand(25, 50);
          core.play?.(rio ? 'amb.track09.rio.gulls' : 'amb.track07.gulls',
            { local: false, preset: 'world', at: { x: ear.x + Math.cos(a) * r, y: ear.y + 18, z: ear.z + Math.sin(a) * r } });
        }
      }
      if (t >= nextBells) {
        nextBells = t + rand(40, 70);
        core.play?.('amb.track04.bells', { local: true, gainDb: -6 });
      }
    },

    dispose() {
      stopAll(0);
      setup = null;
    },

    debug() {
      return { trackId, started, bed: bedTrigger, crowd: !!crowd, drum: !!drum, falls: falls.filter((f) => f.loop).length, flight };
    },
  };
}
