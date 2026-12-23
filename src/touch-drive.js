/**
 * Driving by touch.
 *
 * The left half of the race screen steers: the thumb sets its own centre where it lands, and slides
 * sideways from there. In a Sky Lane its up and down is the pitch. The right side has DRIFT, BRAKE
 * and, when needed, GAS and FIRE. The item, drift boost and pause buttons are the HUD's own
 * (src/hud-touch.js); src/touch.css moves them within reach.
 *
 * Nothing here drives by itself. `input.poll()` asks `read()` once per frame and merges the answer
 * with the keyboard and the gamepad (src/input.js). `state()` is asked at every read and every
 * touch, so a finger that lands right after GO is not judged by the countdown of the last frame.
 */
import { deviceKind, readDevice } from './quality.js';

/** CSS pixels the thumb travels from its centre: nothing up to `dead`, full lock from `full`. */
export const THUMB = { dead: 5, full: 60, least: 26, pitchDead: 10 };
/** The part of the screen's width that steers. */
const STEER_SIDE = 0.5;
/** A finger this close to a button still presses it. */
const SLACK = 16;

/** Thumb travel to -1..1: a dead zone, then a curve that is gentler near the centre. */
export function thumbAxis(offset, full = THUMB.full, dead = THUMB.dead) {
  const travel = Math.min(1, Math.max(0, (Math.abs(offset) - dead) / Math.max(1, full - dead)));
  return travel ? Math.sign(offset) * travel * (0.6 + 0.4 * travel) : 0;
}

/** Travel to full lock towards a screen edge `room` pixels away: shorter when the thumb lands near it. */
export function thumbRange(room) {
  return Math.max(THUMB.least, Math.min(THUMB.full, room - 4));
}

/** The name of the button at a point, or the nearest one within `slack` pixels, or null. */
export function buttonAt(rects, x, y, slack = 0) {
  let best = null, nearest = slack;
  for (const name in rects) {
    const box = rects[name];
    if (!(box.right > box.left)) continue;
    const away = Math.hypot(Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom));
    if (away <= nearest && (best === null || away < nearest)) { best = name; nearest = away; }
  }
  return best;
}

/** What the Driving controls panel lists for touch: [control, what it does]. */
export function touchHelp({ auto = true, items = true, blasters = false } = {}) {
  const rows = [['Left thumb', 'Steer'], ['Left thumb up / down', 'Dive / climb in the air']];
  if (!auto) rows.push(['GAS', 'Accelerate']);
  rows.push(['BRAKE', 'Brake, then reverse'], ['DRIFT', 'Hop & drift'], ['Slide up from DRIFT', 'Drift boost'], ['REV', 'Launch boost']);
  if (items) rows.push(['Item button', 'Use item (hold to swap)']);
  if (blasters) rows.push(['FIRE', 'Pulse blasters']);
  return rows;
}
export const TOUCH_TIP = 'Steer and hold DRIFT through the hop. In the marked zone, slide up to DRIFT BOOST and back to chain up to three boosts. '
  + 'In the countdown, press REV about half a second before GO.';

const MARKUP = `<div class="touch-thumb"><i class="touch-track"></i><i class="touch-track touch-pitch"></i><b class="touch-knob"></b></div>`
  + [['fire', 'FIRE'], ['brake', 'BRAKE'], ['gas', 'GAS'], ['drift', 'DRIFT']]
    .map(([name, label]) => `<button type="button" tabindex="-1" class="touch-button" data-drive="${name}">${label}</button>`).join('');

/**
 * `root` is the race screen (`#game`). `state()` returns `{ driving, countdown, flying, car, mode }`;
 * `driving` is false in the paddock and while a panel is open.
 */
export function createTouchDrive({ root, input, state, win = window, device = readDevice(win) }) {
  const doc = root.ownerDocument;
  const layer = doc.createElement('div');
  layer.className = 'touch-drive';
  layer.innerHTML = MARKUP;
  // Under the HUD, so its own buttons keep their touches.
  root.insertBefore(layer, root.querySelector('.race-top'));
  const thumb = layer.querySelector('.touch-thumb'), knob = layer.querySelector('.touch-knob');
  const buttons = Object.fromEntries([...layer.querySelectorAll('[data-drive]')].map((button) => [button.dataset.drive, button]));
  const boost = root.querySelector('#drift-boost');

  const touchFirst = deviceKind(device) !== 'computer';
  let seen = false, on = false;
  // What took over from the touch controls: 'keyboard', 'pad' or null.
  let other = null;
  const live = { driving: false, counting: false, flying: false, blasters: false };

  // Every finger that is ours, by pointer id: the steering thumb, or one on the button side.
  const fingers = new Map();
  let steering = null;
  let rects = null;
  const held = { throttle: false, brake: false, reverse: false, drift: false, blasters: false };
  const taps = { drift: false, driftBoost: false, blasters: false };
  const out = { steer: 0, pitch: 0, auto: false, held, pressed: { ...taps }, driftReleased: false };
  let driftReleased = false;

  const manual = () => !input.settings.touchAuto;
  const zoomed = () => (win.visualViewport?.scale ?? 1) > 1.01;
  const holds = (name) => {
    for (const finger of fingers.values()) if (finger.button === name && !finger.spent) return true;
    return false;
  };

  function forget() {
    fingers.clear();
    steering = null;
    driftReleased = false;
    for (const name in taps) taps[name] = false;
  }
  function show() {
    if (on) return;
    on = true; other = null; rects = null;
    root.dataset.touch = 'on';
  }
  function hide() {
    forget();
    if (!on) return;
    on = false;
    delete root.dataset.touch;
    paint();
  }

  /** Makes the thumb's present height the middle of the pitch. */
  function level() {
    steering.centreY = steering.y;
    steering.below = thumbRange(root.getBoundingClientRect().bottom - steering.y);
  }
  /** Follows the race: who drives, GO, take-off. */
  function sync() {
    const now = state();
    const driving = !!now.driving, counting = driving && now.countdown > 0, flying = driving && !!now.flying;
    const blasters = now.car === 'barrage' && now.mode !== 'trial';
    if (!driving) forget();
    else if (!live.driving && !on && touchFirst && other !== 'keyboard' && !input.rawPad()) show();
    if (counting !== live.counting) {
      // The same button is REV before GO and DRIFT after it: a finger left on it does neither until it lifts.
      for (const finger of fingers.values()) if (finger.button === 'drift') finger.spent = true;
      taps.drift = driftReleased = false;
    }
    // Take-off: wherever the thumb has wandered to is level flight.
    if (flying && !live.flying && steering) level();
    if (blasters !== live.blasters) rects = null;
    Object.assign(live, { driving, counting, flying, blasters });
  }

  function measure() {
    rects = {};
    for (const name in buttons) {
      if ((name === 'gas' && !manual()) || (name === 'fire' && !live.blasters)) continue;
      rects[name] = buttons[name].getBoundingClientRect();
    }
    return rects;
  }
  const overBoost = (x, y) => buttonAt({ boost: boost.getBoundingClientRect() }, x, y) !== null;
  const onBoost = (x, y) => !!boost && !boost.disabled && overBoost(x, y);
  // Not every browser tells of a finger on a disabled button, so src/touch.css lets it through to this layer.
  const onGreyBoost = (x, y) => !!boost?.disabled && overBoost(x, y);

  function press(finger, name) {
    if (name === 'drift' && !live.counting && !holds('drift')) taps.drift = true;
    if (name === 'fire' && !holds('fire')) taps.blasters = true;
    finger.button = name;
    finger.spent = finger.boosting = false;
  }
  function letGo(finger) {
    const name = finger.button, counted = !finger.spent;
    finger.button = null;
    if (name === 'drift' && counted && !live.counting && !holds('drift')) driftReleased = true;
  }
  function end(id) {
    const finger = fingers.get(id);
    if (!finger) return;
    fingers.delete(id);
    if (finger === steering) steering = null;
    else letGo(finger);
  }

  function take(id) {
    // The pointer can be gone already; the finger then ends with the next event.
    try { layer.setPointerCapture?.(id); } catch { /* no such pointer */ }
  }
  function down(event) {
    if (event.pointerType !== 'touch') return;
    seen = true;
    sync();
    if (!live.driving) return;
    const { pointerId: id, clientX: x, clientY: y } = event;
    const pressed = event.target?.closest?.('button,#radio');
    const hud = pressed && !layer.contains(pressed) ? pressed : null;
    // On a computer a tap on Pause or the item is not driving: the keys keep the kart.
    if (hud && !on && !touchFirst) return;
    show();
    end(id);
    if (hud || onGreyBoost(x, y)) {
      // The HUD's own buttons act by themselves. From Drift boost the thumb may slide back to DRIFT.
      if (!hud || hud === boost) { fingers.set(id, { button: null }); take(id); }
      return;
    }
    measure();
    const name = buttonAt(rects, x, y, SLACK);
    const box = root.getBoundingClientRect(), width = box.width || win.innerWidth;
    if (!name && x - box.left < width * STEER_SIDE) {
      // One thumb steers. A thumb that no longer has the capture ended without an event.
      if (steering && layer.hasPointerCapture?.(steering.id)) return;
      if (steering) fingers.delete(steering.id);
      steering = { id, x, y, centreX: x, left: thumbRange(x - box.left), right: THUMB.full };
      level();
      fingers.set(id, steering);
    } else {
      const finger = { button: null };
      fingers.set(id, finger);
      if (name) press(finger, name);
    }
    take(id);
    paint();
  }
  function move(event) {
    const finger = fingers.get(event.pointerId);
    if (!finger) return;
    const { clientX: x, clientY: y } = event;
    if (finger === steering) { finger.x = x; finger.y = y; return; }
    // Up from DRIFT to Drift boost: the boost needs the drift held, so the thumb keeps holding it there.
    if (finger.button === 'drift' && !finger.spent && !live.counting) {
      const over = onBoost(x, y);
      if (over && !finger.boosting) taps.driftBoost = true;
      finger.boosting = over;
      if (over) return;
    }
    // A thumb that slides off a button keeps it until it reaches another one.
    const name = buttonAt(rects ?? measure(), x, y);
    if (!name || name === finger.button) return;
    sync();
    if (!fingers.has(event.pointerId)) return;
    letGo(finger);
    press(finger, name);
  }
  const lift = (event) => end(event.pointerId);

  const thumbSteer = () => {
    const travel = steering ? steering.x - steering.centreX : 0;
    return thumbAxis(travel, travel < 0 ? steering?.left : steering?.right);
  };
  // Up dives, as pushing the gamepad stick forward does; input.js applies the player's own invert.
  const thumbPitch = () => {
    const travel = steering && live.flying ? steering.centreY - steering.y : 0;
    return thumbAxis(travel, travel < 0 ? steering?.below : THUMB.full, THUMB.pitchDead);
  };

  const painted = {};
  /** Writes to the page only what changed. */
  function put(key, value, write) {
    if (painted[key] === value) return;
    painted[key] = value;
    write(value);
  }
  function paint() {
    put('label', live.counting ? 'REV' : 'DRIFT', (text) => { buttons.drift.textContent = text; });
    put('rev', live.counting, (yes) => layer.toggleAttribute('data-rev', yes));
    put('fly', live.flying, (yes) => layer.toggleAttribute('data-fly', yes));
    put('gas', manual(), (yes) => { layer.toggleAttribute('data-gas', yes); buttons.gas.hidden = !yes; rects = null; });
    put('fire', live.blasters, (yes) => { buttons.fire.hidden = !yes; rects = null; });
    for (const name in buttons) put('down-' + name, holds(name), (yes) => buttons[name].toggleAttribute('data-down', yes));
    put('thumb', steering ? steering.centreX + ',' + steering.centreY : '', (at) => {
      layer.toggleAttribute('data-steering', !!at);
      thumb.style.transform = at ? `translate(${steering.centreX}px,${steering.centreY}px)` : '';
    });
    const x = steering ? Math.max(-steering.left, Math.min(steering.right, steering.x - steering.centreX)) : 0;
    const y = steering && live.flying ? Math.max(-THUMB.full, Math.min(steering.below, steering.y - steering.centreY)) : 0;
    put('knob', Math.round(x) + ',' + Math.round(y), () => { knob.style.transform = x || y ? `translate(${Math.round(x)}px,${Math.round(y)}px)` : ''; });
  }

  const api = {
    /** True while the controls are on the screen. */
    get on() { return on; },
    /** True when the settings for touch driving are worth showing. */
    get available() { return seen || touchFirst || !!device?.coarse; },
    read() {
      sync();
      if (!on || !live.driving) return null;
      const drift = holds('drift');
      held.throttle = holds('gas') || (live.counting && drift);
      held.drift = drift && !live.counting;
      held.brake = held.reverse = holds('brake');
      held.blasters = holds('fire');
      out.steer = thumbSteer();
      out.pitch = thumbPitch();
      out.auto = !manual() && !live.counting;
      out.driftReleased = driftReleased;
      driftReleased = false;
      for (const name in taps) { out.pressed[name] = taps[name]; taps[name] = false; }
      paint();
      return out;
    },
    /** A key or a gamepad drives now: the controls leave until the next touch. */
    yield(by) { other = by; hide(); },
    /** Forgets every finger, for when the page takes the race away: a panel, a blur, a turned phone. */
    release() { forget(); paint(); },
    destroy() {
      for (const [target, type, listener, options] of listeners) target?.removeEventListener(type, listener, options);
      layer.remove();
      delete root.dataset.touch;
      root.removeAttribute('data-zoomed');
    },
  };

  // Pinch and double-tap are blocked on the race screen: two thumbs are not a zoom. A page that was
  // zoomed in a menu can still be zoomed back out here, or it would be stuck like that.
  const paintZoom = () => root.toggleAttribute('data-zoomed', zoomed());
  const keepScale = (event) => { if (!zoomed()) event.preventDefault(); };
  let upright = win.innerHeight > win.innerWidth;
  const listeners = [
    [root, 'pointerdown', down],
    [root, 'pointermove', move],
    [root, 'pointerup', lift],
    [root, 'pointercancel', lift],
    // Only the layer's own capture counts: taking it from the button first pressed is also a loss there.
    [layer, 'lostpointercapture', (event) => { if (event.target === layer) lift(event); }],
    [layer, 'touchstart', keepScale, { passive: false }],
    // Safari's own pinch events.
    [root, 'gesturestart', keepScale, { passive: false }],
    [root, 'gesturechange', keepScale, { passive: false }],
    [root, 'contextmenu', (event) => { if (on) event.preventDefault(); }],
    // With no finger left on the glass nothing can be held, whatever events were lost.
    [win, 'touchend', (event) => { if (event.touches?.length === 0) for (const id of [...fingers.keys()]) end(id); }],
    [win, 'touchcancel', (event) => { if (event.touches?.length === 0) for (const id of [...fingers.keys()]) end(id); }],
    [win, 'blur', () => api.release()],
    [doc, 'visibilitychange', () => { if (doc.hidden) api.release(); }],
    [win, 'orientationchange', () => { rects = null; api.release(); }],
    [win, 'resize', () => {
      rects = null;
      // Browser bars coming and going resize the page too; only a turned phone lets go.
      const now = win.innerHeight > win.innerWidth;
      if (now !== upright) api.release();
      upright = now;
    }],
    [win.visualViewport, 'resize', paintZoom],
  ];
  for (const [target, type, listener, options] of listeners) target?.addEventListener(type, listener, options);

  input.attachTouch(api);
  if (touchFirst && !input.rawPad()) show();
  paintZoom();
  paint();
  return api;
}
