"""Export a model .blend to the game's packed mesh JSON, and a GLB copy beside the .blend.

Blender -b art/sky-obstacles.blend --python scripts/art/export-model-meshes.py -- src/assets/sky-obstacle-meshes.json

Each collection is a model and each mesh object in it a part named after the dot
("fan.blade" is part "blade" of model "fan"). Blender's Z-up becomes the game's Y-up.

Per part: "vertices", "data" and "extent", and "origin" (game axes) for a part whose
object is not at the world origin: the part's mesh is relative to it, and its clip turns
it about it. "data" packs, as in circuit-meshes.json,
Int16 positions (scaled to +-extent), Int8 normals, Uint8 colours and Uint16 indices.
The colour is not paint but a role: red is the face's shade x 128 (1.0 is the role's own
colour), green is the role index x 64. The game picks each role's colour (a circuit's theme,
or a car's paint), and faces of role 3 glow.

Per model: "clip", the looping idle clip, with "frames" at 30 fps and "tracks". A track is
{"part", "path", "values"} with one value (glow) or a quaternion x,y,z,w (game axes) per
frame from 0 to frames inclusive.
"""
import base64, json, struct, sys, os
from pathlib import Path
import bpy
from mathutils import Quaternion

out = Path(sys.argv[sys.argv.index('--') + 1:][0])
scene = bpy.context.scene


def to_game(v):
    return v[0], v[2], -v[1]


def export_mesh(obj):
    mesh = obj.data
    mesh.calc_loop_triangles()
    shade = mesh.attributes.get('shade')
    coords = [to_game(v.co) for v in mesh.vertices]
    extent = [max(1e-6, max(abs(c[i]) for c in coords)) for i in range(3)]
    extent = [round(e * 1.0001, 6) for e in extent]
    vertices, indices = {}, []
    for tri in mesh.loop_triangles:
        face = mesh.polygons[tri.polygon_index]
        s = shade.data[tri.polygon_index].value if shade else 1.0
        colour = (max(0, min(255, round(s * 128))), face.material_index * 64, 0)
        for corner in tri.loops:
            c = coords[mesh.loops[corner].vertex_index]
            p = tuple(round(c[i] / extent[i] * 32767) for i in range(3))
            n = tuple(round(x * 127) for x in to_game(mesh.corner_normals[corner].vector))
            indices.append(vertices.setdefault((p, n, colour), len(vertices)))
    if len(vertices) > 65535:
        raise ValueError(f'{obj.name} has too many vertices for 16-bit indices')
    data = (b''.join(struct.pack('<3h', *p) for p, _, _ in vertices)
            + b''.join(struct.pack('3b', *n) for _, n, _ in vertices)
            + b''.join(bytes(c) for _, _, c in vertices)
            + struct.pack(f'<{len(indices)}H', *indices))
    part = {'vertices': len(vertices), 'extent': extent, 'data': base64.b64encode(data).decode()}
    origin = to_game(obj.matrix_world.translation)
    if any(abs(c) > 1e-6 for c in origin):
        part['origin'] = [round(c, 5) for c in origin]
    return part


def animated(obj, path):
    act = obj.animation_data and obj.animation_data.action
    if not act:
        return False
    curves = list(getattr(act, 'fcurves', []))
    for layer in getattr(act, 'layers', []):
        for strip in layer.strips:
            for bag in strip.channelbags:
                curves += list(bag.fcurves)
    return any(fc.data_path == path for fc in curves)


def export_clip(col, parts):
    frames = int(col.get('clip_frames', 0))
    if not frames:
        return None
    tracks = []
    for obj, name in parts:
        if animated(obj, '["glow"]'):
            values = []
            for f in range(frames + 1):
                scene.frame_set(f)
                values.append(round(float(obj['glow']), 4))
            tracks.append({'part': name, 'path': 'glow', 'values': values})
        if animated(obj, 'rotation_euler') or animated(obj, 'rotation_quaternion'):
            values = []
            for f in range(frames + 1):
                scene.frame_set(f)
                q = obj.matrix_basis.to_quaternion()
                # Same rotation in game axes: (x, y, z) -> (x, z, -y).
                values += [round(q.x, 5), round(q.z, 5), round(-q.y, 5), round(q.w, 5)]
            tracks.append({'part': name, 'path': 'quaternion', 'values': values})
    scene.frame_set(0)
    return {'frames': frames, 'fps': scene.render.fps, 'tracks': tracks}


models = {}
for col in sorted(scene.collection.children, key=lambda c: c.name):
    parts = [(o, o.name.split('.', 1)[1]) for o in sorted(col.objects, key=lambda o: o.name) if o.type == 'MESH']
    if not parts:
        continue
    scene.frame_set(0)
    model = {'parts': {name: export_mesh(o) for o, name in parts}}
    clip = export_clip(col, parts)
    if clip:
        model['clip'] = clip
    models[col.name] = model
    print('MODEL', col.name, {name: len(o.data.polygons) for o, name in parts}, 'clip', clip and clip['frames'])

out.write_text(json.dumps(models, separators=(',', ':')) + '\n')
print('WROTE', out, out.stat().st_size // 1024, 'KB')

# The GLB keeps the meshes, role colours as vertex colours and the rotation clips, for
# viewing in other tools. The game reads the JSON.
source = Path(bpy.data.filepath)
glb = source.parent / 'models' / (source.stem + '.glb')
glb.parent.mkdir(exist_ok=True)
for obj in scene.objects:
    if obj.type == 'MESH' and 'Col' not in obj.data.color_attributes:
        mesh = obj.data
        attr = mesh.color_attributes.new('Col', 'BYTE_COLOR', 'CORNER')
        for poly in mesh.polygons:
            rgb = mesh.materials[poly.material_index].diffuse_color if mesh.materials else (1, 1, 1, 1)
            for li in poly.loop_indices:
                attr.data[li].color = rgb
bpy.ops.export_scene.gltf(filepath=str(glb), export_format='GLB', export_animations=True, export_apply=True)
print('WROTE', glb, glb.stat().st_size // 1024, 'KB')
