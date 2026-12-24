// Keeps the keys and buttons of the drive from answering the results panel (PLAY-1).
//
// The panel opens the moment the kart crosses the line, with RACE AGAIN focused, while the
// player may still be tapping an item or holding a key. A press is ignored when it is
//   - held since before the panel opened, until it is let go;
//   - made in the panel's first moments;
//   - the next in a run of quick taps that began then.
// Any other press works. A mouse click works at any time on the results. What the hub has to say opens
// just as unasked over the menu, where the player may be about to tap: `early` is for those taps.

const SETTLE_MS = 800;
const TAP_GAP_MS = 350;

export function createResultsGuard() {
  const down = new Set();
  let spent = new Set();
  let lastTap = new Map();
  let openedAt = -Infinity;
  return {
    /** Every key-down and key-up on the page, so the panel knows what was held when it opened. */
    down(code) { down.add(code); },
    /** True when the press that ends here was ignored. */
    up(code) { down.delete(code); return spent.delete(code); },
    clear() { down.clear(); spent.clear(); },
    open(now) {
      openedAt = now;
      spent = new Set(down);
      lastTap = new Map();
    },
    /** True in the panel's first moments. */
    early: (now) => now - openedAt < SETTLE_MS,
    /** True when the panel should ignore this press. `repeat` marks the repeats of a held key. */
    blocks(code, now, repeat = false) {
      if (repeat) return spent.has(code);
      spent.delete(code);
      if (now - openedAt >= SETTLE_MS && now - (lastTap.get(code) ?? -Infinity) >= TAP_GAP_MS) return false;
      lastTap.set(code, now);
      spent.add(code);
      return true;
    },
  };
}
