/**
 * Race HUD buttons under more than one finger.
 *
 * Only the first finger on the screen is the "primary" pointer. Each button here
 * follows the pointer that pressed it, so a second finger works while the first
 * holds another button. Mouse and pen still need the primary pointer.
 */
const presses = (event) => event.button === 0 && (event.isPrimary || event.pointerType === 'touch');

/**
 * A button that is held down. `release` follows the finger lifting, a cancel or a
 * lost capture. `cancel()` is for the page taking the press away (blur, pause):
 * it runs `abort`, so nothing acts on the button having been let go.
 * `press` returns false to refuse.
 */
export function holdButton(button, { press, release, abort }) {
  let pointer = null;
  const end = (event) => {
    if (event.pointerId !== pointer) return;
    pointer = null;
    release();
  };
  button.onpointerdown = (event) => {
    // A pointer that no longer has the capture ended without an event: let the new one take over.
    if (!presses(event) || (pointer !== null && button.hasPointerCapture?.(pointer))) return;
    if (press(event) === false) return;
    pointer = event.pointerId;
    button.setPointerCapture?.(pointer);
  };
  button.onpointerup = button.onpointercancel = button.onlostpointercapture = end;
  return {
    cancel() {
      if (pointer === null) return;
      pointer = null;
      abort();
    },
  };
}

/**
 * A click button. The browser sends `click` for the primary pointer only, so a
 * second finger acts here, when it lifts still on the button.
 */
export function secondFingerTap(button, action) {
  let pointer = null;
  const drop = (event) => { if (event.pointerId === pointer) pointer = null; };
  button.onpointerdown = (event) => {
    if (event.pointerType === 'touch' && !event.isPrimary && event.button === 0) pointer = event.pointerId;
  };
  button.onpointerup = (event) => {
    if (event.pointerId !== pointer) return;
    pointer = null;
    const box = button.getBoundingClientRect();
    if (event.clientX >= box.left && event.clientX <= box.right
      && event.clientY >= box.top && event.clientY <= box.bottom) action();
  };
  button.onpointercancel = button.onlostpointercapture = drop;
  return { cancel() { pointer = null; } };
}
