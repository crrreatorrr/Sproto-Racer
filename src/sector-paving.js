// Signed weights select the two local finishes. Zero keeps the course's usual
// pavement. A short fade at sector boundaries keeps the lap seam continuous.
const sectors = {
  track01: [1,0,-1,0,0,0,0,1,-1,0,-1,1],
  track02: [1,-1,0,0,1,0,-1,0,1,-1,1,0],
  track03: [0,0,-1,-1,1,0,1,0,-1,0,1,-1],
  track04: [1,1,-1,0,0,0,-1,0,1,1,0,-1],
  track05: [1,0,-1,0,0,1,0,-1,1,-1,0,1],
  track06: [1,0,-1,-1,0,0,1,0,-1,-1,1,0],
};

export function sectorFinishes(id) {
  return sectors[id];
}

// Dimensions below are in metres of road space. The markings are embedded
// in the tarmac, under the existing ice, puddles, grid, pads and ramp paint.
const finish = {
  track01: `
    // Precast test apron with a tapering survey lane and calibrated ticks.
    float slab=joint(q.y+.17*q.x,8.,.065);
    float survey=abs(q.x-(6.4+1.8*sin(q.y*.026)));
    vec3 a=mix(tar,vec3(.30,.33,.33),.62)*(1.-.30*slab);
    a+=vec3(.28,.21,.07)*nearInk*max(lineInk(survey,.10),
      lineInk(survey,.72)*joint(q.y,4.,.11));
    // Transverse traction strips in the drum floor and braking basin.
    vec3 b=tar*vec3(.87,.92,1.04);
    b*=1.-.34*joint(q.y,3.2,.32)*smoothstep(.20,.62,edge);
  `,
  track02: `
    // Plowed aggregate and a dark, ribbed meltwater grate at the verges.
    vec3 a=mix(tar,vec3(.26,.29,.30),.38);
    float gutter=smoothstep(.65,.70,edge)*(1.-smoothstep(.86,.90,edge));
    a=mix(a,vec3(.071,.103,.12)*(1.-.62*joint(q.y,1.35,.20)),gutter);
    // Grit spread by the plow accumulates beyond the tyre lanes.
    float grit=smoothstep(.29,.84,edge+.17*(macro-.5));
    vec3 b=mix(tar,vec3(.34,.27,.19)*(.75+.45*weather),grit*.76);
  `,
  track03: `
    // A plank bridge deck with staggered joints and two steel runner plates.
    float plank=floor(q.y/1.1);
    float splice=q.x+mod(plank,3.)*2.9;
    float board=roadHash(vec2(plank,floor(splice/8.7)));
    float grain=roadNoise(vec2(q.x*.14,q.y*3.8)+board*7.);
    vec3 wood=mix(vec3(.17,.099,.058),vec3(.32,.221,.14),board);
    vec3 a=wood*(.76+.21*weather+.25*grain)*(1.-.40*max(joint(q.y,1.1,.045),joint(splice,8.7,.055)));
    a=mix(a,vec3(.21,.22,.20)*(.91+.15*macro),lineInk(abs(abs(q.x)-5.1),.72)*.85);
    // Broken granite curbstones wrap the inside of the mountain hairpins.
    vec3 b=mix(tar,vec3(.34,.29,.23)*(.80+.27*macro)*(1.-.51*joint(q.y,2.7,.09)),
      smoothstep(.61,.70,edge)*.87);
  `,
  track04: `
    // Diagonal brickwork in the market and river wards.
    vec2 brick=vec2(q.x+q.y,q.y-q.x)*.43;
    brick.x+=mod(floor(brick.y),2.)*.5;
    vec2 mortar=min(fract(brick),1.-fract(brick));
    float bed=lineInk(min(mortar.x,mortar.y),.038);
    vec3 a=mix(vec3(.24,.135,.091),vec3(.39,.25,.146),roadHash(floor(brick)));
    a*=1.-.40*bed*nearInk;
    // Pale processional flagstones and a dark inset border at the cloister.
    vec3 b=mix(tar,vec3(.39,.32,.22),.67)*(1.-.25*max(joint(q.x,3.4,.065),joint(q.y,5.1,.09)));
    b*=1.-.40*lineInk(abs(edge-.68)*14.,.28);
  `,
  track05: `
    // Pale pressure-sealed docking plates, indexed with twin amber stamps.
    vec3 a=mix(tar,vec3(.23,.29,.34),.70)*(1.-.46*joint(q.y,9.,.12));
    a+=vec3(.38,.16,.022)*lineInk(abs(edge-.72)*14.,.40)*joint(q.y+q.x*.52,4.5,.53);
    // Dark regolith mesh has diagonal ribs bounded by a titanium centre strip.
    float mesh=max(joint(q.y+q.x,3.2,.10),joint(q.y-q.x,3.2,.10));
    vec3 b=mix(tar,vec3(.087,.094,.14),.60)+vec3(.070,.076,.085)*mesh;
    b+=vec3(.09,.105,.12)*lineInk(abs(q.x),.46);
  `,
  track06: `
    // Offset cyan bus lanes meet the darker centre of the transit corridor.
    float path=abs(abs(q.x)-7.6-1.6*sin(q.y*.023));
    vec3 a=mix(tar,vec3(.073,.12,.18),.63);
    a+=vec3(.018,.36,.36)*lineInk(path,.15)+vec3(.013,.070,.080)*lineInk(path,.78);
    // Violet power cells along the outside lanes of the switching district.
    vec2 tile=vec2(q.x*.32,q.y*.15);
    tile.y+=.5*mod(floor(tile.x),2.);
    vec2 side=min(fract(tile),1.-fract(tile));
    float cell=lineInk(min(side.x,side.y),.048)*smoothstep(.27,.64,edge);
    vec3 b=tar*vec3(.93,.91,1.22)+vec3(.18,.055,.26)*cell*nearInk;
  `,
};

export function applySectorPaving(shader,id,imageDetail) {
  if (!finish[id]) return;
  Object.assign(shader.uniforms,imageDetail.uniforms);
  shader.vertexShader = 'attribute vec2 aSectorPaving; varying vec2 vSectorPaving;\n'+
    shader.vertexShader.replace('vPavement = aPavement;', 'vPavement = aPavement; vSectorPaving = aSectorPaving;');
  shader.fragmentShader = `
    ${imageDetail.declarations}
    varying vec2 vSectorPaving;
    float lineInk(float dist,float halfWidth) {
      float aa=clamp(fwidth(dist),.012,.45);
      return 1.-smoothstep(max(0.,halfWidth-aa),halfWidth+aa,dist);
    }
    float joint(float distanceM,float period,float halfWidth) {
      float dist=abs(fract(distanceM/period+.5)-.5)*period;
      return lineInk(dist,halfWidth)*(1.-smoothstep(period*.18,period*.55,fwidth(distanceM)));
    }
  `+shader.fragmentShader.replace('if(vPavement.z>.001)', `{
    float edge=abs(vSectorPaving.y);
    float nearInk=1.-smoothstep(.3,1.5,lod);
    ${finish[id]}
    tar=mix(tar,vSectorPaving.x>0.?a:b,abs(vSectorPaving.x));
    ${imageDetail.fragment}
  }
  if(vPavement.z>.001)`);
  applySurfaceRelief(shader,imageDetail.railFragment);
}

export function applySurfaceRelief(shader,railFragment) {
  shader.fragmentShader=shader.fragmentShader
    .replace('#include <color_fragment>',`#include <color_fragment>
      float surfaceRelief=0.;
      vec3 railEmission=vec3(0.);
      ${railFragment}`)
    .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
      // Screen-space bump from the two material layers. The variation follows
      // the track on banked turns and the metal folds on either rail face.
      vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);
      vec3 tangentX=cross(dy,normal),tangentY=cross(normal,dx);
      float area=dot(dx,tangentX);
      vec3 slope=dFdx(surfaceRelief)*tangentX+dFdy(surfaceRelief)*tangentY;
      normal=normalize(normal-clamp(sign(area)*slope/max(abs(area),.000001),vec3(-.45),vec3(.45)));`)
    .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n totalEmissiveRadiance+=railEmission;');
}
