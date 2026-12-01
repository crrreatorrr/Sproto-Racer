import assert from 'node:assert/strict';
import { Scene } from 'three';
import { CIRCUITS } from '../src/circuits.js';
import { createTrack } from '../src/track.js';

// Inspect the same scene constructor the live browser races use. All added
// pavement and sky guides must stay finite and within their visual budget.
for (const course of CIRCUITS.slice(3)) {
  const scene = new Scene();
  const track = createTrack(scene, course);
  assert.equal(track.sections.length, 12);
  const tiles = [];
  const guides = [];
  track.trackGroup.traverse(mesh => {
    if (mesh.name === 'pavedCircuit') tiles.push(mesh);
    if (mesh.name === 'sky-lane-width-guide') guides.push(mesh);
  });
  assert.ok(tiles.length > 5 && tiles.length < 160, course.id + ': tile batching');
  assert.equal(guides.length, 2 * track.sky.lanes.length);
  let pavedTriangles = 0;
  for (const { geometry } of tiles) {
    const { position, normal, color, aPavement } = geometry.attributes;
    for (const attr of [position, normal, color, aPavement]) {
      assert.equal(attr.count, position.count);
      assert.ok(attr.array.every(Number.isFinite), course.id + ': nonfinite road vertex');
    }
    pavedTriangles += position.count / 3;
  }
  assert.ok(pavedTriangles > 4000 && pavedTriangles < 260000, course.id + ': road triangle budget');
  // These stages budget decorative geometry separately from driving surfaces.
  if (Number(course.number) >= 7) {
    const scenery = track.trackGroup.children.find(group => Array.isArray(group.userData.landmarks));
    assert.ok(scenery?.userData.landmarks.length, course.id + ': missing stage landmarks');
    const parcels=scenery.children.find(mesh=>mesh.isBatchedMesh);
    assert.ok(parcels?.perObjectFrustumCulled && parcels.instanceCount>1,
      course.id + ': offscreen scenery parcels can be culled independently');
    if (course.id === 'track08') {
      const vault = scenery.getObjectByName('Orchid mountain tunnel');
      const waterfall = scenery.getObjectByName('Orchid falling water curtain');
      assert.ok(vault && vault.userData.end - vault.userData.start > 150, 'drivable mountain interior');
      assert.ok(waterfall?.userData.permeable && waterfall.material.transparent, 'pass-through entry curtain');
      assert.ok(track.ramps.every(r => r.s < vault.userData.start - 60 || r.s > vault.userData.end),
        'no ground ramp launches a kart through the vault');
    }
    if (course.id === 'track09') {
      assert.deepEqual(scenery.userData.landmarks.map(m => m.name), [
        'Colosseum', 'Petra Treasury', 'Taj Mahal', 'Great Wall at Mutianyu',
        'Machu Picchu', 'Chichén Itzá', 'Christ the Redeemer',
      ]);
    }
    let sceneryTriangles = 0;
    const stations=track.trackGroup.children.find(group=>group.name.endsWith(' stations'));
    for(const group of [scenery,stations])group.traverse(object => {
      if (!object.isMesh) return;
      const geometry = object.geometry;
      const vertices = geometry.getAttribute('position');
      assert.ok(vertices.array.every(Number.isFinite), course.id + ': nonfinite scenery vertex');
      const copies = object.isInstancedMesh ? object.count : 1;
      sceneryTriangles += copies * (geometry.index?.count ?? vertices.count) / 3;
    });
    assert.ok(sceneryTriangles > 0 && sceneryTriangles < 45000, course.id + ': scenery triangle budget');
  }
  for (const {geometry, material} of guides) {
    assert.ok(geometry.attributes.position.array.every(Number.isFinite));
    assert.ok(material.transparent && !material.depthWrite && material.opacity < .4);
    assert.ok(geometry.index.array.every(i => i < geometry.attributes.position.count));
  }
  console.log(course.id, {tiles:tiles.length, pavedTriangles, guides:guides.length});
  track.dispose();
  assert.equal(scene.children.length, 0);
}
