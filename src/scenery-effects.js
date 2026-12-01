// Capture motion envelopes in track space before the first animation runs.
// Rotating objects need their whole swept radius, including child halo sprites.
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
  track.updateWorldMatrix(true,true);
  const inverse=track.matrixWorld.clone().invert();
  track.traverse(object=>{
    const {animateScenery:animate, motionPadding, motionBounds}=object.userData;
    if (!animate) return;
    const toTrack=new Matrix4().multiplyMatrices(inverse,object.matrixWorld);
    let bounds=null;
    if (object.frustumCulled) {
      const local=motionBounds ?? (motionPadding!==undefined ? sweptSphere(object,motionPadding) : sphereOf(object));
      if (local) bounds=local.clone().applyMatrix4(toTrack);
    }
    // Foliage tiles share a wind uniform. The first visible tile advances it.
    if (!clocks.has(animate)) clocks.set(animate,{animate,time:NaN,viewerS:NaN});
    effects.push({object,bounds,toTrack,refine:object.userData.sceneryInView,clock:clocks.get(animate)});
  });
  return (time,viewerS,camera)=>{
    if (camera) {
      camera.updateWorldMatrix(true,false);
      track.updateWorldMatrix(true,false);
      clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(track.matrixWorld);
      frustum.setFromProjectionMatrix(clip,camera.coordinateSystem,camera.reversedDepth);
    }
    for (const effect of effects) {
      const {object,bounds,toTrack,refine,clock}=effect;
      if (bounds) {
        object.visible=!camera || frustum.intersectsSphere(bounds);
        if (object.visible && refine) object.visible=refine(camera ? frustum : null,toTrack,time);
        if (!object.visible) continue;
      }
      if (clock.time===time && clock.viewerS===viewerS) continue;
      clock.animate(time,viewerS);
      clock.time=time;
      clock.viewerS=viewerS;
    }
  };
}
