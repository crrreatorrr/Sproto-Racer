import * as T from 'three';

// A nested grid concentrates triangles near the camera. Swell phases are in
// world space; moving around a buoy therefore never drags its waves along.
function nearWaterGrid() {
  const radii=[0,3,6,10,15,22,31,44,63,95,155,400,8800];
  const axis=[...radii.slice(1).reverse().map(r=>-r),...radii];
  const vertices=[],indices=[], n=axis.length;
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    vertices.push(axis[i],0,axis[j]);
    if(i<n-1 && j<n-1){
      const a=j*n+i;
      indices.push(a,a+n,a+1,a+1,a+n,a+n+1);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  g.setIndex(indices);g.computeVertexNormals();
  return g;
}

export function harborOcean(seaLevel) {
  const uniforms=T.UniformsUtils.merge([T.UniformsLib.fog,T.UniformsLib.lights,{uSeaTime:{value:0}}]);
  const material=new T.ShaderMaterial({
    name:'Harbor moving water',lights:true,uniforms,fog:true,
    vertexShader:`
      uniform float uSeaTime;
      varying vec3 vWaterPosition;
      #include <common>
      #include <fog_pars_vertex>
      #include <shadowmap_pars_vertex>
      void main(){
        vec4 worldPosition=modelMatrix*vec4(position,1.);
        worldPosition.xz+=cameraPosition.xz;
        vec2 p=worldPosition.xz;
        float swell=sin(dot(p,vec2(.106,.093))-uSeaTime*1.43)*.15
                   +sin(dot(p,vec2(-.055,.16))-uSeaTime*1.12)*.066;
        worldPosition.y+=swell*(1.-smoothstep(100.,210.,length(position.xz)));
        vWaterPosition=worldPosition.xyz;
        vec4 mvPosition=viewMatrix*worldPosition;
        vec3 transformedNormal=normalize(mat3(viewMatrix)*vec3(0.,1.,0.));
        gl_Position=projectionMatrix*mvPosition;
        #include <shadowmap_vertex>
        #include <fog_vertex>
      }`,
    fragmentShader:`
      uniform float uSeaTime;
      uniform bool receiveShadow;
      varying vec3 vWaterPosition;
      #include <common>
      #include <packing>
      #include <fog_pars_fragment>
      #include <shadowmap_pars_fragment>
      #include <shadowmask_pars_fragment>
      void main(){
        vec2 p=vWaterPosition.xz;
        float t=uSeaTime;
        float shoal=.5+.5*sin(p.x*.011+sin(p.y*.016)*1.6)*cos(p.y*.009);
        float phase=dot(p,vec2(.12,.24))-.99*t+sin(p.x*.076+p.y*.025-.46*t)*1.23
                    +1.95*sin(.024*p.x-.047*p.y-.20*t);
        float crossPhase=dot(p,vec2(-.19,.34))-1.55*t+sin(p.y*.052+.36*t)*1.1
                         +1.12*cos(.044*p.x+.012*p.y+.16*t);
        float microPhase=dot(p,vec2(.45,.83))-2.18*t+sin(phase*.62+crossPhase*.29);
        float footprint=max(length(dFdx(p)),length(dFdy(p)));
        float detail=1.-smoothstep(.75,4.8,footprint);
        float ripple=cos(microPhase)*detail;
        vec3 normal=normalize(vec3(-.075*cos(phase)+.045*cos(crossPhase)-.026*ripple,1.,
                                  -.146*cos(phase)-.086*cos(crossPhase)-.051*ripple));
        normal=normalize(mix(vec3(0.,1.,0.),normal,1.-smoothstep(3.,13.,footprint)));
        vec3 eye=normalize(cameraPosition-vWaterPosition);
        vec3 sun=normalize(vec3(-.50,.58,-.65));
        float fresnel=pow(1.-max(dot(normal,eye),0.),3.);
        vec3 water=mix(vec3(.012,.19,.235),vec3(.036,.51,.43),shoal);
        water*=.84+.22*dot(normal,sun)+.055*sin(phase)*detail;
        water=mix(water,vec3(.30,.56,.65),.37*fresnel);
        // Foam collects on narrow advancing ridges, then breaks up and
        // dissolves between crossing swells. Its shape evolves with time.
        float crest=.67*sin(phase)+.33*sin(crossPhase);
        float streak=smoothstep(.59,.88,crest)*smoothstep(-.35,.65,sin(.60*p.x+.17*p.y-1.47*t+sin(crossPhase)));
        water=mix(water,vec3(.62,.91,.85),streak*detail*(.24+.27*shoal));
        float sparkle=pow(max(dot(normal,normalize(sun+eye)),0.),85.)*mix(.35,1.,detail);
        water+=vec3(.83,.64,.34)*sparkle*.47;
        water*=mix(.61,1.,getShadowMask());
        gl_FragColor=vec4(water,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const mesh=new T.Mesh(nearWaterGrid(),material);
  mesh.name='Shoal water and breeze ripples';
  mesh.position.y=seaLevel;
  mesh.frustumCulled=false;mesh.receiveShadow=true;
  mesh.userData.animateScenery=time=>{uniforms.uSeaTime.value=time;};
  return mesh;
}
