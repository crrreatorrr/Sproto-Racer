import * as T from 'three';
import {wonderZone} from './wonders-road.js';
import {stageBitmap} from './stage-surfaces.js';

// The horizon follows camera rotation. The road, shoreline and nearby hills
// retain real parallax, lighting, and shadows in front of this distant view.
export function stageHorizon(name,core) {
  const photo=stageBitmap(name,true);
  photo.wrapT=T.ClampToEdgeWrapping;
  const material=new T.ShaderMaterial({side:T.BackSide,depthWrite:false,toneMapped:false,
    uniforms:{image:{value:photo}},
    vertexShader:`
      varying vec3 ray;
      void main(){ray=position;vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);gl_Position=p.xyww;}
    `,
    fragmentShader:`
      uniform sampler2D image;varying vec3 ray;
      void main(){vec3 d=normalize(ray);vec2 uv=vec2(.5+atan(d.z,d.x)*.15915494,.488+asin(clamp(d.y,-1.,1.))*.31830989);
        vec2 dx=dFdx(uv),dy=dFdy(uv);
        dx.x-=floor(dx.x+.5);dy.x-=floor(dy.x+.5);
        gl_FragColor=textureGrad(image,uv,dx,dy);
        #include <colorspace_fragment>
      }`
  });
  material.addEventListener('dispose',()=>photo.dispose());
  const sky=new T.Mesh(new T.SphereGeometry(1,30,15),material);
  sky.name='Scenery prop fan-Photographic horizon';sky.frustumCulled=false;sky.renderOrder=1000;
  if(core) {
    const districts=stageBitmap('wonders-landscapes',true);
    districts.wrapS=districts.wrapT=T.ClampToEdgeWrapping;
    const mixZones=new T.Vector3(0,0,0);
    Object.assign(material.uniforms,{districts:{value:districts},mixZones:{value:mixZones}});
    material.fragmentShader=`uniform sampler2D districts;uniform vec3 mixZones;
      vec3 localSky(vec2 uv,float z) {
        float longitude=1.-abs(fract(uv.x+.19)*2.-1.);
        float latitude=clamp((uv.y-.488)*6.6+.376,.015,.985);
        vec2 p=vec2(.012+.976*longitude,(7.-z+.025+.95*latitude)*.125);
        return texture2D(districts,p).rgb;
      }
    `+material.fragmentShader.replace('#include <colorspace_fragment>',`
        vec3 landscape=mix(localSky(uv,mixZones.x),localSky(uv,mixZones.y),mixZones.z);
        gl_FragColor.rgb=mix(gl_FragColor.rgb,landscape,1.-smoothstep(.553,.578,uv.y));
        #include <colorspace_fragment>`);
    material.addEventListener('dispose',()=>districts.dispose());
    sky.userData.animateScenery=(_time,s=0)=>{
      const dist=((s%core.length)+core.length)%core.length;
      const index=core.sections.findIndex(sec=>dist<sec.end);
      const i=index<0?0:index,sec=core.sections[i],a=wonderZone[i],b=wonderZone[(i+1)%wonderZone.length];
      const t=Math.max(0,Math.min(1,1-(sec.end-dist)/115));
      mixZones.set(a,b,t*t*(3-2*t));
    };
  }
  return sky;
}
