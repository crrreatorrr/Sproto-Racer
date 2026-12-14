"""Assemble art/spacetime-car.blend from the refined Tripo car (headless Blender).

Blender -b --python scripts/art/build-spacetime-car.py -- PROC_DIR/car.blend art/spacetime-car.blend

The refined mesh (refine-tripo.py --palette car) is a unit-length car with its nose on
+X, roles paint 0, trim 1, copper 2, glow 3. This script fits it to the stock kart:

- Blender axes are game x, -z, y, so the nose turns to +Y (the game's forward, -Z).
- One uniform scale puts the two wheel arches on the stock axles (game z -1.10 and
  1.03). The width is narrowed so the outboard stock wheels (inner face at x 0.83) clear
  the body sides.
- The seat cushion is set at the stock seat height, so the stock driver mount works.
- The Launch Coil above the rear deck is lowered to 55 % of its height, so it stays
  under the chase camera's line of sight.
- The coil's core and the Ridge Chronometer's dial glow (role 3). A dark hand on the
  dial is its own part and turns about the dial's axis.

Parts (collection "car"): body (roles 0-2), coil (the coil's glowing core), dial (the
chronometer face), hand, and low (the whole car, reduced, for distant rivals). Idle clip,
120 frames at 30 fps: the coil pulses twice, the hand turns once.
"""
import bpy, bmesh, sys, os, math
import numpy as np
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index('--') + 1:]
SRC, OUT = argv[0], os.path.abspath(argv[1])
PAINT, TRIM, COPPER, GLOW = 0, 1, 2, 3
REAR_AXLE, FRONT_AXLE = 1.03, -1.10   # game z
SEAT_TOP = 0.70                       # game y of the cushion (stock seat top is 0.72)
TIRE_INNER = 0.83                     # game x of the stock tyre's inner face
COIL_KEEP = 0.50
SQUASH = 0.80                         # height against length: the concept's seat back is tall
LOW_TRIANGLES = 2400

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30
with bpy.data.libraries.load(SRC, link=False) as (src, dst):
    dst.objects = [n for n in src.objects]
ob = [o for o in dst.objects if o.type == 'MESH'][0]
me = ob.data
col = bpy.data.collections.new('car'); scene.collection.children.link(col)

co = np.array([v.co[:] for v in me.vertices])
fc = np.array([p.center[:] for p in me.polygons])
fn = np.array([p.normal[:] for p in me.polygons])
role = np.array([p.material_index for p in me.polygons])
lo, hi = co.min(0), co.max(0)
print('SOURCE size', (hi - lo).round(3), 'tris', len(me.polygons))

# ---- find the arches (model axes: X length, Y width, Z up) ---------------------------
bottom = lo[2]
W = np.abs(co[:, 1]).max()
outer = co[np.abs(co[:, 1]) > W * 0.75]
edges = np.linspace(lo[0], hi[0], 81)
open_bins = []
for a, b in zip(edges[:-1], edges[1:]):
    s = outer[(outer[:, 0] >= a) & (outer[:, 0] < b)]
    open_bins.append(len(s) == 0 or s[:, 2].min() > bottom + 0.08)
runs, start = [], None
for i, o in enumerate(open_bins + [False]):
    if o and start is None:
        start = i
    if not o and start is not None:
        runs.append((edges[start], edges[i])); start = None
runs = [r for r in runs if r[1] - r[0] > 0.05 and r[0] > lo[0] + 0.02 and r[1] < hi[0] - 0.02]
print('ARCH runs', [(round(a, 3), round(b, 3)) for a, b in runs])
assert len(runs) == 2, 'expected two wheel arches'
rear_x, front_x = sorted((a + b) / 2 for a, b in runs)
arch_top = min(outer[(outer[:, 0] > a) & (outer[:, 0] < b)][:, 2].min() for a, b in runs)

# ---- coil and chronometer regions ----------------------------------------------------
deck = 0.05  # the rear deck's top; only the coil and its hoop rise above it
in_coil = (fc[:, 0] < (rear_x + front_x) / 2) & (fc[:, 2] > deck)
chrono_lo = front_x - 0.12
in_chrono = (fc[:, 0] > chrono_lo) & (np.abs(fc[:, 1]) < 0.11) & (fc[:, 2] > -0.07)
role[in_coil & (role == PAINT)] = GLOW
role[in_chrono & (role == PAINT)] = GLOW
for p, r in zip(me.polygons, role):
    p.material_index = int(r)
print('GLOW coil', int((in_coil & (role == GLOW)).sum()), 'chrono', int((in_chrono & (role == GLOW)).sum()))

# Lower the coil: every vertex above the deck at the back is pulled down toward it.
for v in me.vertices:
    if v.co.z > deck and v.co.x < (rear_x + front_x) / 2:
        v.co.z = deck + (v.co.z - deck) * COIL_KEEP

# ---- seat ----------------------------------------------------------------------------
# The cushion: the flat dark surface on the centre line ahead of the seat back, which
# is the step down from the rear deck. The footwell in front of it is lower still.
flat = (np.abs(fc[:, 1]) < 0.08) & (fn[:, 2] > 0.7)
cockpit = flat & (fc[:, 0] > rear_x + 0.15) & (fc[:, 0] < front_x - 0.2) & (fc[:, 2] < bottom + 0.6 * (deck - bottom))
seat_z = float(np.max(fc[cockpit, 2]))
cushion = fc[cockpit & (fc[:, 2] > seat_z - 0.01)]
seat_x = float(np.median(cushion[:, 0]))
print('SEAT model x', round(seat_x, 3), 'z', round(seat_z, 3))

# ---- place it on the stock chassis ---------------------------------------------------
s = (REAR_AXLE - FRONT_AXLE) / (front_x - rear_x)
sx = min(s, TIRE_INNER / W)          # width
# Blender after the turn: X = -model Y, Y = model X (nose +Y), Z = model Z.
# game z = -blender Y, so blender Y of the rear axle is -REAR_AXLE.
ty = -REAR_AXLE - rear_x * s
sz = s * SQUASH
tz = SEAT_TOP - seat_z * sz
M = Matrix.Translation((0, ty, tz)) @ Matrix.Diagonal((sx, s, sz, 1)) @ Matrix.Rotation(math.radians(90), 4, 'Z')
me.transform(M)
me.update()
print('FIT scale', round(s, 3), 'width scale', round(sx, 3))

# ---- parts ---------------------------------------------------------------------------
def put(o, name):
    o.name = name; o.data.name = name; col.objects.link(o); return o


def split(src, keep, name):
    part = src.copy(); part.data = src.data.copy()
    bm = bmesh.new(); bm.from_mesh(part.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not keep(f)], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(part.data); bm.free()
    return put(part, name)


mid_y = ty + ((rear_x + front_x) / 2) * s  # blender Y between the arches
body = split(ob, lambda f: f.material_index != GLOW, 'car.body')
coil = split(ob, lambda f: f.material_index == GLOW and f.calc_center_median().y < mid_y, 'car.coil')
dial = split(ob, lambda f: f.material_index == GLOW and f.calc_center_median().y > mid_y, 'car.dial')

# The dial: its centre, facing (+Y, forward) and radius.
dv = np.array([v.co[:] for v in dial.data.vertices])
dc = Vector(((dv[:, 0].min() + dv[:, 0].max()) / 2, dv[:, 1].max(), (dv[:, 2].min() + dv[:, 2].max()) / 2))
radius = min(dv[:, 0].max() - dv[:, 0].min(), dv[:, 2].max() - dv[:, 2].min()) / 2
print('DIAL centre', [round(c, 3) for c in dc], 'radius', round(radius, 3))

# The hand: a dark needle from the dial centre, pointing up, standing just proud of the
# face. Its origin is the dial centre so the clip turns it about the dial's axis.
hand_me = bpy.data.meshes.new('car.hand')
bm = bmesh.new()
res = bmesh.ops.create_cube(bm, size=1.0)
w, t, l = radius * 0.16, 0.02, radius * 0.78
bmesh.ops.transform(bm, matrix=Matrix.Translation((0, t / 2 + 0.004, l / 2 - w / 2)) @ Matrix.Diagonal((w, t, l, 1)), verts=res['verts'])
hub = bmesh.ops.create_cube(bm, size=1.0)
bmesh.ops.transform(bm, matrix=Matrix.Translation((0, t / 2 + 0.004, 0)) @ Matrix.Diagonal((w * 1.9, t * 1.2, w * 1.9, 1)), verts=hub['verts'])
bm.to_mesh(hand_me); bm.free()
for m in me.materials:
    hand_me.materials.append(m)
for p in hand_me.polygons:
    p.material_index = TRIM
hand = bpy.data.objects.new('car.hand', hand_me)
col.objects.link(hand)
hand.location = dc
hand.rotation_mode = 'XYZ'

# The distant build: the whole car, reduced.
low = ob.copy(); low.data = ob.data.copy(); put(low, 'car.low')
mod = low.modifiers.new('collapse', 'DECIMATE'); mod.decimate_type = 'COLLAPSE'
mod.ratio = LOW_TRIANGLES / len(low.data.polygons); mod.use_collapse_triangulate = True
bpy.context.view_layer.objects.active = low
with bpy.context.temp_override(object=low, active_object=low):
    bpy.ops.object.modifier_apply(modifier='collapse')

# ---- idle clip -------------------------------------------------------------------------
FRAMES = 120


def curves(o):
    act = o.animation_data.action
    if hasattr(act, 'fcurves'):
        return list(act.fcurves)
    return [c for layer in act.layers for strip in layer.strips for bag in strip.channelbags for c in bag.fcurves]


for f, v in zip([0, 30, 60, 90, 120], [0.6, 1.7, 0.6, 1.7, 0.6]):
    coil['glow'] = v; coil.keyframe_insert('["glow"]', frame=f)
for f, a in [(0, 0.0), (FRAMES, -2 * math.pi)]:   # clockwise, seen from the front
    hand.rotation_euler = (0, a, 0); hand.keyframe_insert('rotation_euler', frame=f)
for c in curves(hand):
    for k in c.keyframe_points:
        k.interpolation = 'LINEAR'
col['clip_frames'] = FRAMES

bpy.data.objects.remove(ob)
for o in col.objects:
    o.data.update()
    vs = [o.matrix_world @ v.co for v in o.data.vertices]
    lo3 = Vector([min(v[i] for v in vs) for i in range(3)]); hi3 = Vector([max(v[i] for v in vs) for i in range(3)])
    print('PART', o.name, 'tris', sum(len(p.vertices) - 2 for p in o.data.polygons),
          'game x', round(lo3.x, 3), round(hi3.x, 3), 'y', round(lo3.z, 3), round(hi3.z, 3), 'z', round(-hi3.y, 3), round(-lo3.y, 3))
print('ARCH top game y', round(tz + arch_top * sz, 3), 'seat game z', round(-(ty + seat_x * s), 3))
bpy.ops.wm.save_as_mainfile(filepath=OUT)
print('SAVED', OUT)
