// Bus graph, limiter, ducks, modifiers, sliders and run state (docs/audio/SOUND_ARCHITECTURE.md §4, §12.3, §13).
import { composeDucks, dbToGain, duckDone, refreshDuck, sliderGain, DUCK_TARGETS } from './mixer-math.js';
import { DEFAULT_VOLUMES } from './volume-pref.js';

const TRIM = { 'sfx.player': 0, 'sfx.engine': -6, 'sfx.rival': -4, 'sfx.world': -2, 'sfx.items': -2 };
const MUSIC_TRIM = -6, AMB_TRIM = -4, UI_TRIM = -6;

// §12.3. db offsets add up; lowpass cut-offs take the lowest; presence is on if any asks for it.
const MODIFIERS = {
  paused:     { in: .25, out: .35, musicHz: 900, music: -8, sfx: -60, amb: -12, ambHz: 1200 },
  onlineMenu: { in: .25, out: .35, musicHz: 2000, music: -4, sfx: -6 },
  panel:      { in: .3, out: .3, music: -3 },
  battle:     { in: 1, out: 2, presence: true, music: 1 },
  finalPush:  { in: 1.5, out: 1.5, presence: true, rival: 2 },
  flight:     { in: .4, out: .4, amb: -6, ambHz: 1500 },
};
export const MODIFIER_NAMES = Object.keys(MODIFIERS);
const OPEN_HZ = 20000;

export function createMixer(ctx, { volumes = DEFAULT_VOLUMES, muted = false, destination = null } = {}) {
  const vol = { ...DEFAULT_VOLUMES, ...volumes };
  let isMuted = !!muted, frozen = false, hidden = false, presenceFromDirector = false;
  const active = new Set();
  const ducks = new Map();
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
    try { param.cancelScheduledValues?.(now()); param.setTargetAtTime(value, now(), Math.max(.001, tc)); } catch { param.value = value; }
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

  function applyMaster(tc = .018) { ramp(master.gain, isMuted ? 0 : sliderGain(vol.master), tc); }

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
        // Let the master fade (mute) finish before stopping the clock.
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

  // Ducks (§13): the deepest wins per target; the same id refreshes.
  function duck(id, depths, { attack = .03, hold = .15, release = .3 } = {}) {
    const t = now();
    const previous = ducks.get(id);
    if (!depths) {
      // Release a "while on" duck now.
      if (previous) {
        const elapsed = t - previous.start;
        previous.hold = Math.max(0, elapsed - previous.attack);
        if (elapsed < previous.attack) { previous.attack = elapsed; previous.hold = 0; }
      }
      startPump();
      return;
    }
    const env = { start: t, attack, hold, release, depth: { ...depths } };
    ducks.set(id, refreshDuck(previous, env, t));
    tick(t);
    startPump();
  }
  function tick(t = now()) {
    const level = composeDucks(ducks.values(), t);
    for (const [id, env] of ducks) if (duckDone(env, t)) ducks.delete(id);
    const nodes = { music: musicDuck, ambience: ambDuck, sfx: sfxDuck, rival: rivalDuck };
    for (const k of DUCK_TARGETS) {
      if (Math.abs(level[k] - applied[k]) < .05) continue;
      applied[k] = level[k];
      ramp(nodes[k].gain, dbToGain(level[k]), .012);
    }
    if (!ducks.size && DUCK_TARGETS.every((k) => applied[k] === 0)) stopPump();
  }
  // Ducks also run in menus, where there is no race frame to tick them.
  function startPump() {
    if (pump) return;
    pump = setInterval(() => { try { tick(); } catch { stopPump(); } }, 30);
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
    get ducks() { return [...ducks.keys()]; },
    volumes: () => ({ ...vol }),
    nodes: { master, limiter, musicBus, musicLP, modLP, eqLow, eqPeak, musicDuck, ambBus, sfxBus, sfxPause, uiBus },
  };
}
