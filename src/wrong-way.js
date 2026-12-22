// Says when the player has been driving the wrong way for a while (KNOWN-1). It only reads the
// race: the time and the kart's distance along the road, looked at whenever the HUD repaints.
//
// Backing off a wall takes up to about 2 s in reverse gear (5 m/s at most), so the notice waits longer.

const MIN_SPEED = 2.5;
const AFTER_SECONDS = 2.5;

export function createWrongWay() {
  let last = null;
  let backwards = 0;
  return {
    look({ elapsed, s, racing, flying, falling, rescues }) {
      const from = last;
      last = { elapsed, s, rescues };
      if (!racing || flying || falling || !from || from.rescues !== rescues || elapsed < from.elapsed) {
        backwards = 0;
        return false;
      }
      const dt = elapsed - from.elapsed;
      if (dt > 0) backwards = (from.s - s) / dt >= MIN_SPEED ? backwards + dt : 0;
      return backwards >= AFTER_SECONDS;
    },
  };
}
