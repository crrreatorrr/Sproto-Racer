// Bus graph, limiter, ducks, modifiers, sliders and run state (docs/audio/SOUND_ARCHITECTURE.md §4, §12.3, §13;
// shared spec AUDIO_SPEC.md §3).
//
// Duck table: mixer.duck(id) with no depths uses these; a caller may pass its own depths and envelope
// (music-director.js does, for stinger-length holds). Depths in dB; the deepest duck wins per target,
// floored at −30 dB. "song" = the music.song/music.layer path only: stingers and UI are never ducked.
// Times in seconds; "hold" is a minimum: a caller that re-triggers the id every frame keeps it held
// ("while on"), and duck(id, null) lets it go from the depth it has reached.
//
//   id            music  amb   sfx   rival  attack  hold          release  who calls it
//   impact          −4   −3     —     —      .03    .15            .30     race-sfx: heavy hits, spin-out, stun hit (local)
//   countdown       −3    —     —     —      .01    .15            .25     race-sfx: each countdown beep and GO        (new)
//   lap_sting       −8    —     —     —      .05    .50            .50     race-sfx: lap chime race.lap                (new)
//   final_sting     −8    —     —     —      .05    stinger (4)    .50     director: final-lap stinger
//   finish_gap     −24  −10   −10     —      .02    .15            .25     director: local finish cross
//   finish_sting     —   −6    −6     —      .10    fade+stinger   .80     director: result stinger (song faded by director)
//   story_sting     −8    —     —     —      .05    stinger (4)    .50     director: paddock story stinger
//   incoming        −3   −3     —     —      .05    .20 (while on) .30     race-sfx: incoming warning on the local seat
//   position        −3    —     —     —      .03    .30            .30     race-sfx: race.position.gain / .lose        (new)
//   voice           −6    —     —     —      .03    .50 (while on) .30     race-sfx: radio lines (frame.radio non-empty); spec §3 voice
//
// Rival sounds pass the rival duck AND the effects duck (sfx.rival feeds the sfx bus), so a duck that
// dips all effects leaves `rival` out; a rival depth adds on top of the sfx depth.
// Stinger ducks follow AUDIO_SPEC §9 (−8 dB, 50 ms attack, held for the stinger, 500 ms release).
//
// The envelope is evaluated in JS (tick: every race frame, and a 30 ms pump in menus) and each duck gain
// follows it with setTargetAtTime from its current value, aimed one tick ahead so the attack starts at
// once: continuous, no steps, no clicks. Unchanged targets write nothing.
import { composeDucks, dbToGain, duckDone, releaseDuck, retriggerDuck, sliderGain, DUCK_TARGETS } from './mixer-math.js';
import { DEFAULT_VOLUMES } from './volume-pref.js';

export const DUCKS = Object.freeze({
  impact:       Object.freeze({ music: -4, ambience: -3, attack: .03, hold: .15, release: .3 }),
  countdown:    Object.freeze({ music: -3, attack: .01, hold: .15, release: .25 }),
  lap_sting:    Object.freeze({ music: -8, attack: .05, hold: .5, release: .5 }),
  final_sting:  Object.freeze({ music: -8, attack: .05, hold: 4, release: .5 }),
  finish_gap:   Object.freeze({ music: -24, ambience: -10, sfx: -10, attack: .02, hold: .15, release: .25 }),
  finish_sting: Object.freeze({ ambience: -6, sfx: -6, attack: .1, hold: 4.4, release: .8 }),
  story_sting:  Object.freeze({ music: -8, attack: .05, hold: 4, release: .5 }),
  incoming:     Object.freeze({ music: -3, ambience: -3, attack: .05, hold: .2, release: .3 }),
  position:     Object.freeze({ music: -3, attack: .03, hold: .3, release: .3 }),
  voice:        Object.freeze({ music: -6, attack: .03, hold: .5, release: .3 }),
});
const DUCK_DEFAULT = Object.freeze({ attack: .03, hold: .15, release: .3 });
export const DUCK_FLOOR_DB = -30;
const DUCK_TICK_S = .03;     // pump interval; also how far ahead each ramp aims
const DUCK_EPS_DB = .05;     // smaller changes are not written

const TRIM = { 'sfx.player': 0, 'sfx.engine': -6, 'sfx.rival': -4, 'sfx.world': -2, 'sfx.items': -2 };
const MUSIC_TRIM = -6, AMB_TRIM = -4, UI_TRIM = -6;

// §12.3. db offsets add up; lowpass cut-offs take the lowest; presence is on if any asks for it.
const MODIFIERS = {
  paused:     { in: .25, out: .35, musicHz: 900, music: -8, sfx: -60, amb: -10, ambHz: 1200 },   // AUDIO_SPEC §9
  onlineMenu: { in: .25, out: .35, musicHz: 2000, music: -4, sfx: -6 },
  panel:      { in: .3, out: .3, music: -3 },
  battle:     { in: 1, out: 2, presence: true, music: 1 },
  finalPush:  { in: 1.5, out: 1.5, presence: true, rival: 2 },
  flight:     { in: .4, out: .4, amb: -6, ambHz: 1500 },
};
export const MODIFIER_NAMES = Object.keys(MODIFIERS);
const OPEN_HZ = 20000;
const MUTE_TC = .018;

export function createMixer(ctx, { volumes = DEFAULT_VOLUMES, muted = false, destination = null } = {}) {
  const vol = { ...DEFAULT_VOLUMES, ...volumes };
  let isMuted = !!muted, frozen = false, hidden = false, presenceFromDirector = false;
  const active = new Set();
  const applied = { music: 0, ambience: 0, sfx: 0, rival: 0 };
  let pump = null, suspendTimer = null;

  const now = () => ctx.currentTime;
  const gain = (db = 0) => { const g = ctx.createGain(); g.gain.value = dbToGain(db); return g; };
  const lowpass = (hz = OPEN_HZ) => {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = hz; f.Q.value = .707;
    return f;
  };
  const chain = (...nodes) => { for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]); return nodes[0]; };
  const ramp = (param, value, tc) => {
    if (!Number.isFinite(value)) return;
    try { param.cancelScheduledValues?.(now()); param.setTargetAtTime(value, now(), Math.max(.001, tc || 0)); } catch {
      try { param.value = value; } catch { /* a closed context: nothing to set */ }
    }
  };

  // Output: master (slider² × mute) → limiter → destination.
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -6; limiter.knee.value = 0; limiter.ratio.value = 8;
  limiter.attack.value = .003; limiter.release.value = .25;
  const master = gain();
  master.gain.value = isMuted ? 0 : sliderGain(vol.master);
  chain(master, limiter, destination ?? ctx.destination);

  // Music: song + layer → director lowpass → modifier lowpass → EQ → duck → modifier gain → music bus.
  const musicBus = gain(); musicBus.gain.value = dbToGain(MUSIC_TRIM) * sliderGain(vol.music);
  const songIn = gain(), layerIn = gain(), stingerIn = gain();
  const musicLP = lowpass(), modLP = lowpass();
  const eqLow = ctx.createBiquadFilter(); eqLow.type = 'lowshelf'; eqLow.frequency.value = 120; eqLow.gain.value = 0;
  const eqPeak = ctx.createBiquadFilter(); eqPeak.type = 'peaking'; eqPeak.frequency.value = 3000; eqPeak.Q.value = .8; eqPeak.gain.value = 0;
  const musicDuck = gain(), musicMod = gain();
  songIn.connect(musicLP); layerIn.connect(musicLP);
  chain(musicLP, modLP, eqLow, eqPeak, musicDuck, musicMod, musicBus, master);
  stingerIn.connect(musicBus);

  // Ambience: beds → lowpass → duck → modifier gain → −4 dB → master.
  const ambIn = gain(), ambLP = lowpass(), ambDuck = gain(), ambMod = gain(), ambBus = gain(AMB_TRIM);
  chain(ambIn, ambLP, ambDuck, ambMod, ambBus, master);

  // Effects: sub-bus trims → pause gain → duck → effects slider → master. Rivals have their own duck.
  const sfxBus = gain(); sfxBus.gain.value = sliderGain(vol.sfx);
  const sfxPause = gain(), sfxDuck = gain();
  chain(sfxPause, sfxDuck, sfxBus, master);
  const inputs = {
    'music.song': songIn, 'music.layer': layerIn, 'music.stinger': stingerIn, ambience: ambIn,
  };
  for (const [path, db] of Object.entries(TRIM)) inputs[path] = gain(db);
  // The legacy race-fx synth joins after the pause gain: its menu clicks must still sound in the pause
  // panel, as they always did (main.js silences its drone with fx.pause()). Ducks still apply.
  const legacyIn = gain();
  legacyIn.connect(sfxDuck);
  inputs['sfx.legacy'] = legacyIn;
  const rivalDuck = gain(), rivalMod = gain();
  chain(inputs['sfx.rival'], rivalDuck, rivalMod, sfxPause);
  for (const path of ['sfx.player', 'sfx.engine', 'sfx.world', 'sfx.items']) inputs[path].connect(sfxPause);
  // UI: never ducked or paused; follows the effects slider.
  const uiBus = gain(); uiBus.gain.value = dbToGain(UI_TRIM) * sliderGain(vol.sfx);
  uiBus.connect(master);
  inputs.ui = uiBus;
  const voiceBus = gain(); voiceBus.connect(master);
  inputs.voice = voiceBus;
  // Aliases so a caller can name a bus by manifest bus name.
  inputs.music = songIn; inputs.sfx = inputs['sfx.player'];

  function input(path) {
    return inputs[path] ?? inputs['sfx.player'];
  }

  function applyMaster(tc = MUTE_TC) { ramp(master.gain, isMuted ? 0 : sliderGain(vol.master), tc); }

  function setVolume(bus, v) {
    if (!(bus in vol)) return;
    vol[bus] = Math.min(1, Math.max(0, Number(v) || 0));
    if (bus === 'master') applyMaster(.03);
    if (bus === 'music') ramp(musicBus.gain, dbToGain(MUSIC_TRIM) * sliderGain(vol.music), .03);
    if (bus === 'sfx') {
      ramp(sfxBus.gain, sliderGain(vol.sfx), .03);
      ramp(uiBus.gain, dbToGain(UI_TRIM) * sliderGain(vol.sfx), .03);
    }
  }

  // Run state: the context runs only while unmuted, not frozen and the tab is visible.
  const shouldRun = () => !isMuted && !frozen && !hidden;
  function syncRun() {
    clearTimeout(suspendTimer);
    try {
      if (shouldRun()) {
        if (ctx.state !== 'running' && ctx.state !== 'closed') return ctx.resume?.()?.catch?.(() => {});
      } else if (ctx.state === 'running') {
        // Let the master fade (mute) finish before stopping the clock. Hidden and frozen stop at once: the
        // facade (audio.js) runs the AUDIO_SPEC §9 50 ms hide fade before it calls hidden(true).
        const later = () => { if (!shouldRun() && ctx.state === 'running') ctx.suspend?.()?.catch?.(() => {}); };
        if (isMuted && !frozen && !hidden) suspendTimer = setTimeout(later, 80);
        else later();
      }
    } catch { /* a context that cannot resume stays as it is */ }
    return null;
  }

  function setMuted(m) {
    isMuted = !!m;
    applyMaster();
    syncRun();
  }
  function freeze(on) { frozen = !!on; syncRun(); }
  function setHidden(on) { hidden = !!on; syncRun(); }

  // Modifiers.
  function applyModifiers(tc) {
    let music = 0, sfx = 0, amb = 0, rival = 0, musicHz = OPEN_HZ, ambHz = OPEN_HZ, presence = presenceFromDirector;
    for (const name of active) {
      const m = MODIFIERS[name];
      music += m.music ?? 0; sfx += m.sfx ?? 0; amb += m.amb ?? 0; rival += m.rival ?? 0;
      if (m.musicHz) musicHz = Math.min(musicHz, m.musicHz);
      if (m.ambHz) ambHz = Math.min(ambHz, m.ambHz);
      if (m.presence) presence = true;
    }
    ramp(musicMod.gain, dbToGain(music), tc);
    ramp(sfxPause.gain, dbToGain(sfx), tc);
    ramp(ambMod.gain, dbToGain(amb), tc);
    ramp(rivalMod.gain, dbToGain(rival), tc);
    ramp(modLP.frequency, musicHz, tc);
    ramp(ambLP.frequency, ambHz, tc);
    ramp(eqPeak.gain, presence ? 2.5 : 0, tc);
    ramp(eqLow.gain, presence ? 1.5 : 0, tc);
  }
  function modifier(name, on) {
    const m = MODIFIERS[name];
    if (!m || active.has(name) === !!on) return;
    if (on) active.add(name); else active.delete(name);
    applyModifiers((on ? m.in : m.out) / 3);
  }
  function musicFilter(hz, tc = .05) { ramp(musicLP.frequency, Math.min(OPEN_HZ, Math.max(40, hz || OPEN_HZ)), tc); }
  function musicPresence(on, fadeS = 1) {
    if (presenceFromDirector === !!on) return;
    presenceFromDirector = !!on;
    applyModifiers(fadeS / 3);
  }

  // Ducks (§13): the deepest wins per target; the same id re-triggers from the depth it has reached.
  const envs = [];                       // live envelopes {id, start, attack, hold, release, depth}
  const level = { music: 0, ambience: 0, sfx: 0, rival: 0 };
  const duckNodes = { music: musicDuck, ambience: ambDuck, sfx: sfxDuck, rival: rivalDuck };
  const findEnv = (id) => { for (let i = 0; i < envs.length; i++) if (envs[i].id === id) return envs[i]; return null; };
  const time = (v, fallback, allowInf = false) => (Number.isFinite(v) && v >= 0) || (allowInf && v === Infinity) ? v : fallback;

  /**
   * duck(id, depths?, {attack, hold, release}?). depths omitted → the DUCKS table entry for id (unknown id:
   * nothing). depths null → release that duck now. Envelope fields left out come from the table, then defaults.
   */
  function duck(id, depths, opts) {
    const t = now();
    let env = findEnv(id);
    if (depths === null || depths === false) {
      if (env) releaseDuck(env, t);
      startPump();
      return;
    }
    const preset = DUCKS[id];
    if (depths === undefined) depths = preset;
    if (!depths || typeof depths !== 'object') return;
    const attack = time(opts?.attack, preset?.attack ?? DUCK_DEFAULT.attack);
    const hold = time(opts?.hold, preset?.hold ?? DUCK_DEFAULT.hold, true);
    const release = time(opts?.release, preset?.release ?? DUCK_DEFAULT.release);
    if (!env) {
      env = { id, start: t, attack, hold, release, depth: { music: 0, ambience: 0, sfx: 0, rival: 0 } };
      envs.push(env);
    }
    retriggerDuck(env, depths, attack, hold, release, t);
    tick(t);
    startPump();
  }

  function tick(t = now()) {
    if (!Number.isFinite(t)) t = now();
    // Aim one pump interval ahead: the gain starts moving now and reaches each point of the envelope on time.
    composeDucks(envs, t + DUCK_TICK_S, DUCK_FLOOR_DB, level);
    for (let i = envs.length - 1; i >= 0; i--) if (duckDone(envs[i], t)) envs.splice(i, 1);
    let idle = envs.length === 0;
    for (let i = 0; i < DUCK_TARGETS.length; i++) {
      const k = DUCK_TARGETS[i];
      const target = level[k];
      // Always land exactly on 0 dB when a duck ends, however small the last step.
      if (Math.abs(target - applied[k]) < DUCK_EPS_DB && !(target === 0 && applied[k] !== 0)) {
        if (applied[k] !== 0) idle = false;
        continue;
      }
      applied[k] = target;
      ramp(duckNodes[k].gain, dbToGain(target), DUCK_TICK_S / 3);
      if (target !== 0) idle = false;
    }
    if (idle) stopPump();
  }
  // Ducks also run in menus, where there is no race frame to tick them.
  function pumpTick() { try { tick(); } catch { stopPump(); } }
  function startPump() {
    if (pump) return;
    pump = setInterval(pumpTick, DUCK_TICK_S * 1000);
    pump?.unref?.();   // Node (tests, tools): a pending duck never keeps the process alive
  }
  function stopPump() { clearInterval(pump); pump = null; }

  function dispose() {
    stopPump(); clearTimeout(suspendTimer);
    try { master.disconnect(); } catch { /* already gone */ }
  }

  return {
    input, setVolume, setMuted, duck, modifier, musicFilter, musicPresence, tick, syncRun, dispose,
    freeze, hidden: setHidden,
    get muted() { return isMuted; },
    get frozen() { return frozen; },
    get isHidden() { return hidden; },
    get shouldRun() { return shouldRun(); },
    get modifiers() { return [...active]; },
    get ducks() { return envs.map((e) => e.id); },
    get pumping() { return pump != null; },
    volumes: () => ({ ...vol }),
    nodes: { master, limiter, musicBus, musicLP, modLP, eqLow, eqPeak, musicDuck, ambDuck, ambBus, sfxBus, sfxDuck, sfxPause, rivalDuck, uiBus, voiceBus },
  };
}
