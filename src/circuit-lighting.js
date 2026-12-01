import {sceneryShadowLayer} from './scenery-occlusion.js';
import * as THREE from 'three';
import {wonderZone} from './wonders-road.js';

// The shadow map is a local bubble around the racing line, not a texture of the
// entire 8 km course. Foreground models get crisp contact while the skyline is
// always the painted atmosphere and does not enter the shadow pass.
export const CIRCUIT_LIGHT = Object.freeze({
  track01:{sun:0xffddb0,day:0xe3f5ff,bounce:0x81988a,key:2.72,ambient:1.24,dir:[-.48,.72,-.5],contrast:.72},
  track02:{sun:0xf3f7ff,day:0xd5e9ff,bounce:0x91a8c6,key:2.07,ambient:1.57,dir:[.43,.82,-.39],contrast:.49},
  track03:{sun:0xffca8c,day:0xc3d9f5,bounce:0xa1908c,key:2.92,ambient:1.24,dir:[-.30,.56,-.74],contrast:.78},
  track04:{sun:0xffcb8b,day:0xe9f2d6,bounce:0x9b9666,key:2.85,ambient:1.24,dir:[.38,.58,-.73],contrast:.76},
  track05:{sun:0xd5e8ff,day:0xaec8ff,bounce:0x687db7,key:2.54,ambient:1.45,dir:[-.58,.76,-.34],contrast:.74},
  track09:{sun:0xffdfa9,day:0xe2ebff,bounce:0xab9981,key:2.54,ambient:1.22,dir:[-.58,.62,-.50],contrast:.73,shadowReach:97,fill:{sky:0xd1e8ff,key:.72,dir:[.54,.43,.70]}},
  track08:{sun:0xffe2ac,day:0xc9e5ef,bounce:0x839373,key:2.68,ambient:1.18,dir:[-.49,.74,-.41],contrast:.77,shadowReach:84,fill:{sky:0xc6e9e8,key:.65,dir:[.55,.63,.38]}},
  track07:{sun:0xffdeb1,day:0xd9efff,bounce:0x7da59d,key:2.67,ambient:1.12,dir:[-.50,.58,-.65],contrast:.74,shadowReach:98,fill:{sky:0xc8e6ff,key:.89,dir:[.62,.48,.62]}},
  track06:{sun:0xbce6ff,day:0xa5c8ff,bounce:0x586a9a,key:1.96,ambient:1.62,dir:[-.55,.65,-.53],contrast:.63},
});

// Distinct local daylight for each stop on the tour. The first 96 metres
// of the new region blend continuously with the preceding region, including
// the lap seam. This is positional, so revisiting a view reproduces it.
const tourLight = [
  [0xffd69b,0xe1eaff,0xbb9f83,0xcbe2ff,2.75,1.23,.72,[-.59,.61,-.52]],
  [0xffcc91,0xf3e4db,0xb57f69,0xffdcba,2.77,1.15,.81,[-.75,.52,-.33]],
  [0xffe8ba,0xdceaff,0xb8ab98,0xc6e7ff,2.51,1.36,.72,[-.41,.76,-.51]],
  [0xffe1b0,0xcddfef,0x94a092,0xd2e5f4,2.59,1.21,.74,[-.66,.68,-.31]],
  [0xfff0cb,0xc3dfff,0x8f9a83,0xc4e5ff,2.89,1.12,.88,[-.46,.77,-.44]],
  [0xffe7bb,0xc8e8ec,0xa7a88b,0xc6ece9,2.65,1.25,.72,[-.51,.79,-.35]],
  [0xffcca0,0xd2e9ff,0xb69d8f,0xc2ebff,2.64,1.32,.82,[-.79,.50,-.34]],
].map(([sun,sky,bounce,fill,key,ambient,rim,dir])=>({
  sun:new THREE.Color(sun),sky:new THREE.Color(sky),bounce:new THREE.Color(bounce),fill:new THREE.Color(fill),
  key,ambient,rim,dir:new THREE.Vector3(...dir).normalize(),
}));

function lit(material){
 return material&&(material.isMeshLambertMaterial||material.isMeshPhongMaterial||material.isMeshStandardMaterial)&&!material.transparent;
}

export function createCircuitLighting(world,renderer,{enabled=true}={}){
 const ambient=new THREE.HemisphereLight();
 const sun=new THREE.DirectionalLight();
 const fill=new THREE.DirectionalLight();
 fill.visible=false;
 world.add(ambient,sun,sun.target,fill);
 const active=!!enabled;
 if(active){
   renderer.shadowMap.enabled=true;
   renderer.shadowMap.type=THREE.PCFShadowMap;
   renderer.shadowMap.autoUpdate=false;
 }
 sun.castShadow=active;
 const film=sun.shadow;
 film.camera.layers.enable(sceneryShadowLayer);
 const size=Math.min(2048,renderer.capabilities?.maxTextureSize??2048);
 film.mapSize.set(size,size);
 film.radius=2.2;
 film.normalBias=.07;
 film.bias=-.00045;
 film.camera.left=-66;film.camera.right=66;
 film.camera.top=66;film.camera.bottom=-66;
 film.camera.near=4;film.camera.far=272;
 film.camera.updateProjectionMatrix();
 const seen=new WeakSet(), direction=new THREE.Vector3(), stamp=new THREE.Vector3(Infinity,Infinity,Infinity);
 let last=-1,force=true,tour=false;
 function atmosphere(id){
   const p=CIRCUIT_LIGHT[id]??CIRCUIT_LIGHT.track01;
   tour=id==='track09';
   sun.color.setHex(p.sun);sun.intensity=p.key;
   ambient.color.setHex(p.day);ambient.groundColor.setHex(p.bounce);ambient.intensity=p.ambient;
   direction.set(...p.dir).normalize();
   fill.visible=!!p.fill;
   if(p.fill){
     fill.color.setHex(p.fill.sky);fill.intensity=p.fill.key;
     fill.position.set(...p.fill.dir);
   }
   film.intensity=p.contrast;
   const reach=p.shadowReach??66;
   if(film.camera.right!==reach){
     film.camera.left=-reach;film.camera.right=reach;
     film.camera.top=reach;film.camera.bottom=-reach;
     film.camera.updateProjectionMatrix();
   }
   if(!active){
     // The race loop never updates a disabled shadow camera. Set the harbor
     // key here as well so silhouettes stay lit on the Low graphics tier.
     if(p.fill)sun.position.copy(sun.target.position).addScaledVector(direction,125);
     else sun.position.set(0,1,0);
   }
   force=true;
 }
 function prepareTrack(root){
   if(!active||!root||seen.has(root))return;
   seen.add(root);
   root.traverse(m=>{
    if(!m.isMesh||!lit(m.material)||m.userData.skipCircuitShadow)return;
    m.receiveShadow=true;
    // Opaque decks, terrain and props cast. The unbounded ground and the GPU
    // animated item crates are receivers only; their local cue already exists.
    const ground=m.geometry?.type==='PlaneGeometry'&&m.geometry?.parameters?.width>1000;
    m.castShadow=!ground&&m.name!=='pickupCrates'&&m.name!=='skyTreasureChests'&&!m.name.startsWith('Scenery prop fan-')&&m.name!=='Circuit puddle patches';
   });
   force=true;
 }
 function prepareKart(kart,ghost=false){
   if(!active||ghost||!kart)return;
   const cast=m=>{
    if(!m.isMesh||!lit(m.material))return;
    m.castShadow=true;
    // Keep the faceted characters readable at chase size; machinery and
    // mountains still receive sunlight shadows instead of floating above.
   };
   kart.userData.body.traverse(cast);
   // A rival's distant build stands in for its body beyond the switch distance
   // (src/kart-art.js), still inside the shadow bubble, so it has to cast too.
   const low=kart.userData.low;
   if(low){low.group.traverse(cast);for(const part of low.driverParts)part.traverse(cast);}
 }
 function focus(track,kart,time,forceNow=false){
   if(!kart||(!active&&!tour))return;
   const jumped=time<last||time-last>.3;
   if(!force&&!forceNow&&!jumped&&time-last<1/28)return;
   const f=track.sample(kart.s+31,kart.x);
   if(tour && track.sections){
     const sector=f.section,index=wonderZone[sector],previous=wonderZone[(sector+11)%12];
     const from=tourLight[previous],to=tourLight[index];
     const wrapped=THREE.MathUtils.euclideanModulo(kart.s+31,track.length);
     const t=THREE.MathUtils.smoothstep(wrapped-track.sections[sector].start,0,96);
     sun.color.lerpColors(from.sun,to.sun,t);sun.intensity=THREE.MathUtils.lerp(from.key,to.key,t);
     ambient.color.lerpColors(from.sky,to.sky,t);ambient.groundColor.lerpColors(from.bounce,to.bounce,t);
     ambient.intensity=THREE.MathUtils.lerp(from.ambient,to.ambient,t);
     fill.color.lerpColors(from.fill,to.fill,t);fill.intensity=THREE.MathUtils.lerp(from.rim,to.rim,t);
     direction.lerpVectors(from.dir,to.dir,t).normalize();
     if(!active){
       sun.position.copy(sun.target.position).addScaledVector(direction,125);
       last=time;force=false;return;
     }
   }
   const q=.24;
   const y=f.position.y+(kart.flying?8:2.3);
   stamp.set(Math.round(f.position.x/q)*q,Math.round(y/q)*q,Math.round(f.position.z/q)*q);
   sun.target.position.copy(stamp);
   sun.position.copy(stamp).addScaledVector(direction,125);
   renderer.shadowMap.needsUpdate=true;
   last=time;
   force=false;
 }
 atmosphere('track01');
 return {atmosphere,prepareTrack,prepareKart,focus,sun,active};
}
