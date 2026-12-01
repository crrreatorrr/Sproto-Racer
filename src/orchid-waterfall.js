import * as THREE from 'three';
import {driftingSpray} from './rainforest-cascade.js';

export function orchidTunnelSpan(sections) {
  const shelf = sections[9];
  const length = shelf.end - shelf.start;
  return { start: shelf.start + length * .34, end: shelf.start + length * .68 };
}

export function orchidRoadFinish(sections) {
  const {start,end} = orchidTunnelSpan(sections);
  const canopy=[1,6,10].map(i=>{
    const a=sections[i].start.toFixed(1),b=sections[i].end.toFixed(1);
    return `smoothstep(${a},${(+a+22).toFixed(1)},q.y)*(1.-smoothstep(${(+b-22).toFixed(1)},${b},q.y))`;
  }).join('+');
  return `
    float wooded=(${canopy});
    // Blurred branch shadows are fixed on the road. Fine leaves merge with
    // distance; camera motion cannot turn the light pattern into sparkles.
    vec2 ground=vec2(q.x+q.y*.18,q.y-q.x*.36);
    float leafLight=roadNoise(ground*.18)*.49+roadNoise(ground*.55)*.33+roadNoise(ground*1.24)*.18;
    float coverage=smoothstep(.29,.64,leafLight+(.37-roadNoise(ground*.043))*.68);
    float dapple=wooded*(1.-smoothstep(.28,1.6,lod));
    tar*=mix(vec3(1.),mix(vec3(.55,.64,.68),vec3(1.16,1.09,.96),coverage),dapple*.87);
    float cave = smoothstep(${(start-5).toFixed(2)},${(start+15).toFixed(2)},q.y)
      * (1.-smoothstep(${(end-17).toFixed(2)},${(end+5).toFixed(2)},q.y));
    float spray = 1.-smoothstep(0.,28.,abs(q.y-${start.toFixed(2)}));
    tar *= mix(vec3(1.),vec3(.55,.65,.67),cave);
    float lampZ=mod(q.y-${(start+12).toFixed(2)}+11.,22.)-11.;
    float lampX=22.25-abs(q.x);
    float lampFade=exp(-.0072*(lampZ*lampZ+lampX*lampX));
    tar+=vec3(.19,.095,.025)*cave*lampFade;
    tar += spray * vec3(.012,.037,.045) * (.5 + .5*weather);
  `;
}

export function addWaterCurtain(group, core, entranceS) {
  const f = {};
  core.evalFrame(entranceS, f);
  const position = [], uv = [], indices = [];
  const cols = 24;
  // A bent lip flows down and slightly out from the front of the rock face.
  // The curtain covers the centreline, with more turbulent water at either jamb.
  const profile = [[1.0,.70],[.99,-.25],[.94,-1.1],[.80,-1.85],[.20,-2.6],[0,-3.15]];
  for(let i=0;i<=cols;i++){
    const u=i/cols, x=(u-.5)*50.5;
    const top=27.0-1.2*Math.abs(2*u-1)+.28*Math.sin(i*2.2);
    const bottom=core.crossHeight(f,x)+.06;
    for(const [v,depth] of profile){
      const d=depth+.23*Math.sin(i*.91+v*8);
      position.push(f.centerX+x*f.rightX+d*f.forwardX,f.centerY+bottom+(top-bottom)*v,
        f.centerZ+x*f.rightZ+d*f.forwardZ);
      uv.push(u,v);
    }
  }
  for(let i=0;i<cols;i++)for(let j=0;j<profile.length-1;j++){
    const a=i*profile.length+j,b=a+profile.length;
    indices.push(a,b,a+1,b,b+1,a+1);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(position,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  const material=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,side:THREE.DoubleSide,forceSinglePass:true,
    uniforms:{flowTime:{value:0}},
    vertexShader:`
      varying vec2 veil;
      void main(){veil=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
    `,
    fragmentShader:`
      uniform float flowTime;
      varying vec2 veil;
      float hash(vec2 p){return fract(sin(dot(p,vec2(29.73,83.91)))*19337.17);}
      float noise(vec2 p){
        vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),
                   mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
      }
      void main(){
        float x=veil.x, y=veil.y, t=flowTime;
        float age=(sqrt(4.84+19.62*(1.-y)*26.7)-2.2)/9.81;
        float bands=noise(vec2(x*22.,.7));
        float fall=noise(vec2(x*120.+sin(y*4.+t*.7)*.42,(t-age)*2.8));
        float fine=noise(vec2(x*320.,(t-age)*5.4));
        float crest=smoothstep(.84,1.,y);
        float edgeMass=smoothstep(.20,.50,abs(x-.5));
        float spray=(1.-smoothstep(.018,.055+.095*edgeMass,y))*(.4+.6*noise(vec2(x*47.,t*2.1)));
        float edges=smoothstep(.25,.49,abs(x-.5));
        float strands=smoothstep(.49,.82,fall*.65+fine*.35);
        vec3 tint=mix(vec3(.09,.42,.50),vec3(.78,.98,.97),clamp(strands+crest*.61+spray*.87,0.,1.));
        float alpha=.105+.18*bands+.24*strands+.22*edges+.28*crest+.37*spray;
        gl_FragColor=vec4(tint,alpha);
        #include <colorspace_fragment>
      }`
  });
  const curtain=new THREE.Mesh(geometry,material);
  curtain.name='Orchid falling water curtain';
  curtain.userData.skipCircuitShadow=true;
  curtain.userData.permeable=true;
  curtain.userData.animateScenery=t=>{material.uniforms.flowTime.value=t;};
  const spray=driftingSpray(49,1,.72);
  spray.position.set(f.centerX-3.4*f.forwardX,f.centerY+.06,f.centerZ-3.4*f.forwardZ);
  spray.rotation.y=Math.atan2(-f.rightZ,f.rightX);
  group.add(spray);
  group.add(curtain);
}
