// Music glue (docs/audio/SOUND_ARCHITECTURE.md §12): frame → battle detector + director → player and mixer.
// Writes frame.battleSeat for the engines (battle focus) and race-sfx (louder position stings).
// Runtime only; never writes sim objects. update() allocates nothing on a frame without music commands.
//
// Every director state change is logged as { t, from, to, reason }: through core.logTransition when the
// facade has it, else (with ?audiolog=1) into window.__audioLog (AUDIO_SPEC §9).

import { createBattleDetector } from './battle.js';
import { createMusicDirector, loopGrid } from './music-director.js';
import { createMusicPlayer } from './music-player.js';
import { assetUrl, audioLogOn, pickCodec } from './env.js';
import { filesFor } from './manifest.js';
import { songBars, songIdFor } from '../race-music.js';

const NO_ACTORS = Object.freeze([]);
const STINGER_STOP_MS = 300;   // a result stinger still ringing when the next race is set up
const SUSPENDED_POLL_MS = 250; // results timer re-check while the context clock is stopped
const LOG_CAP = 500;

export function createMusicSystem(core) {
  const ctx = core?.ctx ?? null;
  if (!ctx || !core.mixer) return {};
  const now = () => (core.now ? core.now() : ctx.currentTime);
  const log = (msg, data) => { try { core.log?.(msg, data); } catch { /* logging never breaks audio */ } };
  const entryOf = (id) => core.manifest?.byId?.get?.(id) ?? null;

  const bufferDuration = (id) => {
    try { return core.loader?.buffer?.(id)?.duration ?? null; } catch { return null; }
  };

  function meta(id) {
    const e = entryOf(id);
    if (!e) return null;
    let durationS = null;
    let loopS = 0;
    if (e.kind === 'stinger') durationS = bufferDuration(id) ?? e.source?.settings?.duration_seconds ?? null;
    // The real loop length is the bar grid's source of truth (§9): the loaded element or decoded buffer.
    if (e.kind === 'layer') loopS = bufferDuration(id) ?? 0;
    else if (e.kind === 'song') loopS = player?.loopLength(id) ?? 0;
    return { bpm: e.bpm, beatsPerBar: e.beatsPerBar, bars: e.bars ?? (songBars(id) || undefined), kind: e.kind, durationS, loopS };
  }

  function urls(id) {
    if (core.muted) return [];
    if (typeof core.urls === 'function') return core.urls(id);
    if (typeof core.loader?.urls === 'function') return core.loader.urls(id);
    const e = entryOf(id);
    return e ? filesFor(e, pickCodec(), core.manifest.assetFiles).map(assetUrl) : [];
  }

  const lowMemory = !!core.lowPower || (globalThis.navigator?.deviceMemory ?? 8) <= 4;
  let player = null;
  player = createMusicPlayer({
    ctx,
    decodeSongs: !lowMemory,
    fetchImpl: typeof core.fetch === 'function' ? core.fetch : null,
    grid: (id, lenS) => loopGrid(meta(id), lenS),
    songInput: core.mixer.input('music.song'),
    layerInput: core.mixer.input('music.layer'),
    urls,
    buffer: (id) => {
      try { return core.loader?.buffer?.(id) ?? null; } catch { return null; }
    },
    want: (id) => {
      try { if (!core.muted && core.loader?.status?.(id) === 'idle') core.loader.want([id], 'race'); } catch { /* best effort */ }
    },
    log,
  });
  function logTransition(from, to, reason) {
    const entry = { t: now(), from, to, reason };
    log('music ' + from + ' → ' + to, reason);
    try {
      if (typeof core.audiolog === 'function') { core.audiolog(from, to, reason); return; }
      if (typeof core.logTransition === 'function') { core.logTransition(entry); return; }
      if (!audioLogOn()) return;
      const w = globalThis.window ?? globalThis;
      const list = Array.isArray(w.__audioLog) ? w.__audioLog : (w.__audioLog = []);
      list.push({ ...entry, source: 'music' });
      if (list.length > LOG_CAP) list.splice(0, list.length - LOG_CAP);
    } catch { /* logging never breaks audio */ }
  }

  const director = createMusicDirector({ meta, position: (slot) => player.position(slot), onState: logTransition });
  const battle = createBattleDetector();
  const rivals = [];            // reused rival records (one per seat, never reallocated per frame)
  const rivalPool = [];
  const battleIn = { localS: 0, rivals, finalLap: false, position: 0, racing: false };
  const frameIn = { now: 0, countdown: 0, finalLap: false, lastSector: false, done: false, waiting: false, battle: false };
  const stingers = [];          // stinger handles from core.play, so a restart can fade them
  let setup = null;
  let finished = false;
  let timer = 0;

  function blockedNow(o) {
    const m = core.mixer;
    if (core.muted || o?.muted || o?.frozen || o?.hidden) return true;
    return m && 'shouldRun' in m ? !m.shouldRun : false;
  }

  function run(c) {
    switch (c.cmd) {
      case 'filter': core.mixer.musicFilter?.(c.hz, c.tcS); break;
      case 'presence': core.mixer.musicPresence?.(c.on, c.fadeS); break;
      case 'modifier': core.mixer.modifier?.(c.name, c.on); break;
      case 'duck': core.mixer.duck?.(c.id, c.levels, { attack: c.attack, hold: c.hold, release: c.release }); break;
      case 'stinger': {
        const h = core.play?.(c.trigger, { local: true, when: c.at });
        if (h) keepStinger(h);
        break;
      }
      case 'sfx':
        core.play?.(c.trigger, { local: true, when: c.at });
        break;
      default: player.run(c);
    }
  }

  function keepStinger(h) {
    const t = now();
    // Forget the ones that are long over (no stinger is longer than ~8 s).
    for (let i = stingers.length - 1; i >= 0; i--) if (!(stingers[i].startedAt > t - 15)) stingers.splice(i, 1);
    stingers.push(h);
  }
  function stopStingers() {
    for (const h of stingers) { try { h.stop?.(STINGER_STOP_MS); } catch { /* ended */ } }
    stingers.length = 0;
  }

  function flush() {
    const cmds = director.drain();
    for (let i = 0; i < cmds.length; i++) {
      const c = cmds[i];
      try { run(c); } catch (err) { log('music command failed', { cmd: c.cmd, err: String(err) }); }
    }
    arm();
  }

  // Timed transitions (results → menu theme, held stingers) also run in menus, where there is no race frame.
  // The director's clock is the context clock, which stops while suspended (muted, hidden, frozen): then the
  // timer re-checks slowly instead of spinning, and overlay() re-arms it when the clock runs again.
  let armedFor = Infinity;
  function arm() {
    const due = director.nextDue();
    if (due === armedFor && timer) return;
    clearTimeout(timer);
    timer = 0;
    armedFor = due;
    if (!Number.isFinite(due)) return;
    const wait = Math.max(0, (due - now()) * 1000) + 5;
    timer = setTimeout(() => {
      timer = 0;
      armedFor = Infinity;
      try { director.advance(now()); flush(); } catch (err) { log('music advance failed', String(err)); }
    }, ctx.state === 'running' ? wait : Math.max(SUSPENDED_POLL_MS, wait));
  }

  function finishLine() {
    if (finished) return;
    finished = true;
    director.finishLine(now());
  }

  return {
    menu() {
      setup = null;
      finished = false;
      battle.reset();
      player.setBlocked(blockedNow());
      player.prime();
      director.menu(now());
      flush();
      player.release(); // the decoded race song goes once its fade is over
    },

    race(s = {}) {
      setup = s;
      finished = false;
      battle.reset();
      stopStingers();
      player.setBlocked(blockedNow());
      player.prime();
      director.race({ trackId: s.track?.id ?? '', songId: songIdFor(s.track?.id ?? ''), mode: s.mode ?? 'race', online: !!s.online }, now());
      flush();
    },

    overlay(o = {}) {
      player.setBlocked(blockedNow(o));
      player.prime();
      director.overlay({ paused: !!o.paused, onlineMenu: !!o.onlineMenu, panel: !!o.panel });
      armedFor = Infinity; // the clock may run again: re-arm the timer at its real distance
      flush();
    },

    events(list, frame) {
      if (!setup || !list?.length) return;
      const seat = frame?.localSeat ?? setup.runner?.localSeat ?? 0;
      for (const ev of list) if (ev?.type === 'finish' && ev.seat === seat && !ev.cancelled) finishLine();
    },

    update(frame) {
      if (!setup || !frame) return;
      const t = now();
      const local = frame.local;
      const k = local?.kart;
      // Offline the local finish is final the moment it is set; online it waits for the 'finish' event.
      if (!frame.online && local && local.finish != null) finishLine();

      let fight = false;
      if (k) {
        rivals.length = 0;
        const actors = frame.actors ?? NO_ACTORS;
        for (let i = 0; i < actors.length; i++) {
          const a = actors[i];
          const seat = a?.id ?? i;
          if (!a?.kart || seat === frame.localSeat) continue;
          const r = rivalPool[rivals.length] ?? (rivalPool[rivals.length] = { seat: 0, s: 0, out: false });
          r.seat = seat; r.s = a.kart.s; r.out = a.finish != null || !!a.kart.fall;
          rivals.push(r);
        }
        battleIn.localS = k.s;
        battleIn.finalLap = frame.finalLap;
        battleIn.position = frame.view?.position ?? 0;
        battleIn.racing = !frame.done && frame.countdown <= 0 && frame.mode !== 'test' && local.finish == null;
        const b = battle.update(frame.dt ?? 0, battleIn);
        fight = b.on;
        frame.battleSeat = b.on ? b.seat : -1;
      }

      frameIn.now = t;
      frameIn.countdown = frame.countdown ?? 0;
      frameIn.finalLap = !!frame.finalLap;
      frameIn.lastSector = !!frame.lastSector;
      frameIn.done = !!frame.done;
      frameIn.waiting = !!frame.online && setup.runner?.phase === 'waiting';
      frameIn.battle = fight;
      director.frame(frameIn);
      player.tick();
      flush();
    },

    result(r = {}) {
      director.result(r, now());
      flush();
    },

    story(id) {
      director.story(id, now());
      flush();
    },

    dispose() {
      clearTimeout(timer);
      timer = 0;
      stingers.length = 0;
      player.dispose();
    },

    debug() {
      return { ...director.debug(), player: player.debug(), battleSeat: battle.seat };
    },

    get state() { return director.state; },
  };
}
