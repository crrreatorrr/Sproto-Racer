import {expect,it} from 'vitest';
import {BoxGeometry,Group,Mesh,PerspectiveCamera,Sprite,Vector3} from 'three';
import {collectSceneryEffects} from '../src/scenery-effects.js';

it('keeps a rotating halo visible at the edge of the frame and resumes on camera-only turns',()=>{
  const track=new Group(),head=new Mesh(new BoxGeometry(1,1,1)),halo=new Sprite();
  track.position.set(40,5,13);track.rotation.y=.8;
  head.position.set(12,0,-10);halo.scale.setScalar(5);halo.position.x=-1;
  head.add(halo);track.add(head);
  const phases=[];
  head.userData.motionPadding=0;head.userData.animateScenery=t=>phases.push(t);
  const update=collectSceneryEffects(track);
  const camera=new PerspectiveCamera(90,1,.1,100);
  // The head is beyond the right plane, but its halo still crosses it.
  camera.position.copy(track.position);camera.rotation.copy(track.rotation);
  update(1,0,camera);expect(head.visible).toBe(true);
  camera.rotateY(Math.PI);update(2,0,camera);expect(head.visible).toBe(false);
  expect(phases).toEqual([1]);
  camera.lookAt(head.getWorldPosition(new Vector3()));
  update(2,0,camera);update(2,0,camera);
  expect(head.visible).toBe(true);expect(phases).toEqual([1,2]);
  head.geometry.dispose();head.material.dispose();halo.material.dispose();
});

it('advances a shared tile clock once, and skips it when every tile is behind the camera',()=>{
  const track=new Group(),a=new Mesh(new BoxGeometry()),b=new Mesh(a.geometry,a.material);
  const phases=[];
  a.userData.animateScenery=b.userData.animateScenery=t=>phases.push(t);
  a.position.z=-10;b.position.z=-15;track.add(a,b);
  const update=collectSceneryEffects(track),camera=new PerspectiveCamera();
  update(2,0,camera);expect(phases).toEqual([2]);
  camera.rotateY(Math.PI);update(3,0,camera);
  expect(phases).toEqual([2]);expect(a.visible||b.visible).toBe(false);
  update(3,0);expect(phases).toEqual([2,3]);expect(a.visible&&b.visible).toBe(true);
  a.geometry.dispose();a.material.dispose();
});
