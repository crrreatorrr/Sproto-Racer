import * as T from 'three';
import {stageBitmap} from './stage-surfaces.js';
import {wonderAtlasSampler} from './wonders-atlas.js';

// Preserve the palette of each model while adding region-specific stone pores,
// mortar and subtle granular relief on planes as well as curved surfaces.
export function wondersMaterial() {
  const material=new T.MeshPhongMaterial({vertexColors:true,side:T.DoubleSide,flatShading:true,
    specular:0x302d28,shininess:19});
  const masonry=stageBitmap('wonders-walls'),litter=stageBitmap('forest-floor'),relief=stageBitmap('wonders-trim',true);
  material.addEventListener('dispose',()=>{masonry.dispose();litter.dispose();relief.dispose();});
  material.customProgramCacheKey=()=> 'seven-wonders-masonry-v2';
  material.onBeforeCompile=shader=>{
    shader.uniforms.relief={value:relief};shader.uniforms.localMasonry={value:masonry};shader.uniforms.localEarth={value:litter};
    shader.vertexShader='attribute vec4 aSurface; varying vec2 reliefUV; varying vec4 vDistrict; varying vec3 vFace;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n reliefUV=aSurface.xy;vDistrict=vec4(position,aSurface.w);vFace=normal;');
    shader.fragmentShader='uniform sampler2D relief,localMasonry,localEarth; varying vec2 reliefUV; varying vec4 vDistrict; varying vec3 vFace;\n'+wonderAtlasSampler+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      float grainHeight=0.;
      {
        float district=clamp(floor(vDistrict.w+.2)-1.,0.,6.);
        vec3 p=vDistrict.xyz,blend=pow(abs(vFace),vec3(5.));blend/=max(.001,blend.x+blend.y+blend.z);
        vec3 paint=diffuseColor.rgb;
        float roof=(district>3.5 && district<4.5 && paint.r>2.25*paint.g)?7.:district;
        vec3 stone=wonderSample(localMasonry,p.zy*.21,roof)*blend.x+
          wonderSample(localMasonry,p.xz*.21,roof)*blend.y+
          wonderSample(localMasonry,p.xy*.21,roof)*blend.z;
        float green=smoothstep(.012,.074,paint.g-paint.r);
        float water=smoothstep(.04,.18,paint.b-paint.r)*smoothstep(.03,.15,paint.g-paint.r);
        vec3 earth=texture2D(localEarth,p.xz*.085+p.y*.032).rgb;
        float lum=dot(stone,vec3(.26,.60,.14));
        // Sandstone's rose hue is already in the model paint.
        vec3 porosity=mix(vec3(lum),stone,district>.5 && district<1.5?.27:.63);
        vec3 grain=mix(porosity,earth*1.3,green);
        float norm=roof<.5?.62:roof<1.5?.57:roof<2.5?.81:roof<3.5?.52:roof<4.5?.49:roof<5.5?.68:.61;
        diffuseColor.rgb*=mix(vec3(1.),clamp(grain/max(.3,mix(norm,.39,green)),vec3(.44),vec3(1.56)),.80*(1.-water));
        if(vDistrict.w>7.5){
          vec2 st=vec2((vDistrict.w-8.+.016+reliefUV.x*.968)/3.,.014+.972*reliefUV.y);
          vec3 carving=texture2D(relief,st).rgb;
          diffuseColor.rgb=mix(paint,carving,.86);
          grain=carving;
        }
        grainHeight=dot(grain,vec3(.3,.55,.15))*(1.-water);
      }
    `).replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      vec3 dp1=dFdx(-vViewPosition),dp2=dFdy(-vViewPosition);
      vec3 surfaceS=cross(dp2,normal),surfaceT=cross(normal,dp1);
      float det=dot(dp1,surfaceS);
      vec3 jitter=(dFdx(grainHeight)*surfaceS+dFdy(grainHeight)*surfaceT)*sign(det);
      normal=normalize(normal*max(.00001,abs(det))-jitter*.15);
    `);
  };
  return material;
}
