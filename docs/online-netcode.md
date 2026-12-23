# Online netcode: input relay with rollback

How Sproto Racer's online races work, what is built, and what it costs. The numbers were measured on 26 November 2026 with `scripts/bench/netcode-bench.mjs` (Apple M5 Pro, Node 22, simulated network).

## The idea in plain words

Every player's game runs the whole race itself. Players only send each other what they pressed. The server runs the race too, decides which input counted on which tick, and tells everyone. Because the simulation is deterministic, the same inputs give exactly the same race on every machine.

Inputs take time to travel, so each game guesses: it assumes every other player keeps doing what they were last doing. When the server's word arrives and the guess was wrong, the game rewinds to the last moment it was sure about, replays those few ticks with the right inputs, and carries on. That rewind-and-replay is the rollback. It happens inside one frame and costs a fraction of a millisecond.

The server is the referee: its simulation is the result. Twice a second it sends a fingerprint (hash) of its state; a client whose fingerprint differs asks for the full state and is put right.

## What is built

| File | What it is |
| --- | --- |
| `src/net/match-host.js` | The server side. Owns the authoritative `createSimWorld`, seats players, fills empty seats with AI, takes inputs, steps the race, relays the inputs it used. Plain JS, driven by `tick()`. No timers, DOM, `Math.random` or Nakama calls, so it can be bundled for Goja. |
| `src/net/rollback-client.js` | The player side. Predicts, rolls back, checks hashes, recovers from keyframes, sends inputs. |
| `src/net/clock-sync.js` | Works out which tick the server is on and how far ahead to run. |
| `src/net/wire.js` | Opcodes and binary message formats. |
| `src/net/keyframe.js` | Binary encoding of the full race state, and chunking. |
| `src/net/restore.js` | Exact snapshot restore (works around two snapshot-restore defects, see the end). |
| `src/net/sim-net.js` | A simulated network and an in-process match, for tests and for building the UI without a server. |
| `src/race-runner.js`, `src/net/online-runner.js` | One interface for the game loop, with an offline and an online implementation. |
| `src/race-results.js` | The final results in one shape for both. |
| `src/race-cues.js` | Plays what a runner reports as sounds and effects, for the seat the player holds, and takes a cue back when a correction undoes it. |
| `src/net/hub-lobby.js`, `src/net/transport.js` | Asks the hub whether online racing is on, finds a race, makes and joins private rooms, and hands the match to the client. |
| `src/online/` | What the player sees: `flow.js` decides which screen comes next, `messages.js` holds the words for every refusal, `screens.js` draws them, `live-match.js` is one hub race. See "The online screens". |
| `scripts/stand-in-hub.mjs` | A stand-in for the hub server on one machine, for trying all of it in real browsers. |
| `src/online-switch.js`, `src/online-dev.js` | The development switch and the online test race: a whole match inside the page, played through the real client (see "In the game"). |

The game loop in `src/main.js` drives every race, single player included, through the RaceRunner interface. Players reach online races through **Race online** on the main menu. The server side is the hub's `racer_match.ts`, which is merged and stays off behind the hub's `racer_online` switch: until that is on for an account, the menu does not show the entry at all. The development server can also play an online race against a match that runs in the page.

## The online screens

Every room goes through the hub, so a player has to come from the hub, as a guest or with an account. Without a hub session the page sends nothing. With one it asks `racer.version` once, over plain HTTP (`src/online/offered.js`), and shows **Race online** on the main menu only if the hub answers `enabled: true` for this account.

1. **Race online** connects and asks the hub `racer.version`. The page goes on only if `enabled` is true for this account and both versions match this build. It asks again before a search, a new room or a code when the answer is more than a minute old. The hub looks at the switch as well, each time somebody makes a room or enters one; only a player who already has a seat gets back in while it is off.
2. **Find a race** joins an open quick race or waits in the queue. **Create a private room** makes a room on a chosen circuit and shows its code. **Join with a code** takes one.
3. **The room** lists up to six players with Ready or Not ready. The circuit loads while they wait, and Ready unlocks when it is there. A private race starts when everyone is ready; a quick race also starts by itself 45 seconds after its first player.
4. **The race** says when somebody drops out (the computer drives their kart) and when they are back. If this player's own connection drops, the page tries to get back for 25 seconds; the hub closes an empty race after 30. A page that sends nothing for 3 seconds (a locked phone) loses the wheel to the computer and gets it back with its next input. A page that is loaded again during a race goes back into it by itself: the tab remembers its room for 15 minutes (`src/online/room-memory.js`).
5. **The result**, then **Race again**, another search or a new room. The offer to race again stands for a minute. The first player who takes it makes a new match with the same circuit, code and players; the others see who asked and join with the same button. That match starts when everyone who was still in the room when it was made is there and ready (somebody else with the code does not count for them), or, once 30 seconds have passed, when everyone who came is ready. Every race is a match of its own, so its result and its rewards are counted once.

To try it on one machine, in three terminals or tabs:

```
node scripts/stand-in-hub.mjs --port 7451 --laps 1
VITE_NAKAMA_URL=http://127.0.0.1:7451 npm run dev:muted -- --port 5199
```

Then open `http://127.0.0.1:5199/#t=nova` in one browser window and `#t=rook` in another: the name after `t=` signs in as that player. The stand-in runs the real match host under the hub's room rules, over the same messages the hub SDK sends to Nakama. It has addresses that turn the switch off, cut a player's connection or keep it cut; they are listed at the top of the file. It is not Nakama: accounts, Relics, rate limits and the real queue's timing are not in it.

## Message flow

```
client                               host
  | -- HELLO {version, car, driver} --> |   seat request
  | <-- WELCOME {phase, you, room} ---- |
  | <-- LOBBY {players} --------------- |   whenever the roster changes
  | -- PING / <-- PONG ---------------- |   6 quick ones, then 1 per second, all match long
  | -- READY -------------------------> |
  |          (all ready)                |   builds the race: humans first, AI in the rest
  | <-- START {startTick, seed, seats}  |   startTick is ~2 s ahead, the same for everyone
  |                                     |
  | -- INPUT (my frames) every 2 ticks> |   sent a few ticks before the host needs them
  | <-- INPUTS (what the host used) --- |   every 2 ticks, all human seats, plus the hash
  | <-- SEAT {seat, kind, tick} ------- |   a seat changes driver (leave, rejoin, late join)
  | -- KEYFRAME_REQ ------------------> |   on hash mismatch or when far behind
  | <-- KEYFRAME (chunks) ------------- |   full state; also sent unasked on (re)join
  | <-- RESULT {tick, hash, standings}  |
```

Everything travels on the one reliable, ordered WebSocket. Nothing is lost or reordered, only late, and the design leans on that: the client can treat the relayed inputs as a gap-free stream.

## Tick alignment

The host counts ticks from the moment the match is created (`serverTick`, one per `tick()` call, 60 a second). `START` names the `serverTick` at which race tick 0 runs. From then on race tick = `serverTick - startTick`. The three-second countdown is part of the simulation (ticks 0 to 179).

The client estimates the server's tick from ping/pong round trips, anchored on the fastest recent round trip, and runs ahead of it by the **input lead**: the one-way trip in ticks, plus a jitter allowance, plus two ticks of safety, plus one because inputs go out every second tick. With every relayed batch the host reports how early each seat's inputs actually arrived, and the client raises its lead when that margin goes below one tick and lowers it slowly when it stays above four. A stall (inputs far too late) is ignored for this purpose: no lead can cover it.

The local tick clock never jumps for small errors. It runs up to 4% fast or slow until it lines up. Only a gap of more than ten ticks is closed directly, by simulating up to twelve ticks per frame.

Measured leads: 5 ticks at 20 ms one-way latency, 8 at 60 ms, 13 at 120 ms, 23 at 250 ms. The lead is not input delay: the player's own kart responds on the next tick. It is how far ahead of the server the client simulates, so a longer lead means a deeper prediction of everyone else.

## What the host sends, and when

Each `tick()` the host, for every human seat, takes the input for that tick from that seat's queue:

- If the input for this tick is there, it is used as sent.
- If not, the last input is repeated without its button presses, for up to 30 ticks (0.5 s), then the seat coasts.
- A frame that arrives after its tick is too late to steer with, but its button presses are kept and delivered on the next ticks, at most one press per button per tick. A press is never dropped and never applied twice. Frames more than two seconds late are discarded.

Then it steps the world and adds what it used to a batch. **Every 2 ticks** the batch is broadcast. Two was chosen by measurement (table below): it halves the message count, and the fixed per-message envelope is most of the bytes, at the price of at most one tick (16.7 ms) of extra delay on half the remote inputs. Relaying every tick costs 13.6 KB/s instead of 8.8 for 12 players; every third tick would cost 7.1 but makes each correction up to 33 ms staler.

In a batch each seat's input is written in full (8 bytes) only when it differs from that seat's previous tick; otherwise it costs one bit. Each seat also carries one byte: how early its inputs arrived.

Every 30 ticks the batch carries the host's state hash for the tick it has just reached (4 + 8 bytes riding in a message that was going out anyway).

## The rollback loop

The client tracks two numbers: `present` (ticks it has simulated; what is on screen) and `frontier` (the host's inputs are known for every tick below it). Each frame:

1. **Take in the stream.** Each relayed input is compared with what the client used for that seat on that tick. The earliest tick that differs is the rollback point.
2. **Roll back if needed.** Restore the newest saved state at or before the rollback point and re-simulate to `present`: confirmed inputs below the frontier, then the player's own recorded inputs and each other human's last known input, held, above it. If every prediction was right, nothing is re-simulated.
3. **Check hashes** for ticks that are now final.
4. **Step forward** as many new ticks as the clock asks for (normally one), sampling the local controls once per tick.
5. **Send** the new input frames, with the two previous ones repeated.

Saved states are `captureSnapshot` checkpoints, taken every 4 new ticks and at the frontier during a replay. The newest one at or below the frontier is the confirmed state.

**Bounds.** The present may run at most 120 ticks (2 s) past the frontier. If the server goes quiet for longer, the client holds there (`stalled`) rather than predict further, and resumes when the stream does: late is not lost, so no resync is needed. In the other direction, a client that stopped simulating (a hidden tab) fast-forwards through the inputs it missed at up to 12 ticks per frame; if it is more than 600 ticks (10 s) behind, or out of input history, it asks for a keyframe instead. This replaces "pause when the tab is hidden", which cannot work online.

**Events.** A tick can be simulated several times, so events are filtered:

- An event is announced the first time it is predicted. When its tick is replayed, the same event (same kind, same seat, same detail) is recognised and not announced again, even if it moved by a tick.
- An event that only appears after a rollback is announced then, marked `late`.
- An event that was announced and then did not happen is followed by a `cancel`.
- `finish` is only announced when its tick is final.

**Smoothing.** After a rollback each kart's old and new positions are compared and the difference becomes a decaying offset (`correction(seat)`, from the existing `createPredictionSmoother`), so a corrected kart glides to its place over about a tenth of a second instead of snapping. Large corrections and rescues snap.

## Seats changing hands

- **Leave.** `host.leave(player)` hands the seat to the AI from the tick the host runs next and broadcasts `SEAT {seat, AI, tick}`. Every client applies the change at that same tick (rolling back if it had predicted past it). The seat stays reserved for the player.
- **Rejoin.** The player says `HELLO` again and gets `WELCOME` plus a keyframe. The AI keeps driving until the player's first input arrives; on that tick the host announces `SEAT {seat, human, tick}`. Presses in that first packet for ticks the AI drove are dropped, not replayed after the takeover.
- **A match that goes silent.** The hub gives an account's place to its newest page and tells the old page nothing, and a match can die without a word. A page in a room hears the answer to its clock pings about once a second, so after 3 s without any message it says "Waiting for the race server", and after 10 s it asks the hub something on the same connection (`src/online/flow.js`). If the hub answers and the match is still silent, the page leaves the match and says that the player may be racing in another tab. Staying would freeze it, and its next reconnect would take the place back from the other tab. If the hub does not answer either, the connection itself is dead, and the SDK reconnects.
- **A re-join that is too slow.** The SDK reports `rejoin_failed` both for a refusal and for an answer that took over 10 s. The page asks once more by itself; only a refusal means that the race or the room is gone.
- **A player who goes quiet.** A running page sends an input for every tick, even with nothing pressed. When a connected player's inputs stop for `awayTicks` (180, 3 s) the AI takes the seat, the roster shows the player as not connected, and the next input takes the wheel back, like a rejoin without the hello. The seat change is sent as `SEAT` kind 2 (away), and the race still waits for that kart at the finish like for a human's; a player whose connection is gone (kind 0) is not waited for.
- **Late join.** The same, taking a free AI seat (switchable with `allowLateJoin`). The car stays the one the seat started with.
- **Results.** A row in `RESULT` has `human: true` and the player's name only if the player was driving when it was decided: as the kart crossed the line, or at the end for a kart that did not finish. A finish the AI drove after the player left is reported as `human: false`, named `"<player> (CPU)"`. `raceTicks` counts from GO to the kart's finish (or to the end of the race), and `drivenTicks` how many of those the player drove: ticks with an input of theirs in force. Silence does not count, neither while the kart rolls on nor while the AI drives. A player who comes back goes on counting.

## When a race ends

The host runs `finishRule: 'all_humans'`: the race ends when every human, and every kart whose player is away for a moment, has finished, or `finishGraceSeconds` (25 s) after the first kart finishes. If nobody finishes it ends `raceTimeLimitSeconds` (600 s) after the start, inside the hub's 15-minute room timeout, with every kart unfinished. The limit goes to clients in the race config so their worlds end on the same tick; `createSimWorld` applies the same 600 s by default to every multi-seat finish rule, and none to single player (`primary`).

## Keyframes

A keyframe is the complete `captureSnapshot` state in a compact binary form: strings and object layouts are written once and referenced, integers are variable-length, floats are stored exactly (32-bit when that loses nothing, 64-bit otherwise). It restores bit-identically, including `Infinity`, which JSON turns into `null`. The codec walks whatever the snapshot contains, so new simulation fields need no change here.

Keyframes are split into chunks of at most 4,096 bytes so every message stays under Nakama's 8,192-byte limit after base64 and the envelope (5.6 KB per chunk on the socket). Sizes are in the tables below. A keyframe carries the host's hash for that tick; the client verifies it after applying, and if it does not match it puts back the state it had and asks again.

Nothing the client waits for can be lost for good. While it is waiting for a keyframe it asks again every 1.5 s, and a hello that gets no answer is sent again on the same timer. On the host a keyframe request that comes too soon after the last one is not dropped: it is answered as soon as the limit allows.

## Input validation on the host

- The sender must own the seat named in the packet.
- The packet must be exactly `2 + 12 × count` bytes with 1 to 4 frames.
- Each frame's tick must be no more than 60 ticks ahead and no more than 120 behind the tick the host is about to run.
- Rate limit per player: 72 input messages a second with a burst of 240 (a stalled connection delivers everything it held at once, so the burst covers four seconds of honest input), and 5 control messages a second with a burst of 10.
- At most one keyframe a second per player and per seat, however it is asked for (a request, a repeated `HELLO`, or leaving and rejoining). One that has to wait is sent when the second is up.
- `host.receive()` cannot throw. Every field of every client message is type-checked before use, anything malformed is dropped and counted in `host.stats`, and a catch-all guards the rest, because an uncaught error in the server's match loop would end the match for everyone. A fuzz test feeds it thousands of hostile messages.
- `HELLO` must carry the current network and simulation versions and a valid car and driver (`validateRacerChoice`; the Relics come from the server, see "Car and driver ownership").

## Protocol

Opcodes 1 to 13 are unchanged from `src/net/protocol.js`. JSON for rare messages, binary for frequent ones.

| Op | Name | Direction | Payload |
| --- | --- | --- | --- |
| 1 | HELLO | client to host | JSON `{v, sim, car, driver, name}` |
| 2 | WELCOME | host to client | JSON `{v, sim, phase, serverTick, you, room, race, players}` |
| 3 | READY | client to host | JSON `{ready}` |
| 4 | START | host to client | JSON `{serverTick, you, race: {courseId, laps, seed, startTick, seats, ...}}` |
| 5 | INPUT | client to host | `[u8 seat][u8 count][count × 12-byte intent frame]`, newest first (the existing frame from `src/sim/intent.js`) |
| 7 | RESULT | host to clients | JSON `{tick, hash, standings: [{place, seat, car, driver, finishUs, human, name, raceTicks, drivenTicks}]}` |
| 9 | LOBBY | host to clients | JSON `{phase, players}` |
| 10 | PING | client to host | `[u32 token]` |
| 11 | PONG | host to client | `[u32 token][u32 serverTick]` |
| 14 | INPUTS | host to clients | `[u8 flags][u32 startTick][u8 tickCount][u16 seatMask]`, then per seat `[i8 margin][change bits][8 bytes per changed tick]`, then if `flags & 1` `[u32 hashTick][8-byte hash]` |
| 15 | HASH | host to clients | `[u32 tick][8-byte hash]` (standalone form; the host normally uses the INPUTS trailer) |
| 16 | KEYFRAME_REQ | client to host | `[u8 reason][u32 tick]` |
| 17 | KEYFRAME | host to client | chunk `[u16 id][u8 index][u8 count][bytes]`; whole payload `[u8 reason][u32 tick][8-byte hash][u16 seatMask][8 bytes per seat][snapshot]` |
| 18 | SEAT | host to clients | `[u8 seat][u8 kind][u32 tick]`; `kind` is 0 (AI), 1 (human) or 2 (AI, for a player who is connected but silent) |
| 19 | ERROR | host to client | JSON `{error}` |
| 20 | REMATCH | client to hub | JSON `{yes: true}`. Answered by the hub's match handler, not by the match host |
| 21 | REMATCH_STATE | hub to clients | JSON `{phase, waitS, matchId, name, reason}`; `phase` is `open` (`waitS`: how long the offer stands), `started` (with the next match, who asked, and in `waitS` how long that match still waits for the group) or `closed`. `open` can follow `started`: the next match closed because nobody stayed in it |

## One interface for both modes

`src/race-runner.js` documents the `RaceRunner` interface and provides `createLocalRaceRunner` (one human seat, AI rivals, no network: a thin shell over `createSimWorld`). `src/net/online-runner.js` provides `createOnlineRaceRunner` (the rollback client behind the same interface). A game loop calls `runner.advance(dt, sampleControls)`, draws `runner.world`, and reads `runner.hud()` and `runner.drainEvents()`.

A test confirms the claim "one engine": an online race with one human and the same race run offline with the same seats and inputs end in the same state hash. `results()` has the same shape in both (`src/race-results.js`), and that is tested too.

`src/main.js` uses this interface for every race: `advance`, `alpha`, `previousKart`, `correction`, `hud`, `drainEvents`, `localSeat` and `localActor`. What belongs to one player on one machine stays in `src/session.js`, on top of the local runner, hung on two hooks the runner calls around every tick (`onBeforeTick`, `onAfterTick`):

- Time Trial ghosts: recording, the stored best lap, `session.ghost()` and `ghostSetup`.
- Records: `session.best`, `reloadBest`, saving a record at the finish.
- Test Drive tools: `session.select(item)`, the hazards switch, restarting from a chosen sector at speed.
- Formatted split text (`splitText(hud().split)`).
- Pausing: offline the loop stops calling `advance`. An online race cannot pause; its menu opens over a race that keeps running.

How the game deals with the two things that differ online:

- **Which kart is the player's.** Everything drawn or heard follows `runner.localSeat` and `runner.localActor`: the camera, the HUD, the minimap, the engine sound, which rivals fade when they block the view, which karts carry a distant build, and the extras only the driver sees. `world.state.player` and each actor's `isPlayer` still mean seat 0 inside the simulation (the AI and the server use them); nothing on screen reads them. `runner.hud()` gives the lap, sector, place and split for the local seat, and for seat 0 it is exactly what the simulation keeps (a test compares them on every tick of a full race on Test Track 01 and of the first lap on the other circuits).
- **Hooks that fire again when ticks are replayed.** `runner.resimulating` is true from the moment a saved state is put back until the replay is done. Item effects go through `runner.noteEvent`, which gives them the same treatment as the simulation's own events: announced once, marked `late` when they first show up in a replay, and followed by a `cancel` when a replay no longer produces them. `src/race-cues.js` plays them and stops a sound or removes an effect on `cancel`. Item meshes are kept through a replay (below).

## Measurements

Simulated matches, 45 s of racing each, every seat human unless stated (the worst case for bandwidth and rollback). Half the scripted drivers steer like a keyboard, half like an analog stick. Latency is one way; jitter is a quarter of it. "KB/s" counts what is on the socket: the binary payload, base64, Nakama's JSON envelope and the WebSocket frame header. Milliseconds are V8 on an Apple M5 Pro; the audit's working assumption is that a phone is five to six times slower. Reproduce with `node --import ./tests/register-sdk-hook.js scripts/bench/netcode-bench.mjs`.

### Per player, every seat human, 45 s of racing, relay batch 2 ticks, inputs sent every 2 ticks

| Seats | One-way latency | Down KB/s (payload only) | Up KB/s (payload only) | Msgs/s down / up | Input lead (ticks) | Re-simulated ticks per frame: mean / worst | Cost per frame: mean / worst (ms) | Hash mismatches |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 6 | 20 ms | 6.42 (2.01) | 5.99 (1.50) | 31.0 / 31.0 | 5.0 | 4.2 / 11 | 0.18 / 2.55 | 0 |
| 6 | 60 ms | 6.36 (1.97) | 5.98 (1.50) | 31.0 / 31.0 | 8.2 | 6.9 / 17 | 0.18 / 2.40 | 0 |
| 6 | 120 ms | 6.39 (1.99) | 5.98 (1.50) | 31.0 / 31.0 | 13.0 | 10.9 / 27 | 0.23 / 1.49 | 0 |
| 6 | 250 ms | 6.45 (2.04) | 5.97 (1.50) | 31.0 / 30.9 | 23.3 | 16.9 / 47 | 0.35 / 3.63 | 0 |
| 12 | 20 ms | 8.75 (3.76) | 5.99 (1.50) | 31.0 / 31.0 | 5.0 | 4.2 / 11 | 0.25 / 2.70 | 0 |
| 12 | 60 ms | 8.76 (3.77) | 5.98 (1.50) | 31.0 / 31.0 | 8.2 | 7.1 / 17 | 0.50 / 6.66 | 0 |
| 12 | 120 ms | 8.70 (3.72) | 5.98 (1.50) | 31.0 / 31.0 | 13.3 | 11.3 / 27 | 0.59 / 6.83 | 0 |
| 12 | 250 ms | 8.75 (3.76) | 5.97 (1.50) | 31.0 / 30.9 | 22.7 | 17.0 / 47 | 0.88 / 9.53 | 0 |

### Events revised by rollback (share of all events delivered)

| Seats | Latency | All karts: first seen after a rollback | All karts: predicted, then undone | Own kart: first seen after a rollback | Own kart: predicted, then undone |
| --- | --- | --- | --- | --- | --- |
| 6 | 20 ms | 34.6% | 3.4% | 5.6% | 1.7% |
| 6 | 60 ms | 41.3% | 3.3% | 1.6% | 0.8% |
| 6 | 120 ms | 34.7% | 21.3% | 8.7% | 13.8% |
| 6 | 250 ms | 32.2% | 33.6% | 10.7% | 27.9% |
| 12 | 20 ms | 36.7% | 3.4% | 2.7% | 1.7% |
| 12 | 60 ms | 31.5% | 16.0% | 7.3% | 12.8% |
| 12 | 120 ms | 33.5% | 20.5% | 12.3% | 20.2% |
| 12 | 250 ms | 34.5% | 39.7% | 35.4% | 52.0% |

### Keyframe size (binary, before base64)

| Seats | Smallest | Mean | Largest | Messages at 4,096 B per chunk | Largest on the socket |
| --- | --- | --- | --- | --- | --- |
| 6 | 4329 B | 5290 B | 6933 B | 2 | 9.58 KB |
| 12 | 6906 B | 8307 B | 10650 B | 3 | 14.73 KB |

### Relay batch size and input send rate (12 seats, 60 ms)

| Relay batch | Client sends every | Down KB/s | Up KB/s | Msgs/s down / up | Re-simulated ticks per frame (mean) |
| --- | --- | --- | --- | --- | --- |
| 1 tick | 1 tick | 13.63 | 10.86 | 61.0 / 60.9 | 10.3 |
| 2 ticks | 1 tick | 8.75 | 10.86 | 31.0 / 60.9 | 6.5 |
| 2 ticks | 2 ticks | 8.76 | 5.98 | 31.0 / 31.0 | 7.1 |
| 3 ticks | 2 ticks | 7.07 | 5.98 | 21.0 / 31.0 | 5.1 |
| 3 ticks | 3 ticks | 7.06 | 4.04 | 21.0 / 21.0 | 5.4 |

### Typical room: 6 seats, 3 humans and 3 AI

| Latency | Down KB/s | Up KB/s | Re-simulated ticks per frame: mean / worst | Cost per frame: mean / worst (ms) |
| --- | --- | --- | --- | --- |
| 20 ms | 5.39 | 5.99 | 3.6 / 11 | 0.13 / 1.30 |
| 60 ms | 5.49 | 5.98 | 6.3 / 17 | 0.21 / 1.35 |
| 120 ms | 5.55 | 5.98 | 10.0 / 27 | 0.37 / 1.96 |
| 250 ms | 5.49 | 5.97 | 14.8 / 48 | 0.47 / 4.37 |

What the numbers say:

- **Download is 8.8 KB/s per player with 12 humans and 6.4 KB/s with 6**, about 31 messages a second. The audit estimated 10 to 15 KB/s for 12. Latency does not change it.
- **The envelope dominates, not the data.** Of the 8.8 KB/s, 3.8 KB/s is payload; the rest is base64 (a third more) and about 115 bytes of JSON envelope on each of 31 messages (3.6 KB/s). With 6 humans the payload is under a third of the total. Inside the payload, analog steering dominates: a stick changes value nearly every tick, so that seat costs 8 bytes a tick, while a keyboard seat mostly costs one bit.
- **Upload is 6.0 KB/s** at 31 messages a second, the same in every room: two new input frames plus two repeated ones (50 bytes) per message, of which three quarters is envelope and base64.
- **Rollback cost grows with latency, not with player count per se**: about 4 re-simulated ticks per frame at 20 ms, 7 at 60 ms, 11 at 120 ms, 17 at 250 ms. In milliseconds per frame that is 0.2 to 0.9 on this machine for 12 karts, with single worst frames of 2.7 to 9.5 ms. On a device five times slower, 12 karts at 250 ms would average about 4 ms a frame and occasionally miss a frame; 6 karts at 120 ms would average about 1 ms.
- A stall is paid back in one frame: after the stream stops for S ms the next rollback replays about S/16.7 extra ticks, capped at 120 (about 20 ms for 12 karts here).
- **Zero hash mismatches** in every run.

Events and rollback: most revised events are `bump` (it fires on every tick of a contact, and whether two karts touch is exactly what a wrong guess about a rival changes). In a 12-human pack at 60 ms, 0 of 144 of a player's own `boost` events and 0 of 34 `pickup` events arrived late, and 2 boosts were cancelled; at 250 ms, 3 of 40 pickups arrived late and 8 were cancelled. Other karts' boosts always arrive late, because a rival's button press cannot be predicted. The UI should rate-limit bump cues and treat a `cancel` as "stop that cue".

Batch size: relaying every tick costs 13.6 KB/s down and the most rollback work, because a rollback then runs on every frame. Every 2 ticks is the default. Every 3 ticks saves another 1.7 KB/s and some CPU, but each correction is up to 33 ms staler, so remote karts jump further when corrected; it stays available through `inputBatchTicks`.

## In the game: the online test race

`npm run dev`, then open `http://127.0.0.1:5173/?online=loopback`. Quick Race now leads to a lobby and an online race. Address options: `latency` (one-way milliseconds on every connection, default 60), `jitter` (default a quarter of the latency), `stall` (chance per message of a 200 to 600 ms hold-up), `seats` (2 to 12, default 6), `humans` (players including this one, default 3; the rest are AI) and `laps`. Time Trial and Test Drive stay offline. A production build ignores the switch and does not contain the code (`src/online-switch.js`).

What runs is the real thing at both ends. The page holds the authoritative match host (the code the server will run) and this player's real online runner, joined by simulated connections (`createLoopbackMatch`). The other players are rollback clients too, steered by the AI's decision code, so their steering changes on almost every tick like an analog stick: the hardest case for prediction. They join first, so this player is never in seat 0.

Checked in the browser, with the measuring harness driving this player's kart (`scripts/bench/browser-harness.md`):

- A hidden or frozen page: after 3 s the client caught up in half a second without a resync; after 15 s it asked for the full state once and carried on. The in-page server keeps running while the page is hidden, as a real one would.
- The menu during a race opens over a race that keeps running; closing the lobby leaves the match; the results list comes from the server's result message.

### Frame cost in the real game

Full three-lap races on Test Track 01, Apple M5 Pro, the Claude desktop app's browser pane, Auto graphics, 26 and 27 November 2026, on `main` as of #24 (the rebuilt circuits, lighting and shadows; the three circuits #27 added were checked afterwards, not measured). Everyone on the same simulated connection; jitter a quarter of the latency. "Client work" is everything this player's online side does in a frame: take in the server's inputs, put back a saved state and re-run ticks when a guess was wrong, step the new tick, tidy item meshes and play cues. Single player's share of this is stepping its one tick. "Whole frame" is all script time in a frame, drawing included, without the in-page server and other players, which a real client does not run.

| Karts (players) | One-way latency | Compared with the host / different | Client work per frame: mean / 99% / worst (ms) | Ticks re-run per frame: mean / worst | Input lead (ticks) | Whole frame: mean (ms) | Frames over 50 ms | Shaders compiled after GO |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 6 (3) | 20 ms | 625 / 0 | 0.17 / 0.5 / 1.0 | 4.3 / 11 | 5 | 1.08 | 0 | 0 |
| 6 (3) | 60 ms | 619 / 0 | 0.23 / 0.7 / 4.8 | 6.7 / 17 | 8 | 1.18 | 0 | 1 |
| 6 (3) | 120 ms | 624 / 0 | 0.34 / 1.0 / 1.9 | 10.7 / 27 | 13 | 1.40 | 0 | 0 |
| 6 (3) | 250 ms | 619 / 0 | 0.50 / 1.7 / 5.3 | 16.3 / 46 | 26 | 1.73 | 0 | 0 |
| 12 (6) | 20 ms | 633 / 0 | 0.58 / 1.7 / 4.1 | 4.4 / 11 | 5 | 2.57 | 1 | 1 |
| 12 (6) | 60 ms | 623 / 0 | 0.71 / 2.2 / 4.0 | 6.8 / 16 | 8 | 2.73 | 2 | 1 |
| 12 (6) | 120 ms | 631 / 0 | 0.92 / 3.3 / 10.9 | 11.0 / 25 | 12 | 2.89 | 1 | 1 |
| 12 (6) | 250 ms | 639 / 0 | 1.55 / 6.3 / 11.2 | 16.7 / 46 | 23 | 3.74 | 0 | 1 |

Every race finished with the server's result on screen, no resync was ever needed, the client never had to wait for the server, and the console stayed empty. Crestline Ridge and Switchback Summit were raced once each at 60 ms with 6 karts: 771 and 857 comparisons, none different. (The Switchback Summit race was also left frozen for several minutes part-way through; it took the full state from the host and carried on.) After #27: Crown & Cloister at 60 ms, 832 comparisons, none different; a 12-kart start on Neon Grid at 120 ms, 76, none different.

How far to trust the millisecond columns: the machine was doing other work during the 12-kart runs (the in-page server's own cost read twice what it had an hour earlier), and the same eight races run before the new circuits were merged in, on a quieter machine, read 0.16 / 0.27 / 0.33 / 0.44 ms of client work with 6 karts and 0.36 / 0.51 / 0.70 / 0.98 ms with 12. Take the 12-kart rows as an upper bound. Either way the client work is a small part of a 16.7 ms frame on this machine; on a phone five to six times slower, 12 karts would cost 2 to 9 ms a frame, which leaves room at 20 to 120 ms and is tight at 250 ms.

The frames over 50 ms in the 12-kart races (57 to 89 ms, one or two a race) are spent inside the renderer's draw call with nothing new sent to the graphics card and no shader compiled. `main` shows the same thing in single player without this work: 29 to 33 ms frames alone, 59 to 79 ms when the machine is busy. They come from the new scenery and shadows, not from the netcode, and a 12-kart grid makes them longer. The one shader compiled mid-race (a 4 to 8 ms frame) belongs to a material that was gone from the scene by the end of that frame; it has not been tracked down.

Events, 12 karts: of 4,326 announced at 20 ms, 928 were first seen after a correction and 92 were taken back; at 250 ms it was 2,860 and 2,266 of 9,069. With 6 karts at 60 ms: 426 late and 54 taken back of 1,720.

### Item meshes through a correction

A correction puts a saved state back, and that removes every item object (shots, traps, shields) and creates the saved ones again, then re-runs a few ticks. Measured with 6 karts at 20 ms, where corrections are most frequent, about three item objects alive on average:

| | Meshes kept (now) | Meshes dropped and rebuilt on every correction |
| --- | --- | --- |
| Client work per frame, frames with items alive: mean / worst (ms) | 0.17 / 1.0 | 0.24 / 1.6 |
| Times an object was given a mesh from scratch, in one race | 2,161 | 28,322 |
| Meshes built | 111 | 902 |
| How much of its trail a shot in flight showed | 95% | 77% |

So rebuilding cost a third more client work, and it was visible: a rebuilt mesh only knows the few ticks the correction re-ran, so a shot's trail was cut short, most on a good connection where a correction reaches back only four ticks. Now `src/gameplay.js` keeps the mesh of an object that a replay removes and hands it back when the same object returns (same id, or the same kind, owner and moment of creation if the replay shifted the ids), draws nothing while old ticks are re-run, and after the frame's advance `play.settle()` drops the meshes that did not come back and draws the rest once. `?reuse=0` switches this off for a comparison.

### Rivals outside the camera at the start

A kart's pictures are sent to the graphics card the first time it is drawn. `main`'s race-load draw of the whole scene (#24) covers every picture that has arrived by then. One still downloading cannot be sent, and a rival behind the camera or far away is not looked at again for a while. Single player rarely notices: the player starts at the back of the grid with every rival in view. Online the player can start anywhere, and on a 12-kart grid the first sight of such a rival cost 75 to 117 ms, four times in the first fifteen seconds of one race. The warm-up now keeps checking the rivals' pictures for fifteen seconds after the start and sends each one as it arrives (`src/shader-warmup.js`). After it, the worst frame in the first fifty seconds of the same race was 15 ms.

## What the hub server needs

The match host is part of `build/racer-sim.js`, so the server side of an online race is this repo's code end to end. What `metaverse-hub` adds is a Nakama match handler that passes calls through. That handler has run on a real Nakama and is on the hub's `main`: `server/modules/src/games/racer_match.ts`, from [crrreatorrr/metaverse-hub#209](https://github.com/crrreatorrr/metaverse-hub/pull/209). Its own description is `docs/games/sproto-racer-online.md` there. The outline below is what the host's interface requires; "On a real Nakama" after it says what the handler does differently and what was measured.

**In the bundle** (all on the `RacerSim` global, created lazily so nothing is frozen at start-up):

- `RacerSim.createMatchHost(options)`: one per match. `options.send(playerId, opCode, data)` is required; `data` is a `Uint8Array` for the frequent binary messages and a string for the rare JSON ones. Other options: `courseId`, `seed`, `laps`, `seatCount` (6 today, up to 12), and the limits in `HOST_DEFAULTS` (`src/net/match-host.js`).
- `RacerSim.netInfo()`: `{ netVersion, simVersion, tickRate: 60, op }`, the versions a client must match and the op codes.

**The handler, call for call:**

| Nakama hook | What it does |
| --- | --- |
| `matchInit` | Pick the circuit and a seed (from the match parameters; the seed can be any 32-bit number, e.g. from `nk.uuidv4()`), create the host with a `send` that calls `dispatcher.broadcastMessage(opCode, payload, [presence], null, true)`, where `payload` is the string as given or, for a `Uint8Array`, its bytes as an `ArrayBuffer` (`data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)`), and return `tickRate: 60` with the label from `makeMatchLabel({ courseId, players, maxSeats, open: true })` (`src/net/protocol.js`). The client's `src/net/hub-lobby.js` searches with `buildOpenMatchQuery`, which always matches `kind`, `open`, `version` and `simVersion`, and `courseId`, `mode` and `players` (below `maxSeats`) when it is asked for them, so a label without those keys is not found. Update `players` as presences join and leave. |
| `matchJoinAttempt` | Accept while the room has a free human seat or the user already owns a seat (a rejoin). |
| `matchJoin` | `host.join(userId, { name })` for each presence. Keep a map from user id to presence for `send`. |
| `matchLeave` | `host.leave(userId)` for each presence. The host counts presences per user, so a reconnect whose new presence joins before the old one leaves keeps the player. When the last one leaves, the seat goes to the AI and comes back if the player rejoins. |
| `matchLoop` | For each message: `host.receive(message.sender.userId, message.opCode, new Uint8Array(message.data))`. The host decodes JSON messages from bytes itself. Then `host.tick()` exactly once. When `host.phase` is `'finished'`, write results from `host.results` and end the match after a short grace period. Update the label to `open: false` when `host.phase` leaves `'lobby'` unless late joins are wanted. |
| `matchTerminate` | Nothing to save; the host holds no resources. |

Things the handler must respect:

- **One `host.tick()` per loop, no catch-up.** The clients pace themselves from the tick numbers the host sends. If the server falls behind, the race slows for everyone rather than skipping.
- **`host.receive` never throws**, and drops and counts malformed input (`host.stats`). The handler does not need to validate payloads, only pass them on.
- **Message size.** The largest message is a keyframe chunk: 4,096 bytes, 5.6 KB on the socket after base64 and the envelope, under the 8,192-byte limit. Nothing needs raising.
- **Car and driver ownership.** The host checks the choice against the Relics given to `host.join(userId, { relics })`, never against anything the page says. The hub's handler looks them up in its own records when a player joins. Without them the player counts as owning none: anything that needs a Relic is refused with `locked_car` or `locked_driver`. A player who already has a seat keeps its car and is not checked again. `RELIC_UNLOCKS` in `src/hub/unlocks.js` has no filled row yet, so today nothing is locked.
- **Versions.** A client whose `simVersion` differs from the bundle's is refused at hello with `sim_version_mismatch`. The game client and the server bundle therefore have to be deployed together; the bundle's version changes whenever anything under `src/sim` or the match host changes.

### On a real Nakama

Nakama 3.41.0 in Docker on an Apple M5 Pro, 27 November 2026, with the handler from the hub pull request above.

What the handler does that the outline does not say:

- It passes the host a `broadcast` as well as a `send`, so a relayed input batch is one Nakama call for the whole room.
- `broadcastMessage` accepts a string or an `ArrayBuffer` and throws on a `Uint8Array`, so every binary message is copied into a buffer of its own, as the table says. Nakama keeps that buffer until the socket writes it.
- The name other players see is the hub account's. The `name` in HELLO is replaced before the host reads it.
- Six karts and up to six players a room, three laps, `allowLateJoin: false`: nobody new joins once the race is set up, and the label closes then. A player who holds a seat can always come back.
- A public lobby starts 45 s after its first player is in, ready or not (`host.start()`).
- Rooms need the hub's `racer_online` flag, which is off.

One full race: Test Track 01, three laps, six karts. Three were this repo's rollback client (`src/net/rollback-client.js`, steered by the scripted driver in `tests/net-harness.js`) over real sockets through the hub SDK; three were the server's AI. One client's socket was dropped for three seconds, twenty seconds in.

| | |
| --- | --- |
| Race length | 19,356 ticks (5 min 23 s) |
| Compared with the host / different | 646 / 0, 646 / 0 and 640 / 0 for the three clients |
| Result | all three ended on the server's result, and its hash equalled the hash of each client's own final state |
| The dropped client | back with one keyframe of 5,692 bytes (two chunks), in agreement to the end; about a second of its updates were spent waiting for it |
| Corrections | 8,264, 9,121 and 8,262 over the race; the longest re-ran 10 ticks, 16 for the client that dropped |
| Input lead | 5 ticks, all on one machine |
| Match loop on the server (Nakama's copy of the match state, the handler, the host's tick), 19,480 loops | mean 2.41 ms; of the last 600, half at 2 ms or less, 95% at 3 ms or less, 99% at 4 ms or less (whole milliseconds); ten loops over 8 ms |
| Slowest loop | 58 to 87 ms over three runs, once per race: the loop in which everyone is ready and the host builds the circuit, two seconds before the start |
| Input the host took | 57,891 frames in 28,949 messages; 26 late (around the drop), one refused (sent before the returning client's HELLO), none malformed or over the rate |

So a browser client and the server inside a real Nakama agree, tick for tick, for a whole race. The 2.41 ms is higher than the 1.33 ms a tick measured below in bare Goja; the difference is Nakama and Docker. Not measured: the production host, twelve karts, a real network.

**Measured in Goja** (the engine Nakama runs match handlers in), on an Apple M5 Pro, by replaying a recorded match: `scripts/bench/host-transcript.mjs` records every join, leave, message and tick of a simulated race (three connection qualities, one player dropping for three seconds and rejoining), and `gojabench -host` feeds the same calls to the bundled host.

| Room | Ticks | Host tick in Goja: mean / p95 / p99 / max | All message handling |
| --- | --- | --- | --- |
| 6 karts, 3 humans, Crestline Ridge | 24,031 | 1.33 / 1.73 / 2.30 / 5.7 ms | 1.3 s in total over the match |
| 12 karts, 6 humans, Switchyard GP | 28,710 | 3.47 / 4.89 / 7.70 / 21.3 ms | 3.1 s in total over the match |

The budget is 16.7 ms a tick. The 12-kart match has single ticks over it (the worst was 21 ms; 99% are under 8 ms), which matches the sim benchmark's finding that a 12-kart start is the heaviest moment; a late tick slows the race for a moment rather than breaking it. In both engines each replay ends in the same race, with the same count and checksum of every byte sent (36,609 messages and 1.67 MB for the 6-kart match, 87,773 and 6.24 MB for the 12-kart one), so a browser client and the Goja server agree. `tests/server-bundle-host.test.js` repeats the Node half of this in `npm test`.

## Not covered yet

- No race on the production hub: the `racer_online` switch is off there. The screens were tried in up to four browsers against a real Nakama on one machine, and against `scripts/stand-in-hub.mjs`. There is no car change inside a room, nor between two races of the same group.
- Not measured on a real network or on the production server: the one real-Nakama race ran with server and clients on one machine. Bandwidth figures count the JSON envelope, base64 and the WebSocket frame header; they do not count TCP/IP headers or TLS framing.
- Cues the game works out from what is on screen rather than from events (the crash sound, the place change pop-up, the Sky Lane sounds) follow the predicted race. They cannot fire twice for one change, but a change that a correction undoes and then makes again is announced again.
- One or two frames of 57 to 89 ms in a 12-kart race, from `main`'s new scenery and shadows (see "Frame cost in the real game"), and one shader compiled mid-race in some online races.
- Not measured on a phone, or with a person driving. The frame costs above are a desktop's, with the stand-in players steering like an analog stick.
- Remote karts are predicted by holding their last input. With an analog stick that is wrong on most ticks (hence a rollback on nearly every frame); it is cheap and correct, but smarter prediction would cut visible corrections at high latency.
- A late joiner drives the car the AI seat already had.
- The host does not verify inputs for plausibility beyond range and rate, and does not write a replay log (`createLogRecorder` could be fed from the host's `onTick`).
- Reconnection is the hub SDK's: the page gives it 25 seconds, then says the connection was lost. A page that is loaded again finds its race only in the same browser tab.
- To do: after the device slept, the page does not set its clock to the server's again. The picture can stand still for up to about 10 seconds until the page has caught up.
- To do: what a tab remembers of its room (`src/online/room-memory.js`) does not say that the room is a rematch. After a reload the lobby shows the hint of an ordinary room.
- To do on the hub, before an online result ever pays a reward: ask for a share of `drivenTicks` in `raceTicks`. `human` in a result row only says who drove as the kart crossed the line. An open page with hands off counts as driving, so the share alone does not show that somebody raced.

## Defects found in existing code

Worked around in new files; nothing under `src/sim` was edited. Both were later fixed in the simulation itself (`createKart` lists the take-off fields; `applyState` leaves the kart list empty before the first racing tick), so `restoreSnapshot` is now a second line of defence.

1. **`applySnapshot` leaves stale kart fields.** The driving code adds `airFloorY`, `takeoffPitch` and `takeoffRoll` to a kart the first time it leaves the ground. Restoring a snapshot from before that leaves the old values in place, so a rolled-back world drifted from the host within seconds of the start. `restoreSnapshot` blanks any kart or boost field the snapshot lacks.
2. **The gameplay core's private list of karts in play** is empty in a fresh world until the first racing tick, but `applyState` fills it. The AI reads it when picking a lane, so a rollback during the countdown changed the AI's first move. `restoreSnapshot` resets the gameplay core when the snapshot is from before the first racing tick.

Found while wiring the game, fixed in this repo outside `src/sim`:

3. **The game's item layer could not be saved.** `createGameplay` (`src/gameplay.js`) wraps the simulation's item code for drawing, and did not pass on `captureState`, `applyState` or `objects`. A world built on it took snapshots with no items in them and hashed as if it had none, so the first online race in the game drifted from the host within seconds (10 of 16 comparisons differed). Single player never takes a snapshot, so nothing showed. The layer now passes them on; `qa/online-item-meshes.test.js` holds it.
4. **`resimulating` was false while a saved state was put back**, so the hooks fired by the restore itself looked like new play. It is now true from the restore to the end of the replay.
5. **A rollback client given no controls for a tick threw**, because `controlsToIntentFrame` only defaults a missing argument, not `null`. The client now treats "nothing this tick" as hands off.

6. **AI rivals drove differently on the server's track than on the game's** (in `src/sim`, from #14). The AI eases its steering on ice and puddles, but it read the road's grip only when the track object had no `evalFrame`: that is the game's own track, not the bare one the server uses. So the server's AI ignored ice, the game's did not, and an online race drawn by the game drifted from the host as soon as an AI kart reached a wet patch (11 of 82 comparisons differed). `decide` now reads grip the same way on both paths. Single player is unchanged; the server's AI now matches it. `tests/local-seat.test.js` races both kinds of track side by side on every circuit.

Of the three defects the audit listed, none is on this code's path: the wire snapshot (`rv` key) and JSON state (`Infinity`) are not used, and the host has its own input queue rather than `input-buffer.js`.
