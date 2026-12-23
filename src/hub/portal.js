/** Copy for the mid-race confirm. Keep racing is the default. */
export function hubConfirmCopy() {
  return {
    title: 'Return to hub?',
    body: 'This race ends here.',
    stay: 'KEEP RACING',
    leave: 'RETURN TO HUB',
  };
}

/** Standard mapping: A, B, up, down, left, right, Menu / Options. */
export function padEdges(pad) {
  const axis = (index) => Number(pad.axes?.[index]) || 0;
  const button = (index) => !!pad.buttons?.[index]?.pressed;
  return [
    button(0),
    button(1),
    button(12) || axis(1) < -0.65,
    button(13) || axis(1) > 0.65,
    button(14) || axis(0) < -0.65,
    button(15) || axis(0) > 0.65,
    button(9),
  ];
}

export function controlRole(el) {
  if (!el) return '';
  if (el.dataset?.role) return el.dataset.role;
  if (el.dataset?.track) return 'track';
  if (el.dataset?.mode) return 'mode';
  return '';
}

/** Navigate the controls on the current paddock page. Choosing a circuit or mode never launches a race. */
export function lobbyPadAction({ edges, index, count, role }) {
  const [confirm, , up, down, left, right, menu] = edges;
  if (up || down || left || right) {
    const direction = left || up ? -1 : 1;
    return { type: 'focus', index: (index + direction + count) % count };
  }
  if (confirm || menu) {
    if (role === 'controls') return { type: 'controller' };
    if (role === 'portal') return { type: 'portal' };
    return { type: role === 'launch' ? 'launch' : 'click' };
  }
  return { type: 'none' };
}

/** The nearest control to the left (-1) or right (1) of `index` in its own row, or -1. */
function besideIndex(boxes, index, direction) {
  const from = boxes[index];
  let found = -1;
  boxes.forEach((box, i) => {
    const away = (box.left - from.left) * direction;
    const shared = Math.min(box.bottom, from.bottom) - Math.max(box.top, from.top);
    if (away <= 0 || shared < Math.min(box.height, from.height) / 2) return;
    if (found < 0 || away < (boxes[found].left - from.left) * direction) found = i;
  });
  return found;
}

/**
 * Pause, finish, test tools and the mid-race hub confirm. B / Circle and Menu / Options step back.
 * Leaving a race asks first: the confirm panel's back action returns to the pause menu.
 * `boxes` says where each control stands. Only the online screens pass it: there left and right also
 * move along a row of buttons, and A goes on from a list to the next control.
 */
export function modalPadAction({ modal, edges, index, count, tagName, boxes = null }) {
  const [confirm, cancel, up, down, left, right, menu] = edges;
  if (cancel || menu) {
    if (modal === 'finish') return { type: 'home' };
    if (modal === 'hub-exit') return { type: 'back-to-pause' };
    return { type: 'close' };
  }
  if (up || down) {
    const direction = up ? -1 : 1;
    return { type: 'focus', index: (index + direction + count) % count };
  }
  if ((tagName === 'SELECT' || tagName === 'INPUT') && (left || right)) return { type: 'select', direction: left ? -1 : 1 };
  if (confirm && tagName === 'BUTTON') return { type: 'click' };
  if (boxes?.length) {
    if (confirm && tagName === 'SELECT') return { type: 'focus', index: (index + 1) % count };
    // The code field takes A itself while it has the focus (src/online/code-pad.js), so here it had lost it.
    if (confirm && tagName === 'INPUT') return { type: 'focus', index };
    const beside = left || right ? besideIndex(boxes, index, left ? -1 : 1) : -1;
    if (beside >= 0) return { type: 'focus', index: beside };
  }
  return { type: 'none' };
}

/**
 * Escape leaves a panel the same way B does. Enter on the page background starts the race.
 * Enter on a focused button is left to the button, including Return to hub.
 */
export function menuKeyAction({ modal, code, activeRole }) {
  if (code === 'Escape' && modal) {
    if (modal === 'finish') return { type: 'home' };
    if (modal === 'hub-exit') return { type: 'back-to-pause' };
    return { type: 'close' };
  }
  if (code === 'Enter' && !modal && activeRole === 'body') return { type: 'launch' };
  return { type: 'none' };
}
