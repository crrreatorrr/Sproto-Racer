import * as T from 'three';
import {stageBitmap} from './stage-surfaces.js';
export function forestMaterial(){
  const material=new T.MeshPhongMaterial({flatShading:true,side:T.DoubleSide,vertexColors:true,shininess:16,specular:0x233235});
  const barkPhoto=stageBitmap('forest-bark'),floorPhoto=stageBitmap('forest-floor'),shalePhoto=stageBitmap('forest-shale');
  material.addEventListener('dispose',()=>{barkPhoto.dispose();floorPhoto.dispose();shalePhoto.dispose();});
  material.customProgramCacheKey=()=> 'ceiba-furrowed-bark-and-strata';
  material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{barkPhoto:{value:barkPhoto},floorPhoto:{value:floorPhoto},shalePhoto:{value:shalePhoto}});
    shader.vertexShader='varying vec3 junglePosition,jungleNormal; attribute vec4 aSurface; varying vec4 vJungle;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n vJungle=aSurface;junglePosition=position;jungleNormal=normal;');
    shader.fragmentShader=`varying vec4 vJungle;varying vec3 junglePosition,jungleNormal;
      uniform sampler2D barkPhoto, floorPhoto, shalePhoto;
      vec3 jungleSample(sampler2D tex,vec3 pt,vec3 weight){
        return texture2D(tex,pt.zy).rgb*weight.x+texture2D(tex,pt.xz).rgb*weight.y+texture2D(tex,pt.xy).rgb*weight.z;
      }
      float jHash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
      float jNoise(vec2 v){vec2 i=floor(v),f=fract(v);f=f*f*(3.-2.*f);
        return mix(mix(jHash(i),jHash(i+vec2(1,0)),f.x),mix(jHash(i+vec2(0,1)),jHash(i+1.),f.x),f.y);}
    `+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec3 v=vJungle.xyz;float id=vJungle.w;
      vec3 weights=pow(abs(jungleNormal),vec3(3.));weights/=max(.001,dot(weights,vec3(1.)));
      vec3 textureColour=vec3(1.);
      if(id>.5&&id<2.5)textureColour=jungleSample(barkPhoto,junglePosition*vec3(.32,.16,.32),weights)*2.45;
      else if(id>2.5&&id<3.5)textureColour=jungleSample(shalePhoto,junglePosition*.15,weights)*2.25;
      else if(id>3.5&&id<4.5)textureColour=jungleSample(floorPhoto,junglePosition*.21,weights)*2.25;
      diffuseColor.rgb*=mix(vec3(1.),clamp(textureColour,vec3(.45),vec3(1.68)),.79);
      if(id>.5 && id<2.5){
        vec2 bark=vec2(v.x*.71+v.z*.92,v.y);
        float curl=jNoise(bark*vec2(.87,.13));
        float vein=abs(sin(bark.x*11.+curl*5.8+sin(bark.y*.74)*.21));
        float limit=1.-smoothstep(.10,.65,max(fwidth(bark.x),fwidth(bark.y)));
        float crack=(1.-smoothstep(.07,.38,vein))*limit;
        float lichen=smoothstep(.57,.85,jNoise(bark*.55)*.65+jNoise(bark*2.8)*.35);
        diffuseColor.rgb*=.86+.27*curl+.13*(vein-.5)*limit-.32*crack;
        if(id<1.5)diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.165,.183,.111),lichen*.53);
      }else if(id>2.5 && id<3.5){
        vec2 uv=vec2(v.x+v.z*.71,v.y);
        float fold=jNoise(uv*.13);
        float stratum=fract(uv.y*.87+uv.x*.095+fold*1.9);
        float seam=(1.-smoothstep(.016,.11+fwidth(uv.y)*.21,abs(stratum-.5)));
        float run=jNoise(uv*vec2(1.73,.14)), wet=smoothstep(.54,.81,run)*(.6+.4*fold);
        diffuseColor.rgb*=.92+.20*fold-seam*.27-wet*.25;
        diffuseColor.rgb+=vec3(.009,.021,.020)*wet;
      }
    `);
  };
  return material;
}
