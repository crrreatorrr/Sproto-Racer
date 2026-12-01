import * as T from 'three';
import {haloTexture} from './scenery-halo.js';
import {stageBitmap} from './stage-surfaces.js';
import {addWaterCurtain,orchidTunnelSpan} from './orchid-waterfall.js';

const cave=[0x46505d,0x56646e,0x4a5b66,0x62716e,0x5b6b64];
const stone=[0x717d76,0x869081,0x647675,0x696d68,0x81917d];
const moss=[0x738c43,0x819c48,0x56753f,0x90a64c];

// Layering follows world space around the bent vault. High-frequency shale
// grain fades with derivatives at the entrance to avoid sparkling from afar.
function shaleMaterial(){
  const mat=new T.MeshLambertMaterial({side:T.DoubleSide,flatShading:true,vertexColors:true});
  const shale=stageBitmap('forest-shale');
  mat.addEventListener('dispose',()=>shale.dispose());
  mat.customProgramCacheKey=()=> 'orchid-bedded-slate-with-lanterns-v2';
  mat.onBeforeCompile=shader=>{
    shader.uniforms.caveShalePhoto={value:shale};
    shader.vertexShader='varying vec3 grottoNormal;attribute float aLanternGlow; varying float vLanternGlow; varying vec3 vGrotto; varying float vShelf;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n grottoNormal=normal;vGrotto=position; vShelf=abs(normal.y);vLanternGlow=aLanternGlow;');
    shader.fragmentShader=`
      uniform sampler2D caveShalePhoto;varying vec3 grottoNormal;varying vec3 vGrotto; varying float vShelf; varying float vLanternGlow;
      float shaleHash(vec2 v){vec3 h=fract(vec3(v.xyx)*.1031);h+=dot(h,h.yzx+33.33);return fract((h.x+h.y)*h.z);}
      float shaleNoise(vec2 q){
        vec2 i=floor(q),f=fract(q);f=f*f*(3.-2.*f);
        return mix(mix(shaleHash(i),shaleHash(i+vec2(1,0)),f.x),mix(shaleHash(i+vec2(0,1)),shaleHash(i+1.),f.x),f.y);
      }
    `+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec3 q=vGrotto;
      vec3 axis=pow(abs(grottoNormal),vec3(3.));axis/=max(.001,dot(axis,vec3(1.)));
      vec3 photo=texture2D(caveShalePhoto,q.zy*.18).rgb*axis.x+texture2D(caveShalePhoto,q.xz*.18).rgb*axis.y+texture2D(caveShalePhoto,q.xy*.18).rgb*axis.z;
      diffuseColor.rgb*=mix(vec3(1.),clamp(photo*2.25,vec3(.45),vec3(1.7)),.72);
      vec2 uv=vec2(q.x*.53+q.z*.81,q.y);
      float fold=shaleNoise(uv*.074)+.37*shaleNoise(uv*.23);
      float bedding=uv.y*.70+uv.x*.19+fold*3.5;
      float d=abs(fract(bedding)-.5),aa=min(.25,fwidth(bedding)*.64);
      float seams=1.-smoothstep(.035,.085+aa,d);
      float ledge=smoothstep(.072,.15+aa,d)*(1.-smoothstep(.16,.31+aa,d));
      float rough=shaleNoise(uv*vec2(.42,.76));
      float grain=(shaleNoise(uv*2.75)-.5)*(1.-smoothstep(.1,.60,max(fwidth(uv.x),fwidth(uv.y))));
      diffuseColor.rgb*=.91+rough*.22+(fold-.62)*.19+grain*.15-seams*.20+ledge*.13;
      diffuseColor.rgb+=vec3(.011,.021,.029)*ledge;
      float lich=smoothstep(.58,.84,.65*shaleNoise(uv*.29)+.35*shaleNoise(uv*.92));
      float shelf=smoothstep(.24,.80,vShelf)*smoothstep(23.,49.,q.y);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.125,.180,.055),lich*shelf*.58);
    `).replace('#include <opaque_fragment>',`
      outgoingLight+=diffuseColor.rgb*vec3(.110,.137,.159)+vLanternGlow*vec3(.34,.14,.035);
      #include <opaque_fragment>
    `);
  };
  return mat;
}

export function addOrchidTunnel(parent,core){
  const {start,end}=orchidTunnelSpan(core.sections);
  const group=new T.Group();group.name='Orchid Shelf grotto';parent.add(group);
  const face={positions:[],colors:[]},trim={positions:[],colors:[]},glow={positions:[],colors:[]},color=new T.Color();
  function p(s,x,h){
    const f={};core.evalFrame(s,f);
    return [f.centerX+x*f.rightX,f.centerY+h,f.centerZ+x*f.rightZ];
  }
  function tri(bin,a,b,c,paint,shade=1){
    bin.positions.push(...a,...b,...c);color.setHex(paint).multiplyScalar(shade);
    for(let k=0;k<3;k++)bin.colors.push(color.r,color.g,color.b);
  }
  function quad(bin,a,b,c,d,paint,q=1){
    tri(bin,a,b,c,paint,q);tri(bin,a,c,d,paint,q*.97);
  }
  const interpolate=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
  // This open-bottomed arch encloses the real track spline. Even the deepest
  // interior facets lie outside the full banked road and airborne kart envelope.
  const profile=[[-25.2,-4.8],[-25,7],[-25,11.4],[-23,17.5],[-18,21],[-9,23],[0,24],
    [9,23],[18,21],[23,17.5],[25,11.4],[25,7],[25.2,-4.8]];
  const mountain=[[-72,-38],[-66,-8],[-63,13],[-55,35],[-48,43],[-34,55],[-9,64],
    [10,57],[29,50],[46,41],[58,25],[68,-5],[75,-38]];
  const sections=22;
  let previous;
  for(let j=0;j<=sections;j++){
    const t=j/sections,s=start+(end-start)*t,edge=Math.sin(Math.PI*t);
    const ribs=.42+.58*Math.pow(.5+.5*Math.sin(j*1.97+.77),2);
    const inner=profile.map(([x,y],k)=>{
      const shake=Math.sin(j*2.33+k*1.66)*.65+Math.sin(j*.74+k*2.1)*.60;
      return p(s,x+edge*(Math.sign(x)*ribs+shake*.48),y+edge*(shake+Math.max(0,y*.045)*ribs));
    });
    const outer=mountain.map(([x,y],k)=>{
      const taper=.82+.18*edge,noise=Math.sin(k*2.17+j*.89)+.6*Math.sin(k*3.24-j*.56);
      const f={};core.evalFrame(s,f);
      return p(s,x*taper+noise*2.1,y< -30?-f.centerY-6.4:y*(.80+.2*edge)+4.*noise+6*edge);
    });
    if(previous){
      for(let k=0;k<inner.length-1;k++){
        const shade=.92+.10*Math.sin(k*1.93+j*1.06);
        const tint=cave[(j+Math.floor(k/2))%cave.length];
        quad(face,previous.inner[k],previous.inner[k+1],inner[k+1],inner[k],tint,shade);
        const green=k>=3&&k<=8&&(j+k)%3!==0;
        quad(face,previous.outer[k],outer[k],outer[k+1],previous.outer[k+1],
          green?moss[(j+k)%moss.length]:stone[(j+2*k)%stone.length],shade);
      }
    }
    if(j===0||j===sections){
      const dir=j===0?-1:1;
      const bands=[inner];
      // Bands around the portal form the brow and then a partly overgrown cliff.
      // The middle brow has a distinct horizontal wet lip above the entrance.
      for(const blend of [.15,.42,.72]){
        bands.push(profile.map(([x,y],k)=>{
          const mix=interpolate(inner[k],outer[k],blend);
          const f={};core.evalFrame(s,f);
          const push=(2.6+Math.sin(k*2.1)*1.05)*Math.sin(Math.PI*blend)*dir;
          mix[0]+=f.forwardX*push;mix[2]+=f.forwardZ*push;
          if(blend===.15&&k>=4&&k<=8)mix[1]=f.centerY+26.4-.4*Math.abs(x)/20;
          return mix;
        }));
      }
      bands.push(outer);
      for(let layer=0;layer<bands.length-1;layer++)for(let k=0;k<profile.length-1;k++){
        const tone=(k*7+layer*3)%stone.length;
        const green=layer>=2 && k>=3&&k<=9 && (k+layer)%3!==1;
        quad(face,bands[layer][k],bands[layer][k+1],bands[layer+1][k+1],bands[layer+1][k],green?moss[tone%4]:stone[tone]);
      }
    }
    previous={inner,outer};
  }
  function seam(s,side,y,length,paint){
    const x=side*24.70;
    const a=p(s,x,y),b=p(s+length*.57,x+side*.06,y+1.11),c=p(s+length,x,y+.80);
    tri(trim,a,b,p(s+length*.46,x-side*.13,y+.67),paint);
    tri(trim,b,c,p(s+length*.46,x-side*.13,y+.67),paint);
  }
  for(let j=0;j<18;j++)for(const side of [-1,1]){
    const s=start+7+j*9.2;
    seam(s,side,3.1+3*Math.sin(j*1.31+side),5.3+(j%4),0x53625e);
  }
  function prism(s,x,y,rx,rz,height,bin,col,n=6){
    const ring=(a,h,r)=>p(s+rz*r*Math.sin(a),x+rx*r*Math.cos(a),y+h);
    for(let k=0;k<n;k++){
      const a=k*Math.PI*2/n,b=(k+1)*Math.PI*2/n;
      quad(bin,ring(a,0,1),ring(b,0,1),ring(b,height,.89),ring(a,height,.89),col);
      tri(bin,ring(a,height,.89),ring(b,height,.89),p(s,x,y+height),col);
    }
  }
  const lanterns=[];
  for(let s=start+12;s<end-8;s+=22)for(const side of [-1,1]){
    const x=side*22.25;
    lanterns.push(p(s,x-side*.52,1.55));
    prism(s,x,-1,1.56,1.26,1.42,trim,0x5b5b4e,5);
    prism(s,x,.42,.55,.50,.75,trim,0x5f5340,5);
    prism(s,x,1.13,.46,.39,.81,glow,0xffb742,5);
    prism(s,x,1.95,.56,.51,.17,trim,0x8e7852,5);
    // Bronze guard strips frame the amber glass on the road-facing side.
    for(const dz of [-.25,.25]){
      const edge=x-side*.39;
      quad(trim,p(s+dz-.045,edge,1.14),p(s+dz+.045,edge,1.14),
        p(s+dz+.045,edge,1.94),p(s+dz-.045,edge,1.94),0x795e3c);
    }
  }
  // Portal ferns and hanging orchids sit outside the road edge.
  function spray(s,x,y,size,seed){
    const stem=p(s,x,y);
    for(let j=0;j<7;j++){
      const a=j*2.44+seed,dx=size*Math.cos(a),dz=size*Math.sin(a);
      const leaf=(f,w,h)=>p(s+dz*f+dx*w,x+dx*f-dz*w,y+h*size);
      const ridge=leaf(.56,0,.55),tip=leaf(1,0,.20);
      tri(trim,stem,leaf(.4,.15,.31),ridge,moss[j%4]);tri(trim,ridge,leaf(.4,.15,.31),tip,moss[(j+1)%4]);
      tri(trim,stem,ridge,leaf(.4,-.14,.34),moss[(j+2)%4]);tri(trim,leaf(.4,-.14,.34),ridge,tip,moss[j%4]);
    }
  }
  for(const dir of [-1,1]){
    const s=dir===-1?start:end;
    for(const side of [-1,1]){
      for(let k=0;k<3;k++){
        const x=side*(25.9+2.2*k);
        prism(s+dir*3,x,-1.6,3.5+k*.44,3.3,3.45+k*.61,trim,stone[k+1],6);
        spray(s+dir*(3+k*.25),x,1.7+k*.61,3.4+k,k*.87+x);
      }
      for(let j=0;j<7;j++){
        const x=side*(20+j*2.2),y=26.4+j*.94;
        const ss=s+dir*2.95;
        const L=3.8+2.7*Math.sin(j*3.93+.9);
        const tip=p(ss+.4,x+.52,y-L),a=p(ss,x-.36,y),b=p(ss,x+.33,y);
        tri(trim,a,b,tip,moss[j%4]);
        for(let k=0;k<3;k++){
          const yy=y-(k+1)*L/4,xx=x+.19*k;
          tri(trim,p(ss,xx,yy),p(ss+.18,xx+.78,yy+.3),p(ss+.23,xx+.45,yy-.64),moss[(k+j)%4]);
        }
        if(j===4 || j===6)for(let k=0;k<5;k++){
          const a=k*1.2566,xx=x+.4*Math.cos(a),yy=y-L+.39*Math.sin(a);
          tri(trim,tip,p(ss+dir*.07,xx+.37,yy+.55),p(ss+dir*.12,xx-.36,yy+.22),k%2?0xcb699e:0xe99bc9);
        }
      }
    }
  }
  function mesh(bin,material,name){
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(bin.positions,3));g.setAttribute('color',new T.Float32BufferAttribute(bin.colors,3));
    g.computeVertexNormals();g.computeBoundingSphere();
    const obj=new T.Mesh(g,material);obj.name=name;group.add(obj);return obj;
  }
  const matte=new T.MeshLambertMaterial({side:T.DoubleSide,flatShading:true,vertexColors:true});
  const shell=mesh(face,shaleMaterial(),'Orchid mountain tunnel');
  const v=shell.geometry.attributes.position,lighting=new Float32Array(v.count);
  for(let i=0;i<v.count;i++){
    const x=v.getX(i),y=v.getY(i),z=v.getZ(i);
    let nearest=Infinity;
    for(const [lx,ly,lz] of lanterns){nearest=Math.min(nearest,(x-lx)**2+(y-ly)**2+(z-lz)**2);}
    lighting[i]=Math.exp(-nearest*.0072);
  }
  shell.geometry.setAttribute('aLanternGlow',new T.BufferAttribute(lighting,1));
  shell.userData.sceneryBlocker=true;shell.userData.start=start;shell.userData.end=end;
  mesh(trim,matte,'Grotto rock seams, lamps and orchids');
  mesh(glow,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}),'Amber cave lights');
  const halos=new T.BufferGeometry();
  halos.setAttribute('position',new T.Float32BufferAttribute(lanterns.flat(),3));
  const glowMaterial=new T.PointsMaterial({color:0xffbb65,size:4.4,map:haloTexture(),
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,toneMapped:false});
  const lights=new T.Points(halos,glowMaterial);lights.name='Orchid lantern halos';
  lights.userData.animateScenery=t=>{glowMaterial.opacity=.83+.09*Math.sin(t*1.52)+.04*Math.sin(t*2.73);};
  // Keep one transparent draw and submit only the lanterns inside this view.
  const indices=new T.Uint16BufferAttribute(lanterns.map((_,i)=>i),1);
  indices.setUsage(T.DynamicDrawUsage);halos.setIndex(indices);
  halos.computeBoundingSphere();halos.boundingSphere.radius+=glowMaterial.size;
  const halo=new T.Sphere();
  lights.userData.sceneryInView=(frustum,toTrack,time,occlusion)=>{
    let count=0,changed=false;
    for(let i=0;i<lanterns.length;i++){
      halo.center.fromArray(lanterns[i]);halo.radius=glowMaterial.size;
      halo.applyMatrix4(toTrack);
      if(frustum && (!frustum.intersectsSphere(halo)||occlusion?.hidden(halo)))continue;
      if(indices.getX(count)!==i){indices.setX(count,i);changed=true;}
      count++;
    }
    if(changed)indices.needsUpdate=true;
    halos.setDrawRange(0,count);
    return count>0;
  };
  group.add(lights);
  addWaterCurtain(group,core,start);
}
