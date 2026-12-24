// Which online room this tab is in, kept through a reload: a phone that was locked for long often
// loads the page again. Session storage belongs to one tab, and so does a place in a race.

const KEY = 'sproto.online.room';
// The hub ends a race after 15 minutes at the latest.
const LONGEST_MS = 15 * 60 * 1000;
const KINDS = new Set(['private', 'party']);

export function createRoomMemory(storage, now = () => Date.now()) {
  // Storage can be missing or full. Then a reload simply starts at the main menu.
  const quietly = (fn) => { try { return fn(); } catch { return null; } };
  return {
    /** { matchId, code, kind, inRace } or null. */
    read() {
      const kept = quietly(() => JSON.parse(storage.getItem(KEY)));
      if (typeof kept?.matchId !== 'string' || !(now() - kept.at < LONGEST_MS)) return null;
      const { matchId, code, kind, inRace } = kept;
      return { matchId, code: typeof code === 'string' ? code : null, kind: KINDS.has(kind) ? kind : 'quick', inRace: inRace === true };
    },
    write(place) { quietly(() => storage.setItem(KEY, JSON.stringify({ ...place, at: now() }))); },
    clear() { quietly(() => storage.removeItem(KEY)); },
  };
}
