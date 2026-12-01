import * as T from 'three';
import {haloMaterial} from './scenery-halo.js';
import {stageBitmap} from './stage-surfaces.js';

export function addPalmCrowns(group, palms) {
  const texture=stageBitmap('palm-frond',true);
  texture.wrapS=texture.wrapT=T.ClampToEdgeWrapping;
  const material=new T.MeshLambertMaterial({map:texture,alphaTest:.28,side:T.DoubleSide,vertexColors:true});
  material.name='Backlit coconut leaflets';
  const breeze={value:0};
  material.onBeforeCompile=shader=>{
    shader.uniforms.palmWind=breeze;
    shader.vertexShader='uniform float palmWind;\n'+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      float gust=sin(palmWind*1.5+position.x*.056+position.z*.043);
      transformed.x+=gust*uv.x*uv.x*.42;
      transformed.y+=(gust*.27+sin(palmWind*2.3+position.z*.12)*.13)*uv.x;
    `);
  };
  let seed=1467;
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const bins=new Map();
  for(const palm of palms){
    const {x,y,z,height:h}=palm, key=Math.floor(x/350)+','+Math.floor(z/350);
    if(!bins.has(key))bins.set(key,{p:[],uv:[],c:[],ind:[]});
    const bin=bins.get(key);
    for(let leaf=0;leaf<8;leaf++){
      const angle=palm.angle+leaf*2.39996+.24*rand(),dx=Math.cos(angle),dz=Math.sin(angle);
      const length=h*(.54+.16*rand()),spread=length*(.136+.025*rand()),droop=.25+.27*rand();
      const lift=.12+.18*rand(),brightness=.78+rand()*.22;
      const initial=bin.p.length/3;
      for(let j=0;j<=3;j++){
        const u=j/3,arc=length*(lift*Math.sin(Math.PI*u)-droop*u*u);
        for(const side of [-1,1]){
          bin.p.push(x+dx*length*u-dz*spread*side,y+arc+side*.15*u,z+dz*length*u+dx*spread*side);
          bin.uv.push(u,(side+1)/2);bin.c.push(brightness*.93,brightness,.90*brightness);
        }
        if(j<3){const v=initial+j*2;bin.ind.push(v,v+1,v+2,v+1,v+3,v+2);}
      }
    }
  }
  const animate=t=>{breeze.value=t;};
  for(const [key,bin] of bins){
    const g=new T.BufferGeometry();g.setIndex(bin.ind);g.setAttribute('position',new T.Float32BufferAttribute(bin.p,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(bin.uv,2));g.setAttribute('color',new T.Float32BufferAttribute(bin.c,3));g.computeVertexNormals();
    const mesh=new T.Mesh(g,material);mesh.name='Coconut canopy / '+key;
    g.computeBoundingSphere();g.boundingSphere.radius+=.6;
    mesh.userData.animateScenery=animate;group.add(mesh);
  }
}

export function addHarborDetails(group,foliage,navAnchors) {
  addPalmCrowns(group,foliage);
  const lensMat=new T.MeshBasicMaterial({color:0xffe6a1,toneMapped:false});
  const lensGeo=new T.SphereGeometry(.82,10,6);
  const lamp=new T.Group(); lamp.name='Harbor navigation';
  const beaconMaterials=new Map();
  for(const [i,a] of navAnchors.entries()){
    if(a.object && (a.kind==='boat'||a.kind==='buoy')){
      const part=a.object,base=part.position.y,roll=part.rotation.z,pitch=part.rotation.x;
      part.userData.motionPadding=.28; // Bob amplitude in model space.
      part.userData.animateScenery=t=>{
        const phase=t*(a.kind==='boat'?.71:.97)+i*1.32;
        part.position.y=base+Math.sin(phase)*.28*a.scale;
        part.rotation.z=roll+Math.sin(phase+.78)*(a.kind==='boat'?.034:.072);
        part.rotation.x=pitch+Math.cos(phase*1.37)*.025;
      };
    }
    if(a.kind==='buoy' && a.object){
      if(!beaconMaterials.has(a.color))beaconMaterials.set(a.color,haloMaterial(a.color===0xd84232?0xff7251:0x83ffad));
      const flare=new T.Sprite(beaconMaterials.get(a.color));
      flare.name='Channel marker light';flare.position.y=7.16;
      flare.scale.setScalar(6.7); // Include the full flash in the buoy envelope.
      a.object.add(flare);
      const bob=a.object.userData.animateScenery;
      a.object.userData.animateScenery=t=>{
        bob(t);
        const flash=Math.max(0,Math.cos(t*2.15+i));
        flare.scale.setScalar(2.3+4.4*flash**4);
      };
    }
    if(a.kind!=='lighthouse')continue;
    const y=a.y+46.55*a.scale;
    const lens=new T.Mesh(lensGeo,lensMat);lens.position.set(a.x,y,a.z);lens.scale.setScalar(a.scale);lamp.add(lens);
    const g=new T.BufferGeometry(),p=[],col=[];
    // Two faint horizontal sectors represent the lantern turning in sea haze.
    for(const sign of [-1,1]){
      p.push(0,0,0,37*sign,-.9,-2.7,37*sign,-.9,2.7,0,0,0,37*sign,-.9,2.7,37*sign,1.2,0,0,0,0,37*sign,1.2,0,37*sign,-.9,-2.7);
      for(let v=0;v<9;v++)col.push(1,.83,.48,v%3===0?.25:.0);
    }
    g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('color',new T.Float32BufferAttribute(col,4));
    const glow=new T.MeshBasicMaterial({transparent:true,vertexColors:true,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending,toneMapped:false});
    const beam=new T.Mesh(g,glow);beam.position.copy(lens.position);beam.scale.setScalar(a.scale);beam.name='Rotating lantern beams';
    beam.userData.motionPadding=0;beam.userData.animateScenery=t=>{beam.rotation.y=t*.67+i;};
    lamp.add(beam);
  }
  group.add(lamp);
}
