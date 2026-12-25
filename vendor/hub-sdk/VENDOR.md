# Vendored @metaverse/hub-sdk

- repo: https://github.com/crrreatorrr/metaverse-hub
- branch: main
- sha: ed8c85a3
- package: packages/hub-sdk @ 0.17.3
- built with: `node scripts/vendor-sdk.mjs --with-mock-module`
- iife: dist/hub-sdk.iife.js (global HubSDK; classic script, not a CDN import)
- iife sha256: 43c02d4e36587cf20ed51416d7f19d64da4025467a963808dd23948475d8172c
- source src/createHubSdk.ts: 1cb57a4fcc63f0d0a8e18f3af22f94b436411aa4191264430ddce28f49d7c0d0
- source src/earnRules.ts: c0ae1a0a2f6247e43d2a1adb9dcf708207c9cdfbff0b65a4c81eb4c46054286a
- source src/entry/core.ts: 4e1f7db7e64ad395f21da1292ed83c5aaaf6e00b790ee6b5dbda71dff2f2d3e0
- source src/entry/feedback.ts: 583017abb73c657612457bed30032456d56889117feb0b88ef0fcdcac6d163b0
- source src/entry/inventory.ts: 799d7011d3f7f9f90a43c3eef5235ec05c75190372fa141d023d0665d0602cbb
- source src/entry/mock-realtime.ts: 0ed39597664e464980eafbd8aeeeda4014734a01018417219a9a7c8a9e478b12
- source src/entry/mock.ts: 0b59286623d680eb70dcdd287e8735d8c3fa829ecbb020cdc0e4b48ca1f07ed1
- source src/entry/pb-shop.ts: e385a2de897bb5551104728df0bd78680f854b3e0af8fd872f9d99608a2f8f5d
- source src/entry/progress.ts: 3946f840675d32ef7fa570338b4871f066a46adf0544ac89808aa8e75eb24dfb
- source src/entry/realtime.ts: 742a6b0d9cc7fe3e925b969f9a7bba11cf5b5e97b6f95e1376a48230b3b1ce78
- source src/entry/social.ts: 3ecf4cbe7a853c20d943515f906b61d9e1393a98100a3727a8c3787c1c4f5aef
- source src/entry/touch.ts: 8ddef6d7062ba4897722f799a8ce6f29f37af17f7f1ce68d9e6493a8cbf8c6f7
- source src/env.ts: 4b40a6bfc9e432e345fd069c700c64cb536abff1256d37d601c6dc2f5ca2b8d1
- source src/errors.ts: e6c4c7258c5d11dcf0313326cc4164e5f8de72020d8d7ed92a965c3649601c45
- source src/events.ts: 3a4c23fe8aee7e9137de4cef54de9342af7da915c8c51214bacb8b9cfcd1bb09
- source src/features.ts: 506639b64be4d01308569b31ff39689c5944ba07ffc17e1f3a705d195fe3f863
- source src/feedback.ts: e83f14f60f549f281e62364a077fee654f90c84f67d5217adffe27f2d4b589a5
- source src/index.ts: 3a409298ff8fa53183d3ba2582da3bf585690f964a4cca5bcbbe8425f995597c
- source src/inventory.ts: ca94553b391c9695f8eb26d771e4c176e89e882a0836654b8fcf696e6030af19
- source src/live.ts: fbac3fa262a6be05e1f8fba8730547e1c4f61c92e4e0e424f06e478eb8662655
- source src/liveFeatures.ts: c46e45a2e135e2e2d2d3a29e7006933ff4efa25e4c074341d2ba7601ede13679
- source src/mock/core.ts: 980f6e70b154a5df1284ed52ad0c2fc28216e5a64dddcd13a408f0c646aced8a
- source src/mock/ghosts.ts: 54834720e2b6f99c5c2851c253b9ed734e1ab6674eec10f588c36eb5f0dd60d5
- source src/mock/hub.ts: cc8b30c98756f7f42eadbe33c0ae8adb114c88c4411e5aaa319167b0073a4515
- source src/mock/identity.ts: 02ddb6098520683d092d89fa3dc274699e4618bd7045b42e50895fcf13251554
- source src/mock/items.gen.ts: 66cfbc4cc169ca9afe977340b491922e9aba2e0d219c4789fa48c88441156029
- source src/mock/items.ts: 504113b8e4b51355e6377c43b044a40e71dc5222597db9c078fbf68922ba55e2
- source src/mock/refuse.ts: 7ae0696c69483072fe17bebde1f980e062ea7c63ca93baa201c879fa6732d77a
- source src/mock/social.ts: 573869b9047c0551eb2238ccbf3418cdd22be8dc199e9432aba84aa0905937ee
- source src/mock/types.ts: 8486b8924f17ce1a4ee221353535463a7437a8a2ce82ebfae164e507363f8ed1
- source src/nakama.ts: 2d30da33e97ec945e2dd507862e31b4a313381b1dc0a54f63da0175b0c282d57
- source src/pageShot.ts: 4ab24429ab5bba0c4c4c98c70ee6873d1430ff8ba176202eb8492c23ffe245cf
- source src/pbShop.ts: 3bbeff5bcf3b6e2c724409eadce9907432e1e52b02988938ff5e6f2ebdfe0faf
- source src/progress.ts: 8f726bf49f72b1d1dc7502e1c6c711b29e954f6fa66a53e6dfc80e3bb7130635
- source src/progressImport.ts: 244474d5a63e8f141869fae2e677fe7e02f2dfce17acef96aeed090f0dc0a5f6
- source src/realtime/chatRules.ts: 26913facb5c4c28c0a3529a4ecb6a3a50fadfe067736c74fb571184a9aa81b0e
- source src/realtime/client.ts: 674d5bf0d7a4767db208fd37fab2392abc3bc49653e3141cdd3f40982faa963f
- source src/realtime/friends.ts: 961e61bbcc8c01ecbfa32416010a8d20d3f1dd6651db137bfd167926ea4d98ec
- source src/realtime/mock.ts: 135401c1dc596707da5907f4ff9b2cf3520658001f6335353a674b6aa98627ef
- source src/realtime/protocol.ts: 9f25c52103c82110eb518043395fed92a71f5c713f70c6e7369072ce988ea14e
- source src/realtime/types.ts: 5960b72779949584b62fa982d30eb940377e98c5fbc3e1cca6db71505e82baa1
- source src/registry.gen.ts: 337ea79226671207f414f017296d352548e857f6ef4cac5c1578387694bb9c58
- source src/save.ts: a42acd5274896cc6e4eb4a6324e61f8f1b82befd2fa6f0ba93345dc7d7c5db20
- source src/sessionState.ts: 348ae5017e8e6e5d2b63d8a6efa9846ee31ec76e6978f7cb629c9637e14e4be9
- source src/social.ts: 663aa502201941c515b81e8312c3a23c3ffca3bfb8853731b3938484acd607d6
- source src/storage.ts: 8fdabe80ed5857386073b653e15644825f7729a1dae9b4a26a8a2dfcdcff86aa
- source src/third_party/modern-screenshot.d.ts: 22372ef230b98655ee2597c8c741d75e397405f22dbb5c2f45521e6fe9950056
- source src/third_party/modern-screenshot.js: c1d44ba7cf8a296754c7013a12c79266235550b0564d17487a76e006f8472721
- source src/ticket.ts: 4bad5152d63d7848b574c76a8ed6229a22878be2f5af4ace668ecfe8f8526477
- source src/touch/buttons.ts: cfc3d214157464d2eddaa4ee1382c49d335d71f8643ab23aba952b4746bf2ccb
- source src/touch/device.ts: 4692bd1b3459f144ce063d71314b5a5a90d1074bb64941f04f8c33933346912f
- source src/touch/dom.ts: 528b83a24d071ed17ee617677df7ab0869afb1bf778ff7484763d48c53fe0df6
- source src/touch/fullscreen.ts: 99ac415573c8da2fb0cf8f1f083ca867088838902b0b5354eecda69507055cf7
- source src/touch/graphicsHint.ts: e6fc41bcb89cfef293483d2971cb5dda50d8292330019442d53fa3d2bc975432
- source src/touch/keepAwake.ts: 1d7ee88903d6426e6976efc270044a1a4a6855b040fbaa3c1f9d705c209276ed
- source src/touch/pointers.ts: 1dd47783ff341d9040807883eea7462d1d8bc1f9e190d07783d73ce22d47ab54
- source src/touch/rotate.ts: e654176201465ae029166540af5e9d04d08812ae2519d0fd1ac001755cc5f55d
- source src/touch/safeArea.ts: 8c3b60a65ca8a39aaf49573cc8cc83a4670d14203b300a661756a1095842d02b
- source src/types.ts: 26d168174c0d5946629739136155ad88df74fbd3c70f838c8dba491211e81aef
- source src/visit.ts: 0a0f847a7fd14723ba12b6e7404dbada245ebaaabaf9e5407c78d3c7fe340f21

Built from metaverse-hub main at the commit above (hub-sdk 0.17.3, hub PR #309). `SOURCE.pin.json` is that pin, and
`dist/hub-sdk.iife.js` matches its `iifeSha256`. No source was edited. Layout: `package.json`,
`README.md`, `SOURCE.pin.json`, `dist/**/*.js`, `dist/**/*.d.ts`, including `dist/realtime/` and
`dist/hub-sdk.iife.js`. No source maps. `dist/mock/` is the mock hub, for the tests only: nothing in `src/`
imports it, so no build has it.

Sproto Racer imports this one tree:

- `@metaverse/hub-sdk/feedback`: `installFeedback` (the N-N window) and `feedbackTransportFromSdk`.
  The adapter is `src/feedback.js`. The account visit hands it the same SDK (`attachFeedbackSdk`).
- `@metaverse/hub-sdk/core`: `createHubSdk`, for the visit in `src/hub/link.js` (ticket redeem, the
  signed-in name, `exit` back to the plaza) and the cloud save (`loadSave` / `writeSave`). `beginHubVisit`
  for the sign-in (`src/hub/visit.js`), and `SESSION_ENDED_TEXT`.
- `@metaverse/hub-sdk/progress`: `createProgressStore` and `hubVisitStarting`, for time-trial
  records in `src/hub/records.js`. Ghost frames stay in this browser. The cloud body is the times.
  `IMPORT_TEXT` for the import question.
- `@metaverse/hub-sdk/inventory`: `usableHere` (`src/hub/items.js`) and `announceEarned` (`src/hub/earned.js`).
- `@metaverse/hub-sdk/mock`: `createMockHub`, in the tests.

`GAME_IDS` includes `sproto-racer`, so `init` redeems a portal ticket instead of
answering `bad_game`. The game still has no Relic and reports no earn event. Feedback still
sends through the page's hub session.

0.17.0 (from 0.16.1):

- Copied with `--with-mock-module`. Without the mock hub the tests for the account and the items fail.
- The store writes the account's copy after the hub has answered an import, so `accept()` in
  `src/hub/records.js` keeps the imported ghosts apart until then.
- A page that loads after a sign-out gets `atLoad` and the text `loaded`.
- `init().newItems` names what a waiting reward has just brought: `tellWaited` in `src/hub/earned.js`.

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
`cd /path/to/metaverse-hub && node scripts/vendor-sdk.mjs /path/to/Sproto-Racer --with-mock-module`,
then `npm install`.

0.17.3 (hub main `ed8c85a3`, metaverse-hub #309) is taken straight from 0.17.0. No method, type or option
changes, and the game's code stays as it is. After a lost connection the realtime client comes back while
the seat is still held, and at once when the browser is online again. Everybody who enters a room at the
same moment is in its list. `README.md` says what each version brings.
