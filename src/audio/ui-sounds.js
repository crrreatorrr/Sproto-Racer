// Menu and HUD-chrome sounds (docs/audio/SOUND_ARCHITECTURE.md §15.1). Runtime subsystem.
//
// Every listener is delegated on `document`, so panels that re-render their HTML keep their
// sounds. The facade forwards overlay() (from main.js syncMusic) and story(). Nothing here
// changes what a click does: the listeners only listen.
//
// Order inside one click: capture (classify the element before its handler re-renders it) →
// the element's own handler (it may open or close a panel: overlay() plays that sound) →
// bubble (play the click sound, unless a panel sound already answered this click).

const BACK = '#circuits-back, #modes-back, .garage-back, #cancel-panel, #stay-racing, #driving-back, #graphics-done, #online-leave, #back-home, #items-close, #trip-stay';
const START = '#apply-test, #again, #race-again, #confirm-restart';
const TOGGLES = '#audio, #motion-setting';
const FOCUS_ROOTS = '#lobby, #overlay';
const RESULTS = '.online-list, .story-panel, [data-results]';
const PANEL_SOUND_WINDOW = 0.06; // s: a panel sound this recent answered the click
const FOCUS_GAP = 0.04;
const FOCUS_AFTER_PANEL = 0.15;
const FOCUS_AFTER_POINTER = 0.1;
const INPUT_GAP = 0.06;
const STORY_WINDOW = 1.0;

/** Event a module without the audio facade (src/controller.js) dispatches to ask for a ui.* sound. */
export const UI_SOUND_EVENT = 'sproto:ui-sound';

/** The trigger for a click on `el`, judged before its handler runs (pure DOM read). */
export function clickTrigger(el, doc = el?.ownerDocument) {
  if (!el || typeof el.closest !== 'function') return null;
  const target = el.closest('button, [role="button"], [data-track], [data-choice]');
  if (!target) return null;
  if (target.matches('[data-locked="true"], [aria-disabled="true"]')) return 'ui.locked';
  if (target.matches('[data-choice]')) return target.closest('.garage-car-choices') ? 'ui.garage.swap' : 'ui.driver.select';
  if (target.id === 'turn-model') return 'ui.garage.view';
  if (target.matches('[data-track]')) return 'ui.circuit.select';
  if (target.matches(TOGGLES)) return 'toggle';
  if (target.matches(BACK)) return 'ui.back';
  if (target.id === 'garage-next') return garageLaunches(target, doc) ? 'ui.race.start' : 'ui.confirm';
  if (target.matches(START)) return 'ui.race.start';
  if (target.id === 'story-next') return 'ui.story.advance';
  if (target.matches('button')) return 'ui.confirm';
  return null;
}

// The garage's next button starts the race on the car step, unless the garage is only
// inspecting (SAVE SETUP) or the choice is locked.
function garageLaunches(button, doc) {
  const panel = button.closest('.garage-actions')?.parentElement ?? doc;
  const carStep = !!panel?.querySelector?.('.garage-car-choices');
  const text = (button.textContent || '').toUpperCase();
  return carStep && !button.disabled && !text.includes('SAVE SETUP') && !text.includes('LOCKED');
}

export function createUiSounds(core, { doc = typeof document !== 'undefined' ? document : null } = {}) {
  let last = { modal: '', controller: false, screen: 'lobby' };
  let pending = null; // trigger classified in the capture phase of the current click
  let panelSoundAt = -Infinity;
  let panelOpenedAt = -Infinity;
  let pointerAt = -Infinity;
  let focusAt = -Infinity;
  let inputAt = -Infinity;
  let storyAt = -Infinity;
  const rateAt = new Map();
  let noteObserver = null;
  let disposed = false;

  // One page clock for every UI timing (the AudioContext may not exist yet).
  const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;

  function play(trigger, opts = {}) {
    if (!trigger || disposed) return null;
    const t = clock();
    const key = trigger;
    const lastAt = rateAt.get(key);
    if (lastAt != null && t - lastAt < (opts.gap ?? 0.04)) return null;
    rateAt.set(key, t);
    try {
      return core?.play?.(trigger, { local: true, gainDb: opts.gainDb ?? 0, rate: opts.rate }) ?? null;
    } catch {
      return null;
    }
  }

  function panelSound(trigger) {
    panelSoundAt = clock();
    play(trigger);
  }

  // --- listeners -----------------------------------------------------------------------------

  function onPointerDown() {
    pointerAt = clock();
  }

  function onClickCapture(e) {
    pending = null;
    try { pending = { trigger: clickTrigger(e.target, doc), el: e.target }; } catch { pending = null; }
  }

  function onClick(e) {
    const p = pending;
    pending = null;
    if (!p || !p.trigger || p.el !== e.target) return;
    const t = clock();
    let trigger = p.trigger;
    if (trigger === 'toggle') {
      const el = p.el.closest(TOGGLES);
      trigger = el?.getAttribute('aria-pressed') === 'true' ? 'ui.toggle.on' : 'ui.toggle.off';
      play(trigger, { rate: trigger === 'ui.toggle.off' ? 0.85 : undefined });
      return;
    }
    // A panel that opened or closed inside this click already made the sound for it.
    if (trigger !== 'ui.race.start' && trigger !== 'ui.locked' && t - panelSoundAt < PANEL_SOUND_WINDOW) return;
    play(trigger);
  }

  function onFocusIn(e) {
    const el = e.target;
    if (!el || typeof el.closest !== 'function' || !el.closest(FOCUS_ROOTS)) return;
    const t = clock();
    if (t - panelOpenedAt < FOCUS_AFTER_PANEL || t - pointerAt < FOCUS_AFTER_POINTER || t - focusAt < FOCUS_GAP) return;
    focusAt = t;
    const results = el.closest(RESULTS) || el.closest('#overlay')?.dataset?.panel === 'finish';
    play(results ? 'ui.results.row' : 'ui.focus', { gap: FOCUS_GAP });
  }

  function onChange(e) {
    const el = e.target;
    if (el?.tagName !== 'SELECT') return;
    const t = clock();
    if (t - inputAt < INPUT_GAP) return;
    inputAt = t;
    play('ui.focus', { gap: INPUT_GAP });
  }

  function onInput(e) {
    const el = e.target;
    if (el?.tagName !== 'INPUT' || el.type !== 'range') return;
    const t = clock();
    if (t - inputAt < INPUT_GAP) return;
    inputAt = t;
    play('ui.slider', { gap: INPUT_GAP });
  }

  function onUiSound(e) {
    const trigger = e?.detail?.trigger;
    if (typeof trigger !== 'string' || !trigger.startsWith('ui.')) return;
    panelSoundAt = clock(); // answers the click that caused it
    play(trigger);
  }

  // A sound problem never surfaces as an uncaught error in the page's own event dispatch.
  const safe = (fn) => (e) => {
    if (disposed) return;
    try { fn(e); } catch { /* the click still does what it does; it is only quieter */ }
  };
  const listeners = [
    ['pointerdown', safe(onPointerDown), true],
    ['click', safe(onClickCapture), true],
    ['click', safe(onClick), false],
    ['focusin', safe(onFocusIn), false],
    ['change', safe(onChange), false],
    ['input', safe(onInput), false],
    [UI_SOUND_EVENT, safe(onUiSound), false],
  ];
  if (doc?.addEventListener) for (const [type, fn, capture] of listeners) doc.addEventListener(type, fn, capture);

  function watchPaddockNote() {
    if (noteObserver || !doc) return;
    const note = doc.getElementById?.('paddock-note');
    const Observer = typeof MutationObserver !== 'undefined' ? MutationObserver : null;
    if (!note || !Observer) return;
    let shown = !note.hidden;
    noteObserver = new Observer(safe(() => {
      const now = !note.hidden;
      if (now && !shown) play('ui.notice');
      shown = now;
    }));
    noteObserver.observe(note, { attributes: true, attributeFilter: ['hidden'] });
  }

  // --- overlay transitions (§15.1) -----------------------------------------------------------

  function overlay(o = {}) {
    if (disposed) return;
    watchPaddockNote();
    const modal = o.modal || '';
    const controller = !!o.controller;
    const screen = o.screen || last.screen;
    const was = last;
    last = { modal, controller, screen };
    if (modal !== was.modal) {
      const t = clock();
      if (!was.modal && modal) {
        panelOpenedAt = t;
        if (modal === 'pause' && screen === 'game') panelSound('ui.pause');
        else if (modal === 'finish') {
          if (doc?.querySelector?.('#overlay .save-warning')) play('ui.notice');
        } else if (modal === 'story') {
          if (t - storyAt > STORY_WINDOW) panelSound('ui.story.unlock');
        } else panelSound('ui.panel.open');
      } else if (was.modal && !modal) {
        if (was.modal === 'pause') panelSound('ui.resume');
        else if (was.modal !== 'finish' && was.modal !== 'story') panelSound('ui.panel.close');
      } else {
        panelOpenedAt = t; // panel → panel: the click made the sound; keep focus quiet
      }
    }
    if (controller !== was.controller) {
      if (controller) {
        panelOpenedAt = clock();
        panelSound('ui.panel.open');
      } else panelSound('ui.panel.close');
    }
  }

  return {
    overlay,
    /** The facade calls this for paddock cutscenes; the director plays the stinger. */
    story() {
      storyAt = clock();
    },
    dispose() {
      disposed = true;
      if (doc?.removeEventListener) for (const [type, fn, capture] of listeners) doc.removeEventListener(type, fn, capture);
      noteObserver?.disconnect?.();
      noteObserver = null;
    },
  };
}
