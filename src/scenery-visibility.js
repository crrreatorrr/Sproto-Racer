// Only opaque, static unit boxes belong in this index. Strict containment keeps
// exterior paint, touching faces and partially exposed objects in the scene.
import { Box3, Matrix4, Vector3, BatchedMesh, Color, BufferAttribute } from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

const unit = new Box3(new Vector3(-.5,-.5,-.5), new Vector3(.5,.5,.5));
const interior = unit.clone().expandByScalar(-.0001);
const cell = value => Math.floor(value / 80);

export function sceneryEnclosures() {
  const cells = new Map();
  const world = new Box3(), local = new Box3(), transform = new Matrix4();
  function add(matrix) {
    const bounds = unit.clone().applyMatrix4(matrix);
    const solid = { bounds, inverse: matrix.clone().invert(), matrix };
    for (let x=cell(bounds.min.x); x<=cell(bounds.max.x); x++) {
      for (let z=cell(bounds.min.z); z<=cell(bounds.max.z); z++) {
        const key=x+','+z;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(solid);
      }
    }
  }
  function contains(matrix, bounds=unit) {
    world.copy(bounds).applyMatrix4(matrix);
    const x=cell((world.min.x+world.max.x)*.5), z=cell((world.min.z+world.max.z)*.5);
    const solids=cells.get(x+','+z);
    if (!solids) return false;
    return solids.some(solid => {
      if (solid.matrix===matrix || !solid.bounds.containsBox(world)) return false;
      transform.multiplyMatrices(solid.inverse,matrix);
      return interior.containsBox(local.copy(bounds).applyMatrix4(transform));
    });
  }
  return {add, contains};
}

// Individual world-space geometries share a draw on multi-draw renderers,
// while Three tests each one's bounds against the current pass's camera.
export function batchScenery(pieces, material) {
  const vertices=pieces.reduce((sum,g)=>sum+g.attributes.position.count,0);
  const indices=pieces.reduce((sum,g)=>sum+(g.index?.count ?? 0),0);
  const mesh=new BatchedMesh(pieces.length,vertices,indices,material);
  mesh.sortObjects=false;
  mesh.userData.sceneryParcels=true;
  for (const g of pieces) {
    mesh.addInstance(mesh.addGeometry(g));
    g.dispose();
  }
  mesh.computeBoundingSphere();
  return mesh;
}

// Bake the exposed parts of a spatial cell into one independently culled piece.
// Bake only after the complete installation has registered its structural boxes.
export function bakeSceneryCell(records,enclosures) {
  const parts=[], tint=new Color();
  for(const {geometry,matrix,color} of records){
    if(!geometry.boundingBox)geometry.computeBoundingBox();
    if(enclosures.contains(matrix,geometry.boundingBox))continue;
    const g=geometry.index?geometry.toNonIndexed():geometry.clone();
    g.deleteAttribute('uv');
    const colors=new Float32Array(g.attributes.position.count*3);
    tint.setHex(color);
    for(let i=0;i<colors.length;i+=3)tint.toArray(colors,i);
    g.setAttribute('color',new BufferAttribute(colors,3));
    parts.push(g.applyMatrix4(matrix));
  }
  if(!parts.length)return null;
  const cell=mergeGeometries(parts);
  cell.userData.parts=parts.length;
  for(const g of parts)g.dispose();
  return cell;
}
