r"""
Build reusable low-poly street blast debris & volumetric mushroom cloud puff archetypes
for E8-MINE3-BLAST (Taichung 3D Minesweeper).

Outputs:
  - street/blast-debris.glb
  - street/source/blast-debris.blend

Run with:
  "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --python-exit-code 1 -P street/build_blast_debris.py
"""
import math
import os
import bpy
import bmesh
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_GLB = os.path.join(SCRIPT_DIR, "blast-debris.glb")
OUT_BLEND = os.path.join(SCRIPT_DIR, "source", "blast-debris.blend")


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, rgba, roughness=0.75, metallic=0.0, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = rgba
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if emission is not None and "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = emission
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def create_facade_slab(mat_face, mat_edge):
    """Chipped concrete / terracotta building facade panel."""
    mesh = bpy.data.meshes.new("Debris_FacadeSlab")
    obj = bpy.data.objects.new("Debris_FacadeSlab", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat_face)
    obj.data.materials.append(mat_edge)

    bm = bmesh.new()
    pts = [
        (-0.56, -0.34), (0.48, -0.38), (0.62, 0.14),
        (0.24, 0.42), (-0.44, 0.36), (-0.60, 0.02)
    ]
    hz = 0.095
    top = [bm.verts.new((x, y, hz)) for x, y in pts]
    bot = [bm.verts.new((x * 0.94, y * 0.94, -hz)) for x, y in pts]
    f_top = bm.faces.new(top)
    f_top.material_index = 0
    f_bot = bm.faces.new(list(reversed(bot)))
    f_bot.material_index = 1
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        f = bm.faces.new((bot[i], bot[j], top[j], top[i]))
        f.material_index = 1
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj.location = (-2.4, 0.0, 0.0)
    return obj


def create_sign_panel(mat_sign, mat_frame):
    """Bent rectangular street shop signboard with aluminum rim."""
    mesh = bpy.data.meshes.new("Debris_SignPanel")
    obj = bpy.data.objects.new("Debris_SignPanel", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat_sign)
    obj.data.materials.append(mat_frame)

    bm = bmesh.new()
    # 3-column curved/bent panel
    xs = [-0.65, 0.0, 0.65]
    ys = [-0.24, 0.24]
    bend = [0.08, 0.0, 0.11]
    hz = 0.045
    top_grid = []
    bot_grid = []
    for ci, x in enumerate(xs):
        tcol, bcol = [], []
        for y in ys:
            tcol.append(bm.verts.new((x, y, bend[ci] + hz)))
            bcol.append(bm.verts.new((x, y, bend[ci] - hz)))
        top_grid.append(tcol)
        bot_grid.append(bcol)
    for ci in range(2):
        f1 = bm.faces.new((top_grid[ci][0], top_grid[ci + 1][0], top_grid[ci + 1][1], top_grid[ci][1]))
        f1.material_index = 0
        f2 = bm.faces.new((bot_grid[ci][1], bot_grid[ci + 1][1], bot_grid[ci + 1][0], bot_grid[ci][0]))
        f2.material_index = 0
    # Side rims
    ring = [
        (top_grid[0][0], bot_grid[0][0]),
        (top_grid[1][0], bot_grid[1][0]),
        (top_grid[2][0], bot_grid[2][0]),
        (top_grid[2][1], bot_grid[2][1]),
        (top_grid[1][1], bot_grid[1][1]),
        (top_grid[0][1], bot_grid[0][1]),
    ]
    for i in range(len(ring)):
        j = (i + 1) % len(ring)
        f = bm.faces.new((ring[i][1], ring[j][1], ring[j][0], ring[i][0]))
        f.material_index = 1
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj.location = (-0.8, 0.0, 0.0)
    return obj


def create_car_part(mat_metal):
    """Curved metallic vehicle trim / bumper fragment."""
    mesh = bpy.data.meshes.new("Debris_CarPart")
    obj = bpy.data.objects.new("Debris_CarPart", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat_metal)

    bm = bmesh.new()
    segs = 4
    w = 0.22
    hz = 0.055
    top_a, top_b, bot_a, bot_b = [], [], [], []
    for i in range(segs + 1):
        u = i / segs
        ang = (u - 0.5) * 1.15
        x = math.sin(ang) * 0.58
        y = (1.0 - math.cos(ang)) * 0.42
        top_a.append(bm.verts.new((x, y - w * 0.5, hz)))
        top_b.append(bm.verts.new((x, y + w * 0.5, hz * 0.7)))
        bot_a.append(bm.verts.new((x, y - w * 0.5, -hz)))
        bot_b.append(bm.verts.new((x, y + w * 0.5, -hz * 0.7)))
    for i in range(segs):
        bm.faces.new((top_a[i], top_a[i + 1], top_b[i + 1], top_b[i]))
        bm.faces.new((bot_b[i], bot_b[i + 1], bot_a[i + 1], bot_a[i]))
        bm.faces.new((bot_a[i], bot_a[i + 1], top_a[i + 1], top_a[i]))
        bm.faces.new((top_b[i], top_b[i + 1], bot_b[i + 1], bot_b[i]))
    bm.faces.new((bot_a[0], top_a[0], top_b[0], bot_b[0]))
    bm.faces.new((bot_b[-1], top_b[-1], top_a[-1], bot_a[-1]))
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj.location = (0.8, 0.0, 0.0)
    return obj


def create_cloud_puff(mat_smoke):
    """Organic multi-lobe low-poly puff for volumetric mushroom stem & cap."""
    mesh = bpy.data.meshes.new("Cloud_Puff")
    obj = bpy.data.objects.new("Cloud_Puff", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat_smoke)

    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
    for v in bm.verts:
        n = v.co.normalized()
        lobe = (
            1.0
            + 0.16 * math.sin(n.x * 4.2 + 0.7) * math.cos(n.y * 3.8)
            + 0.12 * math.cos(n.z * 4.5 - 0.5)
        )
        v.co = Vector((v.co.x * lobe * 1.08, v.co.y * lobe * 1.04, v.co.z * lobe * 0.84))
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    obj.location = (2.6, 0.0, 0.0)
    return obj


def main():
    clear_scene()
    mat_facade = make_mat("Facade_Stucco", (0.76, 0.67, 0.56, 1.0), roughness=0.88)
    mat_concrete = make_mat("Concrete_Fracture", (0.48, 0.45, 0.41, 1.0), roughness=0.92)
    mat_sign = make_mat("Shop_SignFace", (0.28, 0.37, 0.34, 1.0), roughness=0.45, metallic=0.15)
    mat_frame = make_mat("Sign_Rim", (0.72, 0.74, 0.71, 1.0), roughness=0.35, metallic=0.6)
    mat_car = make_mat("Car_Trim", (0.86, 0.76, 0.32, 1.0), roughness=0.32, metallic=0.45)
    mat_smoke = make_mat("Blast_Smoke", (0.42, 0.39, 0.36, 1.0), roughness=0.98)

    objs = [
        create_facade_slab(mat_facade, mat_concrete),
        create_sign_panel(mat_sign, mat_frame),
        create_car_part(mat_car),
        create_cloud_puff(mat_smoke),
    ]

    os.makedirs(os.path.dirname(OUT_BLEND), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format="GLB",
        export_materials="EXPORT",
        export_normals=True,
        export_apply=True,
    )
    total_tris = sum(len(o.data.polygons) for o in objs)
    print(f"Exported {OUT_GLB} ({os.path.getsize(OUT_GLB)} bytes, {len(objs)} meshes, {total_tris} tris)")
    print(f"Saved {OUT_BLEND} ({os.path.getsize(OUT_BLEND)} bytes)")


if __name__ == "__main__":
    main()
