export const ACTIONS = [
  ['steerLeft', 'Steer left'], ['steerRight', 'Steer right'],
  ['throttle', 'Accelerate'], ['brake', 'Brake / rotate'],
  ['drift', 'Hop / powerslide'], ['driftBoost', 'Activate drift boost'], ['reverse','Reverse / pull back'], ['map','Toggle minimap'],
  ['lookBack','Look back'], ['distance','Camera distance'],
  ['item', 'Use item (hold to swap)'], ['blasters','Fire Barrage blasters'], ['prev', 'Previous test item'], ['next', 'Switch test item'],
  ['pause', 'Pause'], ['reset', 'Restart section']
];

const triggerBindings={
  steerLeft:'a0-',steerRight:'a0+',throttle:'b7',brake:'b6',drift:'b4',driftBoost:'b5',item:'b0',
  blasters:'b12',reverse:'a1+',map:'none',prev:'b14',next:'b15',pause:'b9',reset:'b3',distance:'b10',lookBack:'b11'
};
export const PRESETS={
  classic:{...triggerBindings, throttle:'b0',brake:'b2',drift:'b5',driftBoost:'b10',item:'b1',
    distance:'b6',lookBack:'b7',prev:'b4',next:'b8',map:'b3',reset:'none'},
  triggers:triggerBindings
};
export const DEFAULT_BINDINGS=PRESETS.classic;

const keyBindings = {
  steerLeft: ['KeyA', 'ArrowLeft'], steerRight: ['KeyD', 'ArrowRight'],
  throttle: ['KeyW', 'ArrowUp'], brake: ['KeyS', 'ArrowDown'],
  drift:['KeyQ'],driftBoost:['KeyE'],reverse:['KeyS','ArrowDown'],map:['KeyM'],lookBack:['KeyV'],distance:['KeyC'],
  blasters:['KeyF'], item: ['Space'], prev: ['KeyZ', 'BracketLeft'], next: ['KeyX','KeyI', 'BracketRight'],
  pause: ['Escape', 'KeyP'], reset: ['KeyR']
};
const keysOfInterest = new Set([...Object.values(keyBindings).flat(), ...Array.from({length: 10}, (_, i) => 'Digit' + i)]);
const keyLabels = { Escape: 'Esc', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', BracketLeft: '[', BracketRight: ']' };
/** The keyboard keys of an action, for the help panel: 'Esc / P'. */
export function keyNames(action) {
  return keyBindings[action].map(code => keyLabels[code] ?? code.replace(/^Key/, '')).join(' / ');
}
/** True when this code already drives the kart or picks a test item. Feedback must not use one. */
export function isDrivingKey(code) {
  return keysOfInterest.has(code);
}
const buttonNames = ['A / Cross', 'B / Circle', 'X / Square', 'Y / Triangle', 'LB / L1', 'RB / R1', 'LT / L2', 'RT / R2', 'View / Share', 'Menu / Options', 'Left stick click', 'Right stick click', 'D-pad up', 'D-pad down', 'D-pad left', 'D-pad right', 'Home'];
const axisNames = ['Left stick X', 'Left stick Y', 'Right stick X', 'Right stick Y'];
const STORAGE = 'sproto-racing.controls.v1';
const validBinding = value => typeof value === 'string' && /^(b([0-9]|[1-5][0-9]|6[0-3])|a([0-9]|[12][0-9]|3[01])[+-]|none)$/.test(value);

export function bindingName(code) {
  if (code === 'none') return 'Unassigned';
  if (code[0] === 'b') return buttonNames[Number(code.slice(1))] ?? ('Button ' + code.slice(1));
  const axis = Number(code.slice(1, -1));
  return (axisNames[axis] ?? ('Axis ' + axis)) + (code.endsWith('+') ? ' +' : ' −');
}

function settingsFromDisk() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(STORAGE)) || {}; } catch {}
  // Existing installations keep their accelerator, item and chosen drift binding.
  const scheme=saved.scheme==='triggers'||(!saved.scheme&&saved.bindings)?'triggers':'classic';
  const bindings={...PRESETS[scheme]};
  const oldHops=[saved.bindings?.leftHop,saved.bindings?.rightHop].filter(validBinding);
  if(oldHops.length)bindings.drift=oldHops.find(code=>code!=='none')??'none';
  // New actions must not silently shadow a custom binding from the two-shoulder layout.
  if(oldHops.length && !saved.bindings.drift){
    const occupied=Object.values(saved.bindings);
    for(const key of ['lookBack','distance','reverse'])if(occupied.includes(bindings[key]))bindings[key]='none';
  }
  for (const [action] of ACTIONS) if (validBinding(saved.bindings?.[action])) bindings[action] = saved.bindings[action];
  if (!validBinding(saved.bindings?.driftBoost)) {
    const occupied = new Set(ACTIONS.filter(([name]) => name !== 'driftBoost').map(([name]) => bindings[name]));
    bindings.driftBoost = [bindings.driftBoost,'b5','b4','b10','b11','b12','b13'].find(code => !occupied.has(code)) ?? 'none';
  }
  if(!validBinding(saved.bindings?.blasters) && Object.entries(bindings).some(([key,code])=>key!=='blasters' && code===bindings.blasters))bindings.blasters='none';
  return {
    bindings,scheme,
    deadzone: Number.isFinite(saved.deadzone) ? Math.max(0, Math.min(0.4, saved.deadzone)) : 0.14,
    invert: saved.invert === true,
    invertPitch: saved.invertPitch === true,
    reduceSpeedLines: saved.reduceSpeedLines === true,
    // Touch driving accelerates by itself after GO; off shows a GAS button instead.
    touchAuto: saved.touchAuto !== false
  };
}

/** Analog buttons (triggers) read 0 below this, so a worn trigger resting a little open does not creep. */
const TRIGGER_DEADZONE = 0.06;

export function readBinding(pad, code, deadzone = 0.14) {
  if (!pad || !code || code === 'none') return 0;
  if (code.startsWith('b')) {
    const button = pad.buttons[Number(code.slice(1))];
    const value = button?.value || 0;
    if (value > 0) return Math.max(0, Math.min(1, (value - TRIGGER_DEADZONE) / (1 - TRIGGER_DEADZONE)));
    return button?.pressed ? 1 : 0;
  }
  const value = (pad.axes[Number(code.slice(1, -1))] || 0) * (code.endsWith('-') ? -1 : 1);
  return Math.max(0, Math.min(1, (value - deadzone) / (1 - deadzone)));
}

function listPads() {
  try { return Array.from(navigator.getGamepads?.() || []).filter(p => p && p.connected !== false); }
  catch { return []; }
}

function targetIsUI(event) {
  return event.target instanceof Element && !!event.target.closest('input,select,textarea,[contenteditable="true"],dialog[open]');
}

export function createInput() {
  const settings = settingsFromDisk();
  const keys = new Set();
  const freshKeys = new Set();
  const previous = {};
  let keyDriftReleased=false, pendingSlot=null;
  let activePadIndex = null;
  let activeDevice = 'Keyboard';
  // The pad that is driving, or null while the keyboard is.
  let drivingPad = null;
  let blocked = false;
  // The on-screen controls (src/touch-drive.js), once attached.
  let touch = null;

  function padHoldsDrift() {
    return readBinding(api.rawPad(),settings.bindings.drift,settings.deadzone)>=0.5;
  }
  function keydown(event) {
    if (blocked || targetIsUI(event) || event.metaKey || event.altKey || event.ctrlKey || !keysOfInterest.has(event.code)) return;
    if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Space'].includes(event.code) && !(event.target instanceof HTMLButtonElement)) event.preventDefault();
    if (!keys.has(event.code) && !event.repeat && (event.code!=='KeyQ' || !padHoldsDrift())) freshKeys.add(event.code);
    if(event.code.startsWith('Digit') && !event.repeat)pendingSlot=(Number(event.code.at(-1))+9)%10+(event.shiftKey?10:0);
    keys.add(event.code);
    activeDevice = 'Keyboard';
    drivingPad = null;
    touch?.yield('keyboard');
  }
  function keyup(event) {
    if(event.code==='KeyQ' && keys.has(event.code) && !padHoldsDrift())keyDriftReleased=true;
    keys.delete(event.code);
  }
  function clear() { keys.clear(); freshKeys.clear(); keyDriftReleased=false; pendingSlot=null; touch?.release(); }
  window.addEventListener('keydown', keydown);
  window.addEventListener('keyup', keyup);
  window.addEventListener('blur', clear);
  // A phone that locks hides the page without a blur, and never says that a key or finger let go.
  function hidden() { if (document.hidden) clear(); }
  document.addEventListener('visibilitychange', hidden);

  const api = {
    settings,
    get deviceName() { return touch?.on ? 'Touch' : activeDevice !== 'Keyboard' && !api.rawPad() ? 'Keyboard' : activeDevice; },
    get gamepadName() { return api.rawPad()?.id ?? ''; },
    rawPad() {
      const pads = listPads();
      const active = pads.find(pad => pad.buttons.some(b => b.value > 0.25 || b.pressed) || pad.axes.some(v => Math.abs(v) > 0.45));
      const selected = active || pads.find(p => p.index === activePadIndex) || pads[0] || null;
      if (selected) activePadIndex = selected.index;
      return selected;
    },
    /**
     * Adds the on-screen controls. `read()` is asked once per poll for what is held and what was
     * pressed or let go since the last one, or null while they are hidden or nobody is driving.
     * `yield(by)` tells them a key or a gamepad drives now, `release()` that every finger is gone.
     */
    attachTouch(source) { touch = source; },
    save() { try { localStorage.setItem(STORAGE, JSON.stringify(settings)); } catch {} },
    setBinding(action, code) {
      if (!Object.hasOwn(DEFAULT_BINDINGS, action) || !validBinding(code)) return;
      settings.bindings[action] = code;
      api.save();
    },
    preset(scheme) {
      if(!Object.hasOwn(PRESETS,scheme))return;
      settings.scheme=scheme;settings.bindings={...PRESETS[scheme]};api.save();
    },
    restore() {
      settings.bindings = {...PRESETS[settings.scheme]};
      settings.deadzone = 0.14;
      settings.invert = false;
      settings.invertPitch = false;
      settings.reduceSpeedLines = false;
      settings.touchAuto = true;
      api.save();
    },
    /** Spends the key that closed a menu, so it does not act on the race. Other held keys stay down. */
    consume(code) {
      freshKeys.delete(code);
      keys.add(code);
      for (const [action] of ACTIONS) if (keyBindings[action].includes(code)) previous[action] = true;
    },
    block(value) {
      blocked = value;
      clear();
      // Retain only buttons already held across the modal boundary. Keeping the
      // throttle down must never swallow a fresh drift, item, or pause press.
      const pad = value ? null : api.rawPad();
      for (const [action] of ACTIONS) {
        previous[action] = readBinding(pad, settings.bindings[action], settings.deadzone) >= 0.5;
      }
    },
    poll() {
      const pad = blocked ? null : api.rawPad();
      const finger = blocked ? null : touch?.read() ?? null;
      // A pad that was put down for the touch controls can leave without stopping the race.
      if (touch?.on) drivingPad = null;
      const padLost = !blocked && drivingPad !== null && !listPads().some(p => p.index === drivingPad);
      if (padLost) drivingPad = null;
      const values = {}, pressed = {}, released = {}, padValues = {}, keyValues = {};
      let padDrives = false;
      for (const [action] of ACTIONS) {
        const padValue = readBinding(pad, settings.bindings[action], settings.deadzone);
        if (padValue > 0.25) { activeDevice = pad.id || 'Gamepad'; drivingPad = pad.index; padDrives = true; }
        const bindings = keyBindings[action];
        const keyboardHeld = bindings.some(key => keys.has(key));
        const keyboardEdge = bindings.some(key => freshKeys.has(key));
        const fingerHeld = !!finger?.held[action];
        // A tap that began and ended since the last poll. Not a new press if a key or the pad holds the action.
        const fingerEdge = !!finger?.pressed[action] && padValue < 0.5 && !keyboardHeld;
        const digital = padValue >= 0.5 || keyboardHeld || fingerHeld;
        padValues[action] = padValue;
        keyValues[action] = keyboardHeld ? 1 : 0;
        values[action] = Math.max(keyboardHeld || fingerHeld ? 1 : 0, padValue);
        pressed[action] = !blocked && ((digital && !previous[action]) || keyboardEdge || fingerEdge);
        released[action]=!digital&&previous[action];
        previous[action] = digital;
      }
      if (padDrives) touch?.yield('pad');
      const slot=pendingSlot;
      pendingSlot=null;
      freshKeys.clear();
      const fromKeys = keyValues.steerRight - keyValues.steerLeft;
      const fromPad = padValues.steerRight - padValues.steerLeft;
      const used=Object.values(settings.bindings);
      const dpad=settings.scheme==='classic' ?
        ((!used.includes('b15')&&pad?.buttons[15]?.pressed?1:0)-(!used.includes('b14')&&pad?.buttons[14]?.pressed?1:0)):0;
      const raw=fromPad||dpad;
      const ownSteer=fromKeys||(settings.invert?-raw:raw);
      const steer=finger&&Math.abs(finger.steer)>Math.abs(ownSteer)?finger.steer:ownSteer;
      const fingerDriftReleased=!!finger?.driftReleased&&!keyValues.drift&&padValues.drift<0.5;
      const driftReleased=released.drift||keyDriftReleased||fingerDriftReleased;
      keyDriftReleased=false;
      // Sky Lane pitch: W / Up dives and S / Down climbs; on a pad the left stick
      // pushes up to dive. Speed is automatic in the air, so these keys are free.
      const keyPitch=(keyBindings.throttle.some(k=>keys.has(k))?1:0)-(keyBindings.brake.some(k=>keys.has(k))?1:0);
      const stickY=pad?.axes?.[1]??0;
      const padPitch=Math.abs(stickY)>settings.deadzone?-stickY*(settings.invertPitch?-1:1):0;
      const ownPitch=keyPitch||padPitch;
      const fingerPitch=(finger?.pitch??0)*(settings.invertPitch?-1:1);
      const pitch=blocked?0:Math.abs(fingerPitch)>Math.abs(ownPitch)?fingerPitch:ownPitch;
      // Braking beats automatic gas, whichever device brakes: reverse needs the throttle shut.
      const throttle=finger?.auto&&values.brake<0.05&&values.reverse<0.05?1:values.throttle;
      return {
        throttle, brake: values.brake, reverse:values.reverse, mapPressed:pressed.map, steer, pitch,
        driftHeld:!!previous.drift,driftPressed:pressed.drift,driftReleased,driftBoostPressed:pressed.driftBoost,
        distancePressed:pressed.distance,lookBack:!!previous.lookBack,
        blasters:!!previous.blasters,blastersPressed:pressed.blasters,
        item: !!previous.item, itemPressed: pressed.item, prevPressed: pressed.prev,
        nextPressed: pressed.next, pausePressed: pressed.pause, resetPressed: pressed.reset, slot,
        // True once, when the pad that was driving is gone.
        padLost
      };
    },
    destroy() {
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('keyup', keyup);
      window.removeEventListener('blur', clear); document.removeEventListener('visibilitychange', hidden);
    }
  };
  return api;
}
