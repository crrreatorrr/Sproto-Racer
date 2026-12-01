import assert from 'node:assert/strict';
import {test} from 'node:test';
import {SKY_KART_RADIUS} from '../src/sim/sky.js';
import {CIRCUITS,createTrackSample,createTrackCore} from '../src/sim/track-core.js';
import {createSimWorld,overlapsTrackHazard} from '../src/sim/world.js';

function drive(course, type, offset=0, lap=1, speed=90, id='apex') {
  const world=createSimWorld({course, mode:'test', settings:{sector:1,lap,rivals:'solo',speed:'cruise',hazards:true},seats:[{kind:'local',car:id}]});
  const {track}=world, actor=world.state.player, k=actor.kart;
  const h=track.hazards.find(h=>h.type===type);
  const station=h.s+(lap-1)*track.length;
  Object.assign(k,{s:station-6,x:h.x+offset,speed,y:0,flying:false,grounded:true,fall:null});
  let hit=false;
  for(let i=0;i<28;i++) {
    world.step({0:{throttle:1}});
    hit ||= !!(actor.touchingMask & (1<<track.hazards.indexOf(h)));
    if(h.active!==false)assert.equal(overlapsTrackHazard(track,createTrackSample(),track.heightAt,k,h),false,
      `${type} overlaps ${id} on tick ${i}`);
  }
  return {k,station,hit};
}

for(const id of ['apex','geep','ironhide','shopping-cart']) {
  test(id+' stays in front of a closed loading door under sustained throttle',()=>{
    const {k,station,hit}=drive(CIRCUITS[0],'loadingDoor',0,1,110,id);
    assert.ok(hit);assert.ok(k.s<station);
  });
}
test('lap three opens the central passage while the dock supports remain solid',()=>{
  const open=drive(CIRCUITS[0],'loadingDoor',0,3);
  assert.ok(!open.hit && open.k.s>open.station+4);
  const post=drive(CIRCUITS[0],'dockPost',0,3);
  assert.ok(post.hit);
});
for (const course of CIRCUITS.filter(course => course.gates?.length)) {
  test(course.name+' dividers stop a direct impact and leave the adjacent line clear',()=>{
    const blocked=drive(course,'laneDivider');
    assert.ok(blocked.hit && blocked.k.s<blocked.station);
    const towardCentre = course.gates[0][2] > 0 ? -6 : 6;
    const beside=drive(course,'laneDivider',towardCentre);
    assert.ok(!beside.hit && beside.k.s>beside.station+4);
  });
}
test('a switch bridge upright is solid while the adjacent deck remains driveable',()=>{
  const post=drive(CIRCUITS[0],'bridgePost');
  assert.ok(post.hit);
  const deck=drive(CIRCUITS[0],'bridgePost',4.9);
  assert.ok(!deck.hit && deck.k.s>deck.station+3);
});

test('a glancing post impact preserves jump rise and descent, while the dock lintel blocks an upward jump',()=>{
  function flight(hazards, type, lead, height, vy) {
    const world=createSimWorld({course:CIRCUITS[0], mode:'test', settings:{sector:1,lap:3,rivals:'solo',hazards,speed:'cruise'}});
    const {track}=world, k=world.state.player.kart;
    const h=track.hazards.find(h=>h.type===type);
    Object.assign(k,{s:track.length*2+h.s-lead,x:h.x,speed:type==='dockLintel'?0:100,y:height,vy,
      grounded:false,airFloorY:null,fall:null,flying:false});
    world.step({0:{throttle:1}});
    assert.equal(overlapsTrackHazard(track,createTrackSample(),track.heightAt,k,h), !hazards);
    return k;
  }
  for(const vy of [-9,9]) {
    const blocked=flight(true,'dockPost',2.85,2.3,vy);
    const clear=flight(false,'dockPost',2.85,2.3,vy);
    assert.ok(blocked.s<clear.s-.1);
    assert.ok(Math.abs(blocked.y-clear.y)<1e-8);
  }
  const blocked=flight(true,'dockLintel',0,5.15,22);
  const clear=flight(false,'dockLintel',0,5.15,22);
  assert.ok(blocked.y<clear.y-.05);
});


test('staggered pylons leave a kart-width escape between adjacent expanded faces',()=>{
  for (const course of CIRCUITS) {
    for (const lane of createTrackCore(course).sky.lanes) {
      for (const layout of lane.layouts) {
        for (const {type,parts} of layout.obstacles) {
          if (type !== 'pylons') continue;
          for (let i=1;i<parts.length;i++) {
            for (const prev of parts.slice(0,i)) {
              const next=parts[i];
              if (Math.abs(next.x-prev.x) >= next.hx+prev.hx+2*SKY_KART_RADIUS) continue;
              assert.ok(next.s-prev.s-next.hs-prev.hs >= 2*SKY_KART_RADIUS+1.59);
            }
          }
        }
      }
    }
  }
});
