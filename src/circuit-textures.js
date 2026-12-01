import {MirroredRepeatWrapping,SRGBColorSpace} from 'three';
import {loadTexture} from './texture-budget.js';

// The two original atlases are shipped as individual WebPs. Selecting one
// circuit only downloads that circuit's horizon and road materials.
function bindTexture(material,id,kind) {
  const sampler={value:null}, ready={value:0};
  if(typeof document!=='undefined'){
    const url=kind==='aggregate'
      ? new URL('./assets/circuit-aggregate.webp',import.meta.url)
      : new URL(`./assets/circuit-finishes/${id}-${kind}.webp`,import.meta.url);
    const texture=loadTexture(url.href,()=>{ready.value=1;});
    texture.wrapS=MirroredRepeatWrapping;
    if(kind==='road'||kind==='wear'||kind==='aggregate')texture.wrapT=MirroredRepeatWrapping;
    if(kind!=='horizon')texture.anisotropy=4;
    if(kind==='rail'||kind==='horizon')texture.colorSpace=SRGBColorSpace;
    sampler.value=texture;
    material.addEventListener('dispose',()=>texture.dispose());
  }
  return {sampler,ready};
}

const roadGrain={
  // Sample dimensions in metres and mean RGB of the albedo in image space.
  track01:[3.8,3.8,.301,.298,.292],track02:[3.5,3.5,.357,.379,.400],
  track03:[7.9,8.8,.490,.398,.283],track04:[5.0,5.0,.547,.448,.338],
  track05:[4.2,5.0,.430,.451,.474],track06:[3.4,4.8,.224,.235,.247],
};

// Mean luminance and physical footprint of each large-scale weathering scan.
// The wood scan spans a run of planks, whereas the alloys repeat by panel.
const wearProfile={
  track01:[.378,12,17,.013],track02:[.408,12,19,.012],track03:[.355,12,15.4,.022],
  track04:[.427,8,10,.035],track05:[.473,11.2,15,.011],track06:[.267,8,12,.009],
};

export function circuitWearAndRail(id,material){
  const wear=bindTexture(material,id,'wear');
  const rail=bindTexture(material,id,'rail');
  return {
    uniforms:{uWear:wear.sampler,uWearLoaded:wear.ready,uRail:rail.sampler,uRailLoaded:rail.ready},
    declarations:'uniform sampler2D uWear,uRail; uniform float uWearLoaded,uRailLoaded;',
    railFragment:`
      if(vPavement.z < -1.5){
        vec3 face=texture2D(uRail,vPavement.xy).rgb;
        diffuseColor.rgb=mix(diffuseColor.rgb,face*(.85+.24*diffuseColor.rgb),.97*uRailLoaded);
        surfaceRelief=.012*dot(face,vec3(.28,.57,.15))*uRailLoaded;
        ${id==='track06'?'railEmission=vec3(.04,.83,1.)*smoothstep(.14,.59,min(face.g,face.b)-face.r)*uRailLoaded;':''}
      }`,
  };
}

export function roadTextureDetail(id,material){
  const profile=roadGrain[id];
  if(!profile)return null;
  const main=bindTexture(material,id,'road');
  const finish=circuitWearAndRail(id,material);
  // Mountain asphalt and timber share a tile. Keep its dedicated grain in the existing asphalt sampler.
  const gravel=id==='track03'?bindTexture(material,id,'aggregate'):null;
  const [w,h,r,g,b]=profile;
  const [mean,wearWidth,wearLength,depth]=wearProfile[id];
  return {
    railFragment:finish.railFragment,
    uniforms:{...finish.uniforms,uRoadAlbedo:main.sampler,uRoadLoaded:main.ready,
      ...(gravel?{uAsphalt:gravel.sampler,uAsphaltLoaded:gravel.ready}:{})},
    declarations:`${finish.declarations}
      uniform sampler2D uRoadAlbedo; uniform float uRoadLoaded;`+
      (gravel?'uniform sampler2D uAsphalt; uniform float uAsphaltLoaded;':''),
    fragment:`
      vec3 scanned=texture2D(uRoadAlbedo,q/vec2(${w.toFixed(2)},${h.toFixed(2)})).rgb;
      vec3 relief=clamp(scanned/vec3(${r},${g},${b}),.28,2.25);
      ${gravel?`vec3 grit=texture2D(uAsphalt,q/3.2).rgb/.502;
        relief=mix(mix(vec3(1.),clamp(grit,.32,2.15),uAsphaltLoaded),mix(vec3(1.),relief,uRoadLoaded),max(0.,vSectorPaving.x));`:
        'relief=mix(vec3(1.),relief,uRoadLoaded);'}
      // Offset the worn driving lanes gently with distance; leave rows of
      // stone, timber and machined panels aligned to the deck.
      vec2 wearUV=q/vec2(${wearWidth.toFixed(2)},${wearLength.toFixed(2)});
      ${id==='track01'||id==='track02'?'wearUV.x+=.19*sin(q.y*.013)+.08*sin(q.y*.034);':''}
      vec3 worn=texture2D(uWear,wearUV).rgb;
      float patina=clamp(dot(worn,vec3(.299,.587,.114))/${mean},.33,1.9);
      float amount=uWearLoaded${gravel?'*max(0.,vSectorPaving.x)':''};
      float coarse=mix(1.,patina,amount);
      tar*=mix(vec3(1.),relief,.48)*pow(coarse,1.55);
      surfaceRelief=${depth}*(.47*dot(relief,vec3(.30,.55,.15))+.83*coarse)
        *(1.-smoothstep(.06,.55,lod))*(1.-clamp(vPavement.z,0.,1.));
    `,
  };
}

// The matte occupies an angular band behind the actual 3D scenery. It fades
// back to the native zenith and keeps sky objects such as Selene's planet in front.
export function addPaintedHorizon(material,id,shaderPosition,skyColor){
  if(!roadGrain[id])return;
  const map=bindTexture(material,id,'horizon');
  material.uniforms.uHorizon=map.sampler;
  material.uniforms.uHorizonLoaded=map.ready;
  material.fragmentShader='uniform sampler2D uHorizon; uniform float uHorizonLoaded;\n'+
    material.fragmentShader.replace(shaderPosition,`
      float skyAngle=atan(d.z,d.x)/6.2831853+.5;
      float skyHeight=(asin(clamp(d.y,-1.,1.))+.095)/.58;
      vec3 painted=texture2D(uHorizon,vec2(skyAngle*2.,clamp(skyHeight,0.,1.))).rgb;
      float horizonFade=smoothstep(0.,.12,skyHeight)*(1.-smoothstep(.76,1.,skyHeight));
      ${skyColor}=mix(${skyColor},painted,.90*horizonFade*uHorizonLoaded);
      ${shaderPosition}`);
}
