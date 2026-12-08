/**
 * What the Restart binding (R, or the pad button bound to it) does mid-race. Test Drive restarts
 * the sector at once, as practice should. A Quick Race or a Time Trial would lose the whole
 * attempt, and R sits next to E (drift boost), so it opens the same confirm as the pause menu's
 * "Restart race" (RACE-004).
 */
export function restartKeyAction(mode) {
  return mode === 'test' ? 'restart' : 'confirm';
}
