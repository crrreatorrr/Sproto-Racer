import {hubVisit} from './hub/visit.js';
import * as THREE from 'three';
import './style.css';
import './race-menus.css';
import './touch.css';
import './trip-card.css';
import {mountUI,MODES} from './ui.js';
import {icon} from './icons.js';
import {createInput,bindingName,keyNames} from './input.js';
import {driftGrade,meterBands} from './boost.js';
import {controllerIsOpen,openController} from './controller.js';
import {attachFeedbackSdk,createFeedbackHold,installRaceFeedback,raceBreadcrumbs} from './feedback.js';
import {createPaddock} from './paddock.js';
import {createCircuitLighting} from './circuit-lighting.js';
import {updateRivalVisibility} from './kart-visibility.js';
import {warmRaceShaders} from './shader-warmup.js';
import {makeKart,animateKart,disposeKart,resetKartWingPose,updateKartDetail,forceKartDetail} from './kart-art.js';
import {animateKartItems,attachKartItems,kartItemsKey} from './kart-items.js';
import {createGarage} from './garage.js';
import {carById,driverById} from './roster.js';
import {createChaseCamera} from './chase-camera.js';
import {mountTrackSelector,savedCourse,courseImage} from './track-selector.js';
import {createTrack} from './track.js';
import {CIRCUIT_ATMOSPHERE} from './circuit-skyline.js';
import {createGameplay,ITEMS} from './gameplay.js';
import {pickupPreview} from './items.js';
import {createItemFx,cueIconType} from './item-fx.js';
import {createRaceFX} from './race-fx.js';
import {createSession,DEFAULT_TEST,SPLIT_SHOWN,splitText,timeText} from './session.js';
import {createCuePlayer,cueEvent} from './race-cues.js';
import {onlineSwitch} from './online-switch.js';
import {createOnlineFlow} from './online/flow.js';
import {offerOnline} from './online/offered.js';
import {createRoomMemory} from './online/room-memory.js';
import {bindOnlineScreen,onlineScreenHtml,patchOnlineScreen} from './online/screens.js';
import {createPerfMonitor} from './perf.js';
import {TIER_IDS,basePixelRatio,createResolutionScaler,loadTier,minScaleFor,saveTier,tierFor} from './quality.js';
import {saveMuted,startMuted} from './sound-pref.js';
import {lerpAngle} from './sim/math.js';
import {laneCeiling,lapOf,nextCell} from './sim/sky.js';
import {CIRCUITS,createTrackSample} from './sim/track-core.js';
import {createSimWorld} from './sim/world.js';
import {bootHub} from './hub/boot.js';
import {chipFrom,paintAccount,paintSignIn} from './hub/account.js';
import {endedText,paintEarnedNotice,paintEndedNotice,paintImportQuestion,paintImportResult} from './hub/notices.js';
import {tellEarned,tellWaited} from './hub/earned.js';
import {createItemBook} from './hub/items.js';
import {createParty,gameTitle} from './hub/party.js';
import {bindItemsPanel,itemsPanelHtml,patchItemsPanel} from './hub/items-panel.js';
import {paintRelics} from './hub/relics.js';
import {holdButton,secondFingerTap} from './hud-touch.js';
import {TOUCH_TIP,createTouchDrive,touchHelp} from './touch-drive.js';
import {controlRole,hubConfirmCopy,lobbyPadAction,menuKeyAction,modalPadAction,padEdges} from './hub/portal.js';
import {pageStory} from './story.js';
import {lapReadout,leaveScript} from './dialogue.js';
import {createAudio} from './audio/audio.js';
import {volumeRowsHtml,bindVolumeRows} from './audio/volume-ui.js';
import {restartKeyAction} from './restart-key.js';
import {createResultsGuard} from './results-guard.js';
import {createWrongWay} from './wrong-way.js';

mountUI();
const $=id=>document.getElementById(id);
const input=createInput();
const perf=createPerfMonitor();
// Graphics tier: the ?quality= override, then the saved choice, then Auto.
let storage=null;
try{storage=window.localStorage;}catch{}
let gfx=loadTier(storage,location.search);
// Antialiasing is a WebGL context attribute, so a tier change reaches it on the next page load.
const bootAntialias=gfx.antialias, bootShadows=gfx.shadows;
const scaler=createResolutionScaler();
let renderer;
try{renderer=new THREE.WebGLRenderer({antialias:bootAntialias,alpha:false,powerPreference:'high-performance'});}
catch(error){
  $('lobby').innerHTML='<section class="unavailable" role="alert">Sproto Racing needs WebGL 2. Enable hardware acceleration in your browser and reload.</section>';
  throw error;
}
// The frame loop keeps these current: the screen's ratio is re-read every frame, and during a race
// the scaler lowers the pixel ratio when frames run slow.
let seenDpr=0,seenArea=0,pixelRatio=basePixelRatio(gfx,window.devicePixelRatio),debugFrameMs=0;
renderer.setPixelRatio(pixelRatio);perf.noteQuality(gfx.id,pixelRatio,1);
function setGraphics(id){
  gfx=tierFor(id);saveTier(storage,gfx.id);
  scaler.reset();seenDpr=0;seenArea=0;
}
if(perf.enabled)window.__sprotoQuality={
  // Test hook, ?perf=1 only: feed the scaler this frame time instead of the real one (0 = real).
  simulateFrameMs(ms){debugFrameMs=ms>0?ms:0;},
  state:()=>({tier:gfx.id,pixelRatio,scale:scaler.scale,level:scaler.level,levels:scaler.levels,changes:scaler.changes,holding:scaler.holding,budgetMs:scaler.budget,
    canvas:[renderer.domElement.width,renderer.domElement.height],antialias:renderer.getContextAttributes().antialias}),
};
renderer.outputColorSpace=THREE.SRGBColorSpace;
renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.12;
$('hero-canvas').append(renderer.domElement);
// The browser can take the graphics away (a driver reset, too many tabs). The renderer rebuilds
// itself if they come back; until then a race has nothing to show (LOAD-1).
let graphicsLost=false;
renderer.domElement.addEventListener('webglcontextlost',()=>{graphicsLost=true;});
renderer.domElement.addEventListener('webglcontextrestored',()=>{
  graphicsLost=false;
  if(modal==='pause'&&$('reload-graphics')){if(document.hidden)pause();else closePanel();}
});
const paddock=createPaddock();
const world=new THREE.Scene();
// Like antialiasing, the shadow map is set up once: the Low tier (or ?shadows=off) starts without it.
const sceneLight=createCircuitLighting(world,renderer,{enabled:gfx.shadows&&new URLSearchParams(location.search).get('shadows')!=='off'});
function setCircuitAtmosphere(course){
  const look=CIRCUIT_ATMOSPHERE[course.id]??CIRCUIT_ATMOSPHERE.track01;
  world.background=new THREE.Color(look.background);
  world.fog=new THREE.FogExp2(look.fog,look.density);
  sceneLight.atmosphere(course.id);
}
const camera=new THREE.PerspectiveCamera(62,1,.15,6500);
let chosenCourse=savedCourse();
setCircuitAtmosphere(chosenCourse);
// Build the playable scene when entering a race. The road book uses circuit photographs.
let track=createTrack(world,chosenCourse,{deferVisuals:true});track.setVisualsPerFrame(true);
function ensureTrackVisuals(){
  track.mountVisuals();
  sceneLight.prepareTrack(track.trackGroup);
}


const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
let impactUntil=0,shownItemToken='',shownReserveToken='',shownSlotOrder='';
const itemFx=createItemFx(world,track,{reduced:motion.matches,onSignal:paintItemSignal});
// Item effects the simulation reports as it runs. Single player shows them at once. An
// online race re-runs old ticks when it corrects itself, so there they go through the
// runner, which shows each one once and says when one has to be taken back.
function coreCue(cue){if(online)runner.noteEvent(cueEvent(cue));else{itemFx.cue(cue);audio.cue(cue);}}
const play=createGameplay(world,track,{onVisualCue:coreCue,replaying:()=>keepItemMeshes&&runner.resimulating}),fx=createRaceFX(world,track);
// Sound (src/audio/): files from the manifest, with the race-fx synth as the fallback. It owns the
// beeps the session and the online cue player used to make, so they get a silent stand-in.
const audio=createAudio({fx,storage,lowPower:gfx.id==='low'});
const cueTones={reset(){fx.reset();},tone(){return null;}};
const audioEvents=list=>audio.events(list);
const audioFrame={view:null,controls:null,radio:''};
if(import.meta.env.DEV&&new URLSearchParams(location.search).get('perf')==='1')window.__sprotoAudio=audio;
const hub=bootHub();
let session=createSession(track,play,cueTones,undefined,itemFx.cue,audioEvents),state=session.state;
// The race on screen, driven through the RaceRunner interface (src/race-runner.js): single
// player's runner, or an online one. `player` is the kart this player drives and `view`
// its lap, sector and place; neither is tied to seat 0.
let runner=session.runner,player=null,view=null;
// The online race on this page, or null: a hub room (`live`, src/online/), or the test race behind
// the ?online= development switch (src/online-dev.js).
let online=null;
const onlineDev=import.meta.env.DEV?onlineSwitch(location.search,true):null;
// Item meshes are kept through a correction. Only a measurement run turns that off.
const keepItemMeshes=!onlineDev||onlineDev.reuseItemMeshes;
// Written so a production build drops the import, and with it the in-page match.
const loadOnlineDev=import.meta.env.DEV?()=>import('./online-dev.js'):null;
// Test hook for the measuring harness: the development server with ?perf=1 only. A production
// build drops it, so the live race is not reachable from the console where records are saved.
if(import.meta.env.DEV&&perf.enabled)window.__sprotoRace={get runner(){return runner;},get online(){return online;},get play(){return play;}};
// What the player's own kart wears from other games. Only this page shows it.
// This game's own reward is for an online race, so it is only "still to earn" where the menu offers those.
const hubItems=createItemBook({ownToEarn:()=>!$('race-online').hidden});
function showAccount(){
  const chip=chipFrom(hub.link,hub.records,hubItems.title());
  document.querySelectorAll('[data-hub-account]').forEach(el=>paintAccount(el,chip));
  paintSignIn($('hub-signin'),hub.link);
  paintRelics($('hub-relic-caption'),$('hub-relics'),hub.relics.view());
}
hub.link.subscribe(showAccount);
hub.records.subscribe(()=>{
  session.reloadBest();showAccount();
  // A save that fails, or gets through after all, changes what the open notice may say.
  const said=modal==='hub-ended'&&hub.link.ended?endedText(hub.link.ended,hub.records):'';
  if(said&&$('notice-text').textContent!==said)$('notice-text').textContent=said;
});
hub.relics.subscribe(showAccount);
showAccount();
attachFeedbackSdk(hub.link.api);
// What the hub has to say or ask, kept until the player is at the main menu with nothing open:
// never during a race, and never on top of another panel.
const notices=[];
// Until the hub has answered, this page may still go back into an online room by itself (offerOnline).
let noticesWait=true;
hub.ready.then(()=>{noticesWait=false;});
// Whether saves went on in the ending that the player was told about. Null: none was told.
let endingTold=null;
hub.link.subscribe(()=>{
  const {ended}=hub.link;
  if(!ended){endingTold=null;return;}
  // An ending is told once, and once more when saves have stopped since.
  if(endingTold===false||endingTold===ended.savesContinue||notices.includes(tellEnding))return;
  if(modal==='hub-ended')tellEnding();else notices.push(tellEnding);
});
function tellEnding(){
  const {ended}=hub.link;
  if(!ended)return;
  endingTold=ended.savesContinue;
  showNotice('hub-ended',root=>paintEndedNotice(root,ended,hub.records,{signIn:signInAtHub,close:closePanel}));
}
hub.ready.then(()=>hub.records.importOffer?.()).then(offer=>{
  if(offer)notices.push(()=>showNotice('hub-import',root=>paintImportQuestion(root,offer,{
    close:closePanel,changed:()=>resultsGuard.open(performance.now()),tell:result=>notices.push(()=>showNotice('hub-import',root=>paintImportResult(root,result,closePanel))),
  })));
}).catch(error=>console.warn('[hub] no import question',error));
function showNotice(name,paint){
  resultsGuard.open(performance.now());
  showPanel(name,'');
  const dialog=$('overlay').firstElementChild,first=paint(dialog);
  // Read out with the title, before the button that gets the focus.
  dialog.setAttribute('aria-describedby','notice-text');
  first.focus({preventScroll:true});
}
function nextNotice(){
  if(!notices.length||noticesWait||party.arriving||modal||garage.active||hubLeaving||$('lobby').dataset.view!=='main')return;
  notices.shift()();
}
function stampAccount(){
  const el=document.createElement('p');
  el.className='hub-line';
  el.setAttribute('data-hub-account','');
  paintAccount(el,chipFrom(hub.link,hub.records,hubItems.title()));
  $('overlay').querySelector('h2')?.after(el);
}
const models=[];
let ghostModel;
const ghostPaint=new THREE.MeshBasicMaterial({color:'#9ef2e4',transparent:true,opacity:.28,depthWrite:false});
function syncModel(old,id,setup,{ghost=false,local=false,worn=null}={}){
  const car=carById(setup.car),driver=driverById(setup.driver);
  // Only rivals carry the cheaper distant build, and only the player's kart its own extras.
  const mine=ghost||local,lowDetail=!mine,items=local&&worn?kartItemsKey(worn):'';
  if(old?.userData.car===car.id&&old.userData.character===driver.id&&old.userData.player===mine&&!!old.userData.low===lowDetail&&(old.userData.itemsKey??'')===items)return old;
  if(old){
    if(ghost)old.traverse(mesh=>{if(mesh.isMesh)mesh.material=mesh.userData.originalPaint;});
    disposeKart(old);
  }
  // Rivals carry a cheaper build for when they are far from the camera (kart-lod.js).
  const m=makeKart(id,car,driver,ghost,{flightWings:true,lowDetail,player:mine});
  if(ghost)m.traverse(mesh=>{if(mesh.isMesh){mesh.userData.originalPaint=mesh.material;mesh.material=ghostPaint;}});
  // Before the lighting, so what the kart wears is lit and shaded like the kart.
  if(items)attachKartItems(m,worn);
  m.userData.itemsKey=items;
  sceneLight.prepareKart(m,ghost);
  world.add(m);
  // Compile both builds' shaders now, while the race loads, not at the first switch.
  if(m.userData.low)renderer.compile(m,camera,world);
  return m;
}
// ?kartlod=low or ?kartlod=full pins every rival to one build, for side-by-side checks.
forceKartDetail(new URLSearchParams(location.search).get('kartlod'));
let screen='lobby',selected='race',modal='',controllerOpen=false,config={...DEFAULT_TEST};
// ?mute=1 starts this visit muted; a test server (npm run dev:muted) always starts muted.
let muted=startMuted(storage,location.search,import.meta.env.VITE_START_MUTED==='1');
audio.setMuted(muted);
// Tells the sound which screen and panel are up, so music and effects pause, duck or carry on.
function syncMusic(){audio.overlay({screen,modal,controller:controllerOpen,hidden:document.hidden,feedback:feedbackHold.held(),online:!!online});}
let previous=performance.now(),animation=0,w=0,h=0,lastHUD=0;
let followKart=createChaseCamera(camera,track);
let wideView=false,lookingBack=false;
const renderPoses=[];
let cameraRescues=0;
const poseFields=['s','x','y','yaw','pitch','roll','speed','travelYaw','steer','slipAngle','hopLift','suspension','stunRemaining','rollTime','tumble','wobble','trickTime'];
const placeSample=createTrackSample();
function setText(id,value){if($(id).textContent!==String(value))$(id).textContent=value;}
// The HUD repaints many times a second; touch the page only when a value is new.
function setAttr(el,name,value){if(el.getAttribute(name)!==value)el.setAttribute(name,value);}
function setHidden(el,hidden){if(el.hidden!==hidden)el.hidden=hidden;}
function selectMode(id){
  selected=id;const idx=MODES.findIndex(m=>m.id===id);
  document.querySelectorAll('[data-mode]').forEach(btn=>{const on=btn.dataset.mode===id;btn.classList.toggle('selected',on);btn.setAttribute('aria-pressed',on);});
  document.querySelector('.mode-section .mode-counter').textContent='0'+(idx+1)+' / 03';
  $('launch').dataset.action=MODES[idx].action.toUpperCase();
  $('launch').innerHTML='CHOOSE DRIVER '+icon('arrow');
}
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{selectMode(b.dataset.mode);});
function soundToggle(){muted=!muted;saveMuted(storage,muted);
  audio.unlock();audio.setMuted(muted);syncMusic();updateSound();}
// The paddock's speaker button and the pause panel's Sound button show the same choice.
function updateSound(){
  const audio=$('audio');
  if(audio){
    audio.querySelector('strong').textContent=muted?'Off':'On';
    audio.setAttribute('aria-pressed',String(!muted));
    audio.setAttribute('aria-label',muted?'Enable sound':'Mute sound');
  }
}
function controller(){
  releaseHudTouches();
  controllerOpen=true;
  syncMusic();
  openController(input,()=>{
    const pad=input.rawPad();navPrev=pad?padEdges(pad):[];
    controllerOpen=false;syncMusic();previous=performance.now();
    if(modal==='settings')paintMotion();
  });
}
function paintTitle(){
  document.title=$('lobby').dataset.view==='main'?'Sproto Racing':'Sproto Racing — '+chosenCourse.name;
}
function setLobbyView(view, focus){
  $('lobby').dataset.view=view;paintTitle();
  const button=focus || (view==='main'?$('setup-race'):view==='circuits'?document.querySelector('[data-track][aria-pressed=true]'):document.querySelector('[data-mode][aria-pressed=true]'));
  button?.focus({preventScroll:true});
}
function backInLobby(){
  const view=$('lobby').dataset.view;
  if(view==='modes')setLobbyView('circuits',$('choose-mode'));
  else if(view==='circuits')setLobbyView('main');
}
let modalOrigin=null, panelBack=null, titleHeldUntil=0;
function backFromPanel(){
  if(panelBack)panelBack();
  else if(modal==='finish')home();
  else if(modal==='story')($('story-next')||$('stay-racing'))?.click();
  else closePanel();
}
function availableControls(root){
  return [...root.querySelectorAll('button:not(:disabled),select:not(:disabled),input[type=range]:not(:disabled),input[type=text]:not(:disabled)')].filter(el=>el.getClientRects().length);
}
// What the keys and the controller walk through: the menu itself, then the card of the party's trip.
const menuControls=root=>[...availableControls(root),...availableControls($('trip-card'))];
// Forget fingers on the HUD when the page takes the race away from them.
function releaseHudTouches(){itemTouch.cancel();pauseTouch.cancel();touchDrive.release();}
window.addEventListener('blur',releaseHudTouches);
// A list can end exactly at the way back that a phone holds in place. The mark draws an arrow there for as long as more follows.
const panelBox=$('overlay').firstElementChild;
const markMore=()=>panelBox.toggleAttribute('data-more',panelBox.scrollHeight-panelBox.clientHeight-panelBox.scrollTop>8);
panelBox.addEventListener('scroll',markMore,{passive:true});
window.addEventListener('resize',markMore);
new MutationObserver(markMore).observe(panelBox,{childList:true,subtree:true,attributeFilter:['hidden']});
function showPanel(name,html,back=null){
  releaseHudTouches();
  const overlay=$('overlay');
  overlay.firstElementChild.removeAttribute('aria-describedby');
  if(!modal)modalOrigin=document.activeElement;
  panelBack=back;
  $('lobby').inert=true;$('game').inert=true;
  overlay.dataset.panel=name;
  overlay.classList.toggle('timing', ['pause','settings','driving','race-exit','restart','hub-exit','online','items','hub-ended','hub-import','hub-earned'].includes(name));
  const id=screen==='game'?track.id:'track07';
  overlay.style.setProperty('--course-photo','url('+courseImage(id==='track07'?'breakwater-bend':id)+')');
  const pad=input.rawPad();
  navPrev=pad?padEdges(pad):[];
  pendingEdges={};pendingSlot=null;itemHold=-1;hudItemDown=false;modal=name;syncMusic();$('overlay').hidden=false;$('overlay').firstElementChild.innerHTML=html;
  // Every panel is drawn in the same box, which keeps how far the one before was scrolled.
  $('overlay').firstElementChild.scrollTop=0;
  $('overlay').querySelector('.primary,button,select')?.focus({preventScroll:true});fx.pause();
  paintTrip();
}
function closePanel(){
  const closed=modal;
  modal='';panelBack=null;syncMusic();$('overlay').hidden=true;$('lobby').inert=!!titleHeldUntil;$('game').inert=false;previous=performance.now();
  // The race itself, not the Pause button: Enter must not open the menu again.
  if(screen==='game')$('game').focus({preventScroll:true});
  else if(modalOrigin?.isConnected&&modalOrigin.getClientRects().length)modalOrigin.focus({preventScroll:true});
  else if(screen==='lobby')availableControls($('lobby'))[0]?.focus({preventScroll:true});
  paintTrip();
  // Backing out of the online lobby before the race is set up leaves the match.
  if(closed==='online-lobby'&&online&&!runner.world)leaveOnline();
}
function home(){
  leaveOnline();
  showPaddock();
  presentPaddock();
}
function showPaddock(){
  audio.menu();garage.close();closePanel();screen='lobby';fx.pause();$('lobby').hidden=false;$('game').hidden=true;
  setLobbyView('main');$('hero-canvas').append(renderer.domElement);w=0;h=0;
  selectMode(selected);
}

function feedbackSnapshot(){
  const racing=screen==='game',kart=player?.kart;
  const sample=racing&&kart?track.sampleInto(kart.s,kart.x,placeSample):null;
  const pos=sample?.position;
  return {
    racing,screen,garage:!!garage.active,modal,circuitId:track.id,circuitName:track.name,mode:state.mode,
    elapsed:state.elapsed,lap:view?.lap??1,sectorName:track.sections[view?.sector??0]?.name??'',
    place:racing&&state.mode==='race'?view.position:null,rivals:Math.max(0,state.actors.length-1),
    driver:player?driverById(player.driver).name:'',car:player?carById(player.car).name:'',
    x:pos?.x??0,y:pos?.y??0,z:pos?.z??0,speedKmh:kart?(kart.reverseSpeed||kart.speed)*3.6:0,
    item:player?.held!=null?ITEMS[player.held].name:'',boost:player?.boost?.tier??0,
    stun:kart?.stunRemaining??0,offTrack:!!kart?.fall,done:!!state.done,countdown:state.countdown,
  };
}
// The four things a breadcrumb can come from, compared every frame. The full snapshot
// (25 fields and a track sample) is built only on the frame one of them changes.
const crumbWatch={live:false,lap:1,done:false,offTrack:false,stunned:false};
function noteCrumbs(){
  const kart=player?.kart,w=crumbWatch;
  const lap=view?.lap??1,done=!!state.done,offTrack=!!kart?.fall,stunned=(kart?.stunRemaining??0)>0;
  if(w.live&&(lap>w.lap||(done&&!w.done)||(offTrack&&!w.offTrack)||(stunned&&!w.stunned))){
    const before={racing:true,lap:w.lap,done:w.done,offTrack:w.offTrack,stun:w.stunned?1:0};
    for(const crumb of raceBreadcrumbs(before,feedbackSnapshot()))feedbackHandle.breadcrumb(crumb.type,crumb.data);
  }
  w.live=true;w.lap=lap;w.done=done;w.offTrack=offTrack;w.stunned=stunned;
}
const feedbackHold=createFeedbackHold(input,{pauseAudio:()=>{fx.pause();audio.freeze();}});
function renderFeedbackFrame(){
  if(screen==='lobby'){if(garage.active)paddock.render(renderer,animation,w||1,h||1);}
  else{ensureTrackVisuals();track.drawVisuals(player?.kart?.s,camera);sceneLight.focus(track,player?.kart,animation,true);renderer.render(world,camera);}
}
const feedbackHandle=installRaceFeedback({
  hold(){releaseHudTouches();pendingEdges={};pendingSlot=null;return feedbackHold.hold();},
  release(token){
    feedbackHold.release(token);syncMusic();
    const pad=input.rawPad();
    navPrev=pad?padEdges(pad):[];
    previous=performance.now();
  },
  renderNow:renderFeedbackFrame,
  snapshot:feedbackSnapshot,
  canvases:()=>renderer?.domElement?[renderer.domElement]:[],
  enabled:()=>!controllerIsOpen(),
});
// The best time to beat, and whether its ghost was there to race, both as the race started.
let raceBest=null,ghostRaced=false;
function begin(mode=selected,options=config){
  ensureTrackVisuals();
  leaveOnline();
  showRaceScreen();
  runner=session.runner;
  const choice=garage.selection();
  raceBest=session.best;
  session.setLaps(pageStory.lapsFor(mode,choice.car));
  session.start(mode,{...options,...choice});
  ghostRaced=mode==='trial'&&session.hasGhostFrames;
  if(ghostRaced)ghostModel=syncModel(ghostModel,0,session.ghostSetup,{ghost:true});
  if(session.state.countdown>0)audio.tone('count');
  raceReady(MODES.find(m=>m.id===mode).title);
  pageStory.beginRace({
    mode,trackId:track.id,carId:choice.car,driverId:choice.driver,countdown:session.state.countdown,
    ghost:ghostRaced,
    actors:session.state.actors.map(actor=>({id:actor.id,driver:actor.driver})),
  });
}
// Switches the page from the paddock to the race view. The race itself is started next.
function showRaceScreen(){
  closePanel();audio.unlock();crumbWatch.live=false;
  pendingEdges={};pendingSlot=null;itemHold=-1;hudItemDown=false;screen='game';$('lobby').hidden=true;$('game').hidden=false;
  $('race-canvas').append(renderer.domElement);w=0;h=0;previous=performance.now();
  itemFx.reset();impactUntil=0;impactToken=-1;shownItemToken='';shownReserveToken='';shownSlotOrder='';$('item-impact').hidden=true;
}
// Builds what is drawn for the race `runner` has just set up: single player or online.
function raceReady(title){
  state=runner.world.state;player=runner.localActor;view=runner.hud();
  const mode=state.mode,seat=runner.localSeat;
  // Worn as the race starts, and kept to its end. Looks stay on in timed and online races, perks do not.
  const worn=hubItems.worn({competitive:mode==='trial'||!!online});
  for(const actor of state.actors){
    const model=models[actor.id]=syncModel(models[actor.id],actor.id,actor,{local:actor.id===seat,worn});
    // A checkpoint may already be in midair; don't carry the previous race's hinge pose.
    resetKartWingPose(model,actor.kart.flying);
  }
  resetKartWingPose(ghostModel);
  $('drive-toolbar').hidden=mode!=='test';
  inventory.hidden=mode!=='test';
  setText('mode-tag',track.name.toUpperCase()+' · '+title.toUpperCase());
  for(const m of models)if(m)m.visible=false;
  if(ghostModel)ghostModel.visible=false;
  lookingBack=false;syncWorld(0);hud();timingHUD();
  // Compile every shader the race can need now, so none of them stalls a frame mid-race.
  const karts=state.actors.map(a=>models[a.id]);
  warmRaceShaders(renderer,world,camera,{built:[track,ghostModel,...karts],rivals:karts.filter((_,i)=>i!==seat),play,itemFx});
  audio.race({runner,track,models,camera,mode:state.mode,online:!!online});
}
function loadSelectedCourse(){loadCourse(chosenCourse);}
// Single player loads the circuit picked in the road book. An online room has its own, which leaves
// the player's pick alone.
function loadCourse(course){
  if(course.id===track.id){ensureTrackVisuals();return;}
  const next=createTrack(world,course);
  next.setVisualsPerFrame(true);
  track.dispose();track=next;
  sceneLight.prepareTrack(next.trackGroup);
  setCircuitAtmosphere(course);
  play.setTrack(track);fx.setTrack(track);itemFx.setTrack(track);
  session=createSession(track,play,cueTones,undefined,itemFx.cue,audioEvents);state=session.state;
  runner=online?online.runner:session.runner;player=null;view=null;
  followKart=createChaseCamera(camera,track);
  rebuildMap();config={...DEFAULT_TEST};
}
const garage=createGarage(paddock,()=>{
  loadSelectedCourse();
  if(selected==='test')testTools(true);
  else if(onlineDev&&selected==='race')openOnline();
  else begin();
},hub.relics,undefined,()=>hubItems.worn());
hubItems.subscribe(()=>{
  setHidden($('open-items'),hubItems.view().state==='unsupported');
  if(modal==='items')patchItemsPanel($('overlay').firstElementChild,hubItems.view());
  // A race keeps the kart it started with, and the garage draws its own when it is shown again.
  if(screen==='lobby')garage.refresh();
  showAccount();
});
hub.link.subscribe(()=>hubItems.follow(hub.link));
hubItems.follow(hub.link);
function openItems(){
  // Asks the hub for the list. The panel is up meanwhile and fills in when the answer is there.
  void hubItems.open();
  showPanel('items',itemsPanelHtml(hubItems.view(),{heading:boardHeading}));
  bindItemsPanel($('overlay').firstElementChild,hubItems.view(),{
    wear:(slot,id)=>hubItems.wear(slot,id),signIn:signInAtHub,retry:()=>hubItems.open(),close:closePanel,
  });
}
mountTrackSelector(chosenCourse,course=>{chosenCourse=course;paintTitle();});
selectMode(selected);
$('launch').onclick=()=>garage.open();
$('setup-race').onclick=()=>{setLobbyView('circuits');presentPaddock();};
$('choose-mode').onclick=()=>setLobbyView('modes');
$('circuits-back').onclick=$('modes-back').onclick=backInLobby;
$('open-garage').onclick=()=>garage.open({inspect:true});
$('open-items').onclick=openItems;
$('race-online').onclick=()=>onlineFlow.open();
setLobbyView('main');
let hubLeaving=false,hubLeaveTimer=0,hubSessionLeft=false;
// While the hub is asked whether the player came here with their party, the title takes no input: one
// answer long, and never longer than this. Without parties on the hub nothing is held (src/hub/party.js).
const TITLE_HOLD_MS=1500;
let titleFocus=null;
function holdTitle(on){
  if(on===!!titleHeldUntil||(on&&screen!=='lobby'))return;
  if(on)titleFocus=document.activeElement;
  titleHeldUntil=on?performance.now()+TITLE_HOLD_MS:0;
  $('lobby').inert=on||!!modal;
  if(!on&&!modal&&screen==='lobby'&&document.activeElement===document.body&&titleFocus?.isConnected)titleFocus.focus({preventScroll:true});
}
// The card of the party's trip: in the menus, in the pause of a race and after it. Never while a race runs,
// also not behind the menu of an online race. It opens by itself, so it does not take the focus.
const TRIP_SETTLE_MS=500;
let tripShown='',tripShownAt=-Infinity,tripMoved=false,tripPlace='';
const tripFree=()=>!hubLeaving&&!controllerOpen&&!garage.active&&!titleHeldUntil&&modal!=='story'
  &&!noticePanels.has(modal)&&!(modal==='online'&&onlineShown?.screen==='party')
  &&(screen==='lobby'||modal==='finish'||(modal==='pause'&&!online&&!graphicsLost));
function paintTrip(){
  const going=party.card,place=screen+modal+$('lobby').dataset.view;
  const shown=going&&tripFree()?going.travelId+(screen==='game'&&modal==='pause'):'';
  // The menu was there first and has just moved down.
  if(shown&&!tripShown){tripShownAt=performance.now();tripMoved=place===tripPlace;}
  tripPlace=place;
  if(shown===tripShown)return;
  tripShown=shown;
  const card=$('trip-card'),focused=card.contains(document.activeElement);
  if(shown){
    setText('trip-text',(going.here?'Your party races here now.':'Your party is going to '+gameTitle(going.game)+'.')+(screen==='game'&&modal==='pause'?' This race ends if you go.':''));
    setText('trip-go',going.here?'Join them':'Go');
  }
  $('trip-text').hidden=$('trip-actions').hidden=!shown;
  card.toggleAttribute('data-shown',!!shown);
  fitTrip();
  if(focused&&!shown)availableControls($(modal?'overlay':'lobby'))[0]?.focus({preventScroll:true});
}
// Everything else keeps clear of the card, however many lines it needs.
function fitTrip(){document.documentElement.style.setProperty('--trip',(tripShown?$('trip-card').offsetHeight:0)+'px');}
window.addEventListener('resize',fitTrip);
// A tap that was meant for what stood there before. Keys and the controller have their own focus.
window.addEventListener('click',e=>{
  if(!tripShown||performance.now()-tripShownAt>=TRIP_SETTLE_MS||!e.detail)return;
  if(tripMoved||$('trip-card').contains(e.target)){e.preventDefault();e.stopPropagation();}
},true);
$('trip-go').onclick=()=>party.go();
$('trip-stay').onclick=()=>{party.stay();paintTrip();};
function returnToHub(){
  if(hubLeaving)return;
  if(screen==='lobby'&&!modal&&pageStory.confirmLeave()){
    const copy=pageStory.leaveCopy();
    openStory(copy.title,[{speaker:'Nobu',text:copy.body},...leaveScript()],()=>{},{stay:copy.stay,leave:copy.leave,onLeave:()=>{pageStory.commit('c10');leaveForHubNow();}});
    return;
  }
  leaveForHubNow();
}
function leaveForHubNow(){
  if(hubLeaving)return;
  hubLeaving=true;
  hubSessionLeft=hub.link.bankable;
  onlineFlow.forget();
  hub.leaveForHub();
  hubLeaveTimer=setTimeout(stillHere,HUB_LEAVE_MS);
}
// The trip to the hub did not happen: it was stopped, or the player came back to this page. Leaving
// closed the hub session, so say so. Records stay on this browser until the next sign-in.
// A slow trip can take a few seconds. `pageshow` tells of a return at once.
const HUB_LEAVE_MS=5000;
function stillHere(){
  if(!hubLeaving)return;
  hubLeaving=false;clearTimeout(hubLeaveTimer);
  if(online?.live)home();
  if(hubSessionLeft)hub.link.noteSessionError({code:'session_closed'});
}
window.addEventListener('pageshow',stillHere);
window.addEventListener('pagehide',()=>clearTimeout(hubLeaveTimer));
$('return-hub').onclick=()=>returnToHub();
// The hub sends the player back to this page, signed in or not. The room of an online race is not
// part of the way back.
let signInLeft=false;
function signInAtHub(){
  if(hubLeaving)return;
  signInLeft=true;
  onlineFlow.forget();
  hub.link.signIn();
}
// Back from the hub can bring out this very page as it was left. Who is signed in may have changed since.
// Not in a race, which can only have begun after a trip that was stopped, and not without a network.
window.addEventListener('pageshow',e=>{if(e.persisted&&signInLeft&&screen==='lobby'&&navigator.onLine)location.reload();});
$('hub-signin').onclick=signInAtHub;
$('radio-skip').onclick=()=>{pageStory.skip();};
$('paddock-note').onclick=()=>{$('paddock-note').hidden=true;};
const options=(arr,value)=>arr.map(([v,t])=>`<option value="${v}" ${String(v)===String(value)?'selected':''}>${t}</option>`).join('');
function testTools(first=false,fromPause=false){
  ensureTrackVisuals();
  const c=first?config:{...session.settings,sector:view.sector,lap:view.lap,item:player.held};
  showPanel('tools',`<h2 id="panel-title">Test Drive</h2><p>${track.name} · Choose a repeatable start. All ${ITEMS.length} items have unlimited uses.</p>
  <label>START SECTION<select id="sector-choice">${options(track.sections.map((s,i)=>[i,String(i+1).padStart(2,'0')+' · '+s.name]),c.sector)}</select></label>
  <div class="pair"><label>ENTRY SPEED<select id="entry">${options([['standstill','Standing start'],['cruise','Cruise'],['turbo','Turbo'],['super','Super turbo']],c.speed)}</select></label>
  <label>RIVALS<select id="rivals">${options([['solo','Solo'],['ahead','One ahead'],['behind','One behind'],['alongside','One alongside'],['pack','Full pack']],c.rivals)}</select></label></div>
  <div class="pair"><label>ACTIVE ITEM<select id="test-item">${options(ITEMS.map((it,i)=>[i,it.name]),c.item)}</select></label><label>LAP STATE<select id="test-lap">${options([[1,'Lap 1'],[2,'Lap 2'],[3,track.switchTrigger?'Lap 3 · door open':'Lap 3']],c.lap)}</select></label></div>
  <p id="item-help"></p><div class="panel-actions"><button class="primary" id="apply-test">${first?'START TEST DRIVE':'RESTART WITH SETTINGS'} ${icon('arrow')}</button><button id="cancel-panel">Back</button></div>`);
  const help=()=>setText('item-help',ITEMS[Number($('test-item').value)].description);
  $('test-item').onchange=help;help();
  $('apply-test').onclick=()=>{config={sector:+$('sector-choice').value,speed:$('entry').value,rivals:$('rivals').value,item:+$('test-item').value,lap:+$('test-lap').value};begin('test',config);};
  panelBack=fromPause?()=>pause('panel-tools'):first?()=>{closePanel();garage.open({firstStep:'car'});}:closePanel;
  $('cancel-panel').onclick=panelBack;
}
const raceContext=()=>screen==='game'?track.name+' / '+(online?'Online race':MODES.find(mode=>mode.id===state.mode)?.title):'Paddock';
function boardHeading(title){
  return `<h2 id="panel-title">${title}<i aria-hidden="true">///</i></h2><p class="race-context">${raceContext()}</p>`;
}
function paintMotion(){
  const button=$('motion-setting');
  button.querySelector('strong').textContent=input.settings.reduceSpeedLines?'On':'Off';
  button.setAttribute('aria-pressed',String(!!input.settings.reduceSpeedLines));
}
function settingsPanel(){
  const inRace=screen==='game';
  const back=inRace?()=>pause('pause-settings'):closePanel;
  showPanel('settings',boardHeading('Settings')+`<div class="timing-rows">
    <label class="setting-row" for="graphics-choice">Graphics quality<select id="graphics-choice">${options(TIER_IDS.map(id=>[id,tierFor(id).label]),gfx.id)}</select></label>
    <p id="graphics-help" class="setting-note" hidden></p>
    ${inRace?'':'<button id="graphics-reload" hidden>Reload to apply</button>'}
    <button id="audio">Sound<strong></strong></button>${volumeRowsHtml(audio.volumes())}<button id="motion-setting">Reduce speed lines<strong></strong></button>
    ${touchDrive.available?'<button id="touch-auto">Automatic acceleration<strong></strong></button>':''}
    <button id="edit-pad">Controller setup<strong aria-hidden="true">›</strong></button>
    <button class="section-break" id="graphics-done">${inRace?(online?'Back to race menu':'Back to pause'):'Back to main menu'}</button>
  </div>`,back);
  const paintQuality=()=>{
    const hint=$('graphics-help');
    hint.hidden=gfx.antialias===bootAntialias && gfx.shadows===bootShadows;
    hint.textContent='Edge smoothing and shadows update on the next page load.';
    if($('graphics-reload'))$('graphics-reload').hidden=hint.hidden;
  };
  $('graphics-choice').onchange=event=>{setGraphics(event.target.value);paintQuality();};
  if($('graphics-reload'))$('graphics-reload').onclick=()=>{
    const url=new URL(location.href);url.searchParams.delete('quality');
    // The hub opens games at `#g=low`, which stays in the address. Replacing an address that ends in
    // a fragment with itself only jumps within the page, so an unchanged one needs a real reload.
    if(url.href===location.href)location.reload();else location.replace(url);
  };
  $('audio').onclick=soundToggle;updateSound();bindVolumeRows($('overlay'),audio);
  $('motion-setting').onclick=()=>{input.settings.reduceSpeedLines=!input.settings.reduceSpeedLines;input.save();paintMotion();};
  if($('touch-auto')){
    const paint=()=>{const on=input.settings.touchAuto;$('touch-auto').querySelector('strong').textContent=on?'On':'Off';$('touch-auto').setAttribute('aria-pressed',String(on));};
    $('touch-auto').onclick=()=>{input.settings.touchAuto=!input.settings.touchAuto;input.save();paint();};paint();
  }
  paintMotion();paintQuality();
  $('edit-pad').onclick=controller;$('graphics-done').onclick=back;
  $('graphics-choice').focus({preventScroll:true});
}
$('graphics').onclick=settingsPanel;
function restartSection(){
  if(online)return;
  if(state.mode==='test')begin('test',{...session.settings,sector:view.sector,lap:view.lap,item:player.held});else begin(state.mode);
}
function drivingControls(){
  const back=()=>pause('driving-help');
  const touch=input.deviceName==='Touch';
  let pairs=[['WASD / ↑↓←→','Drive'],[keyNames('drift'),'Hop & drift'],[keyNames('driftBoost'),'Drift boost']];
  if(state.mode!=='trial')pairs.push([keyNames('item'),state.mode==='test'?'Use item':'Use item (hold to swap)']);
  if(state.mode==='test')pairs.push([keyNames('prev'),'Previous item'],[keyNames('next'),'Next item']);
  if(player?.car==='barrage'&&state.mode!=='trial')pairs.push([keyNames('blasters'),'Pulse blasters']);
  pairs.push([keyNames('lookBack'),'Look back'],[keyNames('distance'),'Camera distance'],[keyNames('map'),'Minimap']);
  if(!online)pairs.push([keyNames('reset'),'Restart']);
  pairs.push([keyNames('pause'),'Pause'],['N N','Feedback']);
  if(touch)pairs=touchHelp({auto:input.settings.touchAuto,items:state.mode!=='trial',blasters:player?.car==='barrage'&&state.mode!=='trial'});
  showPanel('driving',boardHeading('Driving controls')+`<dl class="driving-list">${pairs.map(([key,action])=>'<div><dt>'+action+'</dt><dd>'+key+'</dd></div>').join('')}</dl>
    <p>${touch?TOUCH_TIP:'Steer and hold drift through the hop. Press boost in the marked zone to chain up to three boosts.'}</p>
    <div class="timing-rows"><button id="edit-pad">Controller setup</button><button id="driving-back">Back</button></div>`,back);
  $('edit-pad').onclick=controller;$('driving-back').onclick=back;
}
function pause(focus='resume',note=''){
  if(screen!=='game'||(!online&&state.done)||feedbackHold.held())return;
  showPanel('pause',boardHeading(online?'Online race':'Race paused')+(online?'<p>This race continues while the menu is open.</p>':'')+(note?`<p>${note}</p>`:'')+`<div class="timing-rows">
    <button id="resume">${online?'Return to race':'Resume race'}</button>
    <button id="pause-settings">Settings</button><button id="driving-help">Driving controls</button>
    ${state.mode==='test'?'<button id="panel-tools">Test tools</button>':''}
    ${online?'':'<button class="section-break" id="retry">'+(state.mode==='test'?'Restart section':'Restart race')+'</button>'}
    <button id="leave-race">Leave race</button></div>`);
  $('resume').onclick=closePanel;$('pause-settings').onclick=settingsPanel;$('driving-help').onclick=drivingControls;
  if($('panel-tools'))$('panel-tools').onclick=()=>testTools(false,true);
  if($('retry'))$('retry').onclick=()=>confirmRaceAction(true);
  $('leave-race').onclick=()=>confirmRaceAction(false);
  $(typeof focus==='string'?focus:'resume').focus({preventScroll:true});
}
// Shown in place of a single-player race while the graphics are lost. It is a pause as far as the
// sound and the menus know. Closing it would leave a blank race, so Esc and B do nothing.
function graphicsPanel(){
  showPanel('pause',boardHeading('Race paused')+`<p>The graphics stopped. The race goes on when they come back. If they do not, reload the page.</p><div class="timing-rows">
    <button id="reload-graphics">Reload page</button><button id="leave-race">Leave race</button></div>`,()=>{});
  $('reload-graphics').onclick=()=>location.reload();
  $('leave-race').onclick=()=>confirmRaceAction(false,()=>graphicsLost?graphicsPanel():pause());
}
// `back` is where Cancel goes: the pause menu, or straight back to the race when R asked.
function confirmRaceAction(restart,back=()=>pause(restart?'retry':'leave-race')){
  showPanel(restart?'restart':'race-exit',boardHeading(restart?'Restart?':'Leave race?')+`<p>${online?'You leave the race, and the computer drives on for you.':'This attempt will end.'}</p><div class="timing-rows">
    <button id="stay-racing">Cancel</button>${restart?'<button id="confirm-restart">Restart</button>':'<button id="back-home">Return to paddock</button><button id="pause-hub">Return to hub</button>'}</div>`,back);
  $('stay-racing').onclick=back;
  if(restart)$('confirm-restart').onclick=restartSection;
  else{$('back-home').onclick=home;$('pause-hub').onclick=confirmHub;}
}
function confirmHub(){
  const copy=hubConfirmCopy();
  const back=()=>confirmRaceAction(false);
  showPanel('hub-exit',boardHeading(copy.title)+`<p>${copy.body}</p><div class="timing-rows"><button id="stay-racing">Cancel</button><button id="confirm-hub">Return to hub</button></div>`,back);
  $('stay-racing').onclick=back;$('confirm-hub').onclick=returnToHub;
}
// The moment the player crossed the line, which is what the race is ranked by and what is saved.
const raceTime=()=>player?.finish??state.elapsed;
function finish(){
  const time=raceTime();
  const standings=runner.world?.standings?.()||[];
  const told=pageStory.finishRace({
    mode:state.mode,trackId:track.id,place:view.position,carId:player?.car,elapsed:time,
    ghost:ghostRaced,beat:ghostRaced&&raceBest!=null&&time<raceBest,
    actors:standings.map(row=>({id:row.seat,driver:row.driver,place:row.place})),
  });
  const lapsTold=state.laps===1?'1 lap':state.laps+' laps';
  // A record or story flag this browser could not keep is said once (RACE-003).
  const saveNote=hub.records.takeStorageNotice?.();
  const saveLine=saveNote?`<p class="save-warning" role="status">${escapeHtml(saveNote.text)}</p>`:'';
  audio.result({place:view.position,racers:view.racers,mode:state.mode,record:state.mode==='trial'&&(raceBest==null||time<raceBest),flashes:told.flashes});resultsGuard.open(performance.now());showPanel('finish',`<h2 id="panel-title">${state.mode==='trial'?'Time trial complete':'Race complete'}</h2><p class="result-time">${timeText(time)}</p><p>${state.mode==='trial'?'Personal best · '+timeText(session.best):'Finished '+view.position+' / '+view.racers+' · '+lapsTold}</p>${saveLine}${storyMarkup(told.lines,told.flashes)}<div class="panel-actions"><button class="primary" id="again">RACE AGAIN ${icon('arrow')}</button><button id="back-home">Return to paddock</button><button id="finish-hub" type="button">Return to hub</button></div>`);
  $('again').onclick=()=>begin(state.mode);$('back-home').onclick=home;$('finish-hub').onclick=()=>returnToHub();
  stampAccount();
}
// ---- The online test race (development switch only; see src/online-switch.js) ----
const escapeHtml=text=>String(text).replace(/[&<>"]/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));
function storyMarkup(lines,flashes){
  const bits=[];
  for(const entry of lines||[])bits.push(`<p class="story-line"><b>${escapeHtml(entry.speaker)}</b> ${escapeHtml(entry.text)}</p>`);
  for(const flash of flashes||[])bits.push(`<p class="story-flash">${escapeHtml(flash)}</p>`);
  return bits.length?`<div class="story-panel">${bits.join('')}</div>`:'';
}
function openStory(title,lines,onDone,choice){
  const actions=choice
    ?`<div class="panel-actions"><button class="primary" id="stay-racing" type="button">${escapeHtml(choice.stay)}</button><button id="confirm-hub" type="button">${escapeHtml(choice.leave)}</button></div>`
    :`<div class="panel-actions"><button class="primary" id="story-next">CONTINUE ${icon('arrow')}</button></div>`;
  showPanel('story',`<h2 id="panel-title">${escapeHtml(title)}</h2>${storyMarkup(lines,[])}${actions}`);
  if(choice){
    $('stay-racing').onclick=()=>{closePanel();onDone?.();};
    $('confirm-hub').onclick=()=>{closePanel();choice.onLeave?.();};
    return;
  }
  $('story-next').onclick=()=>{closePanel();onDone?.();};
}
function presentPaddock(){
  const plan=pageStory.paddockPlan();
  paddock.setUnmappedLane?.(plan.showLane);
  const clock=$('clock-parts');
  const parts=pageStory.parts();
  if(clock){
    clock.hidden=!parts.length;
    if(parts.length)clock.textContent='Clock parts: '+parts.map(part=>part.name).join(', ');
  }
  const note=$('paddock-note');
  if(note){
    note.hidden=!plan.nobu;
    if(plan.nobu)note.textContent='Nobu: '+plan.nobu;
  }
  if(!plan.cutscene)return;
  audio.story(plan.cutscene);
  openStory(plan.title,plan.lines,()=>{
    pageStory.commit(plan.cutscene);
    if(plan.cutscene==='c9'){
      garage.chooseCar('spacetime');
      paddock.setUnmappedLane?.(true);
    }
    const follow=pageStory.paddockPlan();
    paddock.setUnmappedLane?.(follow.showLane||plan.cutscene==='c9');
    if(clock){
      const owned=pageStory.parts();
      clock.hidden=!owned.length;
      if(owned.length)clock.textContent='Clock parts: '+owned.map(part=>part.name).join(', ');
    }
  });
}
function storySnapshot(dt=0){
  const kart=player?.kart;
  const section=track.sections[view?.sector??0];
  const length=track.length||1;
  const local=((kart?.s??0)%length+length)%length;
  const span=section?Math.max(0.001,section.end-section.start):1;
  const along=section?Math.max(0,Math.min(1,(local-section.start)/span)):0;
  let ghostClose=false;
  if(ghostRaced){
    const ghost=session.ghost();
    if(ghost&&kart)ghostClose=Math.abs(ghost.s-kart.s)<28;
  }
  const fxState=track.getFixtureState?.()||{};
  return {
    dt,mode:state.mode,trackId:track.id,carId:player?.car,countdown:state.countdown,
    lap:view?.lap??state.lap,sector:view?.sector??state.sector,position:view?.position??1,
    racers:view?.racers??state.actors.length,elapsed:state.elapsed,along,x:kart?.x??0,s:kart?.s??0,
    notice:player?.notice||'',grade:player?.boost?.feedbackTime>0?player.boost.feedback:'',
    held:player?.held??null,offTrack:!!kart?.fall,bridge:fxState.bridgeTimer||0,doorActive:fxState.doorActive!==false,
    actors:state.actors.map(actor=>({id:actor.id,driver:actor.driver,s:actor.kart?.s??0,held:actor.held})),
    ghostClose,
  };
}
function paintRadio(spoken){
  audioFrame.radio=spoken&&screen==='game'&&!modal?spoken.speaker+':'+spoken.text:'';
  const el=$('radio');
  if(!el)return;
  if(!spoken||screen!=='game'||modal){el.hidden=true;return;}
  el.hidden=false;
  setText('radio-speaker',spoken.speaker);
  setText('radio-line',spoken.text);
}
const lapsText=laps=>laps===1?'1 lap':laps+' laps';
const onlineNote=()=>`Test build: the race server and the other players run inside this page, each on a simulated connection of ${onlineDev.latencyMs} ms each way.`;
function leaveOnline(){
  onlineFlow.close();
  if(!online)return;
  online.dispose();onlineOver();
}
function onlineOver(){
  online=null;
  runner=session.runner;state=session.state;player=runner.localActor;view=player?runner.hud():null;
}
// ---- Online races through the hub: src/online/flow.js decides, src/online/screens.js draws ----
let onlineShown=null;
// What the online panel shows has opened by itself, over whatever the player was about to press.
let onlineUnasked=false;
const roomMemory=createRoomMemory(tabStorage());
const onlineFlow=createOnlineFlow({
  hub,racer:()=>garage.selection(),title:()=>hubItems.title(),
  courses:CIRCUITS.map(({id,name})=>({id,name})),courseId:()=>chosenCourse.id,
  loadCourse:loadRoomCourse,memory:roomMemory,
  // The race can be set up before the lobby has loaded its circuit.
  createWorld(config){loadRoomCourse(config.courseId);return createSimWorld({...config,track,play});},
  onMatch(match){
    if(match){online=match;runner=match.runner;}
    else if(online?.live)onlineOver();
  },
  onView:paintOnline,onWin:()=>tellEarned(hub.link,showEarned),onAlone:()=>party.playAlone(),
});
const party=createParty({
  hub,visitKind:()=>hubVisit.kind,kept:()=>roomMemory.read(),flow:onlineFlow,storage:tabStorage(),
  atMenu:()=>screen==='lobby'&&!hubLeaving,toMenu(){leaveOnline();showPaddock();},leave:leaveForHubNow,hold:holdTitle,
});
// What an online win has earned, or a reward that waited: on the result while it is up, else as a panel at the main menu.
const showEarned=({text})=>{
  if(!onlineFlow.earned(text))notices.push(()=>showNotice('hub-earned',root=>paintEarnedNotice(root,text,closePanel)));
};
hub.ready.then(()=>tellWaited(hub.link,showEarned));
const onlineActions={
  ...Object.fromEntries(['find','showCreate','create','showCode','join','cancel','leave','back','retry','again','raceAgain']
    .map(name=>[name,(...args)=>onlineFlow[name](...args)])),
  // The race starts from a message, not a press, so sound is unlocked by the press before it.
  ready(on){audio.unlock();onlineFlow.ready(on);},
  changeRacer(){closePanel();garage.open({inspect:true,onClose:()=>onlineFlow.open()});},
  signIn:signInAtHub,reload:()=>location.reload(),
  close(){if(screen==='game')home();else onlineFlow.close();},
};
function loadRoomCourse(id){
  const course=CIRCUITS.find(circuit=>circuit.id===id);
  if(!course)throw new Error('unknown circuit '+id);
  loadCourse(course);
}
// The browser can refuse session storage altogether.
function tabStorage(){try{return window.sessionStorage;}catch{return null;}}
offerOnline(hub,{
  atMenu:()=>screen==='lobby'&&!garage.active,resume(){if(!party.goesFirst())onlineFlow.resume();},forget:()=>onlineFlow.forget(),
  show:offered=>setHidden($('race-online'),!offered),
}).catch(error=>console.warn('[online] not offered',error));
const onlineHeading=title=>`<h2 id="panel-title">${title}<i aria-hidden="true">///</i></h2>`;
// What the online menu wants to show while the player writes feedback. A panel would take the
// focus out of the note, so it waits until the feedback window closes.
let onlineHeld=null;
function paintOnline(shown){
  if(feedbackHold.held()){onlineHeld={shown};return;}
  onlineHeld=null;
  const before=onlineShown;onlineShown=shown;
  const note=shown?.screen==='race'?shown.note:'';
  setText('online-note',note);setHidden($('online-note'),!note);
  if(!shown){if(modal==='online')closePanel();return;}
  if(shown.screen==='race'){
    if(before?.screen==='race')return;
    // The server has set the race: draw it now. Its countdown starts a moment later.
    showRaceScreen();raceReady('Online race');
    return;
  }
  if(shown.screen==='party'&&garage.active)garage.close();
  // Changing the driver and car: the menu comes back when the garage closes.
  if(garage.active)return;
  const finished=shown.screen==='results',name=finished?'finish':'online',root=$('overlay').firstElementChild;
  if(modal===name&&before?.screen===shown.screen&&patchOnlineScreen(root,shown))return;
  // The way into the party's room, and what comes of it.
  onlineUnasked=shown.kind==='party'&&(before?.screen==='party'||['party','blocked'].includes(shown.screen));
  if(onlineUnasked)resultsGuard.open(performance.now());
  if(finished){
    if(player)hud();
    audio.result({place:shown.results.place,racers:shown.results.racers,mode:'race',record:false});
    resultsGuard.open(performance.now());
  }else if(screen==='game')showPaddock();
  showPanel(name,onlineScreenHtml(shown,finished?{}:{heading:onlineHeading}),finished?home:()=>onlineFlow.back());
  bindOnlineScreen(root,shown,onlineActions);
}
async function openOnline(){
  if(!loadOnlineDev)return;
  ensureTrackVisuals();leaveOnline();
  showPanel('online-lobby',`<h2 id="panel-title">Online test race</h2><p>Setting up the match…</p>`);
  const {createLoopbackRace}=await loadOnlineDev();
  if(modal!=='online-lobby'||online)return;
  online=createLoopbackRace({
    settings:onlineDev,courseId:track.id,hello:{...garage.selection(),name:'You'},
    // The race is drawn with the game's own circuit and item layer, like single player.
    createWorld:config=>createSimWorld({...config,track,play}),
  });
  runner=online.runner;
  showPanel('online-lobby',`<h2 id="panel-title">Online test race</h2><p>${track.name} · ${onlineDev.seats} karts · ${lapsText(onlineDev.laps)}</p><p class="subtle">${onlineNote()}</p><ul class="online-list" id="online-players" aria-live="polite"></ul><div class="panel-actions"><button class="primary" id="online-ready" disabled>READY ${icon('arrow')}</button><button id="online-leave">Back to paddock</button></div>`);
  $('online-ready').onclick=()=>{runner.setReady(true);online.saidReady=true;$('online-ready').disabled=true;};
  $('online-leave').onclick=()=>closePanel();
}
// Runs every frame the online lobby is up: keeps the connection alive and shows who is in.
function onlineLobbyFrame(dt){
  runner.advance(dt,null);
  if(runner.world){
    // The server has set the race: draw it now. Its countdown starts a moment later.
    showRaceScreen();raceReady('Online test');
    return;
  }
  const list=$('online-players');
  if(!list)return;
  // Ready can only be said once the server has let this player in.
  const ready=$('online-ready'),joined=runner.client.phase==='lobby';
  if(ready.disabled!==(!joined||!!online.saidReady)){
    ready.disabled=!joined||!!online.saidReady;
    if(joined&&!online.saidReady)ready.focus({preventScroll:true});
  }
  const text=runner.error?'error:'+runner.error:JSON.stringify(runner.lobby);
  if(text===online.shownLobby)return;
  online.shownLobby=text;
  if(runner.error){list.innerHTML=`<li>The match refused this racer (${escapeHtml(runner.error)}).</li>`;return;}
  list.innerHTML=runner.lobby.map(p=>`<li><b>${escapeHtml(p.name)}</b><span>${escapeHtml(carById(p.car).name)}</span><em>${p.ready?'READY':'…'}</em></li>`).join('')
    +(runner.lobby.length<onlineDev.seats?`<li class="subtle"><b>${onlineDev.seats-runner.lobby.length} more</b><span>computer drivers</span><em></em></li>`:'');
}
function onlineResults(){
  const results=runner.results(),report=online.report();
  const mine=results.standings.find(row=>row.seat===runner.localSeat);
  audio.result({place:mine?.place??results.standings.length,racers:results.standings.length,mode:'race',record:false});
  resultsGuard.open(performance.now());
  showPanel('finish',`<h2 id="panel-title">Race complete</h2><p class="result-time">${mine?.finishUs!=null?timeText(mine.finishUs/1e6):'Did not finish'}</p><p>Finished ${mine?.place??'-'} / ${results.standings.length} · ${lapsText(state.laps)}</p><ol class="online-list">${results.standings.map(row=>`<li${row.seat===runner.localSeat?' class="mine"':''}><b>${row.place}. ${escapeHtml(row.name)}</b><span>${escapeHtml(carById(row.car).name)}</span><em>${row.finishUs!=null?timeText(row.finishUs/1e6):'—'}</em></li>`).join('')}</ol><p class="subtle">Compared with the server ${report.hashChecks} times: ${report.hashDifferences===0?'always the same race':report.hashDifferences+' differences'}. Corrections re-ran ${report.replayedTicksPerFrame.mean.toFixed(1)} ticks a frame on average and cost ${report.clientMs.mean.toFixed(2)} ms a frame.</p><div class="panel-actions"><button class="primary" id="again">RACE AGAIN ${icon('arrow')}</button><button id="back-home">Return to paddock</button></div>`);
  $('again').onclick=()=>{home();openOnline();};$('back-home').onclick=home;
}
$('game').addEventListener('keydown',e=>{
  if(e.code==='Space'&&!modal)e.preventDefault();
});
$('pause').onclick=pause;
// A second finger sends no click, so Pause watches for it itself.
const pauseTouch=secondFingerTap($('pause'),()=>{if(screen==='game'&&!modal&&!controllerOpen)pause();});
$('test-tools').onclick=()=>testTools();
// The item button: a tap uses the front item; with two items, holding it swaps them.
const ITEM_HOLD_SWAP=.3;
let itemHold=-1,hudItemDown=false,hudItemPressed=false;
const itemHudLive=()=>screen==='game'&&!modal&&!controllerOpen&&!state.countdown;
const itemHud=$('item-hud');
const itemTouch=holdButton(itemHud,{
  press(event){
    if(!itemHudLive())return false;
    event.preventDefault();
    hudItemDown=true;hudItemPressed=true;
  },
  release(){hudItemDown=false;},
  // Taken away by a blur or a pause: it must not count as a tap when the race carries on.
  abort(){hudItemDown=false;hudItemPressed=false;itemHold=-1;},
});
itemHud.onclick=event=>{if(event.detail===0&&itemHudLive())hudItemPressed=true;};
// Steering, drift, brake and the rest of driving by touch. input.poll() reads it with the keys and the pad.
const touchDrive=createTouchDrive({root:$('game'),input,state:()=>({
  driving:screen==='game'&&!modal&&!controllerOpen&&!feedbackHold.held()&&!!player,
  countdown:state.countdown,flying:!!player?.kart.flying,car:player?.car,mode:state.mode,
})});
function itemGesture(c,dt){
  const pressed=c.itemPressed||hudItemPressed,down=c.item||hudItemDown;
  c.itemPressed=false;hudItemPressed=false;
  const a=player;
  if(pressed&&itemHold<0){
    // One item fires on the press itself; two wait to tell a tap from a hold.
    if(a&&!a.unlimited&&a.held!=null&&a.reserve!=null)itemHold=0;
    else pendingEdges.itemPressed=true;
  }
  if(itemHold<0)return;
  if(!down){
    if(itemHold<ITEM_HOLD_SWAP)pendingEdges.itemPressed=true;
    itemHold=-1;
  }else if((itemHold+=dt)>=ITEM_HOLD_SWAP){
    pendingEdges.itemSwapPressed=true;
    itemHold=-1;
  }
}
const boostButton=$('drift-boost');
function requestDriftBoost(){
  if(screen==='game' && !modal && !controllerOpen && !boostButton.disabled)pendingEdges.driftBoostPressed=true;
}
boostButton.onpointerdown=event=>{
  // Boost is a tap, not a hold: any finger, and the primary mouse or pen as before.
  if(event.button!==0 || (!event.isPrimary && event.pointerType!=='touch'))return;
  event.preventDefault();
  requestDriftBoost();
};
boostButton.onclick=event=>{if(event.detail===0)requestDriftBoost();};
boostButton.onkeydown=event=>{
  if(event.key==='Enter' || event.code==='Space'){
    event.stopPropagation();
    if(event.repeat)event.preventDefault();
  }
};
$('prev-item').onclick=()=>session.select(player.held-1);$('next-item').onclick=()=>session.select(player.held+1);
const itemSignalLabels={block:'SHIELD BLOCK',hit:'ITEM HIT',pickup:'ITEM PICKUP',clear:'SHOT CLEARED'};
// The effect the banner is showing, so an online race can take it back with the effect.
let impactToken=-1;
function cancelItemCue(token){
  itemFx.cancel(token);
  if(token===impactToken){impactToken=-1;impactUntil=0;$('item-impact').hidden=true;}
}
function paintItemSignal(signal,color,token){
  const el=$('item-impact');
  const label=itemSignalLabels[signal.phase];
  const item=ITEMS.findIndex(row=>row.model===cueIconType(signal.phase,signal.type));
  if(!label){
    if(signal.phase==='use'||signal.phase==='miss')$('item-hud').dataset.using=signal.phase;
    return;
  }
  const picture=$('item-impact-picture');
  picture.hidden=item<0;
  if(item>=0)picture.style.backgroundPosition=itemImagePosition(item);
  el.dataset.kind=signal.phase;
  el.style.setProperty('--item-signal','#'+color.toString(16).padStart(6,'0'));
  setText('item-impact-label',label);
  impactUntil=state.elapsed+.78;impactToken=token;
  el.hidden=false;
}
function paintReserve(a,rolling){
 const button=$('reserve-hud');
 // Test Drive's unlimited inventory and Time Trial carry no second slot.
 button.hidden=state.mode==='trial'||!!a.unlimited;
 if(button.hidden)return;
 const shown=rolling??a.reserve;
 const slot=rolling!=null?'drawing':shown==null?'empty':'ready';
 setText('reserve-key',slot==='empty'?'2ND':slot==='drawing'?'…':'HOLD ⇄');
 setAttr(button,'aria-label',slot==='drawing'?'Drawing a second item':shown==null?'Second item slot':'Second item: '+ITEMS[shown].name+(shown===8?' ('+a.reserveCharges+' charges)':'')+'. Hold the item button to swap.');
 const token=slot+':'+(shown??'');
 if(token!==shownReserveToken){
   shownReserveToken=token;button.dataset.slot=slot;
   if(shown!=null){
     $('reserve-picture').style.backgroundPosition=itemImagePosition(shown);
     button.style.setProperty('--slot-accent',ITEMS[shown].color);
   }
 }
 // A swap exchanges the two items in place: replay the nudge on the second slot.
 const order=a.held!=null&&a.reserve!=null?a.held+'/'+a.reserve:'';
 if(order&&order!==shownSlotOrder&&order===shownSlotOrder.split('/').reverse().join('/')){
   button.classList.remove('swapped');void button.offsetWidth;button.classList.add('swapped');
 }
 shownSlotOrder=order;
}
function itemImagePosition(index){return (index%5)*25+'% '+(Math.floor(index/5)*100/3)+'%';}
const inventory=$('test-inventory');
for(const [index,item] of ITEMS.entries()){
  const button=document.createElement('button');
  const picture=document.createElement('i');picture.className='item-picture';
  picture.setAttribute('aria-hidden','true');
  picture.style.backgroundPosition=itemImagePosition(index);
  const number=document.createElement('span');number.textContent=String(index+1);
  button.append(picture,number);
  button.title=item.name+' · '+item.description;button.setAttribute('aria-label','Equip '+item.name);
  button.onclick=()=>{session.select(index);hud();};
  inventory.append(button);
}
let navPrev=[];
function moveFocus(list,direction,select=false){
  if(!list.length)return;
  const index=list.indexOf(document.activeElement);
  const button=list[(index+direction+list.length)%list.length];
  button.focus();
  if(select && (button.dataset.track||button.dataset.mode))button.click();
}
function menuPad(){
  const pad=input.rawPad();
  // The online screens explain the controller only while there is one (src/online/online.css).
  $('overlay').toggleAttribute('data-pad',!!pad);
  if(!pad){navPrev=[];return;}
  const down=padEdges(pad);
  let edge=down.map((v,i)=>v&&!navPrev[i]);navPrev=down;
  if(isGuarded())edge=edge.map((v,i)=>v&&!resultsGuard.blocks('pad'+i,performance.now()));
  // The room code field spells with the pad (src/online/code-pad.js), also while a button is held.
  if(modal&&!controllerOpen&&document.activeElement?.padPress?.(edge,down,performance.now()))return;
  if(!edge.some(Boolean)||controllerOpen)return;
  const [accept,back,up,next,left,right,start]=edge;
  if(modal){
    const own=availableControls($('overlay')).length,list=menuControls($('overlay'));
    const index=Math.max(0,list.indexOf(document.activeElement)), current=list[index];
    const boxes=$('overlay').querySelector('.online-screen,.items-screen')?list.map(el=>el.getBoundingClientRect()):null;
    const action=modalPadAction({modal,edges:edge,index,count:list.length,tagName:current?.tagName,boxes});
    if(['close','home','back-to-pause'].includes(action.type))backFromPanel();
    else if(action.type==='focus'){
      // Drivers, times and items to earn have no control to stop at, so the ends of the list bring the ends of the panel.
      const panel=$('overlay').firstElementChild;
      if(boxes&&action.index===0)panel.scrollTop=0;
      else if(boxes&&action.index===own-1)panel.scrollTop=panel.scrollHeight;
      list[action.index]?.focus();
    }
    else if(action.type==='select'&&current.type!=='text'){
      if(current.tagName==='INPUT'){
        if(action.direction>0)current.stepUp();else current.stepDown();
        current.dispatchEvent(new Event('input',{bubbles:true}));current.dispatchEvent(new Event('change',{bubbles:true}));
      }else{
        current.selectedIndex=(current.selectedIndex+action.direction+current.length)%current.length;
        current.dispatchEvent(new Event('change'));
      }
    }else if(action.type==='click')current.click();
    return;
  }
  if(titleHeldUntil)return;
  if(garage.active){
    if(back)garage.back();
    else if(up||next||left||right)garage.move(up||left?-1:1);
    else if(start)$('garage-next').click();
    else if(accept)document.activeElement?.click();
  }else if(screen==='lobby'){
    if(back){backInLobby();return;}
    const list=menuControls($('lobby')), index=Math.max(0,list.indexOf(document.activeElement));
    const current=list[index];
    const action=lobbyPadAction({edges:edge,index,count:list.length,role:controlRole(current)});
    if(action.type==='focus')moveFocus(list,up||left?-1:1,true);
    else if(current&&action.type!=='none')current.click();
  }
}
// Keys that would press, leave or move about a panel that opens by itself: the results, and what the
// hub has to say (src/results-guard.js).
const resultsGuard=createResultsGuard();
const noticePanels=new Set(['hub-ended','hub-import','hub-earned']);
const guardedPanels=new Set(['finish',...noticePanels]);
const isUnasked=()=>noticePanels.has(modal)||(modal==='online'&&onlineUnasked);
const isGuarded=()=>guardedPanels.has(modal)||isUnasked();
// The tap that was meant for the menu under it: an import cannot be undone.
$('overlay').addEventListener('click',e=>{if(isUnasked()&&resultsGuard.early(performance.now())){e.preventDefault();e.stopPropagation();}},true);
const resultsKeys=new Set(['Space','Enter','NumpadEnter','KeyP','Escape','ArrowLeft','ArrowUp','ArrowRight','ArrowDown']);
let ignoredKey=null;
window.addEventListener('keydown',e=>{
  if(isGuarded()&&resultsKeys.has(e.code)&&resultsGuard.blocks(e.code,performance.now(),e.repeat)){ignoredKey=e;e.preventDefault();}
  resultsGuard.down(e.code);
},true);
// Some browsers press a button on the key-up of Space.
window.addEventListener('keyup',e=>{if(resultsGuard.up(e.code)&&isGuarded()&&resultsKeys.has(e.code))e.preventDefault();},true);
window.addEventListener('blur',()=>resultsGuard.clear());
window.addEventListener('keydown',e=>{
  if(e===ignoredKey)return;
  if(controllerOpen||e.altKey||e.metaKey||e.ctrlKey)return;
  const arrows=['ArrowLeft','ArrowUp','ArrowRight','ArrowDown'];
  const action=menuKeyAction({modal,code:e.code,activeRole:document.activeElement===document.body?'body':controlRole(document.activeElement)});
  if(modal){
    const buttons=menuControls($('overlay'));
    if(action.type!=='none'||(e.code==='KeyP'&&screen==='game')){e.preventDefault();backFromPanel();input.consume(e.code);return;}
    if(e.key==='Tab'){
      const first=buttons[0],last=buttons.at(-1);
      if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}
      else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}
    }else if(arrows.includes(e.key)&&document.activeElement?.tagName!=='SELECT'&&!(/^(range|text)$/.test(document.activeElement?.type)&&(e.key==='ArrowLeft'||e.key==='ArrowRight'))){
      e.preventDefault();moveFocus(buttons,arrows.indexOf(e.key)<2?-1:1);
    }
    return;
  }
  if(screen!=='lobby'||titleHeldUntil)return;
  if(e.key==='Escape'){e.preventDefault();if(garage.active)garage.back();else backInLobby();}
  else if(arrows.includes(e.key)){
    e.preventDefault();
    const direction=arrows.indexOf(e.key)<2?-1:1;
    if(garage.active)garage.move(direction);else moveFocus(menuControls($('lobby')),direction,true);
  }else if(action.type==='launch')availableControls($('lobby'))[0]?.click();
});
// An online race cannot pause: a hidden page stops, and catches up when it is shown again.
document.addEventListener('visibilitychange',()=>{syncMusic();if(document.hidden)releaseHudTouches();if(document.hidden&&screen==='game'&&!modal&&!controllerOpen&&!online)pause();});
function placeModel(model,k,b,dt){
  const f=track.sampleInto(k.s,k.x,placeSample);
  model.visible=true;
  model.position.set(f.position.x,f.position.y,f.position.z);
  model.rotation.order='YXZ';
  model.rotation.y=Math.atan2(-f.forward.x,-f.forward.z)-(k.yaw||0);
  model.rotation.x=k.pitch??Math.atan(f.grade);
  model.rotation.z=k.roll??f.bank;
  k.roadCurvature=f.curvature;k.roadBank=f.bank;
  animateKart(model,k,b,animation,dt,motion.matches);
  animateKartItems(model,k,animation,dt,motion.matches);
}
function syncWorld(dt){
  // Each kart is drawn between its place one tick ago and now, by how far this frame
  // falls between the two ticks.
  const alpha=runner.alpha,seat=runner.localSeat;
  let k;
  for(let i=0;i<state.actors.length;i++){
    const a=state.actors[i];
    const pose=renderPoses[a.id]??={};
    Object.assign(pose,a.kart);
    const prev=runner.previousKart(a.id);
    if(prev && prev.rescues===pose.rescues){
      for(let j=0;j<poseFields.length;j++){
        const key=poseFields[j];
        // A new hit starts upright. Interpolate only the countdown of the active roll.
        if((key==='stunRemaining'||key==='rollTime'||key==='tumble'||key==='trickTime') && pose[key]>prev[key])continue;
        if(key==='yaw' || key==='travelYaw')pose[key]=lerpAngle(prev[key],pose[key],alpha);
        else pose[key]=THREE.MathUtils.lerp(prev[key],pose[key],alpha);
      }
    }
    // Online, a kart that a correction has just moved glides to its place instead of jumping.
    const fix=runner.correction(a.id);
    if(fix){pose.s+=fix.s;pose.x+=fix.x;pose.y+=fix.y;pose.yaw=(pose.yaw||0)+fix.yaw;}
    placeModel(models[a.id],pose,a.boost,dt);
    if(a.id===seat)k=pose;
  }
  const ghost=state.done||online||!ghostRaced?null:session.ghost();
  if(ghostModel)ghostModel.visible=!!ghost;
  if(ghost)placeModel(ghostModel,ghost,{tier:0},dt);

  followKart(k,k.rescues===cameraRescues?dt:0,wideView,lookingBack,player.boost.skyTier||0);
  const pk=player.kart;
  const boxKey=pk.flying?pk.skyLane*4+Math.min(3,Math.max(1,Math.floor(pk.s/track.length)+1)):-2;
  track.setSkyCollected?.(pk.skyLane,play.skyGot(player),pk.skyBoxKey===boxKey?pk.skyBoxGot:0);
  cameraRescues=k.rescues;
  updateRivalVisibility(camera,models,dt,seat);
  if(updateKartDetail(models,camera))for(const m of models)if(m?.userData.low)renderer.compile(m,camera,world);
}
const map=$('minimap'),ctx=map.getContext('2d');
const mapBgCanvas=document.createElement('canvas');
mapBgCanvas.width=map.width;mapBgCanvas.height=map.height;
const mapBgCtx=mapBgCanvas.getContext('2d');
const mapPtScratch={x:0,z:0};
let mapScale=1,mapOriginX=0,mapOriginZ=0,mapMinX=0,mapMinZ=0;
function rebuildMap(){
  const points=track.mapPoints,xs=points.map(p=>p.x),zs=points.map(p=>p.z);
  mapMinX=Math.min(...xs);mapMinZ=Math.min(...zs);
  const dx=Math.max(...xs)-mapMinX,dz=Math.max(...zs)-mapMinZ;
  mapScale=Math.min((map.width-24)/dx,(map.height-17)/dz);
  mapOriginX=(map.width-dx*mapScale)/2;
  mapOriginZ=(map.height-dz*mapScale)/2;
  mapBgCanvas.width=map.width;mapBgCanvas.height=map.height;
  mapBgCtx.clearRect(0,0,map.width,map.height);
  mapBgCtx.strokeStyle='#80968e';mapBgCtx.lineWidth=3;mapBgCtx.lineJoin='round';
  mapBgCtx.beginPath();
  for(let i=0;i<points.length;i++){
    const p=points[i];
    const x=mapOriginX+(p.x-mapMinX)*mapScale,y=mapOriginZ+(p.z-mapMinZ)*mapScale;
    if(i)mapBgCtx.lineTo(x,y);else mapBgCtx.moveTo(x,y);
  }
  mapBgCtx.closePath();mapBgCtx.stroke();
  // Sky Lanes: dashed over the route, cyan for the main lane, lime for a Sky Gate.
  mapBgCtx.lineWidth=2;mapBgCtx.setLineDash([4,3]);
  for(const lane of track.sky?.lanes??[]){
    mapBgCtx.strokeStyle=lane.optional?'#ddff53':'#6ff6ff';
    mapBgCtx.beginPath();
    for(let s=lane.start,i=0;s<=lane.end;s+=20,i++){
      track.mapXYAt(s,mapPtScratch);
      const x=mapOriginX+(mapPtScratch.x-mapMinX)*mapScale,y=mapOriginZ+(mapPtScratch.z-mapMinZ)*mapScale;
      if(i)mapBgCtx.lineTo(x,y);else mapBgCtx.moveTo(x,y);
    }
    mapBgCtx.stroke();
  }
  mapBgCtx.setLineDash([]);
 mapBgCtx.strokeStyle='#8be8fd';mapBgCtx.lineWidth=3;
 for(const {s0,s1,type} of [...(track.icePatches??[]),...(track.wetPatches??[]).map(p=>({...p,type:'wet'}))]){
  mapBgCtx.strokeStyle=type==='wet'?'#7db7ea':'#8be8fd';
  mapBgCtx.beginPath();
  for(let i=0;i<=18;i++){
   track.mapXYAt(s0+(s1-s0)*i/18,mapPtScratch);
   const x=mapOriginX+(mapPtScratch.x-mapMinX)*mapScale,y=mapOriginZ+(mapPtScratch.z-mapMinZ)*mapScale;
   if(i===0)mapBgCtx.moveTo(x,y);else mapBgCtx.lineTo(x,y);
  }
  mapBgCtx.stroke();
 }
}
rebuildMap();
let shownMeter=-1,shownReserve=-1;
function timingHUD(){
 const {kart:k,boost:b}=player;
 const pips=$('pips');
 if(pips.getAttribute('aria-valuenow')!==String(b.pips)){
   pips.setAttribute('aria-valuenow',String(b.pips));
   for(let i=0;i<pips.children.length;i++)pips.children[i].classList.toggle('filled',i<b.pips);
 }
 const charging=k.sliding && k.driftWasHeld && !b.chainClosed && !state.done;
 const grade=charging?driftGrade(b,k):null, ready=!!grade;
 // The meter's bands: launch revs share 0.70/0.90; drifts follow the player's car (its Boost stat).
 const meterEl=$('meterfill').parentElement, band=meterBands(k,state.countdown>0), bands=band.good+'/'+band.perfect;
 if(meterEl.dataset.bands!==bands){
   meterEl.dataset.bands=bands;
   meterEl.style.setProperty('--good',(band.good*100)+'%');
   meterEl.style.setProperty('--perfect',(band.perfect*100)+'%');
 }
 boostButton.disabled=!charging;
 boostButton.classList.toggle('ready',ready);
 setText('meter-label',state.countdown?'LAUNCH':grade==='PERFECT'?'PERFECT':ready?'READY':k.sliding?'DRIFT':b.tier===2?'SUPER TURBO':b.tier?'TURBO':'DRIFT');
 const meter=(state.countdown?b.rev:b.meter)*100,reserve=100*b.reserve/Math.max(5,b.reservePeak);
 if(meter!==shownMeter){shownMeter=meter;$('meterfill').style.width=meter+'%';}
 if(reserve!==shownReserve){shownReserve=reserve;$('reservefill').style.width=reserve+'%';}
 setText('reserve-time',b.reserve>0?(Math.ceil(b.reserve*10)/10).toFixed(1)+'s':'');
}
let finalLapAt=-1,flightStartedAt=-1,lastCue={flying:false,cells:0,tier:0,notice:'',lap:1,place:0,placeAt:-9};
// Sounds and timed banners from what changed for the player since the last frame.
function raceCues(){
 const a=player,k=a.kart,b=a.boost;
 if(state.elapsed<lastCue.at){
   lastCue={flying:false,cells:0,tier:0,notice:'',lap:view.lap,place:0,placeAt:-9};
   finalLapAt=-1;flightStartedAt=-1;
 }
 lastCue.at=state.elapsed;
 if(k.flying&&!lastCue.flying)flightStartedAt=state.elapsed;
 if(view.lap===view.laps&&lastCue.lap<view.laps&&state.mode!=='test'){finalLapAt=state.elapsed;
   const plate=document.querySelector('.clockplate');plate.classList.remove('pulse');void plate.offsetWidth;plate.classList.add('pulse');}
 if(state.mode==='race'&&state.countdown===0){
   const place=view.position;
   if(lastCue.place&&place!==lastCue.place){
     const pop=$('position-pop');pop.textContent=(place<lastCue.place?'▲ P':'▼ P')+place;
     pop.className='show '+(place<lastCue.place?'up':'down');lastCue.placeAt=state.elapsed;
   }
   lastCue.place=place;
 }
 if(state.elapsed-lastCue.placeAt>1.4)$('position-pop').classList.remove('show');
 Object.assign(lastCue,{flying:k.flying,cells:k.flying?b.skyCells:0,tier:k.flying?b.skyTier:0,notice:a.notice,lap:view.lap});
}
let shownSkyTimer=-1,shownSkyHeight=-1,shownSkyArrow='',linesIdle=true,linesQuietAt=0;
function skyHUD(){
 const a=player,k=a.kart,b=a.boost,panel=$('sky-hud');
 setHidden(panel,!k.flying);
 // Speed lines build from air base speed up to the 2.2× ceiling; the reduce
 // setting keeps them faint and still.
 const lines=$('speed-lines'),calm=!!input.settings.reduceSpeedLines;
 const rush=k.flying?Math.min(1,Math.max(0,(k.speed-80)/45)):0;
 const opacity=(k.flying?.18+.62*rush:0)*(calm?.3:1);
 if(Math.abs((+lines.dataset.o||0)-opacity)>.02){lines.style.opacity=opacity.toFixed(2);lines.dataset.o=opacity.toFixed(2);}
 lines.classList.toggle('reduced',calm);
 // Stop the streak animation once the fade-out has finished, and restart it for the next flight.
 if(opacity>0){linesQuietAt=animation+.3;if(linesIdle){linesIdle=false;lines.classList.remove('idle');}}
 else if(!linesIdle&&animation>=linesQuietAt){linesIdle=true;lines.classList.add('idle');}
 if(!k.flying)return;
 const lane=track.sky.lanes[k.skyLane];
 if(panel.dataset.tier!==String(b.skyTier))panel.dataset.tier=String(b.skyTier);
 setText('sky-chain','×'+b.skyChain);
 setText('sky-tier','TIER '+b.skyTier+' · '+[1.6,1.8,2,2.2][b.skyTier].toFixed(1)+'×');
 const timer=Math.max(0,b.skyTimer);
 if(timer!==shownSkyTimer){shownSkyTimer=timer;$('sky-timer-fill').style.width=(100*timer/2.5)+'%';}
 const layout=lane.layouts[lapOf(k.s,track.length)-1];
 const local=k.s-Math.floor(k.s/track.length)*track.length;
 const cell=nextCell(layout,play.skyGot(a),local,160);
 const arrow=$('sky-arrow');
 arrow.toggleAttribute('data-none',!cell);
 arrow.toggleAttribute('data-mega',!!cell?.mega);
 if(cell){
   const dx=cell.x-k.x,dy=cell.y-k.skyY;
   const angle=Math.hypot(dx,dy)<1.5?0:Math.atan2(dx,dy);
   const turn='rotate('+angle.toFixed(3)+'rad)';
   if(turn!==shownSkyArrow){shownSkyArrow=turn;arrow.firstElementChild.style.transform=turn;}
 }
 const top=laneCeiling(lane,k.s,track.length);
 const height=Math.min(1,Math.max(0,(k.skyY-lane.floor)/Math.max(1,top-lane.floor)));
 if(height!==shownSkyHeight){shownSkyHeight=height;$('sky-alt-tick').style.bottom=(100*height)+'%';}
}
let shownSplit=null,shownSplitText='';
const wrongWay=createWrongWay();
function hud(){
 const a=player,k=a.kart,b=a.boost;
 const binding=input.settings.bindings.driftBoost;
 setText('boost-key',input.deviceName==='Keyboard'?'E':binding==='none'?'':bindingName(binding));
 setText('position',state.mode==='race'?view.position+' / '+view.racers:state.mode==='trial'?(ghostRaced?'GHOST':'SOLO RUN'):'∞ ITEMS');
 // The clock stops as the player crosses the line. Online, the race goes on after that.
 setText('lap',lapReadout(view.lap,view.laps));setText('clock',timeText(raceTime()));
 setText('sector-read',String(view.sector+1).padStart(2,'0')+' / '+track.sections[view.sector].name.toUpperCase());
 setText('speed',Math.round((k.reverseSpeed||k.speed)*3.6));
 const incoming=a.incoming||'';
 setText('incoming-warning',incoming);$('incoming-warning').hidden=!incoming;
 const notice=a.noticeTime>0&&!a.notice.endsWith(' INCOMING')?a.notice:'';
 const grade=b.feedbackTime>0?b.feedback:'';
 // The first seconds of each flight teach the Sky Lane controls.
 const skyTip=k.flying&&state.elapsed-flightStartedAt<2.6&&!notice&&!grade?(input.deviceName==='Touch'?(input.settings.invertPitch?'THUMB UP CLIMBS · DOWN DIVES':'THUMB UP DIVES · DOWN CLIMBS')+' · DRIFT CARVES':input.deviceName==='Keyboard'?'W DIVE · S CLIMB · Q CARVE · Q+A/D ROLL':'STICK PITCH · DRIFT CARVE · DRIFT+STEER ROLL'):'';
 const iceDistance=!k.flying&&!k.fall?(track.distanceToIce?.(k.s)??Infinity):Infinity;
 const wetDistance=!k.flying&&!k.fall?(track.distanceToWet?.(k.s)??Infinity):Infinity;
 const iceTip=iceDistance===0?'ICE · REDUCED GRIP':iceDistance<60?'ICE AHEAD · BRAKE EARLY'
  :wetDistance===0&&track.wetAt?.(k.s,k.x)>.025?'PUDDLE · REDUCED GRIP'
  :wetDistance>0&&wetDistance<48?'WET PATCH AHEAD':'';

 const lane=k.flying?track.sky.lanes[k.skyLane]:null;
 const laneS=k.s-Math.floor(k.s/track.length)*track.length;
 const crossing=lane?.layouts[lapOf(k.s,track.length)-1]?.obstacles.find(ob=>ob.type==='crossing'&&laneS>=ob.warn&&laneS<ob.s+ob.depth);
 const crossingTip=crossing?(crossing.variant==='plane'?'AIRCRAFT CROSSING':crossing.variant==='birds'?'FLOCK CROSSING':'SATELLITE CROSSING'):'';
 const backwards=wrongWay.look({elapsed:state.elapsed,s:k.s,rescues:k.rescues,flying:k.flying,falling:!!k.fall,racing:state.countdown===0&&!state.done&&a.finish==null});
 const feedback=k.fall?['OFF TRACK']:[backwards?'WRONG WAY':'',notice,k.stunRemaining>0?'STUNNED':k.tumble>0?'TUMBLE':grade,crossingTip||skyTip,iceTip].filter(Boolean);
 const split=view.split&&view.split.at+SPLIT_SHOWN>state.elapsed?view.split:null;
 if(split!==shownSplit){shownSplit=split;shownSplitText=split?splitText(split):'';}
 setText('feedback',feedback.join('\n')||shownSplitText);
 const finalLap=state.mode!=='test'&&finalLapAt>=0&&state.elapsed-finalLapAt<2.4&&!state.done;
 $('announce').classList.toggle('final-lap',finalLap);
 setText('announce',online&&runner.phase==='waiting'?(state.tick>0?'CATCHING UP':'GET READY'):state.countdown?Math.ceil(state.countdown):state.elapsed<.7&&state.mode!=='test'?'GO!':finalLap?'FINAL LAP':online&&a.finish!=null?'FINISHED':'');
 // The roulette fills the front slot when it is empty, otherwise the second slot.
 const rolling=a.roulette?pickupPreview(a.roulette,state.elapsed):null;
 const frontRolling=!!a.roulette&&a.held==null;
 const shownItem=frontRolling?rolling:a.held;
 const itemButton=$('item-hud');
 itemButton.disabled=a.held==null;
 const itemTitle=frontRolling?'Drawing an item':a.held==null?'Empty item slot':'Use '+ITEMS[a.held].name+(a.reserve!=null&&!a.unlimited?' · hold to swap':'');
 if(itemButton.title!==itemTitle)itemButton.title=itemTitle;
 setText('item-name',frontRolling?'Drawing…':a.held!=null?ITEMS[a.held].name:'EMPTY');
 const art=$('held-picture');art.hidden=shownItem==null;
 const slotState=frontRolling?'drawing':shownItem==null?'empty':'ready';
 const token=slotState+':'+(shownItem??'');
 if(token!==shownItemToken){
   shownItemToken=token;itemButton.dataset.slot=slotState;
   if(shownItem!=null){
     art.style.backgroundPosition=itemImagePosition(shownItem);
     itemButton.style.setProperty('--slot-accent',ITEMS[shownItem].color);
   }
 }
 if(!a.noticeTime&&itemButton.dataset.using)delete itemButton.dataset.using;
 $('item-impact').hidden=state.elapsed>=impactUntil;
 paintReserve(a,a.roulette&&!frontRolling?rolling:null);
 setText('item-key',frontRolling?'ITEM ROULETTE':state.mode==='test'?'UNLIMITED  ∞':'ITEM');
 if(state.mode==='test'){
   for(let i=0;i<inventory.children.length;i++)setAttr(inventory.children[i],'aria-pressed',String(i===a.held));
   const switchKey=input.deviceName==='Touch'?'':(input.deviceName==='Keyboard'?'X / I':bindingName(input.settings.bindings.next))+' · NEXT';
   setText('item-cycle',[a.held===8?a.charges+' CHARGES':'',switchKey].filter(Boolean).join(' · '));
 }else setText('item-cycle',a.held===8?a.charges+' CHARGES':'');
 $('item-hud').hidden=state.mode==='trial';
 ctx.clearRect(0,0,map.width,map.height);
 ctx.drawImage(mapBgCanvas,0,0);
 let mineX=0,mineY=0;
 for(let i=state.actors.length-1;i>=0;i--){
   const actor=state.actors[i];
   track.mapXYAt(actor.kart.s,mapPtScratch);
   const x=mapOriginX+(mapPtScratch.x-mapMinX)*mapScale,y=mapOriginZ+(mapPtScratch.z-mapMinZ)*mapScale;
   // The player's own dot is drawn last so rivals never cover it.
   if(actor===a){mineX=x;mineY=y;continue;}
   ctx.beginPath();ctx.fillStyle='#ff7853';ctx.arc(x,y,2.7,0,Math.PI*2);ctx.fill();
 }
 ctx.beginPath();ctx.fillStyle='#d5ee7a';ctx.arc(mineX,mineY,4.8,0,Math.PI*2);ctx.fill();
}
const edgeFlags=['driftPressed','driftReleased','driftBoostPressed','itemPressed','itemSwapPressed','blastersPressed','prevPressed','nextPressed'];
const tickInputScratch={};
let pendingEdges={},pendingSlot=null;
// This frame's polled controls, or null when the player is not driving (a menu is open).
let frameControls=null;
// The runner asks for the controls once per new tick. Button presses made since the last
// tick go to the first one, so none is lost between frames or doubled on a fast screen.
function dropPresses(){for(let i=0;i<edgeFlags.length;i++)pendingEdges[edgeFlags[i]]=false;pendingSlot=null;}
function sampleControls(){
 if(!frameControls)return null;
 Object.assign(tickInputScratch,frameControls);
 for(let i=0;i<edgeFlags.length;i++){const key=edgeFlags[i];tickInputScratch[key]=!!pendingEdges[key];pendingEdges[key]=false;}
 tickInputScratch.slot=pendingSlot;pendingSlot=null;
 return tickInputScratch;
}
// Sounds and effects for an online race's events. Single player's are played by its
// session as each tick runs (src/session.js), so its runner has none left to hand over.
const onlineCues=createCuePlayer({fx:cueTones,cue:itemFx.cue,cancelCue:cancelItemCue,localSeat:()=>runner.localSeat,track:()=>track});
// One frame of a race in progress. `c` is the polled controls, or null when the player is
// not driving: an online race keeps running behind a menu.
function raceFrame(now,dt,rawDt,c){
 frameControls=c;
 // A press made while the server's race is still being fetched is not for later.
 if(online&&runner.phase==='waiting')dropPresses();
 else if(c){
   if(c.distancePressed)wideView=!wideView;
   if(c.mapPressed)$('minimap').hidden=!$('minimap').hidden;
   lookingBack=c.lookBack;
   itemGesture(c,dt);
   // Preserve button edges between render frames, including on high-refresh screens.
   for(let i=0;i<edgeFlags.length;i++){const key=edgeFlags[i];if(c[key])pendingEdges[key]=true;}
   if(c.slot!=null)pendingSlot=c.slot;
 }
 const advanceStart=online?performance.now():0;
 perf.beginSim();
 runner.advance(dt,sampleControls);
 perf.endSim();
 if(online){
   // Item meshes a correction removed and did not bring back go now; the rest are drawn once.
   play.settle();
   {const evs=runner.drainEvents();onlineCues.playAll(evs);audio.events(evs);}
   online.noteFrame(performance.now()-advanceStart);
   // The first countdown beep, on the frame the race's first tick runs.
   if(!online.counting&&runner.phase!=='waiting'){online.counting=true;audio.tone('count');}
 }
 view=runner.hud();
 if(!online&&player)paintRadio(pageStory.frame(storySnapshot(dt)));
 // The Sky Lane layout drawn is the one the simulation flies this kart through (lapOf).
 if(online)track.setViewLap?.(lapOf(player.kart.s,track.length));
 fx.update(dt,state.actors,true,state.countdown>0,player);syncWorld(dt);
 audioFrame.view=view;audioFrame.controls=c;audio.update(dt,audioFrame);
 itemFx.update(dt,camera);timingHUD();raceCues();skyHUD();
 if(now-lastHUD>45){hud();lastHUD=now;}
 track.drawVisuals(player?.kart?.s,camera);
 sceneLight.focus(track,player?.kart,animation);
 renderer.render(world,camera);
 perf.recordFrame(rawDt*1000,renderer,now);
 scaler.sample(debugFrameMs||rawDt*1000);
 noteCrumbs();
 if(online?.live)onlineFlow.frame(dt);
 else if(online){if(online.finished()){hud();onlineResults();}}
 else if(state.done){hud();finish();}
}
function frameStep(now){
 const rawDt=Math.max(0,(now-previous)/1000);
 const dt=Math.min(.1,rawDt);previous=now;animation+=dt;
 const host=screen==='lobby'?$('hero-canvas'):$('race-canvas');const W=host.clientWidth,H=host.clientHeight;
 const dpr=window.devicePixelRatio||1;
 // The tier's pixel budget depends on the canvas size, so the floor follows resizes too.
 const area=W*H;
 if(dpr!==seenDpr||area!==seenArea){seenDpr=dpr;seenArea=area;scaler.setMinScale(minScaleFor(gfx,dpr,area));}
 // The paddock always renders at the tier's full resolution; only a race is scaled.
 const ratio=basePixelRatio(gfx,dpr,area)*(screen==='game'?scaler.scale:1),resized=W&&H&&(W!==w||H!==h);
 // An online race runs on whatever this page shows; only the feedback tool's frozen frame stops it.
 // Asked each time: a gamepad press in a panel can end the race in the middle of this frame, and the
 // single-player race behind it must not run then.
 const racingOn=()=>online&&screen==='game';
 if(resized||ratio!==pixelRatio){
   if(ratio!==pixelRatio){pixelRatio=ratio;renderer.setPixelRatio(ratio);}
   if(resized){w=W;h=H;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();scaler.restart();}
   perf.noteQuality(gfx.id,ratio,screen==='game'?scaler.scale:1);
   // Resizing clears the canvas, and a paused race does not draw: repaint it once.
   if(screen==='game'&&w&&h&&(modal||controllerOpen||feedbackHold.held())){track.drawVisuals(player?.kart?.s,camera);renderer.render(world,camera);}
 }
 // Frames outside a running race only teach the scaler how fast this screen refreshes.
 if(screen!=='game'||feedbackHold.held()||(!racingOn()&&(modal||controllerOpen)))scaler.observe(rawDt*1000);
 // The in-page server and the other players keep going whatever this page is doing.
 if(online)online.pump(now);
 if(feedbackHold.held())return;
 if(onlineHeld)paintOnline(onlineHeld.shown);
 if(titleHeldUntil&&performance.now()>titleHeldUntil)holdTitle(false);
 paintTrip();
 const c=input.poll();
 if(controllerOpen){menuPad();if(racingOn())raceFrame(now,dt,rawDt,null);return;}
 if(screen==='lobby'){
   nextNotice();
   menuPad();if(garage.active&&w&&h)paddock.render(renderer,animation,w,h);
   perf.recordFrame(rawDt*1000,renderer,now);
   const byTouch=input.deviceName==='Touch';
   const label=byTouch?'TOUCH':input.gamepadName?'GAMEPAD CONNECTED':'KEYBOARD';
   if($('device-info').lastElementChild.textContent!==label)$('device-info').innerHTML=icon(byTouch||input.gamepadName?'pad':'keyboard')+'<span>'+label+'</span>';
   const bindings=input.settings.bindings;
   const hints=byTouch?[['LEFT THUMB','Steer'],['RIGHT THUMB','Drift · Boost · Item']]:input.gamepadName
     ? [[bindingName(bindings.throttle),'Drive'],[bindingName(bindings.drift),'Drift'],[bindingName(bindings.driftBoost),'Boost'],[bindingName(bindings.item),'Item']]
     : [['WASD','Drive'],['Q','Drift'],['E','Boost'],['SPACE','Item']];
   const key=hints.map(([k,v])=>k+v).join('|');
   if($('driving-keys').dataset.key!==key){$('driving-keys').dataset.key=key;$('driving-keys').innerHTML=hints.map(([k,v])=>'<kbd>'+k+'</kbd> '+v).join(' ');}
   if(online?.live)onlineFlow.frame(dt);
   else if(online)onlineLobbyFrame(dt);
 }else if(modal){
   menuPad();
   if(racingOn())raceFrame(now,dt,rawDt,null);
 }
 else if(c.pausePressed){pause();}
 // An online race cannot pause. The keyboard can take over there, as here.
 else if(c.padLost&&!online)pause('resume','Controller disconnected.');
 else if(graphicsLost&&!online)graphicsPanel();
 else if(c.resetPressed&&!online){if(restartKeyAction(state.mode)==='restart')restartSection();else confirmRaceAction(true,closePanel);}
 else raceFrame(now,dt,rawDt,c);
}
// One uncaught error in a frame must not stop the game for good (RACE-010): the next frame is
// always requested, and the first error is reported once.
let frameFailed=false;
function frame(now){
 try{frameStep(now);}
 catch(error){if(!frameFailed){frameFailed=true;console.error('[racer] a frame failed; the game keeps running',error);}}
 finally{requestAnimationFrame(frame);}
}
requestAnimationFrame(frame);
