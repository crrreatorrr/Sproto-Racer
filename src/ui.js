import {icon} from './icons.js';
export const MODES=[
 {id:'race',title:'Quick Race',type:'flag',desc:'Three laps against five rival gremlins.',action:'Start race'},
 {id:'trial',title:'Time Trial',type:'clock',desc:'Chase your best time and race your ghost.',action:'Start time trial'},
 {id:'test',title:'Test Drive',type:'tool',desc:'Jump to any sector. Try unlimited items.',action:'Start test drive'}
];
export function mountUI(){
 document.querySelector('#app').innerHTML=`
 <main id="lobby" data-view="main">
 <section class="start-line" aria-labelledby="game-title">
   <h1 class="race-logo" id="game-title">SPROTO <strong>RACING</strong><i aria-hidden="true">///</i></h1>
   <div class="start-actions"><p>Pictured: Breakwater Sound</p><nav aria-label="Main menu">
     <button id="setup-race">Set up race</button><button id="race-online" hidden>Race online</button><button id="open-garage">Garage</button><button id="open-items">Items</button>
     <button id="graphics">Settings</button><button id="return-hub" data-role="portal">Return to hub</button>
   </nav></div>
 </section>
 <section class="race-setup" aria-labelledby="track-heading"><header><h2 id="track-heading">Select circuit</h2><span>Sproto Racing <i>///</i></span></header>
   <div class="setup-body"><div id="circuits" role="group" aria-labelledby="track-heading"></div>
   <article class="route-sheet"><div class="route-head"><h3 id="course-name"></h3><span id="course-spec"></span></div>
     <img id="course-image" alt=""><div class="route-chart"><canvas id="course-map" width="680" height="360" role="img"></canvas></div>
   </article></div>
   <footer><button id="circuits-back">Back</button><button id="choose-mode">Choose mode →</button></footer>
 </section>
 <section class="mode-section"><div class="section-heading"><h2>Choose mode</h2><span class="mode-counter">01 / 03</span></div><p class="mode-course"></p><div class="modes">${MODES.map((m,i)=>`<button class="mode ${i===0?'selected':''}" data-mode="${m.id}" aria-pressed="${i===0}"><span class="mode-icon">${icon(m.type)}</span><span class="mode-body"><b>${m.title}</b><small>${m.desc}</small></span><span class="mode-dot"></span></button>`).join('')}</div>
 <div class="launch-row"><button id="modes-back">Back to circuits</button><button id="launch" class="launch" data-role="launch">Choose driver</button></div>
 <div class="inputs-summary"><div id="device-info">${icon('keyboard')}<span>KEYBOARD</span></div><div id="driving-keys"></div></div></section>
 <section id="hero" aria-label="Garage preview"><div id="hero-canvas"></div><button type="button" id="turn-model" hidden>Rear view</button><div class="driver-tag"><span id="tag-driver"></span><b id="tag-car"></b></div></section>
 <section id="garage" hidden></section>
 <aside class="paddock-info"><span class="hub-account" id="hub-account" data-hub-account data-hub="offline" aria-live="polite">Not signed in</span><button type="button" id="hub-signin" hidden>Sign in</button>
 <p class="hub-relic-caption" id="hub-relic-caption"></p><ul class="hub-relics" id="hub-relics" data-hub-relics aria-label="Hub relics"></ul><p id="clock-parts" hidden></p><p id="paddock-note" hidden></p></aside></main>
 <section id="game" tabindex="-1" style="outline:none" hidden><div id="race-canvas"></div><div class="race-top"><div class="hud-column"><div class="hudplate"><small id="mode-tag"><span id="course-tag"></span><span id="mode-name">QUICK RACE</span></small><b id="position">6 / 6</b><small id="hub-account-race" class="hub-account" data-hub-account data-hub-race hidden>Not signed in</small></div><div id="sector-read"></div></div><div class="hud-column hud-controls"><div class="race-right"><div class="hudplate clockplate"><small id="lap">LAP 1 / 3</small><b id="clock">00:00.000</b></div><button class="square" id="pause" aria-label="Pause">${icon('pause')}</button></div><div id="drive-toolbar" hidden><button id="prev-item" title="Previous item">‹</button><button id="test-tools">${icon('tune')} Test tools</button><button id="next-item" title="Next item">›</button></div></div></div>
 <div id="speed-lines" class="idle" aria-hidden="true"></div><div id="announce" aria-live="polite"></div><div id="radio" hidden><b id="radio-speaker"></b><span id="radio-line"></span><button type="button" id="radio-skip">Skip</button></div><div id="incoming-warning" role="status" hidden></div><div role="status"><div id="online-note" hidden></div></div><div id="item-impact" hidden><i class="item-picture" id="item-impact-picture" aria-hidden="true"></i><b id="item-impact-label"></b></div><div id="position-pop" aria-hidden="true"></div><div id="sky-hud" hidden><div class="sky-chain"><small>SKY CHAIN</small><b id="sky-chain">×0</b><span id="sky-tier">TIER 0</span></div><div class="sky-timer"><i id="sky-timer-fill"></i></div><div id="sky-arrow" aria-hidden="true"><i></i></div><div class="sky-alt" aria-hidden="true"><i id="sky-alt-tick"></i></div></div>
 <div class="race-bottom"><div class="lower-left"><canvas id="minimap" width="220" height="142"></canvas><div class="item-slots"><button id="item-hud" title="Use item"><i class="item-picture" id="held-picture" aria-hidden="true" hidden></i><span id="item-key">ITEM</span><b id="item-name">EMPTY</b><span id="item-cycle"></span></button><div id="reserve-hud" role="img" aria-label="Second item slot" hidden><i class="item-picture" id="reserve-picture" aria-hidden="true"></i><span id="reserve-key">2ND</span></div></div><div id="test-inventory" aria-label="Unlimited items" hidden></div></div><div id="meterbox"><div class="meter-title"><span id="meter-label">DRIFT</span><span id="reserve-time" title="Boost time remaining"></span><span id="pips" role="meter" aria-label="Chained drift boosts" aria-valuemin="0" aria-valuemax="3" aria-valuenow="0"><i></i><i></i><i></i></span></div><div class="meter"><i id="meterfill"></i></div><div class="reserve"><i id="reservefill"></i></div><button type="button" id="drift-boost" disabled aria-label="Activate drift boost">DRIFT BOOST <kbd id="boost-key">E</kbd></button><span id="feedback"></span></div><div class="speedbox"><b id="speed">0</b><small>KM/H</small></div></div>
 </section>
 <div id="overlay" hidden><section class="panel" role="dialog" aria-modal="true" aria-labelledby="panel-title"></section></div>
 <section id="trip-card" aria-label="Your party"><div role="status"><p id="trip-text" hidden></p></div><div id="trip-actions" hidden><button type="button" id="trip-go">Go</button><button type="button" id="trip-stay">Stay here</button></div></section>
 `;
}
