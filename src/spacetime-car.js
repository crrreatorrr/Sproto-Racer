import * as T from 'three';
import meshes from './assets/spacetime-car-meshes.json';
import {partGeometry,splitGlow,modelClip} from './model-meshes.js';
import {LOW,kartDetail} from './kart-detail.js';

// The Space-Time Car's own body: the shell with the Yard Coupling collar behind the seat,
// the Launch Coil on the rear deck and the Ridge Chronometer on the nose. Exported from
// art/spacetime-car.blend (scripts/art/build-spacetime-car.py); the stock axles, wheels,
// driver, plate, exhaust and wing mounts are kept, and the body is fitted around them.

// Track metres, nose at negative Z.
export const spacetimeDriver={x:0,y:.80,z:.12,scale:1};
export const spacetimeTail=1.75;

const model=meshes.car,clip=modelClip(model);
// Roles: paint, trim, copper (the coil), glow (the coil's core and the dial).
const copper='#d27a3e',light='#8ff8ff';

const templates={};
let shell,coilLight,dialLight;
function materials(){
  if(shell)return;
  shell=new T.MeshStandardMaterial({vertexColors:true,roughness:.5,metalness:.05});
  coilLight=new T.MeshBasicMaterial({vertexColors:true});
  dialLight=new T.MeshBasicMaterial({vertexColors:true});
}
function build(car,low){
  const palette=[car.color,car.trim,copper,light].map(c=>new T.Color(c));
  const geometry=name=>partGeometry(model.parts[name],palette);
  if(low){
    // The distant build: the whole car reduced, one lit and one glowing mesh.
    const [lit,glowing]=splitGlow(geometry('low'));
    return [{geometry:lit,material:shell},{geometry:glowing,material:dialLight}];
  }
  const hand=model.parts.hand;
  return [
    {geometry:geometry('body'),material:shell},
    {geometry:geometry('coil'),material:coilLight},
    {geometry:geometry('dial'),material:dialLight},
    {geometry:geometry('hand'),material:shell,hand:true,origin:hand.origin},
  ];
}

/** Adds the body to a kart's `body` group. Returns the parts the idle animation moves. */
export function attachSpacetime(body,car){
  materials();
  const low=kartDetail()===LOW;
  const parts=templates[low?'low':'full']??=build(car,low);
  let hand=null;
  for(const part of parts){
    const mesh=new T.Mesh(part.geometry,part.material);
    mesh.userData.sharedKartPart=true;
    if(part.origin)mesh.position.fromArray(part.origin);
    if(part.hand)hand=mesh;
    body.add(mesh);
  }
  return {hand};
}

/** Idle detail: the coil's core pulses and the chronometer's hand goes round. */
export function animateSpacetime(parts,time){
  coilLight.color.setScalar(clip.glow(time));
  if(parts.hand)clip.rotation('hand',time,parts.hand.quaternion);
}
