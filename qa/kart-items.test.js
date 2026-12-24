import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import * as T from 'three';

import { CARS, DRIVERS } from '../src/roster.js';
import { animateKart, disposeKart, makeKart } from '../src/kart-art.js';
import { TRAIL_COLOR, animateKartItems, attachKartItems, disposeKartItems, kartItemsKey } from '../src/kart-items.js';
import { PASSENGER_HEIGHT, PASSENGER_RADIUS, kartItemPlaces } from '../src/kart-item-places.js';
import { createPaddock } from '../src/paddock.js';

// The test page has no 2D canvas; kart decals only need one that accepts drawing calls.
HTMLCanvasElement.prototype.getContext = function getContext() {
  const canvas = this, gradient = { addColorStop() {} };
  return new Proxy({
    canvas, createLinearGradient: () => gradient, createRadialGradient: () => gradient,
    getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(Math.max(0, w * h * 4)) }),
    measureText: () => ({ width: 20 }),
  }, { get: (target, key) => (key in target ? target[key] : () => {}) });
};

const TRAIL = 'hpos_speed_trail', PUP = 'pet_kennel_pup', JAW = 'pet_scrapjaw', ANCHOR = 'marina_anchor';
const ALL = { trail: TRAIL, passenger: PUP, decal: ANCHOR };
const car = (id) => CARS.find((c) => c.id === id);
const drive = (kart, speed, { frames = 90, still = false, ...pose } = {}) => {
  for (let i = 0; i < frames; i++) animateKartItems(kart, { speed, s: 0, ...pose }, 3 + i / 60, 1 / 60, still);
};
const meshes = (root) => { const out = []; root.traverse((o) => { if (o.isMesh) out.push(o); }); return out; };
const named = (kart, name) => meshes(kart.userData.hubItems.group).filter((m) => m.name === name);
function worldPoints(mesh) {
  mesh.updateWorldMatrix(true, false);
  const { position } = mesh.geometry.attributes, out = [];
  for (let i = 0; i < position.count; i++) out.push(new T.Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld));
  return out;
}
// What a kart is made of and how it is posed, to tell whether anything about it changed.
function snapshot(kart) {
  const parts = [];
  kart.traverse((o) => parts.push([o.uuid, o.parent?.uuid, o.visible, o.geometry?.uuid, o.material?.uuid,
    ...o.position.toArray(), ...o.scale.toArray(), ...o.quaternion.toArray()]));
  return { parts, keys: Object.keys(kart.userData).sort(), solid: kart.userData.solidMeshes.map((m) => m.uuid) };
}

describe('the key of what a kart wears', () => {
  it('names only items this game draws, in their own slot', () => {
    for (const nothing of [null, undefined, {}, { trail: null, passenger: null, decal: null },
      { trail: 'someone_elses_trail' }, { trail: PUP, passenger: ANCHOR, decal: TRAIL }, { hat: PUP }]) {
      expect(kartItemsKey(nothing)).toBe('');
    }
    expect(kartItemsKey({ passenger: PUP })).not.toBe('');
    expect(kartItemsKey({ passenger: PUP })).not.toBe(kartItemsKey({ passenger: JAW }));
    expect(kartItemsKey({ passenger: PUP, decal: 'unknown' })).toBe(kartItemsKey({ passenger: PUP }));
    expect(kartItemsKey({ decal: ANCHOR, passenger: PUP })).toBe(kartItemsKey({ passenger: PUP, decal: ANCHOR }));
    expect(new Set([{ trail: TRAIL }, { passenger: PUP }, { decal: ANCHOR }, ALL].map(kartItemsKey)).size).toBe(4);
  });
});

// The chase camera at racing speed, and the garage camera on either side of the nose.
const CHASE = new T.Vector3(0, 3.75, 9.2), GARAGE = [-1, 1].map((side) => new T.Vector3(5 * side, 3.2, -6.4));
const ray = new T.Raycaster();
// The first thing that is really drawn along a ray; glass does not count.
function firstHit(kart, from, to, extra = 0) {
  const way = new T.Vector3().subVectors(to, from), far = way.length() + extra;
  ray.set(from, way.normalize());
  return ray.intersectObject(kart.userData.body, true).find(({ object, distance }) => {
    for (let o = object; o; o = o.parent) if (!o.visible) return false;
    return distance <= far && !object.material.transparent;
  });
}
// What a camera shows of a mesh with the given parts in front of it: 1 is its whole outline,
// 0 is nothing. Drawn into a small depth buffer around the mesh, which is far faster than rays.
function shareShown(camera, mesh, parts, n = 40) {
  camera.updateMatrixWorld(true);
  const view = new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const corners = ({ geometry: { attributes: { position }, index }, matrixWorld }) => {
    const all = new T.Matrix4().multiplyMatrices(view, matrixWorld), v = new T.Vector4(), out = [];
    for (let i = 0; i < position.count; i++) {
      v.set(position.getX(i), position.getY(i), position.getZ(i), 1).applyMatrix4(all);
      out.push([v.x / v.w, v.y / v.w, v.z / v.w, v.w]);
    }
    return Array.from({ length: (index ?? position).count }, (_, i) => out[index ? index.getX(i) : i]);
  };
  const own = corners(mesh), xs = own.map((c) => c[0]), ys = own.map((c) => c[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), wide = Math.max(...xs) - x0, high = Math.max(...ys) - y0;
  const draw = (points, depth) => {
    for (let i = 0; i + 2 < points.length; i += 3) {
      const [a, b, c] = points.slice(i, i + 3).map(([x, y, z, w]) => ({ x: (x - x0) / wide * n - .5, y: (y - y0) / high * n - .5, z, w }));
      const area = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
      if (Math.min(a.w, b.w, c.w) <= 0 || Math.abs(area) < 1e-9) continue;
      for (let y = Math.max(0, Math.ceil(Math.min(a.y, b.y, c.y))); y <= Math.min(n - 1, Math.max(a.y, b.y, c.y)); y++) {
        for (let x = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x))); x <= Math.min(n - 1, Math.max(a.x, b.x, c.x)); x++) {
          const u = ((b.x - x) * (c.y - y) - (c.x - x) * (b.y - y)) / area, v = ((c.x - x) * (a.y - y) - (a.x - x) * (c.y - y)) / area;
          if (u < 0 || v < 0 || u + v > 1) continue;
          depth[y * n + x] = Math.min(depth[y * n + x], u * a.z + v * b.z + (1 - u - v) * c.z);
        }
      }
    }
    return depth;
  };
  const target = draw(own, new Float32Array(n * n).fill(9)), front = new Float32Array(n * n).fill(9);
  for (const part of parts) if (part !== mesh && isShown(part) && !part.material.transparent) draw(corners(part), front);
  let all = 0, free = 0;
  target.forEach((z, i) => { if (z < 9) { all++; if (z < front[i]) free++; } });
  return free / all;
}
const isShown = (object) => { for (let o = object; o; o = o.parent) if (!o.visible) return false; return true; };
const chaseCamera = new T.PerspectiveCamera(64.5, 16 / 9, .1, 400);
chaseCamera.position.copy(CHASE);
chaseCamera.rotation.x = -.119;
const inItems = (kart, object) => { for (let o = object; o; o = o.parent) if (o === kart.userData.hubItems.group) return true; return false; };

// Where the only place that shows from both sides is narrower than the pad: an exhaust pipe,
// the wires of a basket, an axle, a rib and a rail.
const NARROW = { ringrunner: 6, 'shopping-cart': 6, windskiff: 10, 'bone-wyrm': 11, 'steam-sprint': 12 };

describe.each(CARS.map((c) => c.id))('items on %s', (id) => {
  const kart = makeKart(0, car(id), DRIVERS[0]);
  attachKartItems(kart, ALL);
  kart.updateMatrixWorld(true);
  const place = kartItemPlaces(kart).passenger, { group } = kart.userData.hubItems;

  it('are all there, in one group in the body, with sound numbers', () => {
    expect(kart.userData.body.children.filter((o) => o.name === 'hub-items')).toEqual([group]);
    expect(meshes(group).map((m) => m.name).sort()).toEqual([TRAIL, PUP, ANCHOR, ANCHOR].sort());
    for (const mesh of meshes(group)) {
      expect(mesh.matrixWorld.elements.every(Number.isFinite)).toBe(true);
      expect(mesh.matrixWorld.determinant()).toBeGreaterThan(0);
    }
  });

  it('keep the passenger above the road, clear of every driver and out of the wheels', () => {
    const radius = PASSENGER_RADIUS * place.size, height = PASSENGER_HEIGHT * place.size;
    // The bounds the place was found for are really those of both models.
    for (const passenger of [PUP, JAW]) {
      attachKartItems(kart, { ...ALL, passenger });
      kart.updateMatrixWorld(true);
      const points = worldPoints(named(kart, passenger)[0]);
      expect(Math.max(...points.map((p) => Math.hypot(p.x - place.x, p.z - place.z)))).toBeLessThan(radius + .005);
      expect(Math.max(...points.map((p) => p.y))).toBeLessThan(place.y + height);
      expect(Math.min(...points.map((p) => p.y))).toBeGreaterThan(.25);
    }
    const inside = (p) => Math.hypot(p.x - place.x, p.z - place.z) < radius && p.y > place.y && p.y < place.y + height;
    for (const person of DRIVERS) {
      const other = makeKart(0, car(id), person);
      // Upright, and leaning into a slide to either side.
      for (const slipAngle of [0, -.5, .5]) {
        animateKart(other, { speed: 40, s: 0, slipAngle, steer: Math.sign(slipAngle) }, { tier: 0 }, 1);
        other.userData.body.position.set(0, 0, 0);
        other.userData.body.rotation.set(0, 0, 0);
        other.updateMatrixWorld(true);
        expect(meshes(other.userData.driver).flatMap(worldPoints).filter(inside)).toEqual([]);
        expect(other.userData.wheels.flatMap(meshes).flatMap(worldPoints).filter(inside)).toEqual([]);
      }
      disposeKart(other);
    }
  });

  it('keep the passenger standing on the car, not in the air', () => {
    // Straight down from its feet, the car is right under a good part of the pad.
    let carried = 0;
    for (let i = 0; i < 24; i++) {
      const reach = .16 * place.size * Math.sqrt((i + .5) / 24), turn = i * 2.4;
      const foot = new T.Vector3(place.x + Math.cos(turn) * reach, place.y + .06, place.z + Math.sin(turn) * reach);
      ray.set(foot, new T.Vector3(0, -1, 0));
      const hit = ray.intersectObject(kart.userData.body, true).find((h) => !inItems(kart, h.object));
      if (hit && hit.distance < .13) carried++;
    }
    expect(carried).toBeGreaterThanOrEqual(NARROW[id] ?? 16);
  });

  it('leave the road ahead free and show the passenger to the player', () => {
    const top = place.y + PASSENGER_HEIGHT * place.size;
    // The road is seen below the horizon, which is as high as the camera. On the dumper the
    // passenger stands in front of the cab, which hides the road up to there anyway.
    expect((CHASE.y - top) / (CHASE.z - place.z)).toBeGreaterThan(id === 'quarry-dumper' ? .10 : .13);
    let seen = 0;
    for (let i = 0; i < 9; i++) {
      const at = new T.Vector3(place.x + (i % 3 - 1) * .09 * place.size, place.y + (.12 + .17 * Math.floor(i / 3)) * place.size, place.z);
      const hit = firstHit(kart, CHASE, at, .3);
      if (!hit || inItems(kart, hit.object)) seen++;
    }
    expect(seen).toBeGreaterThanOrEqual(3);
  });

  it('put an anchor on a surface that shows from behind and one that shows in the garage', () => {
    const plaques = named(kart, ANCHOR).map((mesh) => {
      const size = mesh.scale.x, normal = new T.Vector3(0, 0, 1).transformDirection(mesh.matrixWorld);
      return { mesh, size, normal, at: mesh.getWorldPosition(new T.Vector3()) };
    });
    for (const { at, normal, size } of plaques) {
      expect(at.y - size / 2).toBeGreaterThan(.1);
      // Its middle touches the car: the bodywork is within the plaque's own thickness.
      ray.set(at.clone().addScaledVector(normal, .03), normal.clone().negate());
      const under = ray.intersectObject(kart.userData.body, true).find((h) => !inItems(kart, h.object));
      const reach = [under?.distance ?? Infinity];
      // On wire or a narrow edge the middle may fall between two bars.
      for (let i = 0; i < 32; i++) {
        const p = at.clone().addScaledVector(normal, .03).add(new T.Vector3(Math.cos(i * 2.4), Math.sin(i * 2.4), 0)
          .multiplyScalar(size * .45 * Math.sqrt((i + .5) / 32)).applyQuaternion(plaques.find((q) => q.at === at).mesh.quaternion));
        ray.set(p, normal.clone().negate());
        reach.push(ray.intersectObject(kart.userData.body, true).find((h) => !inItems(kart, h.object))?.distance ?? Infinity);
      }
      expect(Math.min(...reach)).toBeLessThan(.03 + .095 * size + .012);
    }
    const shows = (eye) => plaques.some(({ at, normal, mesh }) => {
      const sight = new T.Vector3().subVectors(eye, at).normalize();
      const hit = firstHit(kart, eye, at, .1);
      return normal.dot(sight) > .24 && hit?.object === mesh;
    });
    expect(shows(CHASE)).toBe(true);
    expect(GARAGE.some(shows)).toBe(true);
  });

  it('show the passenger and an anchor where the player picks them, and still in the race', () => {
    const paddock = createPaddock();
    paddock.setGarage(true);
    for (const passenger of [PUP, JAW]) {
      paddock.preview(car(id), DRIVERS[0], { ...ALL, passenger });
      paddock.render({ render() {} }, 1, 1600, 900);
      const shown = paddock.scene.children.find((o) => o.userData.hubItems), parts = meshes(shown);
      shown.updateMatrixWorld(true);
      expect(shareShown(paddock.camera, named(shown, passenger)[0], parts)).toBeGreaterThan(.45);
      // One of the two anchors is there for this side of the car, not for the other.
      expect(Math.max(...named(shown, ANCHOR).map((m) => shareShown(paddock.camera, m, parts)))).toBeGreaterThan(.6);
      attachKartItems(kart, { ...ALL, passenger });
      kart.updateMatrixWorld(true);
      expect(shareShown(chaseCamera, named(kart, passenger)[0], meshes(kart))).toBeGreaterThan(.45);
    }
  });

  it('leave the number plate, the lamps and the exhausts to be seen from behind', () => {
    attachKartItems(kart, ALL);
    kart.updateMatrixWorld(true);
    const all = meshes(kart), bare = all.filter((m) => !inItems(kart, m));
    for (const part of bare) {
      const plate = part.userData.kartPlate, lamp = part.material === kart.userData.timingLamp;
      if (!plate && !lamp && part.name !== 'exhaust-hardware') continue;
      // Of what the car itself leaves to be seen.
      expect(shareShown(chaseCamera, part, all)).toBeGreaterThanOrEqual(shareShown(chaseCamera, part, bare) * (plate ? .98 : .85));
    }
  });
});

// How many edges of the wings go through the passenger in each frame of taking off.
function wingCuts(kart, pet) {
  const { wings, body } = kart.userData, frames = [], way = new T.Vector3();
  for (let f = 0; f < 45; f++) {
    animateKart(kart, { speed: 60, s: 0, flying: true, y: 0 }, { tier: 0, skyTier: 0 }, 1, 1 / 60);
    body.position.set(0, 0, 0);
    body.rotation.set(0, 0, 0);
    kart.updateMatrixWorld(true);
    const box = new T.Box3().setFromObject(pet);
    let cuts = 0;
    for (const wing of meshes(wings).filter(isShown)) {
      const points = worldPoints(wing), { index } = wing.geometry, corner = (i) => points[index ? index.getX(i) : i];
      for (let i = 0; i < (index ? index.count : points.length); i++) {
        const from = corner(i), to = corner(i % 3 === 2 ? i - 2 : i + 1), far = way.subVectors(to, from).length();
        if (far < 1e-5) continue;
        ray.set(from, way.normalize());
        ray.far = far;
        if (ray.ray.intersectsBox(box) && ray.intersectObject(pet, false).length) cuts++;
      }
    }
    frames.push(cuts);
  }
  ray.far = Infinity;
  return frames;
}

it('no flight wing stays in a passenger, and none cuts through one for more than a moment', () => {
  let winged = 0;
  for (const { id } of CARS) {
    const kart = makeKart(0, car(id), DRIVERS[0], false, { flightWings: true, player: true });
    if (kart.userData.wings) {
      winged++;
      attachKartItems(kart, { passenger: PUP });
      const cuts = wingCuts(kart, named(kart, PUP)[0]);
      expect([id, cuts.at(-1)]).toEqual([id, 0]);
      // Seven frames are a ninth of a second.
      expect([id, cuts.filter((n) => n > 0).length <= 7]).toEqual([id, true]);
    }
    disposeKart(kart);
  }
  expect(winged).toBeGreaterThan(10);
});

describe('wearing items', () => {
  it('leaves the kart as it was: its solid meshes, its driver and how the chase camera sees it', async () => {
    const plain = makeKart(0, car('barrage'), DRIVERS[0]), kart = makeKart(0, car('barrage'), DRIVERS[0]);
    const before = snapshot(kart), driver = new T.Box3().setFromObject(kart.userData.driver);
    attachKartItems(kart, ALL);
    drive(kart, 45);
    expect(kart.userData.solidMeshes.map((m) => m.uuid)).toEqual(before.solid);
    expect(new T.Box3().setFromObject(kart.userData.driver)).toEqual(driver);

    // Which rivals fade because they stand between the camera and the player's kart. The
    // module remembers a car's bounds, so each kart gets a fresh copy of it.
    const camera = new T.PerspectiveCamera();
    camera.position.copy(CHASE);
    const covers = async (player) => {
      vi.resetModules();
      const { kartIsFaded, releaseKartFade, updateRivalVisibility } = await import('../src/kart-visibility.js');
      const rival = makeKart(1, car('apex'), DRIVERS[1]), faded = [];
      for (let x = -4; x <= 4; x += .25) for (const z of [2.5, 4, 5.5]) {
        rival.position.set(x, 0, z);
        rival.updateMatrixWorld(true);
        updateRivalVisibility(camera, [player, rival], 0);
        faded.push(kartIsFaded(rival));
        releaseKartFade(rival);
      }
      disposeKart(rival);
      return faded;
    };
    const bare = await covers(plain);
    expect(new Set(bare).size).toBe(2);
    expect(await covers(kart)).toEqual(bare);

    attachKartItems(kart, null);
    expect(snapshot(kart)).toEqual(before);
    disposeKart(plain); disposeKart(kart);
  });

  it('twice makes no second copy, and other items take the place of the first', () => {
    const kart = makeKart(0, car('apex'), DRIVERS[0]);
    attachKartItems(kart, { passenger: PUP });
    const { group } = kart.userData.hubItems, [pup] = named(kart, PUP);
    attachKartItems(kart, { passenger: PUP, trail: 'unknown' });
    expect(kart.userData.hubItems.group).toBe(group);
    expect(meshes(group)).toEqual([pup]);
    attachKartItems(kart, { passenger: JAW, decal: ANCHOR });
    expect(group.parent).toBe(null);
    expect(kart.userData.body.children.filter((o) => o.name === 'hub-items').length).toBe(1);
    expect(named(kart, PUP).length).toBe(0);
    expect(named(kart, JAW).length).toBe(1);
    for (const nothing of [{}, undefined, { passenger: 'unknown' }]) {
      attachKartItems(kart, { decal: ANCHOR });
      attachKartItems(kart, nothing);
      expect(kart.userData.hubItems).toBe(undefined);
      expect(kart.userData.body.children.some((o) => o.name === 'hub-items')).toBe(false);
    }
    disposeKart(kart);
  });

  it('shares shapes and paints between karts and frees only what was made for one', () => {
    const one = makeKart(0, car('apex'), DRIVERS[0]), two = makeKart(0, car('geep'), DRIVERS[0]);
    attachKartItems(one, ALL); attachKartItems(two, ALL);
    const parts = (kart) => meshes(kart.userData.hubItems.group);
    const geometries = new Set([...parts(one), ...parts(two)].map((m) => m.geometry));
    expect(geometries.size).toBe(3);
    const freed = [];
    for (const shared of [...geometries, named(one, PUP)[0].material]) shared.addEventListener('dispose', () => freed.push('shared'));
    expect(named(one, PUP)[0].material).toBe(named(two, ANCHOR)[0].material);
    const [trail] = named(one, TRAIL), [other] = named(two, TRAIL);
    expect(trail.material).not.toBe(other.material);
    trail.material.addEventListener('dispose', () => freed.push('one'));
    other.material.addEventListener('dispose', () => freed.push('two'));
    // Another look on the trail for a moment, as a ghost or a fading kart gets, changes nothing.
    trail.material = new T.MeshBasicMaterial();
    disposeKartItems(one);
    disposeKartItems(one);
    expect(freed).toEqual(['one']);
    // Putting a kart away with its items still on frees the trail's paint too.
    disposeKart(two);
    expect(freed).toEqual(['one', 'two']);
    disposeKart(one);
    expect(freed).toEqual(['one', 'two']);
  });

  it('costs few triangles and draw calls', () => {
    const kart = makeKart(0, car('apex'), DRIVERS[0]);
    for (const [worn, triangles, draws] of [[{ passenger: PUP }, 900, 1], [{ passenger: JAW }, 700, 1],
      [{ decal: ANCHOR }, 900, 2], [{ trail: TRAIL }, 40, 1]]) {
      attachKartItems(kart, worn);
      const parts = meshes(kart.userData.hubItems.group);
      const total = parts.reduce((sum, m) => sum + (m.geometry.index ?? m.geometry.attributes.position).count / 3, 0);
      expect(parts.length).toBe(draws);
      expect(total).toBeLessThan(triangles);
    }
    disposeKart(kart);
  });
});

describe('the speed trail', () => {
  const kart = makeKart(0, car('apex'), DRIVERS[0]);
  attachKartItems(kart, { trail: TRAIL });
  const [trail] = named(kart, TRAIL), look = () => ({ length: trail.scale.z, opacity: trail.material.opacity });

  it('is hidden at rest, grows with speed and fades out when the kart stops or tumbles', () => {
    expect(trail.visible).toBe(false);
    drive(kart, 0);
    expect(trail.visible).toBe(false);
    drive(kart, 18, { still: true });
    const slow = look();
    expect(trail.visible).toBe(true);
    drive(kart, 45, { still: true });
    const fast = look();
    expect(slow.length).toBeLessThan(fast.length * .8);
    expect(slow.opacity).toBeLessThan(fast.opacity * .8);
    // It fades, it does not blink off.
    drive(kart, 0, { frames: 2 });
    expect(trail.visible).toBe(true);
    expect(look().opacity).toBeLessThan(fast.opacity);
    drive(kart, 0);
    expect(trail.visible).toBe(false);
  });

  it('is cut off in the first frame of a hit, a flip, a roll, a fall and a rescue', () => {
    for (const move of [{ stunRemaining: .6 }, { tumble: 1 }, { trickTime: .3 }, { rollTime: .3 }, { fall: { t: 0 } }, { rescues: 1 }]) {
      drive(kart, 45, { rescues: 0 });
      expect(trail.visible).toBe(true);
      // At full speed: what cuts it is the move, not a kart that slows down.
      drive(kart, 45, { rescues: 0, ...move, frames: 1 });
      expect([move, trail.visible]).toEqual([move, false]);
    }
    // After that it grows again as after a start.
    drive(kart, 45, { rescues: 1, frames: 3 });
    expect(trail.visible).toBe(true);
    expect(trail.material.opacity).toBeLessThan(.4);
    drive(kart, 45, { rescues: 1 });
    expect(trail.material.opacity).toBeGreaterThan(.6);
  });

  it('lies on the road while the kart slides through a banked bend, hops or leans', () => {
    const heading = .8, onRoad = new T.Vector3(), flat = new T.Quaternion();
    for (const { id } of CARS) {
      const other = makeKart(0, car(id), DRIVERS[0]);
      attachKartItems(other, { trail: TRAIL });
      other.rotation.order = 'YXZ';
      for (const bank of [0, .2]) for (const yaw of [0, -.5, .5]) for (const pitch of [0, .12]) for (const y of [0, .3]) {
        // The body leans with the force of the bend, which the road does not.
        const k = { speed: 45, s: 0, yaw, slipAngle: yaw, pitch, roadBank: bank, roll: bank + Math.sign(yaw) * .1, y,
          hopLift: y, suspension: -.05, steer: Math.sign(yaw) };
        // As placeModel in main.js puts a kart on the road; the body alone rises in a hop.
        other.position.set(30, 4, -20);
        other.rotation.set(pitch, heading - yaw, k.roll);
        animateKart(other, k, { tier: 0 }, 1);
        animateKartItems(other, k, 1, 0, true);
        other.updateMatrixWorld(true);
        flat.setFromEuler(new T.Euler(pitch, heading, bank, 'YXZ')).invert();
        const heights = worldPoints(named(other, TRAIL)[0]).map((p) => onRoad.set(p.x - 30, p.y - 4, p.z + 20).applyQuaternion(flat).y);
        const low = Math.min(...heights), high = Math.max(...heights);
        // Flat above the road, over its whole length, and as high up as the kart is.
        expect([id, k, low > y + .05, high < y + .25, high - low < .01]).toEqual([id, k, true, true, true]);
      }
      disposeKart(other);
    }
  });

  it('stays with the kart in flight, where the road below is tilted another way', () => {
    kart.rotation.order = 'YXZ';
    kart.rotation.set(.2, .8, .6);
    drive(kart, 45, { flying: true, yaw: .3, pitch: .2, roll: .6, roadBank: -.13 });
    kart.updateMatrixWorld(true);
    const ofKart = new T.Vector3(0, 1, 0).applyQuaternion(kart.getWorldQuaternion(new T.Quaternion()));
    const ofTrail = new T.Vector3(0, 1, 0).applyQuaternion(trail.getWorldQuaternion(new T.Quaternion()));
    expect(ofKart.angleTo(ofTrail)).toBeLessThan(.01);
  });

  it('stays low, short, thin and see-through, and ends before a dropped trap', () => {
    drive(kart, 60);
    expect(trail.material.transparent && !trail.material.depthWrite).toBe(true);
    expect(trail.material.opacity).toBeLessThan(.85);
    expect(trail.castShadow).toBe(false);
    for (const { id } of CARS) {
      const other = makeKart(0, car(id), DRIVERS[0]);
      attachKartItems(other, { trail: TRAIL });
      drive(other, 60);
      const box = new T.Box3().setFromPoints(worldPoints(named(other, TRAIL)[0]));
      expect(box.min.y).toBeGreaterThan(.05);
      expect(box.max.y).toBeLessThan(.25);
      expect(box.max.z - box.min.z).toBeLessThan(2.1);
      expect(box.max.z).toBeLessThan(3.75);
      expect(Math.max(-box.min.x, box.max.x)).toBeLessThan(1.25);
      disposeKart(other);
    }
  });

  it('holds still when the player asked for less motion', () => {
    const lengths = (still) => {
      drive(kart, 45, { frames: 400, still });
      const seen = new Set();
      for (let i = 0; i < 12; i++) {
        animateKartItems(kart, { speed: 45, s: 0 }, 20 + i * .037, 1 / 60, still);
        seen.add(trail.scale.z.toFixed(3));
      }
      return seen.size;
    };
    expect(lengths(false)).toBeGreaterThan(3);
    expect(lengths(true)).toBe(1);
  });

  it('has a color far from every projectile, item effect, boost, drift lamp and exhaust flame', () => {
    // How different two colors look (OKLab): .03 is hard to tell apart, 1 is black and white.
    const look = (hex) => {
      const { r, g, b } = new T.Color(`#${hex}`);
      const l = Math.cbrt(.4122 * r + .5363 * g + .0514 * b), m = Math.cbrt(.2119 * r + .6807 * g + .1074 * b);
      const s = Math.cbrt(.0883 * r + .2817 * g + .6300 * b);
      return new T.Vector3(.2105 * l + .7936 * m - .0041 * s, 1.978 * l - 2.4286 * m + .4506 * s, .0259 * l + .7828 * m - .8087 * s);
    };
    const own = look(TRAIL_COLOR.slice(1)), near = [];
    for (const file of ['gameplay', 'item-fx', 'race-fx', 'kart-exhaust', 'kart-art']) {
      const source = readFileSync(`src/${file}.js`, 'utf8');
      // The drift lamps are the only colors that kart-art.js adds to what the driver is told.
      const lines = file === 'kart-art' ? source.split('\n').filter((l) => /timingLamp|lampColor/.test(l)).join('\n') : source;
      const found = [...lines.matchAll(/(?:0x|#)([0-9a-f]{6})\b/gi)].map(([, hex]) => hex);
      expect(found.length).toBeGreaterThan(1);
      near.push(...found.filter((hex) => look(hex).distanceTo(own) < .15));
    }
    expect(near).toEqual([]);
  });
});

describe('the passenger', () => {
  it('bobs while driving, never sinks, and sits still at rest or with less motion', () => {
    const kart = makeKart(0, car('apex'), DRIVERS[0]);
    attachKartItems(kart, { passenger: PUP });
    const [pup] = named(kart, PUP), { y } = kartItemPlaces(kart).passenger;
    const heights = (speed, still) => Array.from({ length: 40 }, (_, i) => {
      animateKartItems(kart, { speed, s: 0, steer: 1 }, i / 30, 1 / 30, still);
      return pup.position.y;
    });
    const driving = heights(45, false);
    expect(Math.min(...driving)).toBeGreaterThanOrEqual(y);
    expect(Math.max(...driving)).toBeGreaterThan(y + .01);
    expect(new Set(heights(0, false))).toEqual(new Set([y]));
    expect(new Set(heights(45, true))).toEqual(new Set([y]));
    expect(pup.rotation.z).toBe(0);
    disposeKart(kart);
  });

  it('leans a little, to the side the driver leans to in a slide', () => {
    const kart = makeKart(0, car('apex'), DRIVERS[0]);
    attachKartItems(kart, { passenger: PUP });
    const [pup] = named(kart, PUP), lean = (pose) => {
      const k = { speed: 45, s: 0, ...pose };
      animateKart(kart, k, { tier: 0 }, 0);
      animateKartItems(kart, k, 0, 1 / 60);
      return pup.rotation.z;
    };
    for (const slipAngle of [-.3, .3]) {
      const angle = lean({ slipAngle });
      expect(Math.sign(angle)).toBe(Math.sign(kart.userData.driver.rotation.z));
      expect(Math.abs(angle)).toBeGreaterThan(.03);
      expect(Math.abs(angle)).toBeLessThan(.09);
    }
    // Steering alone tips it outward, by a few degrees at most.
    expect(lean({ steer: 1 })).toBeGreaterThan(.02);
    expect(lean({ steer: 1 })).toBeLessThan(.08);
    expect(lean({ steer: -1 })).toBeLessThan(-.02);
    expect(lean({})).toBeCloseTo(0);
    disposeKart(kart);
  });
});

describe('the garage kart', () => {
  const screen = { render() {} };
  const shown = (paddock) => paddock.scene.children.filter((o) => o.userData.body);

  it('shows worn items, and is only changed when they change', () => {
    const paddock = createPaddock();
    paddock.setGarage(true);
    paddock.preview(car('barrage'), DRIVERS[0]);
    const [kart] = shown(paddock);
    expect(kart.userData.hubItems).toBe(undefined);
    paddock.preview(car('barrage'), DRIVERS[0], { passenger: PUP });
    // Same car and driver: only the items are new.
    expect(shown(paddock)).toEqual([kart]);
    const { group } = kart.userData.hubItems;
    expect(named(kart, PUP).length).toBe(1);
    paddock.preview(car('barrage'), DRIVERS[0], { passenger: PUP, decal: null });
    expect(kart.userData.hubItems.group).toBe(group);
    paddock.preview(car('barrage'), DRIVERS[0], { passenger: JAW });
    expect(named(kart, JAW).length).toBe(1);
    paddock.preview(car('manta'), DRIVERS[0], { passenger: JAW });
    expect(shown(paddock).length).toBe(1);
    expect(shown(paddock)[0]).not.toBe(kart);
    expect(named(shown(paddock)[0], JAW).length).toBe(1);
    paddock.preview(car('manta'), DRIVERS[0]);
    expect(shown(paddock)[0].userData.hubItems).toBe(undefined);
  });

  it('shows the trail in the garage, where no kart ever moves, and not in the lobby', () => {
    const paddock = createPaddock();
    paddock.preview(car('apex'), DRIVERS[0], { trail: TRAIL });
    const [trail] = named(shown(paddock)[0], TRAIL);
    paddock.render(screen, 1, 1600, 900);
    expect(trail.visible).toBe(false);
    paddock.setGarage(true);
    paddock.render(screen, 2, 1600, 900);
    expect(trail.visible).toBe(true);
    const { length } = { length: trail.scale.z };
    paddock.render(screen, 2.05, 1600, 900);
    expect(trail.scale.z).toBe(length);
  });

  it('does not put them on the echo of the Space-Time Car', () => {
    const paddock = createPaddock();
    paddock.preview(car('spacetime'), DRIVERS[0], ALL);
    const karts = shown(paddock);
    expect(karts.length).toBe(2);
    expect(karts.map((kart) => !!kart.userData.hubItems)).toEqual([true, false]);
  });

  it('is framed the same with and without items', () => {
    const view = (id, worn) => {
      const paddock = createPaddock();
      paddock.setGarage(true);
      paddock.preview(car(id), DRIVERS[0], worn);
      paddock.render(screen, 1, 1600, 900);
      return [paddock.camera.position.toArray(), paddock.camera.quaternion.toArray(), paddock.camera.fov];
    };
    // Cars whose garage view is measured from the model, with a passenger on top or an anchor at the edge.
    for (const id of ['violet-marble', 'track-formula', 'ringrunner', 'windskiff']) expect(view(id, ALL)).toEqual(view(id));
  });
});

describe('a kart with items in a race', () => {
  it('can be animated with them through a whole lap of poses', () => {
    const kart = makeKart(0, car('geep'), DRIVERS[0], false, { flightWings: true, player: true });
    attachKartItems(kart, ALL);
    for (const pose of [{ speed: 0 }, { speed: 30, steer: -1 }, { speed: 52, slipAngle: .5, drifting: true }, { speed: 20, stunRemaining: .4 }]) {
      const k = { s: 0, x: 0, ...pose };
      animateKart(kart, k, { tier: 0 }, 1.5);
      animateKartItems(kart, k, 1.5, 1 / 60);
    }
    for (const mesh of meshes(kart.userData.hubItems.group)) {
      mesh.updateWorldMatrix(true, false);
      expect(mesh.matrixWorld.elements.every(Number.isFinite)).toBe(true);
    }
    // No items: the same call is allowed and does nothing.
    attachKartItems(kart, null);
    expect(() => animateKartItems(kart, { speed: 30 }, 1, 1 / 60)).not.toThrow();
    disposeKart(kart);
  });
});
