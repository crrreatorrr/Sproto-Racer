// Tells a touch-only device that the game needs a keyboard or controller (TOUCH-1).
//
// The game has no touch controls. The notice does not stop the race: a tablet may have a keyboard
// attached, which the browser does not say until a key is pressed. Once a key or a controller has
// been seen, the notice stays away until the page is loaded again.

/** True for a field that brings up the on-screen keyboard, whose keys do not count. */
const isTextField = (target) => !!target?.closest?.('input,textarea,[contenteditable]');

/** Shows and hides `element`. Call `check()` when the screen it is on opens. */
export function createTouchNotice(element, win = window) {
  let seen = false;
  const has = (query) => !!win.matchMedia?.(query)?.matches;
  function padConnected() {
    // The browser can refuse this call.
    try { return [...(win.navigator.getGamepads?.() ?? [])].some((pad) => pad?.connected); } catch { return false; }
  }
  function check() {
    if (!seen && padConnected()) seen = true;
    // A mouse, a trackpad or a touchscreen laptop has a fine pointer.
    element.hidden = seen || !has('(any-pointer: coarse)') || has('(any-pointer: fine)');
  }
  function found() { seen = true; element.hidden = true; }
  win.addEventListener('keydown', (event) => {
    if (event.code && !isTextField(event.composedPath?.()[0] ?? event.target)) found();
  }, true);
  win.addEventListener('gamepadconnected', found);
  win.matchMedia?.('(any-pointer: fine)')?.addEventListener?.('change', check);
  check();
  return { check };
}
