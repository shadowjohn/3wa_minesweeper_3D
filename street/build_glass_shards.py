"""Build 3 reusable tempered-glass shard archetypes for E8-MINE3-GLASS.

Run in Blender 4.3+/5.3:
    blender -b --python-exit-code 1 -P street/build_glass_shards.py

Outputs:
    street/glass-shards.glb         (3 named meshes with 3 materials: face, cut-edge, rim-highlight)
    street/source/glass-shards.blend
Each shard is normalized to ~1.0 m span in XY and ~0.12 m thickness in Z so
board-native.js can instantiate them cleanly at any board cell scale.
"""
import math
from pathlib import Path
import bpy
import bmesh
from mathutils import Vector

ROOT = Path(__file__).resolve().parent
SOURCE_DIR = ROOT / "source"
SOURCE_DIR.mkdir(exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = "METRIC"


def make_mat(name, base_rgba, roughness=0.08, metallic=0.05, alpha=1.0, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = base_rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Alpha"].default_value = alpha
    if emission is not None:
        bsdf.inputs["Emission Color"].default_value = emission
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    if alpha < 0.99:
        mat.surface_render_method = "BLENDED"
    mat.use_backface_culling = False
    return mat


# 3 distinct glass material layers matching the E8 translucent teal board:
# 0: Translucent cyan-teal glass face (lets numbers and roads read underneath)
# 1: Deep dark emerald-cyan fracture wall thickness (strong silhouette when tumbling)
# 2: Crisp bright ice-white narrow bevel rim highlight (specular glint as shards spin)
mat_face = make_mat("Glass_Face_Translucent", (0.24, 0.64, 0.58, 1.0), roughness=0.08, metallic=0.08, alpha=0.34)
mat_cut = make_mat("Glass_Fracture_DarkEdge", (0.06, 0.28, 0.27, 1.0), roughness=0.18, metallic=0.15, alpha=0.92)
mat_rim = make_mat(
    "Glass_Narrow_BevelGlint",
    (0.84, 1.0, 0.96, 1.0),
    roughness=0.04,
    metallic=0.25,
    alpha=0.94,
    emission=(0.76, 0.98, 0.93, 1.0),
    emission_strength=0.38,
)

# Normalized 2D fracture profiles matching the exact coordinates used in board-native.js
SHARD_SPECS = [
    (
        "GlassShard_Wedge",
        [(-0.52, -0.34), (0.56, -0.22), (0.28, 0.36), (-0.18, 0.44)],
        0.135,
        0.032,
        (-1.6, 0.0, 0.0),
    ),
    (
        "GlassShard_Trapezoid",
        [(-0.46, -0.28), (0.42, -0.36), (0.50, 0.18), (-0.06, 0.34), (-0.42, 0.14)],
        0.120,
        0.028,
        (0.0, 0.0, 0.0),
    ),
    (
        "GlassShard_Sliver",
        [(-0.62, -0.14), (0.58, -0.09), (0.34, 0.16), (-0.38, 0.19)],
        0.105,
        0.024,
        (1.6, 0.0, 0.0),
    ),
]


def build_shard(name, pts2d, thickness, bevel_w, location):
    mesh = bpy.data.meshes.new(name)
    mesh.materials.append(mat_face)
    mesh.materials.append(mat_cut)
    mesh.materials.append(mat_rim)

    bm = bmesh.new()
    n = len(pts2d)
    half_z = thickness * 0.5
    inner_scale = max(0.72, 1.0 - bevel_w * 2.2)
    z_bev = half_z - thickness * 0.22

    # 4 vertical rings: bottom inner, bottom outer, top outer, top inner
    r_bot_in = [bm.verts.new((x * inner_scale, y * inner_scale, -half_z)) for x, y in pts2d]
    r_bot_out = [bm.verts.new((x, y, -z_bev)) for x, y in pts2d]
    r_top_out = [bm.verts.new((x, y, z_bev)) for x, y in pts2d]
    r_top_in = [bm.verts.new((x * inner_scale, y * inner_scale, half_z)) for x, y in pts2d]

    # Top and bottom translucent faces (material 0)
    f_top = bm.faces.new(r_top_in)
    f_top.material_index = 0
    f_bot = bm.faces.new(list(reversed(r_bot_in)))
    f_bot.material_index = 0

    for i in range(n):
        j = (i + 1) % n
        # Narrow bright bevel rims (material 2)
        f_tb = bm.faces.new((r_top_out[i], r_top_out[j], r_top_in[j], r_top_in[i]))
        f_tb.material_index = 2
        f_bb = bm.faces.new((r_bot_in[i], r_bot_in[j], r_bot_out[j], r_bot_out[i]))
        f_bb.material_index = 2
        # Dark emerald fracture wall thickness (material 1)
        f_side = bm.faces.new((r_bot_out[i], r_bot_out[j], r_top_out[j], r_top_out[i]))
        f_side.material_index = 1

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()

    obj = bpy.data.objects.new(name, mesh)
    obj.location = location
    scene.collection.objects.link(obj)
    return obj


objs = [build_shard(*spec) for spec in SHARD_SPECS]
target_glb = ROOT / "glass-shards.glb"
bpy.ops.export_scene.gltf(
    filepath=str(target_glb),
    export_format="GLB",
    export_yup=True,
    export_extras=True,
    export_animations=False,
    export_normals=True,
    export_materials="EXPORT",
)
print("GLASS_SHARDS_GLB", target_glb, target_glb.stat().st_size, len(objs))

bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(SOURCE_DIR / "glass-shards.blend"), compress=True)
print("GLASS_SHARDS_BLEND", SOURCE_DIR / "glass-shards.blend")
