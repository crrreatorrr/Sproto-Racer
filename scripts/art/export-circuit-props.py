"""Run Blender with -b art/circuit-props.blend -P scripts/art/export-circuit-props.py."""
import base64
import json
import struct
from pathlib import Path

import bpy

# Preserve Blender's local origin and convert Z-up to the game's Y-up frame.
# Gallery placement in the .blend is for artists only.
def to_game(vector):
    return vector.x, vector.z, -vector.y

def export_mesh(obj):
    mesh = obj.data
    mesh.calc_loop_triangles()
    colors = mesh.color_attributes["Paint"]
    vertices = {}
    indices = []
    for triangle in mesh.loop_triangles:
        for corner in triangle.loops:
            vertex = mesh.loops[corner].vertex_index
            coord = to_game(mesh.vertices[vertex].co)
            if max(map(abs, coord)) > .50001:
                raise ValueError(f"{obj.name} exceeds its unit placement envelope")
            p = tuple(round(value * 32766) for value in coord)
            n = tuple(round(value * 127) for value in to_game(mesh.corner_normals[corner].vector))
            source = colors.data[vertex if colors.domain == "POINT" else corner].color
            c = tuple(round(max(0, min(1, value)) * 255) for value in source[:3])
            packed = (p, n, c)
            indices.append(vertices.setdefault(packed, len(vertices)))
    positions = b"".join(struct.pack("<3h", *p) for p, _, _ in vertices)
    normals = b"".join(struct.pack("3b", *n) for _, n, _ in vertices)
    colors = b"".join(bytes(c) for _, _, c in vertices)
    faces = struct.pack(f"<{len(indices)}H", *indices)
    return {"vertices": len(vertices), "data": base64.b64encode(positions + normals + colors + faces).decode()}

source = Path(bpy.data.filepath)
geometry = {obj.name: export_mesh(obj) for obj in sorted(bpy.data.objects, key=lambda o: o.name) if obj.type == "MESH"}
path = source.parent.parent / "src/assets/circuit-meshes.json"
path.write_text(json.dumps(geometry, indent=2) + "\n")
