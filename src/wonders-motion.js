import * as T from 'three';
import {haloTexture} from './scenery-halo.js';


// Low-poly silhouettes are secondary scenery above the roadside. Geometry
// deformation, travel and banking share the race clock; all seven districts
// rewind with the passage of the kart and the reset button.
function flyingGroup(kind, count, span, color, seed){
  const positions=[],tints=[],motion=[],ink=new T.Color();
  function triangle(a,b,c,hex){
    ink.setHex(hex);
    for(const p of [a,b,c]){
      positions.push(p[0],p[1],p[2]);motion.push(p[3],p[4]);
      tints.push(ink.r,ink.g,ink.b);
    }
  }
  for(let i=0;i<count;i++){
    const shift=(i-(count-1)/2)*span*.78,depth=((i*7)%5-2)*span*.63;
    const altitude=Math.sin(i*4.8)*span*.24;
    function p(x,y,z,weight=0){
      return [shift+span*x,altitude+span*y,depth+span*z,weight,i+.43*seed];
    }
    if(kind==='kite'){
      const neck=p(0,.37,0),tail=p(0,-.68,.03),hub=p(0,-.04,.21);
      for(const side of [-1,1]){
        const wing=p(side*.52,.04,0);
        triangle(neck,hub,wing,i%2?0xb04c36:0xc88141);
        triangle(hub,tail,wing,i%2?0xd6b15e:0xb74040);
      }
      for(let j=0;j<5;j++){
        const h=-.69-j*.26,s=Math.sin(j*.86+i)*.12,s1=Math.sin((j+1)*.86+i)*.12;
        triangle(p(s-.025,h,0,j*.09),p(s+.025,h,0,j*.09),p(s1,h-.27,.07,(j+1)*.09),0xcb9156);
        if(j%2===0)triangle(p(s,h-.13,0),p(s+.15,h-.06,0),p(s+.11,h-.23,0),0xc35a47);
      }
    }else if(kind==='butterfly'){
      for(const side of [-1,1]){
        triangle(p(0,0,0),p(side*.65,.16,-.32,1),p(side*.54,.13,.15,.87),i%2?0xefaf39:0x4f9fda);
        triangle(p(0,0,0),p(side*.54,.13,.15,.87),p(side*.25,.08,.39,.47),i%2?0x8f5e2f:0x244a6f);
      }
    }else{
      const back=p(0,.07,.40),nose=p(0,.13,-.49),tail=p(0,-.02,.81);
      triangle(p(-.13,.02,.05),nose,p(.13,.02,.05),color);
      triangle(p(-.13,.02,.05),p(.13,.02,.05),back,color);
      triangle(back,p(-.23,.01,.69),tail,0x434648);
      triangle(back,tail,p(.23,.01,.69),0x434648);
      for(const side of [-1,1]){
        const root=p(0,.08,-.13),elbow=p(side*.55,.22,-.18,.46),tip=p(side*1.12,.28,.18,1);
        const aft=p(side*.45,.13,.23,.45);
        triangle(root,elbow,aft,color);triangle(root,aft,back,color);
        triangle(elbow,tip,aft,kind==='condor'?0x5c5950:color);
        if(kind==='condor')for(let j=0;j<3;j++)
          triangle(p(side*(.76+j*.085),.2,.12,.77),p(side*(.94+j*.075),.23,.42-j*.08,.98),
            p(side*(.79+j*.072),.20,.17,.79),0x262a29);
      }
    }
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new T.Float32BufferAttribute(tints,3));
  geometry.setAttribute('aMotion',new T.Float32BufferAttribute(motion,2));geometry.computeBoundingSphere();
  geometry.boundingSphere.radius+=8*span;
  const material=new T.MeshBasicMaterial({side:T.DoubleSide,vertexColors:true,fog:true});
  const time={value:0},pace=kind==='condor'?1.8:kind==='kite'?.87:kind==='butterfly'?7.8:4.6;
  material.customProgramCacheKey=()=> 'wonder-silhouette-'+kind+'-'+span;
  material.onBeforeCompile=shader=>{
    shader.uniforms.raceTime=time;
    shader.vertexShader='attribute vec2 aMotion;uniform float raceTime;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      float phase=aMotion.y*2.41+raceTime*${pace.toFixed(2)};
      transformed.y+=aMotion.x*sin(phase)*${(span*.32).toFixed(2)};
      transformed.x+=sin(raceTime*.44+aMotion.y)*${(span*.79).toFixed(2)};
      transformed.z+=sin(raceTime*.29+aMotion.y)*${(span*.62).toFixed(2)};
    `);
  };
  const mesh=new T.Mesh(geometry,material);
  mesh.userData.motionPadding=9; // Full orbit about the roadside anchor.
  mesh.userData.animateScenery=t=>{
    time.value=t;
    const glider=kind==='condor'||kind==='gull'||kind==='swallow';
    const orbit=glider?7.4:kind==='kite'?2.2:1.0;
    mesh.position.set(orbit*Math.sin(t*.31+seed),orbit*.24*Math.sin(t*.64+seed),orbit*.60*Math.cos(t*.31+seed));
    mesh.rotation.y=glider?.46*Math.sin(t*.31+seed):.17*Math.sin(t*.47+seed);
    mesh.rotation.z=.10*Math.sin(t*.74+seed);
  };
  return mesh;
}

function airborneDust(petals,seed) {
  const n=petals?46:75,position=[],phase=[],tint=[],col=new T.Color();
  for(let i=0;i<n;i++){
    const f=(i+.5)/n,a=i*2.4+seed,r=(i*13%31)/31;
    position.push(Math.cos(a)*(7+19*r),petals?2+f*6:2+8*r,Math.sin(a)*(7+19*f));
    phase.push(r,f);
    col.setHex(petals?[0xebc1b3,0xfbdfd5,0xf6bdbd][i%3]:[0xc49b74,0xbd8b68,0xd4a97c][i%3]);
    tint.push(col.r,col.g,col.b);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(position,3));g.setAttribute('aPhase',new T.Float32BufferAttribute(phase,2));
  g.setAttribute('color',new T.Float32BufferAttribute(tint,3));g.computeBoundingSphere();g.boundingSphere.radius+=8;
  const time={value:0},material=new T.PointsMaterial({vertexColors:true,transparent:true,depthWrite:false,
    opacity:petals?.80:.32,size:petals?.53:1.7,sizeAttenuation:true});
  material.customProgramCacheKey=()=>petals?'tour-petals':'tour-dust';
  material.onBeforeCompile=shader=>{
    shader.uniforms.tourTime=time;
    shader.vertexShader='attribute vec2 aPhase;uniform float tourTime;varying float fade;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      float t=fract(tourTime*(.11+.048*aPhase.x)+aPhase.y),phase=6.2831*t;
      transformed.x+=${petals?'(t-.5)*7.0':'(t-.5)*11.0'}+sin(phase+aPhase.x*5.)*1.4;
      transformed.y+=${petals?'(1.-t)*2.4':'sin(phase)*.7'};
      transformed.z+=cos(phase+aPhase.y)*1.8;
      fade=sin(phase*.5);
    `);
    shader.fragmentShader='varying float fade;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec2 p=gl_PointCoord-.5;
      float r=dot(p,p);
      diffuseColor.a*=fade*(1.-smoothstep(.025,.25,r));
      #include <opaque_fragment>
    `);
  };
  const points=new T.Points(g,material);points.userData.animateScenery=t=>{time.value=t;};
  return points;
}

// Rosettes of five water jets share a draw call along the reflecting canal.
export function gardenFountains(sites){
  const positions=[],spray=[];
  for(const [i,site] of sites.entries())for(let jet=0;jet<5;jet++){
    const angle=jet*Math.PI*.5+i*.64,radius=jet===4?0:1.60;
    for(let drop=0;drop<18;drop++){
      positions.push(...site);
      spray.push(Math.cos(angle)*radius,jet===4?4.4:2.3,Math.sin(angle)*radius,drop/18+jet*.14+i*.12);
    }
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('aSpray',new T.Float32BufferAttribute(spray,4));
  geometry.computeBoundingSphere();geometry.boundingSphere.radius+=5;
  const time={value:0};
  const mat=new T.PointsMaterial({color:0xe2f9ff,map:haloTexture(),size:.55,
    transparent:true,opacity:.86,depthWrite:false});
  mat.onBeforeCompile=shader=>{
    shader.uniforms.jetTime=time;
    shader.vertexShader='attribute vec4 aSpray; uniform float jetTime;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      float flight=fract(jetTime*.83+aSpray.w);
      transformed.xz+=aSpray.xz*flight;
      transformed.y+=4.*aSpray.y*flight*(1.-flight);
    `);
  };
  const jets=new T.Points(geometry,mat);jets.name='Garden Axis fountain jets';
  jets.userData.animateScenery=t=>{time.value=t;};
  return jets;
}

export function addWondersMotion(group,core) {
  const sites=[
    [0,.43,-40,20,'Rome – swallows',()=>flyingGroup('swallow',7,1.45,0x484442,1)],
    [2,.39,33,1,'Petra – drifting sand',()=>airborneDust(false,2)],
    [4,.42,-38,1,'Agra – falling petals',()=>airborneDust(true,3)],
    [5,.44,-44,31,'Mutianyu – ridge kites',()=>flyingGroup('kite',3,2.7,0xd96042,4)],
    [7,.42,41,22,'Machu Picchu – condors',()=>flyingGroup('condor',3,2.65,0x373a36,5)],
    [9,.34,-29,2.1,'Chichén Itzá – butterflies',()=>flyingGroup('butterfly',9,.72,0xe5c357,6)],
    [10,.34,-42,22,'Rio – coastal gulls',()=>flyingGroup('gull',6,1.73,0xdbddd6,7)],
  ];
  for(const [sec,u,offset,y,name,build] of sites){
    const section=core.sections[sec],s=section.start+(section.end-section.start)*u,f={};core.evalFrame(s,f);
    const anchor=new T.Group();anchor.name=name;anchor.position.set(f.centerX+f.rightX*offset,f.centerY+y,f.centerZ+f.rightZ*offset);
    anchor.rotation.y=Math.atan2(f.forwardX,f.forwardZ)+.65;
    const object=build();object.name=name+' motion';anchor.add(object);
    group.add(anchor);
  }
}
