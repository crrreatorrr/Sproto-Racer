# Vendored @metaverse/hub-sdk

- repo: https://github.com/crrreatorrr/metaverse-hub
- branch: main
- sha: b67ac08
- package: packages/hub-sdk @ 0.16.1
- built with: `node scripts/vendor-sdk.mjs`
- iife: dist/hub-sdk.iife.js (global HubSDK; classic script, not a CDN import)
- iife sha256: 20816f2b4334afbe63f46001575270cd7f8ce20c89f5bd84369d98b6343fe9d2
- source src/createHubSdk.ts: 1ef46a916adc7d0f1f3d931096ed38c67e5aa58b29ffcbde07d419c15532d008
- source src/entry/core.ts: 5e2eb6a22940fa7b08d5140b737fc56149c553eaacd2589ce4a1a140e2b69ee9
- source src/entry/feedback.ts: 583017abb73c657612457bed30032456d56889117feb0b88ef0fcdcac6d163b0
- source src/entry/mock.ts: 5fd227082dbd49d8fca1aed953f716668960c65ac42ac3ae0a6ebb170f2c494e
- source src/entry/pb-shop.ts: e385a2de897bb5551104728df0bd78680f854b3e0af8fd872f9d99608a2f8f5d
- source src/entry/progress.ts: c56d8661876320cda53d91809be0c0bcf12a9abc9aa15f137ebe64abfea2b9a9
- source src/entry/realtime.ts: 742a6b0d9cc7fe3e925b969f9a7bba11cf5b5e97b6f95e1376a48230b3b1ce78
- source src/env.ts: cd559713b22b8a5659d5f96b0dfbf7ad1d6c1b5cd30d57d0d3dc6b78e256ea4f
- source src/errors.ts: 8561014ae22d55d7a076d543805ce8cfee921aca8ab4fe0dcb36a8bc4885fd57
- source src/events.ts: a5553a48955390e8bece80e71d8f5d9429c71dbedb5784b9cf21130ff5669a1c
- source src/feedback.ts: 58382fd951381849d244d98a0c4f85dd9e9dbeedaa4fee73c7383bb130403c50
- source src/index.ts: 724cb5fa2edc0ad45a91ac44421e8442c6c7d50a76c6886d120af24fc00a9030
- source src/live.ts: 34df8e07e4ece2d7b565eaaffe0c8ffd04bef541b22037ee18e745f2e60a3813
- source src/nakama.ts: 7acbdf376c1af2dbb211529f1bc5957f61fd3286e29a0fdb82ef5030f46a4e12
- source src/pageShot.ts: 8e562aa07991d5b716d9f83aa2f659dbd43782b5b6e063d411895f52dfc84af9
- source src/pbShop.ts: 3bbeff5bcf3b6e2c724409eadce9907432e1e52b02988938ff5e6f2ebdfe0faf
- source src/progress.ts: d2806b4bdeb2044639ec8a163e791470d6f990a77b0c1387f4e46398f4473b98
- source src/realtime/chatRules.ts: 26913facb5c4c28c0a3529a4ecb6a3a50fadfe067736c74fb571184a9aa81b0e
- source src/realtime/client.ts: 879dca412b6ae848a1d7d07094408e954310cfce04d692afba14f5a83a993b5a
- source src/realtime/friends.ts: d2b309fca509ab6e46def7d4be20e470d7d932f6eacef63287ce7697225f86ef
- source src/realtime/mock.ts: e476f22d8c78c0b1e0dc5cb0e7fc553bfd3534dd22d45920aeb903c8dfa049a7
- source src/realtime/protocol.ts: 9f25c52103c82110eb518043395fed92a71f5c713f70c6e7369072ce988ea14e
- source src/realtime/types.ts: 6f046e3f278bdf9eb5c489b75eae75c4651af965dbc2ba2bbc57861e8f061aef
- source src/save.ts: a42acd5274896cc6e4eb4a6324e61f8f1b82befd2fa6f0ba93345dc7d7c5db20
- source src/storage.ts: b7166f7c52bf726a24fdedfe712b869099bce10056344dd8a28f989f93904003
- source src/third_party/modern-screenshot.d.ts: 22372ef230b98655ee2597c8c741d75e397405f22dbb5c2f45521e6fe9950056
- source src/third_party/modern-screenshot.js: c1d44ba7cf8a296754c7013a12c79266235550b0564d17487a76e006f8472721
- source src/ticket.ts: 128e8025aced3a644f717350c0bac413a28c979c4e38754db3d0093a59ce0a6f
- source src/types.ts: d4fe03ccc789d5066f87ccef23aa2350a2a124f18e7b147ce620dd396dc72095

Built from metaverse-hub main `b67ac08` (hub-sdk 0.16.1, hub PR #257). `SOURCE.pin.json` is that pin, and
`dist/hub-sdk.iife.js` matches its `iifeSha256`. No source was edited. Layout: `package.json`,
`README.md`, `SOURCE.pin.json`, `dist/**/*.js`, `dist/**/*.d.ts`, including `dist/realtime/` and
`dist/hub-sdk.iife.js`. No source maps.

Sproto Racer imports this one tree:

- `@metaverse/hub-sdk/feedback`: `installFeedback` (the N-N window) and `feedbackTransportFromSdk`.
  The adapter is `src/feedback.js`. The account visit hands it the same SDK (`attachFeedbackSdk`).
- `@metaverse/hub-sdk/core`: `createHubSdk`, for the visit in `src/hub/link.js` (ticket redeem, the
  signed-in name, `exit` back to the plaza) and the cloud save (`loadSave` / `writeSave`).
- `@metaverse/hub-sdk/progress`: `createProgressStore` and `hubVisitStarting`, for time-trial
  records in `src/hub/records.js`. Ghost frames stay in this browser. The cloud body is the times.

`GAME_IDS` includes `sproto-racer`, so `init` redeems a portal ticket instead of
answering `bad_game`. The game still has no Relic and reports no earn event. Feedback still
sends through the page's hub session.

0.16.1 (from 0.13.0):

- `otherRelics` is filled on a ticket visit, so `src/hub/link.js` no longer calls `init` twice (HUB-4).
- `src/feedback.js` has its own transport, so it forwards the new `author()`. Without it a note
  written while the hub could not be reached has no author and is not kept.
- `exit()` and the last save: `saveBeforeLeaving()` in `src/hub/boot.js` still sends it before
  `exit()`, so the store gets no `onBeforeExit`.
- A ticket the hub never answered goes back in the address, and a used one resumes the visit it
  opened: a reload works in both cases, with no game code.
- 0.14.0 and 0.15.0 need nothing: Racer names neither `sproto-shooter` nor its event.

0.13.0 (from 0.12.0): no code change was needed in the game.

- Outbox: queued writes moved from IndexedDB `hub-outbox` to `hub-outbox-scoped`, and `init`
  migrates old rows. Racer queues none (no earn, event, exchange, spend or sell) and no game code
  or test reads either database.
- Progress store: pushes now send `ifVersion` and merge on `save_conflict`. `src/hub/records.js`
  passes `writeSave`'s options through, so compare-and-set is on. Racer does not need `onRemote`:
  it holds no progress copy of its own. `src/main.js` reloads the session's best from the store on
  every store change (`records.subscribe`), and story flags are read from the store each time.
- `session_closed` (a session that could not be refreshed) is in `src/hub/link.js`'s dead-session
  list, so the paddock shows the visit as ended.

Re-sync from a metaverse-hub checkout (esbuild writes source paths relative to that working
directory into the IIFE):
`cd /path/to/metaverse-hub && node scripts/vendor-sdk.mjs /path/to/Sproto-Racer --branch main`,
then `npm install`.
