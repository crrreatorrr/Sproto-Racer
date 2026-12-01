import {describe,it,expect} from 'vitest';
import * as THREE from 'three';
import {createCircuitLighting} from '../src/circuit-lighting.js';

describe('bounded local circuit lighting',()=>{
 const renderer=()=>({shadowMap:{},capabilities:{maxTextureSize:4096}});
 const make=(geometry=new THREE.BoxGeometry(),material=new THREE.MeshLambertMaterial())=>new THREE.Mesh(geometry,material);
 it('keeps only opaque useful casters and stays inside the local map budget',()=>{
  const world=new THREE.Scene(),r=renderer(),a=createCircuitLighting(world,r);
  const road=make(),floor=make(new THREE.PlaneGeometry(18000,18000)),sign=make(undefined,new THREE.MeshBasicMaterial()),crate=make();
  crate.name='pickupCrates';
  const group=new THREE.Group();group.add(road,floor,sign,crate);
  a.prepareTrack(group);a.prepareTrack(group);
  expect(road.castShadow&&road.receiveShadow).toBe(true);
  expect(!floor.castShadow&&floor.receiveShadow).toBe(true);
  expect(sign.castShadow||sign.receiveShadow).toBe(false);
  expect(!crate.castShadow&&crate.receiveShadow).toBe(true);
  expect(a.sun.shadow.mapSize.x).toBe(2048);
  expect(r.shadowMap.autoUpdate).toBe(false);
  const car=new THREE.Group(),body=new THREE.Group(),tire=make();car.userData.body=body;body.add(tire);
  a.prepareKart(car,true);expect(tire.castShadow).toBe(false);
  a.prepareKart(car);expect(tire.castShadow).toBe(true);
 });
 it('changes palette and softly follows the player on a throttled, snapped grid',()=>{
  const r=renderer(),a=createCircuitLighting(new THREE.Scene(),r);
  const track={sample:s=>({position:{x:s*.761,y:17.13,z:-39.24}})},k={s:100,x:0};
  a.atmosphere('track02');const winter=a.sun.color.getHex();
  a.focus(track,k,0);expect(r.shadowMap.needsUpdate).toBe(true);
  const old=a.sun.target.position.x;
  r.shadowMap.needsUpdate=false;k.s+=7;a.focus(track,k,.01);
  expect(r.shadowMap.needsUpdate).toBe(false);expect(a.sun.target.position.x).toBe(old);
  a.focus(track,k,.04);expect(r.shadowMap.needsUpdate).toBe(true);expect(a.sun.target.position.x).toBeGreaterThan(old);
  a.atmosphere('track03');expect(a.sun.color.getHex()).not.toBe(winter);
 });
 it('keeps a clean map-free escape hatch for low-power GPUs',()=>{
  const a=createCircuitLighting(new THREE.Scene(),renderer(),{enabled:false});
  const group=new THREE.Group(),m=make();group.add(m);a.prepareTrack(group);
  expect(a.sun.castShadow||m.receiveShadow||m.castShadow).toBe(false);
 });
});

it('blends each world-tour district on position, including the Rio-to-Rome lap seam', async()=>{
  const {CIRCUITS,createTrackCore}=await import('../src/sim/track-core.js');
  const core=createTrackCore(CIRCUITS.find(c=>c.id==='track09'));
  const world=new THREE.Scene(),light=createCircuitLighting(world,{shadowMap:{},capabilities:{maxTextureSize:2048}});
  const tour={length:core.length,sections:core.sections,sample:s=>core.sample(s)};
  light.atmosphere('track09');
  const colorAt=s=>{light.focus(tour,{s:s-31,x:0},3,true);return light.sun.color.clone();};
  const norm=(a,b)=>Math.abs(a.r-b.r)+Math.abs(a.g-b.g)+Math.abs(a.b-b.b);
  const swatches=[];
  for(const first of [0,2,4,5,7,9,10]){
    const s=core.sections[first].start;
    const last=colorAt(s-1),edge=colorAt(s+.01),middle=colorAt(s+48),inside=colorAt(s+97);
    expect(norm(last,edge)).toBeLessThan(.0001);
    expect(norm(middle,inside)).toBeGreaterThan(.001);
    expect(norm(middle,last)).toBeGreaterThan(.001);
    expect(norm(inside,colorAt(s+97+core.length))).toBeLessThan(.00001);
    swatches.push(inside.getHex());
  }
  expect(new Set(swatches).size).toBe(7);
});

it('keeps the district horizon on the local driver when a rival is in another country',async()=>{
  const {createTrack}=await import('../src/track.js');
  const {courseById}=await import('../src/circuits.js');
  const track=createTrack(new THREE.Scene(),courseById('track09'));
  try {
    const sky=track.trackGroup.getObjectByName('Scenery prop fan-Photographic horizon');
    track.setVisualsPerFrame(true);
    track.update(10,1/60,track.sections[10].start+140,1);
    track.drawVisuals(track.sections[2].start+140);
    expect(sky.material.uniforms.mixZones.value.x).toBe(1);
    track.drawVisuals(track.sections[10].start+140);
    expect(sky.material.uniforms.mixZones.value.x).toBe(6);
  } finally {track.dispose();}
});
