import * as T from 'three';

// The flow pattern uses the travel time of water leaving a lip at 2.2 m/s
// and accelerating under gravity. Equal time intervals stretch on the descent.
const noiseGLSL=`
float mistHash(vec2 p){
  vec3 h=fract(vec3(p.xyx)*.1031);h+=dot(h,h.yzx+33.33);return fract((h.x+h.y)*h.z);
}
float mistNoise(vec2 p){
  vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(mistHash(i),mistHash(i+vec2(1.,0.)),f.x),mix(mistHash(i+vec2(0.,1.)),mistHash(i+1.),f.x),f.y);
}`;

export function driftingSpray(width,scale,seed) {
  const pos=[],seeds=[];
  for(let i=0;i<38;i++){
    const a=Math.sin(i*71.8+seed)*192.578,b=Math.sin(i*42.1+seed*2)*872.75;
    pos.push(((i+.5)/38-.5)*width,.24,(b-Math.floor(b)-.5)*2.1);
    seeds.push(a-Math.floor(a),b-Math.floor(b));
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geometry.setAttribute('aSeed',new T.Float32BufferAttribute(seeds,2));
  geometry.computeBoundingSphere();geometry.boundingSphere.radius+=9;
  const time={value:0};
  const material=new T.ShaderMaterial({
    fog:true,transparent:true,depthWrite:false,
    uniforms:T.UniformsUtils.merge([T.UniformsLib.fog,{seconds:time,localScale:{value:scale}}]),
    vertexShader:`
      uniform float seconds,localScale;
      attribute vec2 aSeed;
      varying float vAge;
      #include <fog_pars_vertex>
      void main(){
        float period=1.7+1.4*aSeed.y;
        float t=fract(seconds/period+aSeed.x);
        vec3 p=position+vec3((1.0+2.7*aSeed.y)*t,4.8*sin(t*2.13)*(.45+.55*aSeed.y),t*(1.7+4.*aSeed.x));
        vAge=sin(3.14159*t)*(.5+.5*aSeed.y);
        vec4 mvPosition=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*mvPosition;
        gl_PointSize=clamp((1.4+3.8*t)*localScale*450./max(3.,-mvPosition.z),1.4,76.);
        #include <fog_vertex>
      }`,
    fragmentShader:`
      varying float vAge;
      #include <fog_pars_fragment>
      void main(){
        vec2 d=2.*gl_PointCoord-1.;float r=dot(d,d);
        if(r>=1.)discard;
        gl_FragColor=vec4(.71,.86,.83,(1.-smoothstep(.02,1.,r))*.25*vAge);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const spray=new T.Points(geometry,material);
  spray.name='Drifting waterfall spray';
  spray.userData.animateScenery=t=>{material.uniforms.seconds.value=t;};
  return spray;
}

export function twinCascade(x,z,base,yaw,scale){
  const group=new T.Group();
  group.name='Two-tier forest waterfall';
  group.position.set(x,base,z);group.rotation.y=yaw;group.scale.setScalar(scale);
  for(const [cx,cz,top,width,h,seed] of [[-3,3.15,28.5,16,13.4,.58],[5,17.3,13.2,21,13.4,.27]]){
    const positions=[],uv=[],index=[],n=16;
    const levels=[[0,-2.6],[.02,0],[.16,2.35],[.56,3.06],[1,3.93]];
    for(let i=0;i<=n;i++)for(let j=0;j<levels.length;j++){
      const u=i/n,[fall,depth]=levels[j];
      positions.push(cx+(u-.5)*width*(1.+.11*fall),top-h*fall+.15*Math.sin(i*.7)*(1.-fall),
        cz+depth+.31*Math.cos(i*.8+fall*1.4));
      uv.push(u,fall);
      if(i<n&&j<levels.length-1){
        const a=i*levels.length+j,b=a+levels.length;
        index.push(a,b,a+1,b,b+1,a+1);
      }
    }
    const geo=new T.BufferGeometry();geo.setIndex(index);
    geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geo.computeVertexNormals();
    const water=new T.MeshLambertMaterial({color:0xa7d9dd,side:T.DoubleSide});
    const time={value:0};
    water.customProgramCacheKey=()=> 'accelerating-falls-v1-'+scale;
    water.onBeforeCompile=shader=>{
      shader.uniforms.flowSeconds=time;
      shader.vertexShader='varying vec2 fallUv; uniform float flowSeconds;\n'+shader.vertexShader.replace(
        '#include <begin_vertex>',`#include <begin_vertex>
        fallUv=uv;
        transformed.z+=.16*sin(uv.x*19.1+uv.y*9.2-flowSeconds*2.10)*(.22+.78*uv.y);
        `);
      shader.fragmentShader='varying vec2 fallUv; uniform float flowSeconds;\n'+noiseGLSL+'\n'+shader.fragmentShader.replace(
        '#include <color_fragment>',`#include <color_fragment>
        float fallAge=(sqrt(4.84+19.62*fallUv.y*${(h*scale).toFixed(2)})-2.2)/9.81;
        float p=(flowSeconds-fallAge)*2.1;
        float meander=.63*sin(fallUv.y*4.+p*.51);
        float streams=mistNoise(vec2(fallUv.x*49.+meander,p*1.06));
        float threads=mistNoise(vec2(fallUv.x*142.+meander*1.9,p*2.7));
        float dense=smoothstep(.32,.80,.64*streams+.36*threads);
        float splash=smoothstep(.80,1.,fallUv.y)*(.41+.59*threads);
        float line=smoothstep(.67,.88,threads)*(1.-smoothstep(.24,1.,fwidth(fallUv.x)*142.));
        vec3 liquid=mix(vec3(.10,.40,.51),vec3(.78,.98,1.),clamp(.28+.65*dense+.18*line+splash,0.,1.));
        diffuseColor.rgb=liquid;
        `);
    };
    geo.computeBoundingSphere();geo.boundingSphere.radius+=.16;
    const sheet=new T.Mesh(geo,water);
    sheet.name='Accelerating waterfall sheet';
    sheet.userData.animateScenery=t=>{time.value=t;};
    // Broken arcs of foam sit on the collection pool where each sheet lands.
    const frothPositions=[],frothColors=[],white=new T.Color(0xd5f4e9),aqua=new T.Color(0x9cd8d0);
    for(let i=0;i<21;i++){
      const spread=(i+.5)/21,center=cx+(spread-.5)*width*1.12;
      const a=.4+Math.sin(i*3.1)*.4, b=cz+4.15+(i%3)*.50;
      const reach=.75+.58*Math.abs(Math.sin(i*41.9));
      frothPositions.push(center-reach,top-h+.13,b,center-.2,top-h+.44+a,b+.15,center+reach,top-h+.14,b+.10,
        center-reach,top-h+.13,b,center+reach,top-h+.14,b+.10,center+.12,top-h+.07,b+1.35);
      for(let k=0;k<6;k++){const col=(i+k)%4===0?aqua:white;frothColors.push(col.r,col.g,col.b);}
    }
    const foamGeometry=new T.BufferGeometry();
    foamGeometry.setAttribute('position',new T.Float32BufferAttribute(frothPositions,3));
    foamGeometry.setAttribute('color',new T.Float32BufferAttribute(frothColors,3));
    const foam=new T.Mesh(foamGeometry,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}));
    foam.name='Waterfall splash apron';group.add(foam);
    const mist=driftingSpray(width*1.06,scale,seed);
    mist.position.set(cx,top-h+.06,cz+4.05);
    group.add(sheet,mist);
  }
  return group;
}
