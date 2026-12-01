import {expect,it} from 'vitest';
import {BufferGeometry,Float32BufferAttribute,Group,Mesh,MeshBasicMaterial,PerspectiveCamera,Sphere,Vector3,DoubleSide} from 'three';
import {sceneryOcclusion} from '../src/scenery-occlusion.js';

function setup(vertices,options={}){
  const track=new Group(),geo=new BufferGeometry();
  geo.setAttribute('position',new Float32BufferAttribute(vertices,3));
  const wall=new Mesh(geo,new MeshBasicMaterial(options));
  wall.userData.sceneryBlocker=true;track.add(wall);
  const camera=new PerspectiveCamera(70,1,.2,1000);
  const mask=sceneryOcclusion(track);
  const begin=()=>{camera.updateWorldMatrix(true,false);mask.begin(camera);};
  begin();
  return {camera,begin,mask,hidden:(x,y,z,r=1)=>mask.hidden(new Sphere(new Vector3(x,y,z),r))};
}
const wall=[-26,-17,-20,26,-17,-20,0,27,-20];

it('requires full coverage and depth separation, and rebuilds after a camera-only move',()=>{
  const {camera,begin,mask,hidden}=setup(wall);
  expect(hidden(0,0,-40)).toBe(true);
  expect(hidden(0,0,-19)).toBe(false);
  expect(hidden(22,10,-40,9)).toBe(false);
  expect(hidden(0,0,-21,2)).toBe(false);
  camera.position.x=70;camera.lookAt(0,0,-40);begin();
  expect(hidden(0,0,-40)).toBe(false);
  mask.begin(null);expect(hidden(0,0,-40)).toBe(false);
});

it('keeps gaps, backfaces, textured cutouts and near-clipped blockers open',()=>{
  const reversed=[...wall.slice(6),...wall.slice(3,6),...wall.slice(0,3)];
  expect(setup(reversed).hidden(0,0,-40)).toBe(false);
  expect(setup(reversed,{side:DoubleSide}).hidden(0,0,-40)).toBe(true);
  expect(setup(wall,{alphaTest:.3}).hidden(0,0,-40)).toBe(false);
  expect(setup(wall,{transparent:true}).hidden(0,0,-40)).toBe(false);
  expect(setup([...wall.slice(0,8),-.15]).hidden(0,0,-50)).toBe(false);
  const doorway=[-30,-25,-20,-2,-25,-20,-2,30,-20, 2,-25,-20,30,-25,-20,2,30,-20];
  const {hidden}=setup(doorway);
  expect(hidden(0,0,-60)).toBe(false);
  expect(hidden(0,0,-60,11)).toBe(false);
  expect(hidden(-19,0,-60)).toBe(true);
});

it('hides the race draw while preserving a caster and restoring its glow on the same tick',async()=>{
  const {collectSceneryEffects}=await import('../src/scenery-effects.js');
  const {sceneryShadowLayer}=await import('../src/scenery-occlusion.js');
  const {BoxGeometry,Sprite}=await import('three');
  const track=new Group(),geo=new BufferGeometry();
  geo.setAttribute('position',new Float32BufferAttribute(wall,3));
  const building=new Mesh(geo,new MeshBasicMaterial());
  building.userData.sceneryBlocker=true;
  const prop=new Mesh(new BoxGeometry(),new MeshBasicMaterial()),light=new Sprite();
  prop.position.z=-48;prop.castShadow=true;prop.add(light);
  let phase=0;prop.userData.animateScenery=t=>{phase=t;};
  track.add(building,prop);
  const update=collectSceneryEffects(track),camera=new PerspectiveCamera(70,1,.1,1000);
  update(8,0,camera);
  expect(prop.layers.test(camera.layers)).toBe(false);
  expect(light.layers.test(camera.layers)).toBe(false);
  expect(prop.layers.isEnabled(sceneryShadowLayer)).toBe(true);
  expect(phase).toBe(8);
  camera.position.x=80;camera.lookAt(0,0,-48);update(8,0,camera);
  expect(prop.layers.test(camera.layers)).toBe(true);
  expect(light.layers.test(camera.layers)).toBe(true);
});
