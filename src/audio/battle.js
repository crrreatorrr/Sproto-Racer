// Close-battle detector (docs/audio/SOUND_ARCHITECTURE.md §12.5). Pure: no DOM, no Web Audio, no sim writes.
//
//   const battle = createBattleDetector();
//   const { on, seat } = battle.update(dt, { localS, rivals: [{ seat, s, out }], finalLap, position, racing });
//
// s is the cumulative road distance (k.s), so laps count; `out` is a finished or falling rival.
// A battle turns on when a rival has stayed within `near` metres for `onAfter` seconds while racing on the
// final lap or in the top three. It turns off when no rival is within `far` for `offAfter` seconds, or when the
// conditions have been false for `offAfter` seconds. The tracked rival is sticky: another one takes over only
// when it is at least 30 % closer.

export function createBattleDetector({ near = 12, far = 18, onAfter = 1.5, offAfter = 2.0, switchRatio = 0.7 } = {}) {
  let on = false;
  let seat = -1;
  let nearTime = 0;
  let farTime = 0;
  let offCondTime = 0;
  const result = { on: false, seat: -1 };

  function distanceOf(rivals, localS, wanted) {
    for (const r of rivals) if (r.seat === wanted && !r.out) return Math.abs(r.s - localS);
    return Infinity;
  }

  function reset() {
    on = false;
    seat = -1;
    nearTime = farTime = offCondTime = 0;
    result.on = false;
    result.seat = -1;
  }

  function update(dt, input = {}) {
    const rivals = input.rivals ?? [];
    const localS = input.localS ?? 0;
    const eligible = !!input.racing && (!!input.finalLap || (input.position > 0 && input.position <= 3));

    let nearestSeat = -1;
    let nearest = Infinity;
    for (const r of rivals) {
      if (r.out) continue;
      const d = Math.abs(r.s - localS);
      if (d < nearest) { nearest = d; nearestSeat = r.seat; }
    }

    // Sticky tracking: keep the current rival unless another is clearly (30 %) closer or it has gone.
    const trackedD = seat >= 0 ? distanceOf(rivals, localS, seat) : Infinity;
    if (trackedD === Infinity) seat = -1;
    if (seat < 0) {
      if (nearest <= (on ? far : near)) seat = nearestSeat;
    } else if (nearestSeat !== seat && nearest <= trackedD * switchRatio) {
      seat = nearestSeat;
    }
    const d = seat >= 0 ? distanceOf(rivals, localS, seat) : Infinity;

    if (!on) {
      nearTime = eligible && nearest <= near ? nearTime + dt : 0;
      if (nearTime >= onAfter - 1e-9) {
        on = true;
        farTime = offCondTime = 0;
        if (seat < 0 || d > near) seat = nearestSeat;
      }
    } else {
      farTime = nearest > far ? farTime + dt : 0;
      offCondTime = eligible ? 0 : offCondTime + dt;
      if (farTime >= offAfter - 1e-9 || offCondTime >= offAfter - 1e-9) {
        on = false;
        nearTime = 0;
        seat = -1;
      } else if (seat < 0 || d > far) {
        seat = nearest <= far ? nearestSeat : seat;
      }
    }
    result.on = on;
    result.seat = on ? seat : -1;
    return result;
  }

  return { update, reset, get on() { return on; }, get seat() { return on ? seat : -1; } };
}
