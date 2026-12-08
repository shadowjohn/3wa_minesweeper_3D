r"""
Build reusable original low-poly 3D anomaly assets for E8-MINE3-CASCADE
(Meteor core/tail, UFO saucer, holographic Mage silhouette, Light Butterfly, Rune prism).

Outputs:
  - street/cascade-assets.glb
  - street/source/cascade-assets.blend

Run with:
  "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --python-exit-code 1 -P street/build_cascade_assets.py
"""
import math
import os
import bpy
import bmesh
from mathutils import Vector, Matrix

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_GLB = os.path.join(SCRIPT_DIR, "cascade-assets.glb")
OUT_BLEND = os.path.join(SCRIPT_DIR, "source", "cascade-assets.blend")


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, rgba, roughness=0.45, metallic=0.1, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.diffuse_color = rgba
    bsdf = mat.node_tree.nodes.get("Principled BSDF") if mat.use_nodes else None
    if bsdf:
        bsdf.inputs["Base Color"].default_value = rgba
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if emission is not None and "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = emission
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def create_meteor_head(mat_core, mat_tail):
    """Faceted crystalline meteor core + swept golden plasma cone."""
    mesh = bpy.data.meshes.new("Anomaly_MeteorHead")
    obj = bpy.data.objects.new("Anomaly_MeteorHead", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat_core)
    obj.data.materials.append(mat_tail)

    bm = bmesh.new()
    ret1 = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
    core_verts = set(ret1["verts"])
    for f in bm.faces:
        if all(v in core_verts for v in f.verts):
            f.material_index = 0

    ret2 = bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=True, segments=10,
        radius1=0.88, radius2=0.04, depth=4.6,
        matrix=Matrix.Translation((0.0, 0.0, 2.3))
    )
    tail_verts = set(ret2["verts"])
    for f in bm.faces:
        if all(v in tail_verts for v in f.verts):
            f.material_index = 1

    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj.location = (-8.0, 0.0, 0.0)
    return obj


def create_ufo_saucer(mat_hull, mat_dome, mat_glow):
    """Original low-poly metallic UFO saucer with glass dome and glowing rim."""
    mesh = bpy.data.meshes.new("Anomaly_UfoSaucer")
    obj = bpy.data.objects.new("Anomaly_UfoSaucer", mesh)
    bpy.context.collection.objects.link(obj)
    for m in (mat_hull, mat_dome, mat_glow):
        obj.data.materials.append(m)

    bm = bmesh.new()
    segs = 16
    # Outer saucer disc (lathe profile)
    rings = [
        (0.01, -0.58), (1.35, -0.52), (3.15, -0.14),
        (3.45,  0.04), (2.75,  0.34), (1.42,  0.54)
    ]
    ring_verts = []
    for r, z in rings:
        row = []
        for i in range(segs):
            a = i * 2.0 * math.pi / segs
            row.append(bm.verts.new((math.cos(a) * r, math.sin(a) * r, z)))
        ring_verts.append(row)
    for ri in range(len(ring_verts) - 1):
        mat_i = 2 if ri == 2 else 0
        for i in range(segs):
            j = (i + 1) % segs
            f = bm.faces.new((ring_verts[ri][i], ring_verts[ri][j], ring_verts[ri + 1][j], ring_verts[ri + 1][i]))
            f.material_index = mat_i

    # Upper dome cupola
    dome_rings = [(1.42, 0.54), (1.12, 1.05), (0.55, 1.38), (0.01, 1.48)]
    d_verts = []
    for r, z in dome_rings:
        row = []
        for i in range(segs):
            a = i * 2.0 * math.pi / segs
            row.append(bm.verts.new((math.cos(a) * r, math.sin(a) * r, z)))
        d_verts.append(row)
    for ri in range(len(d_verts) - 1):
        for i in range(segs):
            j = (i + 1) % segs
            f = bm.faces.new((d_verts[ri][i], d_verts[ri][j], d_verts[ri + 1][j], d_verts[ri + 1][i]))
            f.material_index = 1

    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj.location = (-2.0, 0.0, 0.0)
    return obj


def create_mage_silhouette(mat_cloak, mat_glow):
    """Original stylized holographic mage cloak, pointed hat, and arcane staff."""
    mesh = bpy.data.meshes.new("Anomaly_MageSilhouette")
    obj = bpy.data.objects.new("Anomaly_MageSilhouette", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat_cloak)
    obj.data.materials.append(mat_glow)

    bm = bmesh.new()
    # Robe cone
    r1 = bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=True, segments=10,
        radius1=1.35, radius2=0.45, depth=3.2,
        matrix=Matrix.Translation((0.0, 0.0, 1.6))
    )
    # Shoulders & cape flare
    r2 = bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=True, segments=10,
        radius1=1.08, radius2=0.38, depth=1.1,
        matrix=Matrix.Translation((0.0, 0.0, 2.85))
    )
    # Head
    r3 = bmesh.ops.create_icosphere(
        bm, subdivisions=1, radius=0.42,
        matrix=Matrix.Translation((0.0, 0.0, 3.62))
    )
    # Pointed wizard hat brim & cone
    r4 = bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=True, segments=10,
        radius1=1.18, radius2=0.52, depth=0.14,
        matrix=Matrix.Translation((0.0, 0.0, 3.92))
    )
    r5 = bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=True, segments=10,
        radius1=0.52, radius2=0.05, depth=1.35,
        matrix=Matrix.Translation((-0.08, 0.0, 4.62)) @ Matrix.Rotation(0.14, 4, 'Y')
    )
    cloak_verts = set(r1["verts"] + r2["verts"] + r3["verts"] + r4["verts"] + r5["verts"])
    for f in bm.faces:
        if all(v in cloak_verts for v in f.verts):
            f.material_index = 0

    # Raised arcane staff & glowing crystal finial
    r6 = bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=True, segments=6,
        radius1=0.07, radius2=0.08, depth=4.6,
        matrix=Matrix.Translation((1.15, 0.12, 2.5)) @ Matrix.Rotation(-0.12, 4, 'Y')
    )
    r7 = bmesh.ops.create_icosphere(
        bm, subdivisions=1, radius=0.36,
        matrix=Matrix.Translation((1.42, 0.12, 4.95))
    )
    staff_verts = set(r6["verts"] + r7["verts"])
    for f in bm.faces:
        if all(v in staff_verts for v in f.verts):
            f.material_index = 1

    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj.location = (4.0, 0.0, 0.0)
    return obj


def create_light_butterfly(mat_wing):
    """Low-poly sculpted twin-wing golden light butterfly."""
    mesh = bpy.data.meshes.new("Anomaly_LightButterfly")
    obj = bpy.data.objects.new("Anomaly_LightButterfly", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat_wing)

    bm = bmesh.new()
    for side in (-1.0, 1.0):
        # Forewing
        v0 = bm.verts.new((0.0, 0.06, 0.0))
        v1 = bm.verts.new((side * 0.92, 0.62, 0.28))
        v2 = bm.verts.new((side * 0.78, -0.05, 0.16))
        v3 = bm.verts.new((0.0, -0.18, 0.0))
        bm.faces.new((v0, v1, v2, v3) if side > 0 else (v3, v2, v1, v0))
        # Hindwing
        h0 = bm.verts.new((0.0, -0.12, 0.0))
        h1 = bm.verts.new((side * 0.64, -0.16, 0.14))
        h2 = bm.verts.new((side * 0.42, -0.72, 0.18))
        h3 = bm.verts.new((0.0, -0.45, 0.0))
        bm.faces.new((h0, h1, h2, h3) if side > 0 else (h3, h2, h1, h0))

    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj.location = (8.0, 0.0, 0.0)
    return obj


def create_rune_node(mat_rune):
    """Octagonal glowing arcane rune prism."""
    mesh = bpy.data.meshes.new("Anomaly_RuneNode")
    obj = bpy.data.objects.new("Anomaly_RuneNode", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat_rune)

    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=True, segments=8, radius1=0.62, radius2=0.48, depth=0.14)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj.location = (10.5, 0.0, 0.0)
    return obj


def main():
    clear_scene()
    mat_meteor_core = make_mat("Meteor_Core", (1.0, 0.94, 0.72, 1.0), roughness=0.2, emission=(1.0, 0.88, 0.45, 1.0), emission_strength=3.0)
    mat_meteor_tail = make_mat("Meteor_Tail", (1.0, 0.56, 0.18, 1.0), roughness=0.35, emission=(1.0, 0.48, 0.12, 1.0), emission_strength=2.0)
    mat_ufo_hull = make_mat("UFO_Hull", (0.72, 0.78, 0.84, 1.0), roughness=0.28, metallic=0.82)
    mat_ufo_dome = make_mat("UFO_Dome", (0.48, 0.92, 0.96, 1.0), roughness=0.15, metallic=0.15, emission=(0.35, 0.92, 0.98, 1.0), emission_strength=1.4)
    mat_ufo_glow = make_mat("UFO_Thruster", (0.65, 1.0, 0.96, 1.0), roughness=0.2, emission=(0.55, 1.0, 0.95, 1.0), emission_strength=2.6)
    mat_mage_cloak = make_mat("Mage_Holo", (0.42, 0.74, 0.96, 1.0), roughness=0.3, emission=(0.36, 0.70, 1.0, 1.0), emission_strength=1.6)
    mat_mage_gold = make_mat("Mage_Gold", (1.0, 0.86, 0.42, 1.0), roughness=0.25, emission=(1.0, 0.82, 0.32, 1.0), emission_strength=2.4)

    objs = [
        create_meteor_head(mat_meteor_core, mat_meteor_tail),
        create_ufo_saucer(mat_ufo_hull, mat_ufo_dome, mat_ufo_glow),
        create_mage_silhouette(mat_mage_cloak, mat_mage_gold),
        create_light_butterfly(mat_mage_gold),
        create_rune_node(mat_mage_gold),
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
