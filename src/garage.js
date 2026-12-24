import {CARS,DRIVERS,carById,driverById} from './roster.js';
import {className,statBars} from './car-classes.js';
import {icon} from './icons.js';
import {isUnlocked,lockReason,playableId} from './hub/unlocks.js';
import {relicSummary} from './hub/relics.js';
import {pageStory} from './story.js';
import {STORY_CAR_ID} from './story-flags.js';

const key='sproto.racing.garage.v1';
const descriptions=['Striped race cap','Rally goggles','Pointed ears and scarf','Horned helmet'];
// Five stat rows of ten cells, filled to the car's bar count for its class.
// Each bar is an image with its value as the label, so screen readers hear "Speed 6 of 10".
export const statRows=car=>'<div class="garage-stats"><b class="garage-class">'+className(car).toUpperCase()+'</b>'+
  statBars(car).map(({id,title,bars})=>'<span class="stat-row" data-stat="'+id+'"><small aria-hidden="true">'+title+'</small><i role="img" aria-label="'+title+' '+bars+' of 10" style="--bars:'+bars+'"></i></span>').join('')+'</div>';
const EMPTY_RELICS={
  owned:()=>[],
  source:()=>'unknown',
  view:()=>({source:'unknown',caption:'Sign in through the hub to see which Relics you own',items:[]}),
  subscribe:()=>()=>{},
};

/** `worn()`: the items from other games on the player's kart, by slot. */
export function createGarage(paddock,launch,relics=EMPTY_RELICS,table,worn=()=>({})){
  const panel=document.getElementById('garage'),lobby=document.getElementById('lobby');
  const turn=document.getElementById('turn-model');
  const owned=()=>relics.owned();
  let saved={};
  try{saved=JSON.parse(localStorage.getItem(key))||{};}catch{}
  let car=carById(saved.car),driver=driverById(saved.driver),step='',notice='';
  let inspectOnly=false,onClosed=null;
  const origin=()=>document.getElementById(inspectOnly?'open-garage':'launch');
  const selection=()=>({car:car.id,driver:driver.id});
  function coerce(){
    const open=!!step;
    const carId=playableId('car',open?car.id:(saved.car||car.id),owned(),table);
    const driverId=playableId('character',open?driver.id:(saved.driver||driver.id),owned(),table);
    if(carId)car=carById(carId);
    if(driverId)driver=driverById(driverId);
    if(car.id===STORY_CAR_ID&&!pageStory.hasFlag('assembled_spacetime_car'))car=carById('apex');
  }
  function preview(){
    paddock.preview(car,driver,worn());
    document.getElementById('tag-car').textContent=car.name.toUpperCase();
    document.getElementById('tag-driver').textContent=driver.name.toUpperCase();
  }
  // The choices are one Tab stop: Tab leaves the list, arrow keys move inside it.
  function rove(target){
    for(const b of panel.querySelectorAll('[data-choice]'))b.tabIndex=b===target?0:-1;
  }
  panel.addEventListener('focusin',e=>{const b=e.target.closest('[data-choice]');if(b)rove(b);});
  function update(){
    const choosingDriver=step==='driver';
    const now=choosingDriver?driver:car;
    const choiceKind=choosingDriver?'character':'car';
    for(const b of panel.querySelectorAll('[data-choice]')){
      const locked=b.dataset.locked==='true';
      b.setAttribute('aria-pressed',String(!locked&&b.dataset.choice===now.id));
    }
    const detail=panel.querySelector('.garage-detail');
    if(notice)detail.textContent=notice;
    else if(choosingDriver)detail.textContent='Drivers are cosmetic. Your car sets the handling.';
    else detail.innerHTML=statRows(car);
    if(!notice){
      const extra=pageStory.note(choosingDriver?'character':'car',now.id);
      if(extra){
        const note=document.createElement('p');
        note.className='garage-story';
        note.textContent=extra;
        detail.append(note);
        pageStory.sawGarageNote(extra);
      }
    }
    const next=panel.querySelector('#garage-next');
    const storyLock=choiceKind==='car'&&now.id===STORY_CAR_ID&&!pageStory.hasFlag('assembled_spacetime_car');
    const ready=!storyLock&&isUnlocked(choiceKind,now.id,owned(),table);
    next.disabled=!ready;
    if(!ready)next.textContent='LOCKED';
    else if(choosingDriver)next.innerHTML='CHOOSE CAR '+icon('arrow');
    else next.innerHTML=(inspectOnly?'SAVE SETUP':document.getElementById('launch').dataset.action||'START RACE')+' '+icon('arrow');
    const line=panel.querySelector('.garage-relics');
    if(line){
      line.textContent=relicSummary(relics.view());
      line.dataset.relicSource=relics.source();
    }
    preview();
  }
  function show(nextStep){
    step=nextStep;notice='';
    const choosingDriver=step==='driver';
    const choices=choosingDriver?DRIVERS:CARS;
    const choiceKind=choosingDriver?'character':'car';
    const now=choosingDriver?driver:car;
    panel.innerHTML='<div class="section-heading"><h2>'+(choosingDriver?'Choose your driver':'Choose your car')+'</h2><span class="mode-counter">'+(choosingDriver?'01':'02')+' / 02</span></div>'+
      '<p class="garage-relics"></p>'+
      '<div class="garage-choices '+(choosingDriver?'':'garage-car-choices')+'" role="group" aria-label="'+(choosingDriver?'Drivers':'Cars')+', arrow keys to browse">'+choices.map((choice,i)=>{
        const storyLock=choiceKind==='car'&&choice.id===STORY_CAR_ID&&!pageStory.hasFlag('assembled_spacetime_car');
        const locked=storyLock||!isUnlocked(choiceKind,choice.id,owned(),table);
        const blurb=storyLock?'Win the three clocks':locked?(lockReason(choiceKind,choice.id,table)??'Locked'):choice.class?className(choice)+' · '+choice.role:(choice.role??descriptions[i]??'');
        return '<button data-choice="'+choice.id+'" data-locked="'+locked+'" aria-disabled="'+locked+'" aria-pressed="'+(!locked&&choice===now)+'" style="--paint:'+(choice.color??choice.skin)+'"><b>'+choice.name+'</b><small>'+blurb+'</small></button>';
      }).join('')+'</div>'+
      '<div class="garage-detail" aria-live="polite"></div><div class="garage-actions"><button class="garage-back">Back</button><button class="launch" id="garage-next"></button></div>';
    panel.querySelectorAll('[data-choice]').forEach(b=>b.onclick=()=>{
      rove(b);
      if(b.dataset.locked==='true'){
        notice=lockReason(choiceKind,b.dataset.choice,table)??'Locked';
        update();
        return;
      }
      notice='';
      if(choosingDriver)driver=driverById(b.dataset.choice);else car=carById(b.dataset.choice);
      update();
    });
    panel.querySelector('.garage-back').onclick=back;
    panel.querySelector('#garage-next').onclick=()=>{
      if(!isUnlocked(choiceKind,(choosingDriver?driver:car).id,owned(),table)){
        notice=lockReason(choiceKind,(choosingDriver?driver:car).id,table)??'Locked';
        update();
        return;
      }
      if(choosingDriver){show('car');return;}
      if(!isUnlocked('character',driver.id,owned(),table)){show('driver');return;}
      saved=selection();
      try{localStorage.setItem(key,JSON.stringify(saved));}catch{}
      close();
      if(inspectOnly)origin()?.focus();else launch();
    };
    update();
    const current=panel.querySelector('[aria-pressed=true]');
    rove(current??panel.querySelector('[data-choice]'));
    current?.focus({preventScroll:true});
    if(!choosingDriver)current?.scrollIntoView({block:'nearest'});
  }
  function close(){
    step='';notice='';
    car=carById(saved.car);driver=driverById(saved.driver);
    coerce();
    preview();
    panel.hidden=true;turn.hidden=true;lobby.classList.remove('garage-open');paddock.setGarage(false);
    const after=onClosed;onClosed=null;
    if(after)queueMicrotask(after);
  }
  function back(){
    if(step==='car'){show('driver');return;}
    close();origin()?.focus({preventScroll:true});
  }
  function move(direction){
    const controls=[...panel.querySelectorAll('button'),turn];
    let i=controls.indexOf(document.activeElement);
    const target=controls[(i+controls.length+direction)%controls.length];
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'nearest'});
  }
  turn.onclick=()=>{paddock.turn();turn.textContent=turn.textContent==='Rear view'?'Front view':'Rear view';};
  coerce();
  preview();
  relics.subscribe(()=>{
    const prev=car.id+'|'+driver.id;
    coerce();
    if(step)show(step);
    else if(car.id+'|'+driver.id!==prev)preview();
  });
  function chooseCar(id){
    if(id===STORY_CAR_ID&&!pageStory.hasFlag('assembled_spacetime_car'))return false;
    if(!isUnlocked('car',id,owned(),table))return false;
    car=carById(id);
    saved=selection();
    try{localStorage.setItem(key,JSON.stringify(saved));}catch{}
    if(step)update();else preview();
    return true;
  }
  return {selection,close,back,move,chooseCar,refresh:preview,get active(){return !!step},open({inspect=false,firstStep='driver',onClose=null}={}){
    inspectOnly=inspect;onClosed=onClose;
    lobby.classList.add('garage-open');panel.hidden=false;turn.hidden=false;turn.textContent='Rear view';
    paddock.setGarage(true);show(firstStep);
  }};
}
