import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CIRCUITS, createTrackCore, createTrackSample } from '../src/sim/track-core.js';
import { createSimWorld } from '../src/sim/world.js';
import { contentManifest } from '../src/sim/server-entry.js';
import { trialRecordId } from '../src/hub/config.js';

const expansion = CIRCUITS.slice(3);
const expected = [
  ['track04', 'Crown & Cloister', 'medieval', 'birds', 'squeeze'],
  ['track05', 'Selene Station', 'orbital', 'satellite', 'debris'],
  ['track06', 'Neon Grid', 'neon', 'plane', 'shutter'],
  ['track07', 'Breakwater Sound', 'harbor', 'birds', 'sweeper'],
  ['track08', 'Ceiba Run', 'rainforest', 'birds', 'fan'],
  ['track09', 'Seven Wonders Rally', 'wonders', 'plane', 'split'],
];

describe('the circuit roster', () => {
  it('lists the expansion circuits without renaming existing records or server course IDs', () => {
    assert.deepEqual(CIRCUITS.map(c=>c.id), ['track01','track02','track03',...expected.map(e=>e[0])]);
    assert.deepEqual(contentManifest().circuits.map(c=>c.id),CIRCUITS.map(c=>c.id));
    assert.deepEqual(CIRCUITS.map(c=>trialRecordId(c.id)),['track01-crossings','track02-crossings','track03-crossings',...expected.map(([id])=>id)]);
  });

  for (const [index,[id, name, theme, crossing, signature]] of expected.entries()) {
    it(`${name}: full-length closed course with right and left turns and two coherent Sky Lanes`, () => {
      const course=expansion[index], track=createTrackCore(course);
      assert.equal(course.id,id);
      assert.equal(course.name,name);
      assert.equal(track.sections.length,12);
      assert.equal(new Set(track.sections.map(s=>s.name)).size,12);
      assert.ok(track.length>6600 && track.length<9250);
      assert.ok(track.nodes[0].p && track.nodes.at(-1).p);
      assert.deepEqual(track.nodes.at(-1).p,track.nodes[0].p);
      for (const s of [track.length - .001, track.length - 1e-9, track.length]) {
        assert.ok(Math.abs(track.edgeAt(s, 1) - (track.widthAt(s) / 2 - .5)) < .001,
          'the last rail segment meets the next lap at the painted road width');
      }
      const f={}, q=createTrackSample();
      const ground=[0,0];
      for(let s=0;s<track.length;s+=2.5){
        track.evalFrame(s,f);
        track.sampleInto(s,0,q);
        assert.ok([f.grade,f.width,f.curvature,q.grip,q.deckY].every(Number.isFinite));
        assert.ok(f.width>=22&&f.width<=42);
        if(!track.sky.inMainLane(s)){
          if(f.curvature<-.012)ground[0]++;
          if(f.curvature>.012)ground[1]++;
        }
      }
      assert.ok(ground.every(n=>n>=12),'both turn directions include technical sections on the road');
      assert.ok(track.pickups.length>100);
      assert.ok(track.hazards.length<=32,'deterministic hazard-contact mask capacity');
      assert.equal(track.sky.theme,theme);
      const [main,gate]=track.sky.lanes;
      assert.equal(track.sky.lanes.length,2);
      assert.equal(main.optional,false);
      assert.equal(gate.optional,true);
      assert.equal(gate.openLap,2);
      assert.ok(main.end-main.start>=1200 && gate.end-gate.start>=425);
      assert.ok(gate.end<main.start||gate.start>main.end,'lanes are disjoint');
      assert.ok(main.layouts[0].obstacles.some(o=>o.type===signature));
      assert.ok(main.layouts[0].obstacles.some(o=>o.variant===crossing));
      assert.ok(gate.layouts[1].boxes.length>0);
      for(const lane of [main,gate]){
        for(let s=lane.end;s<lane.end+115;s+=2){
          track.evalFrame(s,f);
          assert.ok(Math.abs(f.curvature)<.0075,'landing has an extended safe runout');
        }
        for(const layout of lane.layouts)assert.ok(layout.cells.length<=31&&layout.boxes.length<=31);
      }
    });

    it(`${name}: completes three ordinary race laps and naturally transitions between wheels and flight`, () => {
      const sim=createSimWorld({courseId:id,seed:20261127,mode:'race',laps:3,seats:[
        {id:0,kind:'ai',car:'apex',driver:'sproto',gridIndex:2},
        {id:1,kind:'ai',car:'barrage',driver:'cone',gridIndex:0},
        {id:2,kind:'ai',car:'ironhide',driver:'milady',gridIndex:1},
      ]});
      let opened=0,landed=0,air=false,touched=false;
      for(let i=0;i<60*600&&!sim.state.done;i++){
        sim.step({});
        const p=sim.state.player;
        touched ||= Boolean(p.roulette)||p.held!==null;
        if(!air&&p.kart.flying)opened++;
        if(air&&!p.kart.flying&&p.kart.grounded)landed++;
        air=p.kart.flying;
      }
      assert.ok(sim.state.done);
      assert.ok(sim.state.player.finish>0);
      assert.ok(opened>=3&&landed>=3);
      assert.ok(touched,'ordinary race actually awards an item');
    });
  }
});

describe('ground driving in the harbor, rainforest and world tour', () => {
  for (const id of ['track07','track08','track09']) {
    it(`${id}: repeated banked bends, sustained climbs and descents, and optional jump lines`, () => {
      const track=createTrackCore(CIRCUITS.find(c=>c.id===id)), f={};
      let uphill=0, downhill=0, bankedBend=0, crests=0, previousSign=0;
      for(let s=0;s<track.length;s+=2){
        if(track.sky.inMainLane(s)){previousSign=0;continue;}
        track.evalFrame(s,f);
        if(f.grade>.10)uphill+=2;
        if(f.grade<-.10)downhill+=2;
        if(Math.abs(f.bank)>.15 && Math.abs(f.curvature)>.015)bankedBend+=2;
        if(Math.abs(f.grade)>.025){
          if(previousSign===1 && f.grade<0)crests++;
          previousSign=Math.sign(f.grade);
        }
      }
      assert.ok(uphill>=250 && downhill>=250,'sustained solid-road grades');
      // At race speed 50 metres gives at least a full second of pronounced banking.
      assert.ok(bankedBend>=50 && crests>=6,'banked ground corners and repeated rollers');
      assert.ok(track.ramps.length>=14 && track.pads.length>=20);
      for(const ramp of track.ramps){
        assert.equal(track.sky.inMainLane(ramp.s,25),false);
        assert.ok(Math.abs(ramp.x)-ramp.width/2>=1.5,'a kart can bypass the lip on the centerline');
      }
    });
  }

  it('keeps the Orchid Falls tunnel and the entire approach after touchdown free of jump lips',()=>{
    const track=createTrackCore(CIRCUITS.find(c=>c.id==='track08'));
    const section=track.sections[9], span=section.end-section.start;
    const from=section.start+.34*span, to=section.start+.68*span;
    const landing=track.sky.lanes.find(lane=>!lane.optional).end;
    assert.ok(from-landing>115 && to-from>160);
    assert.ok(track.ramps.every(r=>r.s<landing || r.s-17>to+40));
    const frame={};
    for(let s=from;s<to;s+=2){
      track.evalFrame(s,frame);
      assert.ok(Math.abs(frame.grade)<.05 && Math.abs(frame.curvature)<.01);
    }
  });
});
