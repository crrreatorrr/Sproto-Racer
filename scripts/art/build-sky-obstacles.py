"""Assemble art/sky-obstacles.blend from the refined Tripo meshes (headless Blender).

Blender -b --python scripts/art/build-sky-obstacles.py -- PROC_DIR art/sky-obstacles.blend

PROC_DIR holds NAME.blend files written by refine-tripo.py. Every model gets a collection
named after it, with one object per part ("fan.blade", "fan.hub"). Frames, Blender axes:
X across the lane, +Y along the lane (the way a pilot flies), Z up. That is game x, -z, y.

Each part is fitted to the unit box (+-0.5 on every axis) that the game scales to the
part's collision box, so a model can never poke out of what it hits with. Debris is fitted
inside the sphere of radius 0.5 instead, so its tumble stays inside its cube.

Each collection's "clip_frames" is the length of its looping idle clip at 30 fps. A
keyed "glow" property drives the brightness of the model's glowing faces; keyed
rotation turns a part about its origin.
"""
import bpy, bmesh, sys, os, math
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index('--') + 1:]
PROC, OUT = argv[0], os.path.abspath(argv[1])
GLOW = 3  # role index of glowing faces (see refine-tripo.py)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30


def load(name):
    with bpy.data.libraries.load(os.path.join(PROC, name + '.blend'), link=False) as (src, dst):
        dst.objects = [name]
    ob = dst.objects[0]
    ob.data = ob.data.copy()
    return ob


def collection(name):
    col = bpy.data.collections.new(name)
    scene.collection.children.link(col)
    return col


def put(col, ob, name):
    ob.name = name
    ob.data.name = name
    col.objects.link(ob)
    return ob


def rotz(ob, deg):
    ob.data.transform(Matrix.Rotation(math.radians(deg), 4, 'Z'))


def bounds(ob):
    vs = [v.co for v in ob.data.vertices]
    lo = Vector([min(v[i] for v in vs) for i in range(3)])
    hi = Vector([max(v[i] for v in vs) for i in range(3)])
    return lo, hi


def fit_box(ob):
    """Stretch to exactly the unit box, centred on the origin."""
    lo, hi = bounds(ob)
    size = hi - lo
    ob.data.transform(Matrix.Diagonal((1 / size.x, 1 / size.y, 1 / size.z, 1)) @ Matrix.Translation(-(lo + hi) / 2))


def fit_sphere(ob):
    lo, hi = bounds(ob)
    ob.data.transform(Matrix.Translation(-(lo + hi) / 2))
    r = max(v.co.length for v in ob.data.vertices)
    ob.data.transform(Matrix.Scale(0.5 / r, 4))


def mirror_x(ob):
    ob.data.transform(Matrix.Diagonal((-1, 1, 1, 1)))
    ob.data.flip_normals()


def split(ob, keep, name, col):
    """A copy of `ob` holding only the faces for which keep(centre, face) is true."""
    part = ob.copy(); part.data = ob.data.copy()
    bm = bmesh.new(); bm.from_mesh(part.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not keep(f.calc_center_median(), f)], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(part.data); bm.free()
    return put(col, part, name)


def glow_centre(ob):
    pts = [f.center for f in ob.data.polygons if f.material_index == GLOW]
    return sum(pts, Vector()) / len(pts) if pts else None


def add_box(ob, lo, hi, role):
    """A plain box (solid panel) added to the mesh in the given role."""
    bm = bmesh.new(); bm.from_mesh(ob.data)
    res = bmesh.ops.create_cube(bm, size=1.0)
    centre, size = (Vector(lo) + Vector(hi)) / 2, Vector(hi) - Vector(lo)
    bmesh.ops.transform(bm, matrix=Matrix.Translation(centre) @ Matrix.Diagonal((*size, 1)), verts=res['verts'])
    shade = bm.faces.layers.float.get('shade')
    for f in {f for v in res['verts'] for f in v.link_faces}:
        f.material_index = role
        f.smooth = False
        if shade:
            f[shade] = 1.0
    bm.to_mesh(ob.data); bm.free()


# ---- clips ----------------------------------------------------------------------------
def key_glow(ob, frames, values, constant=False):
    """Keys ob["glow"] at the given frames. The game multiplies glowing faces by it."""
    for f, v in zip(frames, values):
        ob['glow'] = v
        ob.keyframe_insert('["glow"]', frame=f)
    set_interp(ob, 'CONSTANT' if constant else 'BEZIER')


def set_interp(ob, mode):
    act = ob.animation_data.action
    curves = []
    if hasattr(act, 'fcurves'):
        curves = list(act.fcurves)
    else:  # Blender 5 layered actions
        for layer in act.layers:
            for strip in layer.strips:
                for bag in strip.channelbags:
                    curves += list(bag.fcurves)
    for fc in curves:
        for k in fc.keyframe_points:
            k.interpolation = mode


def pulse(ob, period, lo=0.55, hi=1.5):
    key_glow(ob, [0, period // 2, period], [lo, hi, lo])


def blink(ob, period, lo=0.25, hi=1.8):
    key_glow(ob, [0, period // 2, period], [hi, lo, hi], constant=True)


def clip(col, frames):
    col['clip_frames'] = frames


# ---- models ---------------------------------------------------------------------------
# Pylon: a tall square column, already upright.
col = collection('pylon')
pylon = put(col, load('pylon'), 'pylon.body')
fit_box(pylon)
pulse(pylon, 72)
clip(col, 72)

# Squeeze wall: the framed panel faces the pilot.
col = collection('squeeze')
wall = put(col, load('squeeze'), 'squeeze.body')
rotz(wall, -90)
fit_box(wall)
pulse(wall, 54)
clip(col, 54)

# Sweeper: the long axis across the lane (the upright variant is turned in the game).
col = collection('sweeper')
beam = put(col, load('sweeper'), 'sweeper.body')
rotz(beam, 90)
fit_box(beam)
pulse(beam, 36, 0.7, 1.8)
clip(col, 36)

# Shutter door: leading-edge post (the one with lights) on +X, the gap side of the left
# door. The generator cut the slats into separate bars; a backing panel makes it read as
# the solid wall it is to the collision test.
col = collection('shutter')
door = put(col, load('shutter'), 'shutter.body')
rotz(door, -90)
fit_box(door)
if glow_centre(door).x < 0:
    mirror_x(door)
add_box(door, (-0.46, -0.10, -0.44), (0.36, 0.10, 0.42), 1)
fit_box(door)
blink(door, 24)
clip(col, 24)

# Fan gate: hub and one blade. Blade along +X from the hub centre, width along Z.
col = collection('fan')
fan = load('fan')
rotz(fan, -90)
centre = None
ring = [f for f in fan.data.polygons if f.material_index == GLOW]
lo, hi = bounds(fan)
# The hub ring is the glow nearest the middle of the model.
mid = (lo + hi) / 2
ring = sorted(ring, key=lambda f: (Vector((f.center.x, 0, f.center.z)) - Vector((mid.x, 0, mid.z))).length)
ring = ring[:max(8, len(ring) // 2)]
centre = sum((f.center for f in ring), Vector()) / len(ring)
fan.data.transform(Matrix.Translation(Vector((-centre.x, 0, -centre.z))))
ring_r = max(math.hypot(f.center.x, f.center.z) for f in ring)
cut = ring_r * 1.45
scene.collection.objects.link(fan)
angles = [math.atan2(f.center.z, f.center.x) for f in fan.data.polygons if math.hypot(f.center.x, f.center.z) > cut * 2]
# The blade that points most nearly straight up.
up = max(angles, key=lambda a: math.cos(a - math.pi / 2))
bins = [a for a in angles if math.cos(a - up) > 0.9]
up = math.atan2(sum(math.sin(a) for a in bins), sum(math.cos(a) for a in bins))


def in_blade(c, f):
    r = math.hypot(c.x, c.z)
    return r >= cut and math.cos(math.atan2(c.z, c.x) - up) > math.cos(math.radians(40))


blade = split(fan, in_blade, 'fan.blade', col)
# About +Y a point at angle a (atan2(z, x)) moves to angle a - up: the blade lands on +X.
blade.data.transform(Matrix.Rotation(up, 4, 'Y'))
hub = split(fan, lambda c, f: math.hypot(c.x, c.z) < cut, 'fan.hub', col)
bpy.data.objects.remove(fan)
fit_box(blade)
# The hub turns with the blades about the lane axis: keep it inside the circle of radius 0.5.
r = max(math.hypot(v.co.x, v.co.z) for v in hub.data.vertices)
lo, hi = bounds(hub)
hub.data.transform(Matrix.Diagonal((0.5 / r, 1 / (hi.y - lo.y), 0.5 / r, 1)) @ Matrix.Translation(Vector((0, -(lo.y + hi.y) / 2, 0))))
pulse(hub, 45, 0.6, 1.7)
clip(col, 45)

# Drifting debris: inside the sphere of radius 0.5, tumbling one full turn on two axes.
col = collection('debris')
rock = put(col, load('debris'), 'debris.rock')
fit_sphere(rock)
rock.rotation_mode = 'XYZ'
for frame, turn in ((0, 0.0), (270, 2 * math.pi)):
    rock.rotation_euler = (turn, 0, turn)
    rock.keyframe_insert('rotation_euler', frame=frame)
set_interp(rock, 'LINEAR')
clip(col, 270)

# Split plate: one section of the plate (long axis across the lane) and a post cut from
# the top 12 m of the 28 m pylon.
col = collection('split')
plate = put(col, load('split'), 'split.plate')
rotz(plate, 90)
fit_box(plate)
post = load('pylon')
fit_box(post)
scene.collection.objects.link(post)
part = split(post, lambda c, f: c.z > 0.5 - 12 / 28, 'split.post', col)
bpy.data.objects.remove(post)
fit_box(part)
pulse(plate, 60)
clip(col, 60)

# Catapult arch and the Sky Gate barrier both face the pilot.
col = collection('arch')
arch = put(col, load('arch'), 'arch.body')
rotz(arch, -90)
fit_box(arch)
pulse(arch, 30, 0.6, 1.9)
clip(col, 30)

col = collection('barrier')
bar = put(col, load('barrier'), 'barrier.body')
rotz(bar, -90)
fit_box(bar)
blink(bar, 21)
clip(col, 21)

for ob in scene.objects:
    lo, hi = bounds(ob)
    print('PART', ob.name, len(ob.data.polygons), 'tris', tuple(round(v, 3) for v in lo), tuple(round(v, 3) for v in hi))
scene.frame_start, scene.frame_end = 0, 270
bpy.ops.wm.save_as_mainfile(filepath=OUT)
