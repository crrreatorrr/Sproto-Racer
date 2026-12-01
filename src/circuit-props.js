import * as T from 'three';
import circuitMeshes from './assets/circuit-meshes.json' with { type: 'json' };
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

const c={ink:0x283846,pipe:0x5e747d,silver:0x94a5a7,cream:0xf3e3c3,teal:0x4d999c,
 glass:0x428a9b,brightGlass:0xa1dce0,yellow:0xfbc24b,orange:0xe26943,charcoal:0x354651,
 timber:0x805e46,lightWood:0xb69066,fir:0x36584b,pine:0x477451};

function assembly(){
 const parts=[];
 function add(input,color,position=[0,0,0],rot=[0,0,0]){
  const g=input.index?input.toNonIndexed():input;
  if(g!==input)input.dispose();
  g.deleteAttribute('uv');g.rotateX(rot[0]);g.rotateY(rot[1]);g.rotateZ(rot[2]);g.translate(...position);
  const n=g.attributes.position.count, rgb=new Float32Array(n*3), h=new T.Color(color);
  for(let i=0;i<n;i++)h.toArray(rgb,i*3);
  g.setAttribute('color',new T.BufferAttribute(rgb,3));parts.push(g);
 }
 const box=(hex,p,size,turn)=>add(new T.BoxGeometry(...size),hex,p,turn);
 const ball=(hex,p,[x,y,z],n=9,m=6)=>add(new T.SphereGeometry(1,n,m).scale(x,y,z),hex,p);
 const cone=(hex,p,rt,rb,h,n=10)=>add(new T.CylinderGeometry(rt,rb,h,n),hex,p);
 function pipe(hex,a,b,r,tip=r){
  const axis=new T.Vector3(b[0]-a[0],b[1]-a[1],b[2]-a[2]),d=axis.length();
  const g=new T.CylinderGeometry(tip,r,d,8);
  g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),axis.normalize()));
  add(g,hex,[(a[0]+b[0])*.5,(a[1]+b[1])*.5,(a[2]+b[2])*.5]);
 }
 return {box,ball,cone,pipe,add,finish(){
  const merged=mergeGeometries(parts,false);parts.forEach(g=>g.dispose());
  merged.computeBoundingBox();
  const b=merged.boundingBox,dim=b.getSize(new T.Vector3()),mid=b.getCenter(new T.Vector3());
  merged.translate(-mid.x,-mid.y,-mid.z);merged.scale(1/dim.x,1/dim.y,1/dim.z);
  merged.computeBoundingBox();merged.computeBoundingSphere();
  return merged;
 }};
}

function fan(a,style){
 const jackets=[0xef7540,0x38a9bd,0xa65aa7], skin=[0xa9c773,0x8ac1d7,0xe9ab86], j=jackets[style], person=skin[style];
 // The bleachers face +X. A person has a cap/eyes, scarf, hands, jacket,
 // separate boots and a molded seat; the old single colored glob was removed.
 a.box(0x344854,[-.10,-.4,0],[.34,.09,.46]);
 a.box(0x577585,[-.24,-.19,0],[.11,.43,.46]);
 a.ball(j,[.0,.0,0],[.23,.29,.25],6,3);
 a.ball(person,[.022,.36,0],[.204,.205,.196],7,3);
 a.ball(style===1?c.yellow:c.ink,[.005,.505,0],[.19,.095,.198],7,3);
 a.box(style===1?0xe0af40:c.ink,[.16,.44,0],[.17,.036,.30]);
 a.ball(style===2?c.cream:c.yellow,[.105,.19,0],[.15,.067,.201],7,3);
 for(const side of [-1,1]){
  a.ball(c.ink,[.186,.369,side*.085],[.022,.032,.026],6,3);
  const wrist=style===0&&side===1?[.19,.44,.40]:[.24,-.13,.26*side];
  a.pipe(j,[.008,.078,.203*side],wrist,.067,.055);
  a.ball(person,wrist,[.062,.06,.057],7,3);
  a.pipe(0x394155,[.16,-.15,.105*side],[.29,-.38,.122*side],.066,.06);
  a.ball(c.ink,[.35,-.41,.122*side],[.101,.05,.073],7,3);
 }
}

// Blender exports each prop as one indexed mesh. The three attributes share one
// ArrayBuffer and retain their native GPU formats through instancing and upload.
const fanNames = ['fan-0','fan-1','fan-2'];
export const CIRCUIT_PROP_NAMES = Object.freeze([...fanNames, ...Object.keys(circuitMeshes)]);

export function makeCircuitProp(name) {
 if (fanNames.includes(name)) {
   const a=assembly();
   fan(a,Number(name.at(-1)));
   return a.finish();
 }
 const source = circuitMeshes[name];
 if (!Object.hasOwn(circuitMeshes,name)) throw Error('Unknown circuit prop '+name);
 const {buffer} = Uint8Array.from(atob(source.data), c => c.charCodeAt(0));
 const n=source.vertices, g=new T.BufferGeometry();
 g.setAttribute('position',new T.BufferAttribute(new Int16Array(buffer,0,3*n),3,true));
 g.setAttribute('normal',new T.BufferAttribute(new Int8Array(buffer,6*n,3*n),3,true));
 g.setAttribute('color',new T.BufferAttribute(new Uint8Array(buffer,9*n,3*n),3,true));
 g.setIndex(new T.BufferAttribute(new Uint16Array(buffer,12*n),1));
 g.computeBoundingBox();g.computeBoundingSphere();
 return g;
}
