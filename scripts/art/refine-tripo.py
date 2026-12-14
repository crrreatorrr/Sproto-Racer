"""Clean a Tripo H3.1 GLB into a flat-coloured, game-budget mesh (headless Blender).

Blender -b --python scripts/art/refine-tripo.py -- RAW.glb OUT.blend NAME --budget 1500
  [--palette obstacle|car] [--rot 0,0,-90] [--min-part 0.002] [--planar 4]

1. Joins the import, merges split seams and drops loose islands smaller than --min-part of
   the largest island's face count.
2. Turns it by --rot (degrees about Blender X,Y,Z; H3.1 meshes face +X).
3. Reads Tripo's base-colour texture under every face and snaps it to the palette. Each
   palette entry becomes one material slot ("role"), and a face attribute "shade" keeps how
   much lighter or darker than its role the face was painted (inset panels, grooves).
4. Planar decimation that never crosses a role boundary, then collapse decimation down to
   --budget triangles, then a role clean-up pass.
5. Centres the mesh on its bounding box. Scaling to the game's boxes happens later, in the
   build scripts, because each model has its own envelope.

The texture and UVs are dropped: the game draws these models with vertex colours.
"""
import bpy, bmesh, sys, os, math, argparse, colorsys
import numpy as np
from mathutils import Vector, Matrix, Euler

argv = sys.argv[sys.argv.index('--') + 1:]
p = argparse.ArgumentParser()
p.add_argument('raw'); p.add_argument('out'); p.add_argument('name')
p.add_argument('--budget', type=int, required=True)
p.add_argument('--palette', default='obstacle')
p.add_argument('--rot', default='0,0,0')
p.add_argument('--min-part', type=float, default=0.002)
p.add_argument('--planar', type=float, default=4.0, help='planar decimation angle, degrees')
p.add_argument('--smooth', type=float, default=35.0, help='edges sharper than this stay hard, degrees')
a = p.parse_args(argv)

# Obstacles: roles the game recolours per circuit theme. Car: the car's own paint.
PALETTES = {
    'obstacle': [('primary', (0.94, 0.94, 0.94)), ('secondary', (0.70, 0.72, 0.74)),
                 ('dark', (0.20, 0.23, 0.26)), ('glow', (0.19, 0.88, 0.94))],
    'car': [('paint', (0x7e / 255, 0xf0 / 255, 0xe4 / 255)), ('trim', (0x10 / 255, 0x28 / 255, 0x2c / 255)),
            ('copper', (0.82, 0.47, 0.25)), ('glow', (0.38, 0.93, 1.0))],
}
palette = PALETTES[a.palette]


def classify(rgb):
    """Palette role of each sRGB face colour (N x 3 array)."""
    r, g, b = rgb[:, 0], rgb[:, 1], rgb[:, 2]
    mx, mn = rgb.max(1), rgb.min(1)
    v = mx
    s = np.where(mx > 1e-6, (mx - mn) / np.maximum(mx, 1e-6), 0)
    d = np.maximum(mx - mn, 1e-6)
    h = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) / 6
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    if a.palette == 'obstacle':
        role = np.where(lum > 0.70, 0, np.where(lum > 0.40, 1, 2))
        return np.where((s > 0.38) & (h > 0.44) & (h < 0.6) & (v > 0.45), 3, role).astype(np.int32)
    # Car: copper is the only warm colour; glow is a brighter, bluer cyan than the mint paint.
    role = np.where(lum < 0.33, 1, 0)
    role = np.where((s > 0.3) & (h > 0.51) & (h < 0.6) & (v > 0.8), 3, role)
    return np.where((s > 0.3) & ((h < 0.12) | (h > 0.92)), 2, role).astype(np.int32)


def srgb(img):
    """H x W x 3 sRGB array of an image."""
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)[:, :, :3]
    if img.colorspace_settings.name != 'sRGB':  # pixels come back linear only for linear images
        px = np.where(px <= 0.0031308, px * 12.92, 1.055 * np.power(np.clip(px, 0, 1), 1 / 2.4) - 0.055)
    return px


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=os.path.abspath(a.raw))
meshes = [o for o in scene.objects if o.type == 'MESH']
for o in meshes:
    mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
bpy.ops.object.select_all(action='DESELECT')
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1:
    bpy.ops.object.join()
ob = bpy.context.view_layer.objects.active
for o in list(scene.objects):
    if o != ob:
        bpy.data.objects.remove(o)
ob.name = a.name
rot = [math.radians(float(v)) for v in a.rot.split(',')]
ob.matrix_world = Euler(rot, 'XYZ').to_matrix().to_4x4() @ ob.matrix_world
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
# The generator's 1.4M triangles are far more than the colour read needs. A first, gentle
# collapse pass (UVs follow it) keeps the per-face steps below quick.
raw_tris = sum(len(f.vertices) - 2 for f in ob.data.polygons)
# Weld the UV seams first (UVs live on face corners and survive). A collapse across an
# unwelded seam tears the surface into spikes.
bm = bmesh.new(); bm.from_mesh(ob.data)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4 * max(ob.dimensions))
bm.to_mesh(ob.data); bm.free()
if raw_tris > 480000:
    mod = ob.modifiers.new('pre', 'DECIMATE')
    mod.decimate_type = 'COLLAPSE'
    mod.ratio = 480000 / raw_tris
    bpy.ops.object.modifier_apply(modifier='pre')

# ---- colour per face, from the base-colour texture ------------------------------------
mat = ob.data.materials[0]
tex = None
bsdf = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
link = bsdf.inputs['Base Color'].links
node = link[0].from_node if link else None
while node is not None and node.type != 'TEX_IMAGE':
    ins = [i for i in node.inputs if i.links]
    node = ins[0].links[0].from_node if ins else None
tex = node.image
pix = srgb(tex)
H, W = pix.shape[:2]

me = ob.data
uv = np.empty(len(me.loops) * 2, dtype=np.float32)
me.uv_layers.active.data.foreach_get('uv', uv)
uv = uv.reshape(-1, 2)
tri_count0 = raw_tris


def sample(u, v):
    x = np.clip((u % 1.0) * W, 0, W - 1).astype(int)
    y = np.clip((v % 1.0) * H, 0, H - 1).astype(int)
    return pix[y, x]


face_rgb = np.zeros((len(me.polygons), 3), dtype=np.float32)
starts = np.empty(len(me.polygons), dtype=np.int64); me.polygons.foreach_get('loop_start', starts)
totals = np.empty(len(me.polygons), dtype=np.int64); me.polygons.foreach_get('loop_total', totals)
# Corners pulled 30% toward the centre, plus the centre: avoids bleeding across UV island edges.
for k in range(3):
    idx = starts + np.minimum(k, totals - 1)
    centre = np.zeros((len(starts), 2), dtype=np.float32)
    for j in range(3):
        centre += uv[starts + np.minimum(j, totals - 1)]
    centre /= 3
    pt = uv[idx] * 0.7 + centre * 0.3
    face_rgb += sample(pt[:, 0], pt[:, 1])
    if k == 0:
        face_rgb += sample(centre[:, 0], centre[:, 1])
face_rgb /= 4
roles = classify(face_rgb)
lum = face_rgb @ np.array([0.299, 0.587, 0.114], dtype=np.float32)
base_lum = np.array([sum(c[i] * w for i, w in enumerate((0.299, 0.587, 0.114))) for _, c in palette], dtype=np.float32)
shade = np.clip(lum / np.maximum(base_lum[roles], 0.05), 0.75, 1.2).astype(np.float32)

me.materials.clear()
for role, rgb in palette:
    m = bpy.data.materials.get('role.' + role) or bpy.data.materials.new('role.' + role)
    m.diffuse_color = (*rgb, 1)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*[c ** 2.2 for c in rgb], 1)
    if role == 'glow':
        b.inputs['Emission Color'].default_value = (*[c ** 2.2 for c in rgb], 1)
        b.inputs['Emission Strength'].default_value = 2.0
    me.materials.append(m)
me.polygons.foreach_set('material_index', roles)
attr = me.attributes.new('shade', 'FLOAT', 'FACE')
attr.data.foreach_set('value', shade)
while me.uv_layers:
    me.uv_layers.remove(me.uv_layers[0])
for name in [c.name for c in me.color_attributes]:
    me.color_attributes.remove(me.color_attributes[name])
bpy.data.images.remove(tex)
bpy.data.materials.remove(mat)

# ---- clean ----------------------------------------------------------------------------
bm = bmesh.new(); bm.from_mesh(me)
bm.faces.ensure_lookup_table()
# Loose islands smaller than --min-part of the largest one are crumbs from the generator.
seen, islands = set(), []
for f in bm.faces:
    if f.index in seen:
        continue
    stack, island = [f], []
    seen.add(f.index)
    while stack:
        g = stack.pop(); island.append(g)
        for e in g.edges:
            for h in e.link_faces:
                if h.index not in seen:
                    seen.add(h.index); stack.append(h)
    islands.append(island)
biggest = max(len(i) for i in islands)
crumbs = [f for i in islands if len(i) < biggest * a.min_part for f in i]
bmesh.ops.delete(bm, geom=crumbs, context='FACES')
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
print('ISLANDS', len(islands), 'dropped', sum(1 for i in islands if len(i) < biggest * a.min_part))
bm.to_mesh(me); bm.free()


def tris():
    return sum(len(f.vertices) - 2 for f in ob.data.polygons)


# ---- decimate -------------------------------------------------------------------------
# --planar 0 skips this: on a large flat plate it builds huge n-gons that take minutes to cut.
if a.planar > 0:
    mod = ob.modifiers.new('planar', 'DECIMATE')
    mod.decimate_type = 'DISSOLVE'
    mod.angle_limit = math.radians(a.planar)
    mod.delimit = {'MATERIAL'}
    bpy.ops.object.modifier_apply(modifier='planar')
mod = ob.modifiers.new('tri', 'TRIANGULATE')
bpy.ops.object.modifier_apply(modifier='tri')
after_planar = tris()
# Collapse can stop short on torn generator geometry, so repeat until on budget.
for _ in range(6):
    if tris() <= a.budget:
        break
    mod = ob.modifiers.new('collapse', 'DECIMATE')
    mod.decimate_type = 'COLLAPSE'
    mod.ratio = a.budget / tris()
    mod.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier='collapse')

# A face whose three neighbours all share another role is decimation debris: give it theirs.
bm = bmesh.new(); bm.from_mesh(ob.data)
for _ in range(2):
    for f in bm.faces:
        near = [h.material_index for e in f.edges for h in e.link_faces if h is not f]
        if len(near) >= 3 and all(n == near[0] for n in near) and near[0] != f.material_index:
            f.material_index = near[0]
bm.to_mesh(ob.data); bm.free()

# Panels stay smooth across the small bends decimation leaves; real edges stay sharp.
for f in ob.data.polygons:
    f.use_smooth = True
bm = bmesh.new(); bm.from_mesh(ob.data)
for e in bm.edges:
    lf = e.link_faces
    e.smooth = len(lf) == 2 and lf[0].material_index == lf[1].material_index and lf[0].normal.angle(lf[1].normal, 0) < math.radians(a.smooth)
bm.to_mesh(ob.data); bm.free()

# Centre on the bounding box.
lo = Vector([min(v.co[i] for v in ob.data.vertices) for i in range(3)])
hi = Vector([max(v.co[i] for v in ob.data.vertices) for i in range(3)])
ob.data.transform(Matrix.Translation(-(lo + hi) / 2))
counts = np.bincount([f.material_index for f in ob.data.polygons], minlength=len(palette))
print('REFINED', a.name, 'raw', tri_count0, 'planar', after_planar, 'final', tris(),
      'size', tuple(round(x, 3) for x in (hi - lo)),
      'roles', {palette[i][0]: int(c) for i, c in enumerate(counts)})
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(a.out))
