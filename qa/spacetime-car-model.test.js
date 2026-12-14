import {describe,it,expect} from 'vitest';
import * as T from 'three';
import {CARS,DRIVERS} from '../src/roster.js';
import {makeKart,animateKart,disposeKart,setKartDetail} from '../src/kart-art.js';
import meshes from '../src/assets/spacetime-car-meshes.json';

HTMLCanvasElement.prototype.getContext=function(){
  const canvas=this,gradient={addColorStop(){}};
  return new Proxy({canvas,createLinearGradient:()=>gradient,createRadialGradient:()=>gradient,
    getImageData:(x,y,w,h)=>({data:new Uint8ClampedArray(Math.max(0,w*h*4))}),
    measureText:()=>({width:20})},{get:(obj,key)=>key in obj?obj[key]:(()=>{})});
};

const car=id=>CARS.find(c=>c.id===id);
const still={speed:0,s:0,steer:0};

describe('Space-Time Car model',()=>{
  it('has its own body, not Relay\'s repainted shell',()=>{
    const spacetime=makeKart(0,car('spacetime'),DRIVERS[0]),relay=makeKart(0,car('relay'),DRIVERS[0]);
    const shapes=k=>new Set(k.userData.body.children.filter(m=>m.isMesh).map(m=>m.geometry.attributes.position.count));
    const own=[...shapes(spacetime)].filter(n=>!shapes(relay).has(n));
    expect(own.length).toBeGreaterThanOrEqual(4);
    // The exported body is the biggest mesh on the kart.
    expect(Math.max(...shapes(spacetime))).toBe(meshes.car.parts.body.vertices);
    disposeKart(spacetime);disposeKart(relay);
  });

  it('keeps the stock axles, driver mount, exhaust and wing hooks',()=>{
    const kart=makeKart(0,car('spacetime'),DRIVERS[0],false,{flightWings:true}),a=kart.userData;
    expect(a.wheels.map(w=>[w.position.x,w.position.y,w.position.z].map(v=>+v.toFixed(3))).sort()).toEqual(
      [[-1.015,.45,-1.1],[-1.015,.45,1.03],[1.015,.45,-1.1],[1.015,.45,1.03]].sort());
    expect(a.driver.position.toArray()).toEqual([0,.8,.12]);
    expect(a.flames.length).toBe(2);
    expect(a.wings).toBeTruthy();
    disposeKart(kart);
  });

  it('sits on its wheels and clears them: body inside the tyres, nothing below the ground',()=>{
    const kart=makeKart(0,car('spacetime'),DRIVERS[0]);
    const box=new T.Box3().setFromBufferAttribute(meshes.car.parts.body&&kart.userData.body.children.find(m=>m.isMesh&&m.geometry.attributes.position.count===meshes.car.parts.body.vertices).geometry.attributes.position);
    expect(box.min.y).toBeGreaterThan(0);
    expect(Math.max(-box.min.x,box.max.x)).toBeLessThanOrEqual(.831);   // stock tyre inner face
    expect(box.max.y).toBeLessThan(1.6);                                  // under the chase camera
    disposeKart(kart);
  });

  it('animates its idle details: the coil pulses and the chronometer hand turns',()=>{
    const kart=makeKart(0,car('spacetime'),DRIVERS[0]),{hand}=kart.userData.spacetime;
    const coil=kart.userData.body.children.find(m=>m.isMesh&&m.geometry.attributes.position.count===meshes.car.parts.coil.vertices);
    const at=t=>{animateKart(kart,still,{},t,1/60);return [hand.quaternion.clone(),coil.material.color.r];};
    const [q0,g0]=at(0),[q1,g1]=at(1),[q4]=at(4);
    expect(q0.angleTo(q1)).toBeGreaterThan(1);
    expect(Math.abs(g1-g0)).toBeGreaterThan(.5);
    expect(q0.angleTo(q4)).toBeLessThan(1e-3);   // 4 s loop
    disposeKart(kart);
  });

  it('builds a reduced distant body for rivals',()=>{
    const kart=makeKart(1,car('spacetime'),DRIVERS[1],false,{lowDetail:true});
    setKartDetail(kart,true);
    let triangles=0;
    kart.userData.low.group.traverse(o=>{if(o.isMesh)triangles+=o.geometry.attributes.position.count/3;});
    expect(triangles).toBeLessThan(meshes.car.parts.body.vertices);
    disposeKart(kart);
  });
});
