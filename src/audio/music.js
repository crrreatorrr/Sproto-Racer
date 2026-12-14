// Music glue (docs/audio/SOUND_ARCHITECTURE.md §12): frame → battle detector + director → player and mixer.
// Writes frame.battleSeat for the engines (battle focus) and race-sfx (louder position stings).
// Runtime only; never writes sim objects.

import { createBattleDetector } from './battle.js';
import { createMusicDirector } from './music-director.js';
import { createMusicPlayer } from './music-player.js';
import { assetUrl, pickCodec } from './env.js';
import { filesFor } from './manifest.js';
import { songIdFor } from '../race-music.js';

export function createMusicSystem(core) {
  const ctx = core?.ctx ?? null;
  if (!ctx || !core.mixer) return {};
  const now = () => (core.now ? core.now() : ctx.currentTime);
  const log = (msg, data) => { try { core.log?.(msg, data); } catch { /* logging never breaks audio */ } };
  const entryOf = (id) => core.manifest?.byId?.get?.(id) ?? null;

  function meta(id) {
    const e = entryOf(id);
    if (!e) return null;
    let durationS = null;
    if (e.kind === 'stinger') {
      try { durationS = core.loader?.buffer?.(id)?.duration ?? null; } catch { durationS = null; }
      durationS ??= e.source?.settings?.duration_seconds ?? null;
    }
    return { bpm: e.bpm, beatsPerBar: e.beatsPerBar, bars: e.bars, kind: e.kind, durationS };
  }

  function urls(id) {
    if (core.muted) return [];
    if (typeof core.urls === 'function') return core.urls(id);
    if (typeof core.loader?.urls === 'function') return core.loader.urls(id);
    const e = entryOf(id);
    return e ? filesFor(e, pickCodec(), core.manifest.assetFiles).map(assetUrl) : [];
  }

  const player = createMusicPlayer({
    ctx,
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
  const director = createMusicDirector({ meta, position: (slot) => player.position(slot) });
  const battle = createBattleDetector();
  const rivals = [];
  let setup = null;
  let finished = false;
  let timer = 0;
  let lastState = '';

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
      case 'stinger':
      case 'sfx':
        core.play?.(c.trigger, { local: true, when: c.at });
        break;
      default: player.run(c);
    }
  }

  function flush() {
    for (const c of director.drain()) {
      try { run(c); } catch (err) { log('music command failed', { cmd: c.cmd, err: String(err) }); }
    }
    if (director.state !== lastState) { lastState = director.state; log('music ' + lastState); }
    arm();
  }

  // Timed transitions (results → menu theme) also run in menus, where there is no race frame.
  function arm() {
    clearTimeout(timer);
    const due = director.nextDue();
    if (!Number.isFinite(due)) return;
    timer = setTimeout(() => {
      try { director.advance(now()); flush(); } catch (err) { log('music advance failed', String(err)); }
    }, Math.max(0, (due - now()) * 1000) + 5);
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
    },

    race(s = {}) {
      setup = s;
      finished = false;
      battle.reset();
      player.setBlocked(blockedNow());
      player.prime();
      director.race({ trackId: s.track?.id ?? '', songId: songIdFor(s.track?.id ?? ''), mode: s.mode ?? 'race', online: !!s.online }, now());
      flush();
    },

    overlay(o = {}) {
      player.setBlocked(blockedNow(o));
      player.prime();
      director.overlay({ paused: !!o.paused, onlineMenu: !!o.onlineMenu, panel: !!o.panel });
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
        const actors = frame.actors ?? [];
        for (let i = 0; i < actors.length; i++) {
          const a = actors[i];
          const seat = a?.id ?? i;
          if (!a?.kart || seat === frame.localSeat) continue;
          rivals.push({ seat, s: a.kart.s, out: a.finish != null || !!a.kart.fall });
        }
        const racing = !frame.done && frame.countdown <= 0 && frame.mode !== 'test' && local.finish == null;
        const b = battle.update(frame.dt ?? 0, { localS: k.s, rivals, finalLap: frame.finalLap,
          position: frame.view?.position ?? 0, racing });
        fight = b.on;
        frame.battleSeat = b.on ? b.seat : -1;
      }

      director.frame({ now: t, countdown: frame.countdown ?? 0, finalLap: !!frame.finalLap, lastSector: !!frame.lastSector,
        done: !!frame.done, waiting: !!frame.online && setup.runner?.phase === 'waiting', battle: fight });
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
      player.dispose();
    },

    debug() {
      return { ...director.debug(), player: player.debug(), battleSeat: battle.seat };
    },

    get state() { return director.state; },
  };
}
