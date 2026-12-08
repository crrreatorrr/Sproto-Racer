# Vendored @metaverse/hub-sdk

- repo: https://github.com/crrreatorrr/metaverse-hub
- branch: main
- sha: acb0ffb
- package: packages/hub-sdk @ 0.13.0
- built with: `node scripts/vendor-sdk.mjs`
- iife: dist/hub-sdk.iife.js (global HubSDK; classic script, not a CDN import)
- iife sha256: 919c33b65db72d0dced04b9217b33acea80825593f5f09634ee3889741ef0e5d
- source src/createHubSdk.ts: 9a7c9432a19605344d144ab8f441fbe5d6e714c10ee4877805e8921a170537ac
- source src/entry/core.ts: 5e2eb6a22940fa7b08d5140b737fc56149c553eaacd2589ce4a1a140e2b69ee9
- source src/entry/feedback.ts: 583017abb73c657612457bed30032456d56889117feb0b88ef0fcdcac6d163b0
- source src/entry/mock.ts: 5fd227082dbd49d8fca1aed953f716668960c65ac42ac3ae0a6ebb170f2c494e
- source src/entry/pb-shop.ts: e385a2de897bb5551104728df0bd78680f854b3e0af8fd872f9d99608a2f8f5d
- source src/entry/progress.ts: c56d8661876320cda53d91809be0c0bcf12a9abc9aa15f137ebe64abfea2b9a9
- source src/entry/realtime.ts: 742a6b0d9cc7fe3e925b969f9a7bba11cf5b5e97b6f95e1376a48230b3b1ce78
- source src/env.ts: cd559713b22b8a5659d5f96b0dfbf7ad1d6c1b5cd30d57d0d3dc6b78e256ea4f
- source src/errors.ts: 885c1dd609c6b4ece7ea507bb62cff3e291e187d7173790595acb9fa4b29bcb3
- source src/events.ts: 584d264acb48d7e63746bc63b56767577dd4370a0b5fbdf4ddd73fc0fd2b9f64
- source src/feedback.ts: 3ee200cafc7d07ca4b0c995a56a0d3ef5a6046e262fc62c7aef0bb903e83cf67
- source src/index.ts: 724cb5fa2edc0ad45a91ac44421e8442c6c7d50a76c6886d120af24fc00a9030
- source src/live.ts: aedb41d2a320a5513e998b8ff20125ed2efc02c614620cbafdd412d6aa608390
- source src/nakama.ts: f946cc1c16ab883c6315cb855eb18f059d19e2d1eed1972333e1dbd8454ebfa7
- source src/pageShot.ts: 8e562aa07991d5b716d9f83aa2f659dbd43782b5b6e063d411895f52dfc84af9
- source src/pbShop.ts: 3bbeff5bcf3b6e2c724409eadce9907432e1e52b02988938ff5e6f2ebdfe0faf
- source src/progress.ts: aaae17c2cbe875cfc9d913620fcd223be6cf464c20f8f3c439dc0e76d4fd1e8d
- source src/realtime/chatRules.ts: 26913facb5c4c28c0a3529a4ecb6a3a50fadfe067736c74fb571184a9aa81b0e
- source src/realtime/client.ts: 39449c78cb0fc3c37d103db4d233b5b96d94e30fe3d1d16161badadbf2777a49
- source src/realtime/friends.ts: d2b309fca509ab6e46def7d4be20e470d7d932f6eacef63287ce7697225f86ef
- source src/realtime/mock.ts: e476f22d8c78c0b1e0dc5cb0e7fc553bfd3534dd22d45920aeb903c8dfa049a7
- source src/realtime/protocol.ts: 9f25c52103c82110eb518043395fed92a71f5c713f70c6e7369072ce988ea14e
- source src/realtime/types.ts: 8783fdfb718b6937bf0fae5e9b0c5d909b163fca23efcb83795828213812c66b
- source src/save.ts: a42acd5274896cc6e4eb4a6324e61f8f1b82befd2fa6f0ba93345dc7d7c5db20
- source src/storage.ts: b7166f7c52bf726a24fdedfe712b869099bce10056344dd8a28f989f93904003
- source src/third_party/modern-screenshot.d.ts: 22372ef230b98655ee2597c8c741d75e397405f22dbb5c2f45521e6fe9950056
- source src/third_party/modern-screenshot.js: c1d44ba7cf8a296754c7013a12c79266235550b0564d17487a76e006f8472721
- source src/ticket.ts: b01e1635c7031dd0e6855ecb22b99af1654395c41f0296863b627a31ded41033
- source src/types.ts: 0b7997e3fee23b8cb1b166a601aeef7f0af1e607a8ac1205c10610a7a1717131

Built from metaverse-hub main `acb0ffb` (`acb0ffb5c375e61ba3c95b91ffcf8f2764bb6cf7`, hub-sdk 0.13.0
from hub PR #229). `SOURCE.pin.json` is that pin, and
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

`GAME_IDS` in 0.11.0 includes `sproto-racer`, so `init` redeems a portal ticket instead of
answering `bad_game`. The game still has no Relic and reports no earn event. Feedback still
sends through the page's hub session.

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
