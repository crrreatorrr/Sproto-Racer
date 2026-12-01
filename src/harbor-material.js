import * as T from 'three';
import {applyStageSurface} from './stage-surfaces.js';

// The UV frame is local to the constructed object. The shoreline itself uses
// world coordinates, so its sand ripples continue smoothly between mesh tiles.
export function harborMaterial(){
  const material=new T.MeshPhongMaterial({vertexColors:true,side:T.DoubleSide,flatShading:true,specular:0x303e43,shininess:19});
  material.customProgramCacheKey=()=> 'harbor-material-v1';
  material.onBeforeCompile=shader=>{
    shader.vertexShader='attribute vec4 aSurface; varying vec4 vFinish; varying vec3 vCoastWorld;\n'+shader.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\n vFinish=aSurface;vCoastWorld=position;');
    shader.fragmentShader=`
      varying vec4 vFinish; varying vec3 vCoastWorld;
      float coastHash(vec2 v){vec3 h=fract(vec3(v.xyx)*.1031);h+=dot(h,h.yzx+33.33);return fract((h.x+h.y)*h.z);}
      float coastNoise(vec2 p){
        vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
        return mix(mix(coastHash(i),coastHash(i+vec2(1,0)),f.x),mix(coastHash(i+vec2(0,1)),coastHash(i+1.),f.x),f.y);
      }
    `+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec3 loc=vFinish.xyz,w=vCoastWorld;
      float id=vFinish.w;
      if(id>.5){
        vec2 uv=vec2(w.x*.56+w.z*.83,w.y);
        float grit=coastNoise(uv*5.8);
        float nearDetail=1.-smoothstep(.085,.65,max(fwidth(uv.x),fwidth(uv.y)));
        if(id<1.5){
          vec2 tile=vec2(atan(loc.x,loc.z)*6.25,loc.y)*vec2(.81,1.55);
          tile.x+=.5*mod(floor(tile.y),2.);
          vec2 edge=min(fract(tile),1.-fract(tile));
          float join=1.-smoothstep(.018,.078+min(fwidth(tile.y)*.20,.2),min(edge.x,edge.y));
          float patina=coastNoise(vec2(tile.x*1.96,tile.y*.16));
          diffuseColor.rgb*=.91+.14*coastHash(floor(tile))+.10*patina-.18*join*nearDetail;
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.40,.38,.31),smoothstep(.74,.91,patina)*nearDetail*.19);
        }else if(id<2.5){
          vec2 q=vec2(loc.x+loc.z,loc.y);
          float panel=fract(q.x/1.13);
          float rim=1.-smoothstep(.015,.060,min(panel,1.-panel));
          float run=coastNoise(q*vec2(1.5,.18));
          diffuseColor.rgb*=.86+.17*run+.11*grit*nearDetail-rim*.19*nearDetail;
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.16,.071,.032),.16*smoothstep(.63,.81,run));
        }else if(id<3.5){
          vec2 q=vec2(loc.z+loc.y,loc.x);
          float grain=coastNoise(q*vec2(.31,4.));
          float seam=abs(fract(q.y*2.6+coastNoise(q*.37)*.055)-.5);
          diffuseColor.rgb*=.85+.25*grain-.23*(1.-smoothstep(.012,.071,seam))*nearDetail;
        }else if(id<4.5){
          float fold=coastNoise(uv*.12);
          float fault=abs(fract(uv.y*1.08+uv.x*.16+fold*2.7)-.5);
          float vein=1.-smoothstep(.024,.095+fwidth(uv.y)*.36,fault);
          diffuseColor.rgb*=.89+fold*.24-vein*.21*nearDetail+(grit-.5)*nearDetail*.17;
        }else if(id<5.5){
          vec2 q=w.xz;float ripple=sin(q.x*1.82+q.y*.59+coastNoise(q*.41)*3.1);
          float shell=coastNoise(q*4.2);
          diffuseColor.rgb*=.94+.075*ripple*nearDetail+.10*(shell-.5)*nearDetail;
        }else if(id<6.5){
          float stitch=abs(fract(loc.y*1.53+loc.z*.07)-.5);
          diffuseColor.rgb*=1.-.13*(1.-smoothstep(.012,.046,stitch))*nearDetail;
        }
      }
    `);
  };
  applyStageSurface(material,'harbor');
  return material;
}
