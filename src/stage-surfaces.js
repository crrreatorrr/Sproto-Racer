// Bitmap relief and albedo complement the painted geometry. Each material owns
// its textures and releases them when the circuit is unloaded.
import * as T from 'three';
import {circuitWearAndRail} from './circuit-textures.js';
import {applySurfaceRelief} from './sector-paving.js';
import {wonderAtlasSampler} from './wonders-atlas.js';
import {loadTexture} from './texture-budget.js';

export function stageBitmap(name, color=false) {
  const uri = new URL(`./assets/stage-materials/${name}.webp`,import.meta.url).href;
  const texture = typeof WebGL2RenderingContext === 'undefined'
    ? new T.DataTexture(new Uint8Array([128,128,128,255]),1,1)
    : loadTexture(uri);
  texture.name = name;
  texture.userData.stageBitmap=name;
  texture.colorSpace = color ? T.SRGBColorSpace : T.NoColorSpace;
  texture.wrapS=texture.wrapT=T.RepeatWrapping;
  texture.anisotropy=4;
  if(texture.isDataTexture)texture.needsUpdate=true;
  return texture;
}

export function hasStageRoad(id) {
  return id==='track07'||id==='track08'||id==='track09';
}

export function applyRoadBitmap(material,id) {
  if(!hasStageRoad(id))return;
  const finish=circuitWearAndRail(id,material);
  // Broad wear crosses several repeats of the fine road grain. The atlas uses
  // the paving district, including the separate calçada shoulder in Rio.
  const wearSample=id==='track09' ? 'wonderSample(uWear,q/vec2(8.,12.),tileId).r'
    : id==='track08' ? 'texture2D(uWear,q/vec2(9.,15.)).r' : 'texture2D(uWear,q/vec2(12.,18.)).r';
  const weathering=`
        float worn=mix(1.,clamp(2.*${wearSample},.38,1.8),uWearLoaded);
        tar*=worn;
        surfaceRelief=(.012*grainA+.021*worn)*(1.-smoothstep(.06,.55,lod))*(1.-clamp(vPavement.z,0.,1.));
  `;
  const photo=stageBitmap(id==='track09'?'wonders-road':id==='track08'?'forest-asphalt':'coast-asphalt');
  const compile=material.onBeforeCompile,cache=material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey=()=>cache()+'-photo-road-'+id;
  material.userData.roadBitmap=photo.name;
  material.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer);
    applySurfaceRelief(shader,finish.railFragment);
    Object.assign(shader.uniforms,finish.uniforms);
    shader.uniforms.stageRoadPhoto={value:photo};
    shader.fragmentShader=finish.declarations+'\nuniform sampler2D stageRoadPhoto;\n'+(id==='track09'?wonderAtlasSampler:'')+shader.fragmentShader;
    if(id==='track09'){
      shader.fragmentShader=shader.fragmentShader.replace('if(vPavement.z>.001) {', `
        float tileId=zone>5.5 && abs(q.x)>10.65?7.:zone;
        vec2 cellScale=tileId<.5?vec2(.40,.32):tileId<1.5?vec2(.15,.14):tileId<2.5?vec2(.19,.22):tileId<3.5?vec2(.26,.36):tileId<4.5?vec2(.225,.20):vec2(.22);
        vec3 stonePhoto=wonderSample(stageRoadPhoto,q*cellScale,tileId);
        float avg=tileId<.5?.39:tileId<1.5?.61:tileId<2.5?.56:tileId<3.5?.53:tileId<4.5?.54:tileId<5.5?.75:tileId<6.5?.31:.7;
        vec3 mineral=mix(vec3(dot(stonePhoto,vec3(.3,.55,.15))),stonePhoto,.42);
        tar*=mix(vec3(1.),clamp(mineral/avg,vec3(.43),vec3(1.67)),tileId>6.5?.35:.85);
        float grainA=clamp(dot(mineral,vec3(.30,.55,.15))/avg,.43,1.67);
        ${weathering}
        if(vPavement.z>.001) {`);
      return;
    }
    shader.fragmentShader=shader.fragmentShader.replace('if(vPavement.z>.001) {', `
        vec2 roadUv=q*vec2(.29,.27);
        float sampleA=dot(texture2D(stageRoadPhoto,roadUv).rgb,vec3(.30,.55,.15));
        float sampleB=dot(texture2D(stageRoadPhoto,mat2(.76,.65,-.65,.76)*roadUv*.27+.39).rgb,vec3(.30,.55,.15));
        float grainA=clamp(sampleA*3.05,.45,1.85);
        tar*=mix(.82+.30*sampleB,grainA,.69);
        ${id==='track08'?'float film=smoothstep(.48,.76,sampleB*.64+roadNoise(q*vec2(.18,.055))*.62);tar=mix(tar,tar*.79+vec3(.009,.018,.022),film*.86);':''}
        ${weathering}
        if(vPavement.z>.001) {`);
  };
  material.addEventListener('dispose',()=>photo.dispose());
}

export function applyStageSurface(material,theme) {
  const rock=stageBitmap('slate'),sand=stageBitmap('sand'),stone=stageBitmap('stone');
  const compile=material.onBeforeCompile,cache=material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey=()=>cache()+'-weathered-photo-'+theme;
  material.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer);
    Object.assign(shader.uniforms,{stageSlate:{value:rock},stageSand:{value:sand},stageStone:{value:stone}});
    shader.vertexShader='varying vec3 vBitmapPoint; varying vec3 vBitmapNormal;\n'+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n vBitmapPoint=position; vBitmapNormal=normal;');
    shader.fragmentShader=`
      varying vec3 vBitmapPoint; varying vec3 vBitmapNormal;
      uniform sampler2D stageSlate, stageSand, stageStone;
      vec3 projectedPhoto(sampler2D tex,vec3 p,vec3 w) {
        return texture2D(tex,p.yz).rgb*w.x+texture2D(tex,p.zx).rgb*w.y+texture2D(tex,p.xy).rgb*w.z;
      }
    `+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      {
      vec3 w=pow(abs(normalize(vBitmapNormal)),vec3(5.));w/=max(.001,w.x+w.y+w.z);
      vec3 pt=vBitmapPoint;
      vec3 basePaint=diffuseColor.rgb;
      float sandLike=smoothstep(.035,.26,basePaint.r-basePaint.b)*smoothstep(.48,.87,w.y);
      float pale=smoothstep(.27,.76,dot(basePaint,vec3(.3,.55,.15)));
      vec3 rockGrain=projectedPhoto(stageSlate,pt*.18,w);
      vec3 pore=projectedPhoto(stageStone,pt*.27,w);
      vec3 grit=projectedPhoto(stageSand,pt*.18,w);
      vec3 photo=mix(mix(rockGrain*1.99,pore*1.56,pale),grit*1.52,sandLike);
      diffuseColor.rgb*=mix(vec3(1.),clamp(photo,vec3(.47),vec3(1.77)),.60);
      }
    `);
  };
  material.addEventListener('dispose',()=>{rock.dispose();sand.dispose();stone.dispose()});
}
