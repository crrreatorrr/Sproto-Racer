# Sproto Racing

A browser kart racer built with Three.js, a custom fixed-step driving simulation, and Vite. Test Track 01 is a 6.62 km geometric test circuit with 12 sectors, including a clockwise, 1½-turn uphill drift spiral.

## Run locally

Use Node.js 22.12 or newer.

```sh
npm install
npm run dev
```

Open the local address printed by Vite in a WebGL 2 browser. To build and run the static version, use `npm run build` followed by `npm run preview`, and open `/sproto-racer/` on the preview address. The production files are in `dist/`. A build defaults to the production path `/sproto-racer/` (on `play.<domain>`); set `VITE_BASE` to serve it elsewhere. A build leaves `VITE_NAKAMA_URL` unset, so it calls Nakama on its own origin; only `npm run dev` without it uses `http://127.0.0.1:7350`.

### Sound

The speaker button in the paddock's top bar and the **Sound** button in the pause panel mute and unmute the game. The choice is remembered for the next visit (`src/sound-pref.js`).

Testing is done muted:

- `npm run dev:muted` starts a server on which the game always opens muted, whatever was saved. The `sproto-dev` entry in `.claude/launch.json` uses it.
- Add `?mute=1` to the address to open any build muted for that visit. `?mute=0` opens it with sound.

## Hub account

The paddock uses the same login as the [metaverse hub](https://github.com/crrreatorrr/metaverse-hub). A visit from the plaza arrives with `#t=<ticket>`. The game redeems it for that hub account and shows the username (a hub guest shows as Guest). Time-trial records for that account sync through the hub cloud save. Play opened on its own keeps this browser's records. The main menu has a Sign in button, which goes to the hub and back to the same address. After that the game asks once whether the times and story of this browser belong to the account, and adds them only after a yes. Ghosts stay in this browser.

An account can take over the progress of a browser once, so the game asks only when there is something to lose: a time on a current layout, or a story flag from `ACHIEVED_FLAGS` in [`src/story-flags.js`](src/story-flags.js). The flags in `SEEN_FLAGS` (a line heard, a hint shown) go along with the rest, but are no reason to ask and are not counted in the question. A new flag must go in one of the two lists, or a test fails.

A browser can refuse to store anything (private mode, storage full, blocked by a setting). The account line, the message about an ended session and the finish panel then say that this browser does not keep progress, or that its storage is full. A signed-in account still saves to the hub, without the ghosts. Signing in leaves the page, so no text promises that it saves what was just lost.

The hub session can end during a visit, for example after 6 hours. Saves usually go on; the game says so at the main menu, never during a race.

`npm test` covers the visit, the name, and the records. The vendored SDK is `@metaverse/hub-sdk` 0.17.3 in `vendor/hub-sdk`. It lists `sproto-racer`, so a plaza ticket redeems and the paddock shows the hub username. A failed sign-in says why in one plain sentence; the code is in the browser console. Opened with no ticket, it stays "Not signed in".

For a local hub, run the plaza and Nakama from metaverse-hub, then in this repo:

```sh
# dev server key is Nakama's stock defaultkey; set this for any other host
# VITE_NAKAMA_SERVER_KEY=...
# VITE_NAKAMA_URL=http://127.0.0.1:7350
# VITE_HUB_URL=http://127.0.0.1:5173/hub/
npm run dev
```

Open the game from the plaza (the address has `#t=`). The paddock then shows the hub username and "times in the cloud". A new time-trial record on one signed-in browser shows as the personal best on another browser signed in to the same account. Signing out, or opening the game with no ticket, shows this browser's own times again.

## Relics

A signed-in visit reads that account's Relics from `init` (`relics`, plus `otherRelics` when the hub sends an id this SDK build does not type). The paddock lists each Relic as owned or not. The garage locks a car or character only when [`src/hub/unlocks.js`](src/hub/unlocks.js) names the Relic that unlocks it. That file is the only reward table. Its rows are empty placeholders until Ken fills one. A car or character with no filled row stays selectable, including when nobody is signed in, so a race can still start.

The last confirmed list is kept in this browser. A later launch with no ticket still shows that visit. A new sign-in replaces the list, including when the account owns none. If the hub cannot read the list, the saved one is kept, and only that account sees it while signed in. With no visit and no saved list, the paddock says to sign in and the free cars and characters still race.

This game does not grant a Relic. `npm test` covers the table, the account read, the saved list, and the locked garage buttons.

## Items from other games

The **Items** button of the main menu shows what the account has won in other games and can wear here: a trail, a passenger and a decal. Names, texts and how to earn each one come from the hub ([`src/hub/items.js`](src/hub/items.js)). It also names the title the player chose in the plaza, and the item that Racer itself gives. The four models are placeholders in code ([`src/kart-items.js`](src/kart-items.js)). They are looks: they change no stat and no race, stay on in Time Trial and online, and only the player sees them. Rivals and the ghost never wear anything. On a hub without items the button is gone.

## Friends and party trips

For a hub account the page takes part in the friends and parties of the hub ([`src/hub/party.js`](src/hub/party.js), on the SDK's `social` entry). All of it depends on the hub's switches `social_friends`, `social_party` and `party_racer`; while they are off, and for a guest or a page opened without the hub, the game behaves as if this section did not exist.

- **Presence.** While the page is open, friends see that the player is in Sproto Racer. The SDK's own timer, one call every 45 seconds, is the only one that keeps running. When the hub did not hear that the player stays out of a trip, the page tells it again after 5, 10 and 20 seconds, and then with the next news of the party.
- **Arriving with the party.** The page asks the hub for the party's room and sends both versions, `NET_VERSION` and `RACER_SIM_VERSION`. A line with **Play alone** shows until the page is in the room, then the normal online lobby. The hub picks the circuit. While the hub is asked, the main menu takes no input, for one answer and never more than 1.5 seconds. A failed arrival says why in words of its own (`partyMessageFor` in [`src/online/messages.js`](src/online/messages.js)) and leads to the main menu; for an account without the `racer_online` switch it says that online racing is not open yet.
- **A reload** in the room or in a later race of the same group goes back by the room this tab remembers, as in every online race. After **Play alone** or **Leave room** a reload does not go back. Before the page is in the party's room, a reload asks the hub for the trip again: a trip takes the place of a room that this tab remembers from earlier.
- **The card.** When the party goes somewhere else, a card at the top names the game, with **Go** and **Stay here**. It shows in the menus, in the pause of a race and after it, never while a race or a timed run is on. It does not take the focus: keys and controller reach it after the last control of the menu. Go saves and leaves the way **Return to hub** does. Everything on the page keeps clear of the card by its height, `--trip`.
- A player who had already begun a race when the party's room was ready gets the same card instead, with **Join them**.

The winner of an online race can earn the Racing Stripes for other games. The hub's own server decides that from the race it ran, and this page reports nothing. The page only asks the hub 2 and 6 seconds after a win whether the item is there, and says so once. A player who leaves before that has the item, but does not see the line.

## Circuits

Select a circuit in the paddock before choosing a mode, driver, and car. Each map shows the driving route and lap length. Each circuit has 12 sectors, a separate Time Trial record, and sector starts in Test Drive.

| Circuit | Length | What to test |
| --- | --- | --- |
| Test Track 01 | 6.62 km | Link the deeper switchbacks, hold a long slide up the larger spiral, then change drift direction through the downhill slalom and switch bridge. |
| Crestline Ridge | 7.93 km | Climb the Staircase switchbacks and carry speed through the sweeping descent. The paired ramps have different jump impulses. Landing lanes have brackets every 10 m for 50–120 m, and stronger ramps have a trackside 40 m board. |
| Switchback Summit | 9.17 km | Brake into the granite and return hairpins, then switch lines through the cliffside esses. The 75, 50, and 25 m boards mark braking distances. White arrows point past the dividers. |
| Crown & Cloister | 8.73 km | Medieval castle gates, abbey switchbacks and a watermill chicane, with beveled stone roads and a flight through Gargoyle Gorge. |
| Selene Station | 8.06 km | Lunar habitats and crater-rim corners on bolted deck plates, then a high-or-low line through the orbital debris field. |
| Neon Grid | 8.41 km | Neon shoulder inlays, servo chicanes and a fast transit straight leading to a rooftop flight past shutters and sweepers. |
| Breakwater Sound | 7.30 km | Draft along South Quay, brake for Slipway Hairpin, then fly over the outer breakwater. On lap two, choose the optional Buoy Channel flight or the lower harbor road. |
| Ceiba Run | 7.91 km | Crest the floodplain rollers, fly over Waterfall Gorge, then drive through falling water into the 180 m Orchid Falls mountain tunnel. |
| Seven Wonders Rally | 7.72 km | Race through Rome, Petra, Agra, Mutianyu, the Cusco region, Chichén Itzá and Rio, with a Great Wall flight and an optional upper line at Machu Picchu. |

### Circuit look and grip

The environment pass replaces generic roadside blocks, sky-lane scenery markers, and spectator stand-ins with authored models: service equipment, a seated crowd, vegetation with branches, rescue and weather stations, igloos on Crestline Ridge, and log cabins on Switchback Summit. These are visual props; gameplay fixtures and collision stay unchanged. Road and Sky Lane pickups are now opening treasure chests. Projectiles have redesigned silhouettes, distinct launch and flight trails, and clearer impact feedback.


The HD pass uses higher-detail terrain and trackside hardware, weather-specific pavement finishes, a separate lighting palette per circuit, and soft sunlight shadows in a local area around the racer. High-DPI resolution is capped by a fixed pixel budget. For a lower GPU load, add `?shadows=off` to the race URL; the lighting palette and soft tire contact remain.

- **Test Track 01** keeps its training-campus layout with improved road, track fixtures and a deeper foothill skyline. Three shallow rain patches alternate sides, leaving a dry route.
- **Crestline Ridge** is a snow circuit. Blue ice spans three marked stretches. Braking and turning have less grip on ice, with a smooth change at each edge. The minimap marks the stretches in cyan and the HUD warns before entry. Airborne controls and Sky Lanes are unchanged. Prior course times and ghosts are retained under their original records; post-update runs use new slots on all three courses.
- **Switchback Summit** replaces the freight-yard setting with a granite mountain pass while preserving the racing line and gaps. Runoff pools cross parts of the bends; take the dry side for more grip.

## Sky Lanes

Each circuit has a **main Sky Lane**, a long flight section that replaces a stretch of road. A catapult at the lip launches your kart into a Sky Stream, and you race the same kart through a corridor in the air. Speed is automatic, and it is much faster than the ground: flight starts at 1.6× ground cruise and climbs to 2.2× (about 435 km/h). The top ground boost is 1.4×.

| Circuit | Main lane | Sky Gate (from lap 2) |
| --- | --- | --- |
| Test Track 01 | Banked Dish to the Drafting Straight, about 1.9 km | Brake Basin over the Switch Bridge, about 1.1 km, right-hand catapult |
| Crestline Ridge | Summit Approach to the Twin Rollers, about 1.5 km | Long Descent, about 0.8 km, left-hand catapult |
| Switchback Summit | Cliffside Esses and Eagle Traverse, about 1.3 km | Return Hairpin, about 0.6 km, right-hand catapult |
| Crown & Cloister | Gargoyle Gorge, about 1.42 km | Longbow Meadow, about 0.47 km, right-hand catapult |
| Selene Station | Debris Run, about 1.44 km | Aurora Gate, right-hand catapult |
| Neon Grid | Photon Flyway, about 1.43 km | Battery Causeway, right-hand catapult |
| Breakwater Sound | Beacon Reach to Leeward Landing, about 1.39 km | Buoy Channel to the Tide Gauge, about 0.64 km, right-hand catapult |
| Ceiba Run | Mist Launch to the Orchid Falls Tunnel, about 1.43 km | Floodplain Cut to the Fern Terrace, about 0.64 km, left-hand catapult |
| Seven Wonders Rally | Mutianyu Ascent to Watchtower Ridge, about 1.23 km | Terrace Approach to the Sun Gate Switchbacks, about 0.61 km, right-hand catapult |

Every lane ends on straight road. The corridor funnels down onto the landing deck, so the kart touches down between the rails at flight speed and eases back to ground speed over about 1.5 s.

- **Boost is something you grab.** Fly into a Boost Cell for +0.35 s of boost and +1 chain. A chain of 3, 6 and 10 raises your speed tier to 1.8×, 2.0× and 2.2×. Gold Mega Cells sit in the most dangerous spots and give +1.5 s and +2 chain. With no grab for 2.5 s you drop one tier, never all the way to zero. Nothing else in the air gives boost.
- **Obstacles** cost time and tiers, and never give boost. Clipping one knocks off 20% of your speed and one tier, and you climb back to speed over 1.5 seconds (about 0.1 seconds lost at basic speed). Flying into the front of one tumbles you and knocks off half your speed and two tiers, then you climb back over 1.8 seconds (about 0.7 seconds lost at basic speed); brushing the side of a long one, like the split plate, is only a clip. With a chain you climb back to the lower tier's speed, so the hit costs more. An item hit in the air costs the same as a crash, and being rammed the same as a clip. Your chain clock stands still while you recover, so a hit never takes more tiers than these. Hits in a row never slow you below what one crash does. The course includes pylon forests, sweeping beams, rotating fan gates, shutters that open and close, drifting debris, and squeeze gaps. Orange frames mark obstacle clusters. Each main lane also has a timed crossing on each lap: aircraft on Test Track 01, a flock on Crestline Ridge, and a weather relay satellite on Switchback Summit. Their amber warning gate and HUD callout show when to climb or dive clear.
- **Laps change.** Lap 1 teaches the line. Lap 2 adds sweepers and shutters, and splits the lane into a high Cell trail and a low line with Mega Cells. Lap 3 is the storm: every obstacle type, with faster cycles.
- **Floating treasure chests** hang in rows of three in the open stretches between obstacle clusters, about one row per 300 m, with an extra row on laps 2 and 3. They draw from the same item roulette as the road. Each kart can take one from each row, and the chest you open is unavailable only to you.
- **The Sky Gate** is a side catapult that opens from lap 2. It flies above the road, cuts the corner, and has its own obstacles.
- **Moves:** carve for tight turns, barrel-roll to dodge any item hit or ram a kart alongside, and draft in a rival's wake for a +15% tow, still capped at 2.2×. Pitch down onto the landing deck to keep your speed; a flat landing scrubs it to 85%. Traps dropped in the air fall away harmlessly. A tumble only drops you out of the lane if you were already skimming its floor. A kart is knocked out of a main lane at most once per lap; later hits at the floor only tumble it along.

| | Keyboard | Gamepad |
| --- | --- | --- |
| Dive / climb | W / S | Left stick up / down (can be inverted in Controller setup) |
| Carve | Hold Q | Hold Drift |
| Barrel roll | Tap Q with A or D held | Tap Drift while steering |

Rivals chase Cells, steer for a box while they have a free item slot (karts carry two items), read the obstacles ahead, ram and dodge. Some take the Sky Gate.

Equipped karts unfold side wings on launch: a short mount slide clears the chassis, then the panels swing out and settle. On exit the assemblies reverse the move and disappear into the stock silhouette. Wings are visual only: handling, hitboxes, and boost are unchanged. The 48 non-saucer karts use vehicle-specific wing assemblies, including the revised Ironhide tilt-fans, Crestline Eight crown wings, and Golden Switchback split foils. Silver Saucer and Violet Orbit use their native flying silhouettes. A Test Drive checkpoint already inside a lane starts with wings deployed. With reduced motion enabled, wings switch directly between poses. New local Time Trial ghosts record flight mode; older ghosts still play normally without opening wings.

## Ramp tricks

Hop just before a ramp lip to start a trick: a flip, or a spin toward your steering. On a long jump each fresh Drift press after a trick adds another, up to three. A clean landing pays +0.5 s per trick on top of the air boost. Landing mid-trick is sloppy: no boost, 80% speed and a wobble.

`node --import ./tests/register-sdk-hook.js qa/sky-lanes.mjs` prints per-lane tuning numbers from an all-rival race. `npm test` covers flight, Cells, obstacles, combat, laps, rivals, tricks and determinism in `tests/sky-lanes.test.js`.

Item boxes start about 42 m from the line on every circuit. Each row has two or three boxes across five possible positions. The open lanes change with each row. Test Track 01 has 52 rows per lap, Crestline Ridge has 74, and Switchback Summit has 85. The road under each main Sky Lane has none. In Quick Race, crossing a box with an empty slot starts the item roulette. In Test Drive, you can practice taking the same pickup lines while keeping your selected unlimited item.

## Modes

- **Quick Race** runs three laps against five AI karts with item pickups.
- **Time Trial** records the fastest completed three-lap run. On this browser the ghost is saved with it, packed to about a quarter of its old size (`src/hub/ghost-pack.js`), so ghosts for all nine circuits take well under a megabyte. If the browser's storage is full, the time is still saved without its ghost, and the finish panel says "Ghost not saved: this browser's storage is full" once. If not even the time can be stored and no account keeps it, the panel says that the progress was not saved. Ghost keys from older builds (`sproto.<circuit>.ghost.v1`) are moved into the record store and deleted. Signed in to the hub, the time follows that account to other devices; the ghost stays on the browser that set it. A subsequent run shows the saved ghost when this browser still has it. Times are compared in whole milliseconds, and a copy with its ghost wins a tie. Records carry the circuit layout they were set on. Sky Lanes started layout 2 and car classes layout 3, so earlier runs do not appear as current records. Recognized layout-2 times (and local ghost frames) are preserved in separate archive slots. The first run on the current layout sets the active record.
- **Test Drive** offers all twenty items with unlimited supply. Select a section, entry speed, rivals, and lap state before driving. Test tools can reload those conditions during play. Choose a full pack to try area attacks or one rival ahead to practice aimed shots.

## Garage

Choose a circuit and mode, pick Sproto, Pip, Miso, or Rook, then select a car. The preview shows the exact driver and chassis used in the race. Use **Rear view** to inspect the chase-side silhouette. Your browser remembers the last confirmed pairing. A locked car or character stays on screen and cannot be confirmed. The line above the choices names the Relics this account owns.

### Car classes and stats

Every car belongs to one of six classes, and the class sets its five stats. Each stat shows as 1–10 bars in the garage. Every class has 26 bars in total, so a strength always costs something somewhere else. Five bars is the stock handling every car had before classes.

| Class | Speed | Accel | Turning | Boost | Luck | Cars |
| --- | --- | --- | --- | --- | --- | --- |
| All-rounder | 5 | 5 | 5 | 5 | 6 | Apex, Space-Time Car, Crestline Eight, Mud Marauder, Amber Beetle, Quarry Dumper, Sky Mixer |
| Speedster | 6 | 3 | 5 | 6 | 6 | Needle, Ironhide, Manta Speedster, Pepper Seed, Glass Dart, Windskiff, Rail Ghost, Market Dragster |
| Sprinter | 5 | 9 | 6 | 3 | 3 | Pogo, Geep, Shopping Cart, Ringrunner, Tarmac Press, Ramp Tug, Bumper Bolt, Vermilion Loader, Forklift Rat |
| Drifter | 5 | 4 | 9 | 5 | 3 | Gecko, Skipper, Golden Switchback, Violet Drift, Arctic Skip, Twin Current, Groove Racer, Reed Skimmer, Mint Digger |
| Booster | 5 | 5 | 4 | 9 | 3 | Relay, Barrage, Whitewall Wasp, Twin-Plug, Volt Fork, Solar Cushion, Steam Sprint, Bone Wyrm |
| Lucky | 6 | 6 | 5 | 3 | 6 | Hexshift, Silver Saucer, Bamboo Trike, Violet Orbit, Sunny Sidecar, Tiki Barrel, Ice-Cream Van, Bronze Bell, Violet Marble, Boom Crane |

The Space-Time Car is the story reward: win a Quick Race on Test Track 01, Crestline Ridge and Switchback Summit, then return to the paddock.

- **Speed:** top speed on the ground and in the Sky Lanes, from −2.4% at 1 bar to +3% at 10. A Speed bar is worth the most lap time, so it moves the least.
- **Acceleration:** engine thrust, from −24% to +30%.
- **Turning:** steering rate, lock and drift angle, from −17.6% to +22%.
- **Boost:** the drift meter's GOOD and PERFECT windows open earlier, and every boost lasts longer: drift, launch, air, tricks, pads, boost items and Boost Cells, from −12% to +15%. At 10 bars the GOOD window is 0.38 s and PERFECT is 0.14 s (stock: 0.20 s and 0.10 s). The race meter shows your car's own drift windows; the launch revs in the countdown use the same windows for every car.
- **Luck:** item boxes roll as if you were further back in the pack, by up to 30% of the field at 10 bars, so you see stronger items more often. Below 5 bars, rolls come out slightly as if you were further ahead.

The numbers live in `src/car-classes.js`. `qa/car-classes.mjs` races AI-only packs of each class on every circuit, plus mixed packs with one kart of each class in every grid order. It checks that every class's pace is within 1.5% of the average, that no class wins more than 30% of mixed races or averages more than 0.4 places from 3.5th, and that no class is fastest on every circuit. Set `QA_SEED_OFFSET` to run it on other seeds. Tuned on three seed sets pooled (offsets 0, 100, 200) plus a run with rivals' drift timing error widened to ±0.15 to mimic a person: average places 3.41–3.67, wins 14–21%, pace within 0.1% (retuned after the two-item slots landed). Rivals drive the 14 original cars, which cover all six classes, and they time their drifts to their own car's windows. All four drivers can race any car. Character choice is cosmetic. The D-pad moves focus, A / Cross selects, Menu / Options advances, and B / Circle goes back.

## Controls

| Action | Keyboard | CTR Classic (Xbox / PlayStation) | Trigger Drive |
| --- | --- | --- | --- |
| Accelerate / brake | W / S or Up / Down | A / Cross to accelerate, X / Square to brake | RT / LT |
| Steer | A / D or Left / Right | Left stick or D-pad | Left stick |
| Hop / drift | Q | RB / R1 | LB / L1 |
| Activate drift boost | E | Left stick click / L3 | RB / R1 |
| Reverse at low speed | Hold S / Down | Pull the left stick back | Pull the left stick back |
| Use item (tap) · swap your two items (hold) | Space | B / Circle | A / Cross |
| Fire Barrage blasters (hold, Quick Race or Test Drive) | F | D-pad up | D-pad up |
| Previous / next test item | Z / X (or I for next) | LB / View (L1 / Share) | D-pad left / right |
| Select test item directly | 1–0 for slots 1–10, Shift + 1–0 for slots 11–20 | — | — |
| Change camera distance / hold rear view | C / V | LT / RT (L2 / R2) | Left / right stick click |
| Pause | Esc or P | Menu / Options | Menu / Options |
| Return to hub | Paddock portal, or pause / results | D-pad to Return to hub, A / Cross. Menu / Options on that control | Same |
| Send feedback | N twice | — | — |
| Toggle minimap | M | Y / Triangle | — |
| Restart section or race | R | Pause menu | Y / Triangle |

The paddock has a hub portal on the grid, beside the preview kart. **Return to hub** leaves for the plaza (`#from=sproto-racer`), from that button, from the results screen, or from the pause menu. Leaving mid-race asks first. **Keep racing** stays selected. Esc, B / Circle, and Menu / Options return to the pause menu. Set `VITE_HUB_URL` when the hub is not same-origin `/hub/`.

Unplugging the controller you are driving with pauses a single-player race. **WRONG WAY** shows after about 2.5 seconds of driving backwards.

**By touch.** On a phone or tablet the race screen has its own controls (`src/touch-drive.js`). The left half steers: put a thumb down anywhere and slide it sideways. In a Sky Lane, up dives and down climbs. On the right are **DRIFT** and **BRAKE**, plus **FIRE** for the Barrage. Slide the thumb up from DRIFT to **Drift Boost** and back to chain boosts in one slide. During the countdown the same button reads **REV** and gives the launch boost. The kart accelerates by itself after GO; **Settings → Automatic acceleration** turns that off and shows a **GAS** button instead. A key or a gamepad takes over at any time, and the next touch brings the touch controls back.

Press N twice within a moment to send feedback. One N does nothing. N is ignored while you are typing in a text field or while Controller setup is waiting for a button, and the race does not treat N as a driving key. The window pauses the race, including gamepad steering, until it closes. Sending needs a signed-in visit from the hub. Opened on its own, the game shows a one-line message instead. The pad does not open the window: every gamepad button is already a driving or menu control.

On the grid, press the accelerator late enough to reach the launch window as the light turns green. In a corner, steer and hold the drift button through the hop. The steering direction sets the slide. Countersteer to open the arc. Keep holding drift and tap the boost control when the meter reaches the marked zone. The **Drift Boost** button under the meter also accepts a click or tap. A charge of 70% earns Good, and 90% earns Perfect. Press again in each new window to chain up to three boosts in one slide. You can also release drift in the window and quickly hold it again to continue the chain.

Hold the accelerator down the straight to build extra speed. Small steering corrections keep it building. Turning hard, lifting, or braking lets the extra speed taper off. On level pavement the Apex can reach about 232 km/h on throttle alone.

Brake before a tight corner, then ease off the brake as you steer toward the apex. Heavy braking and loose shoulders both reduce cornering grip. The kart turns tightly at low speed and runs a wider arc under boost. A short steering tap adjusts your line, while holding the input builds toward full lock. Countersteer to open a drift exit, especially before reversing direction in a chicane.

With the wheel centered in normal driving, your kart keeps its heading. Steer into bends or you will run wide into the outside rail. On the first three circuits, three exposed edges have yellow-and-black curb stripes and a **DROP** sign on approach, one per circuit: Test Track 01 on the Uphill Drift Spiral, Crestline Ridge on Gravity Chute, and Switchback Summit on Granite Hairpin. If you go over, you lose your boost and return to the center of the road just before the opening. The race clock keeps running.

Karts can bump each other in Quick Race and Test Drive. A rear-end hit transfers speed to the kart ahead. Side contact pushes the karts apart along their racing lines, including during a drift. A high jump can clear another kart, and strong contact gives a short thump and suspension kick.

Steer into the slide to tighten it and countersteer to push the exit wider. The kart carries some of its slide angle as the rear wheels regain grip. Every Good adds 0.8 seconds of boost and every Perfect adds 1.2 seconds, in any position in the combo. Any mix of grades counts. A mistimed press breaks the combo. The timer counts down as you drive, and boost items add their full duration to the remaining time. For a tight airborne turn, lift the accelerator and brake while steering. Pulling back on the stick tightens the rotation. Kart bumps preserve boost reserve and streaks for both racers. A rail impact or obstacle strike empties the reserve and ends the boost chain. A hard rail hit also ends the slide.

A rival's damaging hit makes your kart lose speed and roll. Steering, throttle, and item use return after 0.9 seconds. A hit breaks your drift chain and clears boost. Hop twice to shake off an attached Pop-Up Box before it pops. Bubble Wrap absorbs one hit and disappears immediately, preserving your speed and drift. An unused shield lasts six seconds.

In Test Drive all twenty unlimited items are available simultaneously. Cycle through them while driving, use a keyboard shortcut, or click a numbered HUD slot. Fire with the separate item button. Switching preserves kart motion, drift progress, deployed effects, and remaining Triple Soda charges.

**Controller setup** offers CTR Classic, Trigger Drive, individual button/axis remapping, steering inversion, and deadzone adjustment. Existing saved layouts keep their trigger and item bindings. Settings and the best ghost live in the current browser.

## Items

Quick Race uses the same pickup odds for drivers and AI. Leaders get more traps and defensive items. Each position farther back improves the odds of pursuit items and stronger boosts, with some extra help across a large gap. The HUD cycles through item icons for 1.5 seconds of race time, then reveals the item. Press Use after the reveal to fire it. Triple Soda takes three presses to empty.

Firing a targeting item spends it even if there is no eligible rival. Homing Cursor and Relay Rocket fire unguided without a lock. Tow Cable and Soda Siphon miss and give no boost. Express Lane cannot be used in flight; the kart keeps it. Test Drive keeps its unlimited supply.

| Slot | Item | Use | Slot | Item | Use |
| --- | --- | --- | --- | --- | --- |
| 1 | Soda Turbo | Gain a short boost. | 11 | Ricochet Disc | Skim forward or backward and bounce off up to three rails. |
| 2 | Bumper Ball | Roll a ball forward or backward. It can intercept traps and incoming homing shots. | 12 | Confetti Fan | Fire three bolts in a spread. Each rival can take one hit per volley. |
| 3 | Bubble Wrap | Block one hit within six seconds. | 13 | Jelly Lob | Throw an arcing pod that bursts on impact or landing, hitting rivals within seven metres. |
| 4 | Sticky Blob | Drop a slippery patch for the next rival. | 14 | Return Ring | Tag rivals on the outward and return legs, once per rival. |
| 5 | Pop-Up Box | Leave a box that attaches to a rival and pops unless shaken off. | 15 | Static Puck | Drop a proximity trap. It arms after 0.45 seconds and zaps nearby rivals. |
| 6 | Homing Cursor | Chase the nearest rival ahead within 125 metres. | 16 | Broom Bot | Sweep nearby hostile projectiles and traps for 2.8 seconds. |
| 7 | Bass Speaker | Emit a pulse that hits nearby rivals. | 17 | Spring Shoes | Jump from the road to clear low attacks. |
| 8 | Tow Cable | Hook a reachable rival ahead and gain speed while in range. | 18 | Soda Siphon | Steal up to 1.5 seconds of boost reserve from a charged rival ahead. |
| 9 | Triple Soda | Take three separately timed turbo bursts. | 19 | Relay Rocket | Pursue the frontmost rival within 240 metres ahead. The target receives a warning. |
| 10 | Express Lane | Lay four temporary boost strips usable by everyone. | 20 | Comet Candy | Gain 2.6 seconds of super turbo and a three-second, one-hit shield. |

Hold brake while firing the Bumper Ball, Ricochet Disc, or Confetti Fan to aim behind you. Both the ball and disc can clear hostile traps and intercept homing shots. Run the focused item checks with `npm run test:qa`.

## Architecture & Multiplayer Readiness

- **Rendering & Cold Boot**:
  - Static paddock geometry is merged into a single vertex-colored mesh (`src/paddock.js`), circuit signs are shelf-packed into a `2048×2048` canvas atlas with 16 px mipmap gutters (`src/track.js`), treasure chests animate in the vertex shader (`uTime` uniform with dirty-only instance matrix uploads), and custom car materials initialize lazily on first use.
  - Circuit visual meshes mount asynchronously after the first lobby frame (`deferVisuals` / `mountVisuals`), Rival line-of-sight fading uses cached per-car compound AABBs in body-local space (`src/kart-visibility.js`), and active projectiles/traps use detached scene-graph free-lists (`src/gameplay.js`).
  - Graphics quality (`src/quality.js`): the pause panel and the paddock's Graphics button offer Auto, High, Medium and Low. A tier sets the pixel-ratio range, antialiasing and whether the sunlight shadow map is drawn (the last two apply on the next page load, because they are set up when the renderer is created). Auto and High render up to 2.5 device pixels per CSS pixel within a 6-megapixel frame; Low has no shadow map. Auto renders like High and lowers the race's pixel ratio in steps when frames run late for the screen's own refresh rate, keeps a lower step only while it measurably reduces late frames, and raises it again; the rules are documented above the scaler and have not yet been tuned on a low-end device. On a phone or tablet Auto starts lighter: at most 1.5 device pixels per CSS pixel, smaller textures and no shadow map; those numbers are judgement and have not been measured on a real phone. The choice is saved under `sproto.quality`.
  - Append `?perf=1` to the URL to show the frame-time / sim-time / WebGL draw-call HUD, plus the graphics tier, pixel ratio and canvas size (`src/perf.js`). `?quality=low|medium|high|auto` overrides the saved tier for that page load.
  - Rival karts carry two builds from the same construction code. Beyond 26 m from the camera a rival shows its distant build (`src/kart-detail.js` lowers segment counts within a one-pixel tolerance, `src/kart-lod.js` folds the result into a handful of draw calls with instanced wheels) and returns to the full model inside 22 m. The player, the Time Trial ghost and the garage always use the full model. Append `?kartlod=low` or `?kartlod=full` to pin every rival to one build for a side-by-side check; `qa/kart-detail-levels.test.js` holds the triangle budgets.
- **Deterministic 60 Hz Simulation (`src/sim/` & `build/racer-sim.js`)**:
  - `src/sim/` runs the full 60 Hz driving, drift-boost, track spline, fixture, hazard, 20-item projectile/trap, and AI simulation with zero Three.js, DOM, timer, or `Math.random` dependencies, using polynomial Cody-Waite/Horner transcendentals (`src/sim/math.js`) and seeded `sfc32` PRNG (`src/sim/rng.js`) for bit-identical execution across browser JS engines and Nakama's Goja VM.
  - Run `npm run build:server-sim` to regenerate `build/racer-sim.js`, `build/racer-sim.pin.json`, and `src/sim/version.js` (`npm run check:server-sim` verifies freshness and Nakama `Object.freeze` compatibility in CI).
- **Shared Hub Realtime Layer (`src/net/`)**:
  - Built on `@metaverse/hub-sdk/realtime` (`realtimeFromSdk`, `MatchHandle`, socket RPCs `racer.room_create`, `racer.room_join`, `racer.online_count`, and `+label.kind:sproto_racer +label.open:T` queries) with 11-byte binary `IntentFrame`s, edge-preserving `RemoteInputBuffer`, unwrapped multi-lap `SnapshotBuffer`, and 60 Hz `ClientPredictor` + `PredictionSmoother`. Players reach it through **Race online** on the main menu: a quick race, or a private room with a code, for up to six players who came from the hub. The hub's `racer_online` switch decides whether it is open; while it is off the menu does not show it and nothing else changes. A party from the hub comes into its own room without the menu (see Friends and party trips). `scripts/stand-in-hub.mjs` stands in for the hub server to try it in two browser windows on one machine. In the development server, `?online=loopback` (with `&latency=120`, `&seats=12&humans=6`) plays an online race against a match that runs inside the page; see `docs/online-netcode.md`, "In the game".

