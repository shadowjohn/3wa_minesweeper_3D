r"""
Build reusable low-poly street blast debris, flying vehicles (car & Taiwanese scooter),
exploding building chunks, crater rim slabs, and volumetric mushroom cloud puffs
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
from mathutils import Vector, Matrix

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_GLB = os.path.join(SCRIPT_DIR, "blast-debris.glb")
OUT_BLEND = os.path.join(SCRIPT_DIR, "source", "blast-debris.blend")


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, rgba, roughness=0.75, metallic=0.0):
    mat = bpy.data.materials.new(name=name)
    bsdf = mat.node_tree.nodes.get("Principled BSDF") if mat.use_nodes else None
    if not bsdf:
        mat.diffuse_color = rgba
    else:
        bsdf.inputs["Base Color"].default_value = rgba
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
    return mat


def add_box(bm, center, size, mat_idx=0):
    mat = Matrix.Translation(center) @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
    verts = set(ret["verts"])
    for f in bm.faces:
        if all(v in verts for v in f.verts):
            f.material_index = mat_idx


def create_facade_slab(mat_face, mat_edge):
    mesh = bpy.data.meshes.new("Debris_FacadeSlab")
    obj = bpy.data.objects.new("Debris_FacadeSlab", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat_face)
    obj.data.materials.append(mat_edge)

    bm = bmesh.new()
    pts = [(-0.56, -0.34), (0.48, -0.38), (0.62, 0.14), (0.24, 0.42), (-0.44, 0.36), (-0.60, 0.02)]
    hz = 0.095
    top = [bm.verts.new((x, y, hz)) for x, y in pts]
    bot = [bm.verts.new((x * 0.94, y * 0.94, -hz)) for x, y in pts]
    bm.faces.new(top).material_index = 0
    bm.faces.new(list(reversed(bot))).material_index = 1
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((bot[i], bot[j], top[j], top[i])).material_index = 1
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj.location = (-4.5, 0.0, 0.0)
    return obj


def create_sign_panel(mat_sign, mat_frame):
    mesh = bpy.data.meshes.new("Debris_SignPanel")
    obj = bpy.data.objects.new("Debris_SignPanel", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat_sign)
    obj.data.materials.append(mat_frame)

    bm = bmesh.new()
    xs = [-0.65, 0.0, 0.65]
    ys = [-0.24, 0.24]
    bend = [0.08, 0.0, 0.11]
    hz = 0.045
    top_grid, bot_grid = [], []
    for ci, x in enumerate(xs):
        tcol, bcol = [], []
        for y in ys:
            tcol.append(bm.verts.new((x, y, bend[ci] + hz)))
            bcol.append(bm.verts.new((x, y, bend[ci] - hz)))
        top_grid.append(tcol)
        bot_grid.append(bcol)
    for ci in range(2):
        bm.faces.new((top_grid[ci][0], top_grid[ci + 1][0], top_grid[ci + 1][1], top_grid[ci][1])).material_index = 0
        bm.faces.new((bot_grid[ci][1], bot_grid[ci + 1][1], bot_grid[ci + 1][0], bot_grid[ci][0])).material_index = 0
    ring = [
        (top_grid[0][0], bot_grid[0][0]), (top_grid[1][0], bot_grid[1][0]), (top_grid[2][0], bot_grid[2][0]),
        (top_grid[2][1], bot_grid[2][1]), (top_grid[1][1], bot_grid[1][1]), (top_grid[0][1], bot_grid[0][1]),
    ]
    for i in range(len(ring)):
        j = (i + 1) % len(ring)
        bm.faces.new((ring[i][1], ring[j][1], ring[j][0], ring[i][0])).material_index = 1
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj.location = (-2.8, 0.0, 0.0)
    return obj


def create_car_part(mat_metal):
    mesh = bpy.data.meshes.new("Debris_CarPart")
    obj = bpy.data.objects.new("Debris_CarPart", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat_metal)

    bm = bmesh.new()
    segs = 4
    w, hz = 0.22, 0.055
    top_a, top_b, bot_a, bot_b = [], [], [], []
    for i in range(segs + 1):
        ang = (i / segs - 0.5) * 1.15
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
    obj.location = (-1.2, 0.0, 0.0)
    return obj


def create_blast_car(mat_body, mat_glass, mat_tire):
    """Compact low-poly sedan silhouette for blasted flying cars."""
    mesh = bpy.data.meshes.new("Debris_BlastCar")
    obj = bpy.data.objects.new("Debris_BlastCar", mesh)
    bpy.context.collection.objects.link(obj)
    for m in (mat_body, mat_glass, mat_tire):
        obj.data.materials.append(m)

    bm = bmesh.new()
    # Lower chassis (length 4.4m along X, width 1.8m along Y, height 0.72m along Z)
    add_box(bm, (0.0, 0.0, 0.52), (4.35, 1.82, 0.68), 0)
    # Cabin greenhouse
    add_box(bm, (-0.15, 0.0, 1.12), (2.25, 1.56, 0.58), 1)
    # 4 wheels
    for wx in (-1.32, 1.32):
        for wy in (-0.86, 0.86):
            add_box(bm, (wx, wy, 0.32), (0.64, 0.24, 0.64), 2)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj.location = (1.6, 0.0, 0.0)
    return obj


def create_blast_scooter(mat_body, mat_seat, mat_tire):
    """Low-poly Taiwanese scooter silhouette (front shield, footboard, seat, handlebar, wheels)."""
    mesh = bpy.data.meshes.new("Debris_Scooter")
    obj = bpy.data.objects.new("Debris_Scooter", mesh)
    bpy.context.collection.objects.link(obj)
    for m in (mat_body, mat_seat, mat_tire):
        obj.data.materials.append(m)

    bm = bmesh.new()
    # Rear body + footboard
    add_box(bm, (-0.28, 0.0, 0.52), (0.98, 0.48, 0.42), 0)
    add_box(bm, (0.12, 0.0, 0.26), (0.62, 0.44, 0.12), 2)
    # Front leg shield + headlamp fairing
    add_box(bm, (0.56, 0.0, 0.68), (0.28, 0.46, 0.74), 0)
    # Handlebar
    add_box(bm, (0.48, 0.0, 1.08), (0.14, 0.72, 0.10), 1)
    # Seat
    add_box(bm, (-0.30, 0.0, 0.78), (0.78, 0.36, 0.14), 1)
    # Front & rear wheels
    add_box(bm, (0.64, 0.0, 0.24), (0.44, 0.14, 0.44), 2)
    add_box(bm, (-0.64, 0.0, 0.24), (0.44, 0.14, 0.44), 2)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj.location = (5.0, 0.0, 0.0)
    return obj


def create_house_chunk(mat_wall, mat_concrete, mat_window):
    """Exploding building block chunk with windowed facade & roof parapet slab."""
    mesh = bpy.data.meshes.new("Debris_HouseChunk")
    obj = bpy.data.objects.new("Debris_HouseChunk", mesh)
    bpy.context.collection.objects.link(obj)
    for m in (mat_wall, mat_concrete, mat_window):
        obj.data.materials.append(m)

    bm = bmesh.new()
    # Main broken architectural wall cube
    add_box(bm, (0.0, 0.0, 0.0), (1.35, 0.95, 1.15), 0)
    # Fractured roof slab / parapet overhang
    add_box(bm, (0.08, 0.0, 0.64), (1.58, 1.16, 0.20), 1)
    # Dark window recesses on front & back
    for sx in (-0.32, 0.32):
        add_box(bm, (sx, 0.49, 0.06), (0.38, 0.06, 0.56), 2)
        add_box(bm, (sx, -0.49, 0.06), (0.38, 0.06, 0.56), 2)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj.location = (7.2, 0.0, 0.0)
    return obj


def create_crater_rim_chunk(mat_asphalt, mat_soil):
    """Jagged upturned asphalt & subsoil slab ringing the excavated blast crater."""
    mesh = bpy.data.meshes.new("Crater_RimChunk")
    obj = bpy.data.objects.new("Crater_RimChunk", mesh)
    bpy.context.collection.objects.link(obj)
    for m in (mat_asphalt, mat_soil):
        obj.data.materials.append(m)

    bm = bmesh.new()
    pts = [(-0.75, -0.42), (0.68, -0.48), (0.82, 0.22), (0.18, 0.56), (-0.64, 0.38)]
    top = [bm.verts.new((x, y, 0.26)) for x, y in pts]
    bot = [bm.verts.new((x * 1.08, y * 1.08, -0.22)) for x, y in pts]
    bm.faces.new(top).material_index = 0
    bm.faces.new(list(reversed(bot))).material_index = 1
    for i in range(len(pts)):
        j = (i + 1) % len(pts)
        bm.faces.new((bot[i], bot[j], top[j], top[i])).material_index = 1
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj.location = (9.5, 0.0, 0.0)
    return obj


def create_cloud_puff(mat_smoke):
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
            + 0.19 * math.sin(n.x * 4.4 + 0.7) * math.cos(n.y * 3.9)
            + 0.14 * math.cos(n.z * 4.6 - 0.5)
        )
        v.co = Vector((v.co.x * lobe * 1.10, v.co.y * lobe * 1.06, v.co.z * lobe * 0.88))
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    obj.location = (11.8, 0.0, 0.0)
    return obj


def main():
    clear_scene()
    mat_facade = make_mat("Facade_Stucco", (0.76, 0.67, 0.56, 1.0), roughness=0.88)
    mat_concrete = make_mat("Concrete_Fracture", (0.48, 0.45, 0.41, 1.0), roughness=0.92)
    mat_sign = make_mat("Shop_SignFace", (0.28, 0.37, 0.34, 1.0), roughness=0.45, metallic=0.15)
    mat_frame = make_mat("Sign_Rim", (0.72, 0.74, 0.71, 1.0), roughness=0.35, metallic=0.6)
    mat_car = make_mat("Car_Body", (0.90, 0.76, 0.24, 1.0), roughness=0.32, metallic=0.42)
    mat_glass = make_mat("Car_Glass", (0.14, 0.20, 0.24, 1.0), roughness=0.18, metallic=0.2)
    mat_tire = make_mat("Rubber_Dark", (0.11, 0.12, 0.13, 1.0), roughness=0.92)
    mat_scooter = make_mat("Scooter_Paint", (0.82, 0.24, 0.22, 1.0), roughness=0.36, metallic=0.25)
    mat_asphalt = make_mat("Asphalt_Charred", (0.16, 0.15, 0.15, 1.0), roughness=0.95)
    mat_soil = make_mat("Subsoil_Rock", (0.36, 0.27, 0.20, 1.0), roughness=0.96)
    mat_smoke = make_mat("Blast_Smoke", (0.42, 0.39, 0.36, 1.0), roughness=0.98)

    objs = [
        create_facade_slab(mat_facade, mat_concrete),
        create_sign_panel(mat_sign, mat_frame),
        create_car_part(mat_car),
        create_blast_car(mat_car, mat_glass, mat_tire),
        create_blast_scooter(mat_scooter, mat_tire, mat_tire),
        create_house_chunk(mat_facade, mat_concrete, mat_glass),
        create_crater_rim_chunk(mat_asphalt, mat_soil),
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
