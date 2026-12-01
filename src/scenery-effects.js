// Capture motion envelopes in track space before the first animation runs.
// Rotating objects need their whole swept radius, including child halo sprites.
import {sceneryOcclusion,sceneryShadowLayer} from './scenery-occlusion.js';
import {Frustum, Matrix4, Sphere, Vector3} from 'three';

function sphereOf(object) {
  if (object.isSprite) return new Sphere(new Vector3(),Math.SQRT1_2);
  const source=object.isBatchedMesh || object.isInstancedMesh ? object : object.geometry;
  if (!source) return null;
  if (!source.boundingSphere) source.computeBoundingSphere();
  return source.boundingSphere;
}

function sweptSphere(root,padding) {
  const inverse=root.matrixWorld.clone().invert(), relative=new Matrix4(), part=new Sphere();
  let radius=0;
  root.traverse(object=>{
    const sphere=sphereOf(object);
    if (!sphere) return;
    part.copy(sphere).applyMatrix4(relative.multiplyMatrices(inverse,object.matrixWorld));
    radius=Math.max(radius,part.center.length()+part.radius);
  });
  return new Sphere(new Vector3(),radius+padding);
}

export function collectSceneryEffects(track) {
  const effects=[], clocks=new Map(), frustum=new Frustum(), clip=new Matrix4();
  const targets=[],glows=[],halo=new Sphere(),relative=new Matrix4();
  let occlusion;
  function drawable(object){return {object,mask:null};}
  function setBlocked(part,blocked){
    if(blocked && part.mask===null){
      part.mask=part.object.layers.mask;
      part.object.layers.set(sceneryShadowLayer);
    }else if(!blocked && part.mask!==null){
      part.object.layers.mask=part.mask;
      part.mask=null;
    }
  }
  track.updateWorldMatrix(true,true);
  const inverse=track.matrixWorld.clone().invert();
  track.traverse(object=>{
    const {animateScenery:animate, motionPadding, motionBounds}=object.userData;
    if(object.userData.sceneryTarget){
      const bounds=sphereOf(object).clone().applyMatrix4(relative.multiplyMatrices(inverse,object.matrixWorld));
      targets.push({...drawable(object),bounds});
    }
    if (!animate) return;
    const toTrack=new Matrix4().multiplyMatrices(inverse,object.matrixWorld);
    let bounds=null;
    if (object.frustumCulled) {
      const local=motionBounds ?? (motionPadding!==undefined ? sweptSphere(object,motionPadding) : sphereOf(object));
      if (local) bounds=local.clone().applyMatrix4(toTrack);
    }
    // Foliage tiles share a wind uniform. The first visible tile advances it.
    if (!clocks.has(animate)) clocks.set(animate,{animate,time:NaN,viewerS:NaN});
    const parts=[];
    object.traverse(child=>{
      if(child.isSprite)glows.push({root:object,...drawable(child)});
      else if(child.isMesh || child.isPoints)parts.push(drawable(child));
    });
    effects.push({object,parts,bounds,toTrack,refine:object.userData.sceneryInView,clock:clocks.get(animate)});
  });
  return (time,viewerS,camera)=>{
    if (camera) {
      camera.updateWorldMatrix(true,false);
      track.updateWorldMatrix(true,false);
      occlusion??=sceneryOcclusion(track);
      clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(track.matrixWorld);
      frustum.setFromProjectionMatrix(clip,camera.coordinateSystem,camera.reversedDepth);
    }
    occlusion?.begin(camera);
    for(const target of targets)setBlocked(target,!!camera && frustum.intersectsSphere(target.bounds) && occlusion.hidden(target.bounds));
    for (const effect of effects) {
      const {object,parts,bounds,toTrack,refine,clock}=effect;
      if (bounds) {
        object.visible=!camera || frustum.intersectsSphere(bounds);
        if (object.visible && refine) object.visible=refine(camera ? frustum : null,toTrack,time,occlusion);
        if (!object.visible) continue;
        const blocked=!!camera && occlusion.hidden(bounds);
        for(const part of parts)setBlocked(part,blocked);
        // A hidden caster may still cast a visible shadow. Keep its pose current
        // on the shadow layer while the main camera skips the mesh.
        if(blocked && !parts.some(part=>part.object.castShadow))continue;
      }
      if (clock.time===time && clock.viewerS===viewerS) continue;
      clock.animate(time,viewerS);
      clock.time=time;
      clock.viewerS=viewerS;
    }
    // A lamp can disappear around a corner while its mounting is still visible.
    if(camera)inverse.copy(track.matrixWorld).invert();
    for(const glow of glows){
      if(!glow.root.visible)continue;
      if(camera){
        glow.object.updateWorldMatrix(true,false);
        halo.center.set(0,0,0);halo.radius=Math.SQRT1_2;
        halo.applyMatrix4(relative.multiplyMatrices(inverse,glow.object.matrixWorld));
      }
      setBlocked(glow,!!camera && occlusion.hidden(halo));
    }
  };
}
