import {describe,expect,it} from 'vitest';
import * as THREE from 'three';
import skyMeshes from '../src/assets/sky-obstacle-meshes.json' with {type:'json'};
import {partGeometry,modelClip,GLOW_ROLE} from '../src/model-meshes.js';
import {CIRCUITS} from '../src/circuits.js';
import {createTrack} from '../src/track.js';

const grey=[0,1,2,3].map(()=>new THREE.Color(1,1,1));
const EDGE=.50001;
const inside=box=>[...box.min.toArray(),...box.max.toArray()].every(v=>Math.abs(v)<=EDGE);

describe('Sky Lane obstacle models',()=>{
  // The game scales every part's unit box to the part's collision box (sim/sky.js), so a
  // part inside +-0.5 is inside what it hits with.
  for(const [model,{parts}] of Object.entries(skyMeshes))for(const part of Object.keys(parts)){
    it(`keeps ${model}.${part} inside its unit collision envelope`,()=>{
      const g=partGeometry(parts[part],grey);
      g.computeBoundingBox();
      expect(inside(g.boundingBox),JSON.stringify(g.boundingBox)).toBe(true);
      expect(g.index.count%3).toBe(0);
      expect(Math.max(...g.index.array)).toBeLessThan(g.attributes.position.count);
      g.dispose();
    });
  }

  it('keeps the fan hub inside its box at every turn of the blades',()=>{
    const g=partGeometry(skyMeshes.fan.parts.hub,grey),m=new THREE.Matrix4();
    for(let a=0;a<Math.PI*2;a+=Math.PI/24){
      const turned=g.clone().applyMatrix4(m.makeRotationZ(a));
      turned.computeBoundingBox();
      expect(inside(turned.boundingBox),'angle '+a).toBe(true);
      turned.dispose();
    }
    g.dispose();
  });

  it('keeps tumbling debris inside its cube through the whole clip',()=>{
    const g=partGeometry(skyMeshes.debris.parts.rock,grey),clip=modelClip(skyMeshes.debris);
    expect(clip.duration).toBeGreaterThan(4);
    const q=new THREE.Quaternion(),m=new THREE.Matrix4();
    let turned=0;
    for(let t=0;t<clip.duration;t+=clip.duration/90){
      clip.rotation('rock',t,q);
      if(t>0&&q.angleTo(new THREE.Quaternion())>.1)turned++;
      const posed=g.clone().applyMatrix4(m.makeRotationFromQuaternion(q));
      posed.computeBoundingBox();
      expect(inside(posed.boundingBox),'t '+t).toBe(true);
      posed.dispose();
    }
    expect(turned,'the debris tumbles').toBeGreaterThan(60);
    g.dispose();
  });

  it('gives every model a looping idle clip and glowing faces',()=>{
    for(const [model,source] of Object.entries(skyMeshes)){
      const clip=modelClip(source);
      expect(clip.duration,model).toBeGreaterThan(.5);
      const levels=[...Array(40)].map((_,i)=>clip.glow(i*clip.duration/40));
      if(model==='debris')continue; // its movement is the tumble
      expect(Math.max(...levels)-Math.min(...levels),model+' glow moves').toBeGreaterThan(.5);
      expect(clip.glow(0)).toBeCloseTo(clip.glow(clip.duration),3);
      const glowing=Object.values(source.parts).some(part=>{
        const g=partGeometry(part,grey),lit=g.attributes.glow.array.some(v=>v>0);g.dispose();return lit;
      });
      expect(glowing,model).toBe(true);
    }
    expect(GLOW_ROLE).toBe(3);
  });

  it('draws every obstacle type of Test Track 01 with its model, in the theme, and disposes them',()=>{
    const track=createTrack(new THREE.Scene(),CIRCUITS[0]);
    const sky=track.trackGroup.getObjectByName('sky-lanes');
    const used=new Map();
    sky.traverse(o=>{
      if(o.isMesh&&o.geometry.attributes.glow)used.set(o.geometry,(used.get(o.geometry)??0)+1);
    });
    // 11 parts: pylon, squeeze, sweeper, shutter, fan blade and hub, debris, split plate and
    // post, the arch and the Sky Gate barrier.
    expect(used.size).toBe(11);
    // Moving parts follow their collision pose: run the lane through a few seconds.
    for(let lap=1;lap<=3;lap++)for(let t=0;t<3;t+=.5)track.update(t,1/60,track.sky.lanes[0].start+5,lap);
    let disposed=0;
    for(const g of used.keys())g.addEventListener('dispose',()=>disposed++);
    track.dispose();
    expect(disposed).toBe(used.size);
  });

  it('paints the same model in each circuit theme',()=>{
    const colours=CIRCUITS.slice(0,3).map(course=>{
      const track=createTrack(new THREE.Scene(),course);
      let colour=null;
      track.trackGroup.getObjectByName('sky-lanes').traverse(o=>{
        if(!colour&&o.isMesh&&o.geometry.attributes.glow)colour=Array.from(o.geometry.attributes.color.array.slice(0,3)).join();
      });
      track.dispose();
      return colour;
    });
    expect(new Set(colours).size).toBe(3);
  });
});
