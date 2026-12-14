import * as T from 'three';

// Packed meshes exported by scripts/art/export-model-meshes.py. A part's vertex colour is a
// role and a shade, not paint: the caller decides each role's colour (a circuit's theme, a
// car's paint), so one mesh serves every circuit. Faces of the glow role light up.
export const GLOW_ROLE=3;

const bytes=source=>Uint8Array.from(atob(source.data),c=>c.charCodeAt(0)).buffer;

/**
 * Geometry of one exported part painted with `palette` (four colours, one per role).
 * Adds a `glow` attribute, 1 on glowing faces, read by glowingMaterial.
 */
export function partGeometry(source,palette){
  const buffer=bytes(source),n=source.vertices,[ex,ey,ez]=source.extent;
  const packed=new Int16Array(buffer,0,3*n),normals=new Int8Array(buffer,6*n,3*n),tones=new Uint8Array(buffer,9*n,3*n);
  const position=new Float32Array(3*n),normal=new Float32Array(3*n),color=new Float32Array(3*n),glow=new Float32Array(n);
  for(let i=0;i<n;i++){
    position[i*3]=packed[i*3]/32767*ex;position[i*3+1]=packed[i*3+1]/32767*ey;position[i*3+2]=packed[i*3+2]/32767*ez;
    normal[i*3]=normals[i*3]/127;normal[i*3+1]=normals[i*3+1]/127;normal[i*3+2]=normals[i*3+2]/127;
    const role=Math.min(GLOW_ROLE,Math.round(tones[i*3+1]/64)),shade=role===GLOW_ROLE?1:tones[i*3]/128,c=palette[role];
    color[i*3]=c.r*shade;color[i*3+1]=c.g*shade;color[i*3+2]=c.b*shade;
    glow[i]=role===GLOW_ROLE?1:0;
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.BufferAttribute(position,3));
  g.setAttribute('normal',new T.BufferAttribute(normal,3));
  g.setAttribute('color',new T.BufferAttribute(color,3));
  g.setAttribute('glow',new T.BufferAttribute(glow,1));
  g.setIndex(new T.BufferAttribute(new Uint16Array(buffer,12*n,(buffer.byteLength-12*n)/2),1));
  g.computeBoundingBox();g.computeBoundingSphere();
  return g;
}

/** The indices of `geometry` split into faces that glow and faces that do not. */
export function splitGlow(geometry){
  const index=geometry.index.array,glow=geometry.attributes.glow.array,lit=[],bright=[];
  for(let i=0;i<index.length;i+=3)(glow[index[i]]?bright:lit).push(index[i],index[i+1],index[i+2]);
  return [lit,bright].map(list=>{
    if(!list.length)return null;
    const g=new T.BufferGeometry();
    for(const name of ['position','normal','color'])g.setAttribute(name,geometry.attributes[name]);
    g.setIndex(list);g.computeBoundingBox();g.computeBoundingSphere();
    return g;
  });
}

/**
 * A Lambert material whose glowing faces add their own colour as light, scaled by
 * material.userData.glow.value (the model's clip sets it each frame).
 */
export function glowingMaterial(parameters={}){
  const material=new T.MeshLambertMaterial({vertexColors:true,...parameters});
  const glow={value:1};
  material.userData.glow=glow;
  material.onBeforeCompile=shader=>{
    shader.uniforms.uGlow=glow;
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>','#include <common>\nattribute float glow;\nvarying float vGlow;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvGlow=glow;');
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>','#include <common>\nuniform float uGlow;\nvarying float vGlow;')
      .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vColor.rgb*vGlow*uGlow;');
  };
  material.customProgramCacheKey=()=>'model-glow-v1';
  return material;
}

/**
 * The model's looping idle clip. `glow(t)` is its glow level at time t (1 without a glow
 * track); `rotation(part,t,out)` writes a part's turn (identity without a track).
 */
export function modelClip(model){
  const clip=model.clip,frames=clip?.frames??0,fps=clip?.fps??30;
  const track=(part,path)=>clip?.tracks.find(k=>k.path===path&&(part==null||k.part===part));
  const at=t=>{const f=((t*fps)%frames+frames)%frames,i=Math.floor(f);return [i,f-i];};
  const glowTrack=track(null,'glow');
  const qa=new T.Quaternion(),qb=new T.Quaternion();
  return {
    duration:frames/fps,
    glow(t){
      if(!glowTrack)return 1;
      const [i,k]=at(t),v=glowTrack.values;
      return v[i]+(v[i+1]-v[i])*k;
    },
    rotation(part,t,out=new T.Quaternion()){
      const turn=track(part,'quaternion');
      if(!turn)return out.identity();
      const [i,k]=at(t),v=turn.values;
      qa.fromArray(v,i*4);qb.fromArray(v,i*4+4);
      return out.slerpQuaternions(qa,qb,k);
    },
  };
}
