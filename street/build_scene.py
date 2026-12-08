"""Build the original park-edge street study. Run in Blender 4.3+ with -b -P.

Metres, Z up. Origin 120.6423417 E / 24.1622620 N. X follows OSM way
315140658 toward Huizhong 2nd Street. Negative Y faces park way 222636760.
Building footprints are © OpenStreetMap contributors, ODbL. Facades, plants,
vehicles, people and their motion are authored illustrative assets.
"""
import json
import math
import random
import sys
from array import array
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parent
rng = random.Random(31257)
TAU = 2 * math.pi
JUNCTIONS = [(-93.475,5.6,True), (.157,4.4,False), (62.587,5.2,False)]
# x, width, street-side wall Y, height, facade design, wall, trim, storefront tile.
# West modules follow the two setbacks in OSM 336673482 where the footprint exists.
FRONTAGES = [
    (-75.6, 19.4, 31.50, 12.65, "brick_arcade", "9a6250", "d4b394", 0),
    (-55.7, 19.4, 31.43, 12.65, "terrace",     "c3ac8b", "704d41", 1),
    (-34.4, 21.4, 13.30, 13.65, "stone_arcade","d9c8a8", "b09d7d", 2),
    (-14.9, 15.4, 13.94,  9.15, "tea_house",   "ac825b", "5c4842", 1),
    ( 12.6, 11.8, 14.12, 10.85, "glass_gallery","486a70","cad0c3", 3),
    ( 25.8, 13.9, 15.40, 13.05, "fins",        "ccd0c6", "796752", 0),
    ( 40.0, 13.8, 14.32, 12.05, "garden_bays", "cbbca5", "667568", 3),
    ( 52.1,  9.5, 15.18,  8.95, "lantern",     "52666b", "cfb58c", 2),
]
SHOP_XS = [unit[0] for unit in FRONTAGES]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
solid = bpy.data.materials.new("Painted architectural surfaces")
solid.use_nodes = True
bsdf = solid.node_tree.nodes.get("Principled BSDF")
bsdf.inputs["Roughness"].default_value = 0.77
tint = solid.node_tree.nodes.new("ShaderNodeVertexColor")
tint.layer_name = "Color"
solid.node_tree.links.new(tint.outputs["Color"], bsdf.inputs["Base Color"])


def rgb(hexadecimal):
    return tuple(int(hexadecimal[i:i+2], 16) / 255 for i in (0, 2, 4))


class Mesh:
    """Batch parts by animated pivot; one material and one draw per mesh."""

    def __init__(self):
        self.vertices, self.faces, self.colors = [], [], []

    def shape(self, verts, faces, color):
        start = len(self.vertices)
        self.vertices.extend(verts)
        self.faces.extend([tuple(start+i for i in f) for f in faces])
        self.colors.extend([rgb(color)] * len(verts))

    def box(self, x, y, z, width, depth, height, color):
        a, b = width/2, depth/2
        self.shape([(x+dx, y+dy, z+h) for h in (0,height)
                    for dx,dy in ((-a,-b),(a,-b),(a,b),(-a,b))],
                   [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),
                    (2,3,7,6),(3,0,4,7)], color)

    def pole(self, base, top, radius, color, end_radius=None, sides=8):
        a,b = Vector(base),Vector(top)
        forward=(b-a).normalized()
        u = forward.cross(Vector((0,0,1)) if abs(forward.z)<.9 else Vector((0,1,0))).normalized()
        v=forward.cross(u)
        pts=[]
        for center,r in ((a,radius),(b,radius if end_radius is None else end_radius)):
            for j in range(sides):
                t=TAU*j/sides
                pts.append(tuple(center+r*(u*math.cos(t)+v*math.sin(t))))
        faces=[tuple(reversed(range(sides))),tuple(range(sides,2*sides))]
        for j in range(sides):
            k=(j+1)%sides
            faces.append((j,k,sides+k,sides+j))
        self.shape(pts,faces,color)

    def ellipsoid(self, x,y,z,rx,ry,rz,color,rings=5,segments=9,irregular=0):
        pts=[(x,y,z-rz)]
        phase=rng.random()*.3
        for i in range(1,rings):
            h=math.pi*i/rings
            for j in range(segments):
                t=TAU*j/segments+(i%2)*math.pi/segments+phase
                scale=1+rng.uniform(-irregular,irregular)
                pts.append((x+rx*math.sin(h)*math.cos(t)*scale,
                            y+ry*math.sin(h)*math.sin(t)*scale,
                            z-rz*math.cos(h)*scale))
        pts.append((x,y,z+rz))
        faces=[]; tip=len(pts)-1
        for j in range(segments):
            k=(j+1)%segments
            faces.append((0,1+k,1+j))
            for i in range(rings-2):
                a=1+i*segments
                faces.extend(((a+j,a+k,a+segments+k),(a+j,a+segments+k,a+segments+j)))
            a=1+(rings-2)*segments
            faces.append((a+j,a+k,tip))
        self.shape(pts,faces,color)

    def hull(self, layers, color):
        """Extrude corresponding convex XY rings at each elevation."""
        n=len(layers[0]); pts=[p for ring in layers for p in ring]
        faces=[tuple(reversed(range(n))),tuple(range(len(pts)-n,len(pts)))]
        for layer in range(len(layers)-1):
            a=layer*n
            for j in range(n):
                k=(j+1)%n
                faces.append((a+j,a+k,a+k+n,a+j+n))
        self.shape(pts,faces,color)

    def finish(self,name,parent=None,location=(0,0,0),smooth=False):
        data=bpy.data.meshes.new(name)
        data.from_pydata(self.vertices,[],self.faces)
        data.update()
        if smooth and data.polygons:
            data.polygons.foreach_set("use_smooth", [True]*len(data.polygons))
        col=data.color_attributes.new(name="Color",type="BYTE_COLOR",domain="POINT")
        # color_srgb accepts the palette's display-referred RGB values.
        for item,shade in zip(col.data,self.colors):
            item.color_srgb=(*shade,1)
        data.color_attributes.active_color=col
        obj=bpy.data.objects.new(name,data)
        scene.collection.objects.link(obj)
        obj.data.materials.append(solid)
        if parent: obj.parent=parent
        obj.location=location
        return obj


def origin(name):
    obj=bpy.data.objects.new(name,None)
    scene.collection.objects.link(obj)
    return obj


def chamfer(x,y,z,w,d,bevel):
    a,b=w/2,d/2
    return [(x+u,y+v,z) for u,v in ((-a+bevel,-b),(a-bevel,-b),(a,-b+bevel),
            (a,b-bevel),(a-bevel,b),(-a+bevel,b),(-a,b-bevel),(-a,-b+bevel))]


# The principal corridor runs east from the Huilai Rd Sec. 2 T-junction (-93.475)
# toward Huizhong 2nd St. West of Huilai Rd is the National Taichung Theater plaza,
# reflecting pools and pedestrian promenade — never an asphalt road cutting into the building.
ground=Mesh()
ground.box(0,0,-.45,1400,1250,.35,"8a9a75")
ROAD_START,ROAD_END = -93.475,177.0
ground.box((ROAD_START+ROAD_END)/2,0,-.1,ROAD_END-ROAD_START,16,.11,"596164")
def ribbon(y,depth,z,thickness,color,both_sides=False):
    edge=ROAD_START
    for x,half,through in JUNCTIONS:
        if x<=ROAD_START+.01:
            edge=max(edge,x+half)
            continue
        if both_sides and not through:continue
        end=x-half
        if end>edge+.05:
            ground.box((edge+end)/2,y,z,end-edge,depth,thickness,color)
        edge=x+half
    ground.box((edge+ROAD_END)/2,y,z,ROAD_END-edge,depth,thickness,color)

ribbon(-14,12,-.06,.22,"c7beb0",True)
ribbon(13,10,-.06,.22,"d0c4af")
ribbon(-65,93,-.08,.28,"869d62",True)

# National Taichung Theater front granite plaza, reflecting pools & landscaped park strip
# spanning between the west curb of Huilai Rd Sec. 2 (x=-99.075) and the Theater east facade (x=-162.55).
PLAZA_E, PLAZA_W = -99.1, -163.0
ground.box((PLAZA_E+PLAZA_W)/2, -31.5, -.04, PLAZA_E-PLAZA_W, 132.0, .20, "cfc7b8")
# Subtle plaza stone paving grid joints
for px in range(-158, -100, 8):
    ground.box(px, -31.5, .163, .08, 128.0, .008, "b4ac9e")
for py in range(-92, 32, 8):
    ground.box((PLAZA_E+PLAZA_W)/2, py, .163, PLAZA_E-PLAZA_W-2.0, .08, .008, "b4ac9e")
# West curb along Huilai Rd Sec. 2 bordering the Theater plaza
ground.box(-99.18, -31.5, .025, .24, 132.0, .15, "bdb7aa")
# Two signature shallow blue-slate reflecting pools framing the Theater main entrance approach
for pool_y, pool_len in ((-58.0, 44.0), (-2.0, 40.0)):
    ground.box(-132.0, pool_y, .165, 19.5, pool_len, .08, "a8a296")
    ground.box(-132.0, pool_y, .215, 18.0, pool_len-1.5, .04, "5e8792")
# Raised green lawn islands bordering Huilai Rd edge of the Theater plaza
for lawn_y, lawn_len in ((-64.0, 38.0), (8.0, 30.0)):
    ground.box(-109.5, lawn_y, .17, 13.0, lawn_len, .16, "759158")
    ground.box(-109.5, lawn_y, .16, 13.5, lawn_len+.5, .12, "b5ad9e")

for x,half,through in JUNCTIONS:
    ground.box(x,0 if through else 61.5,.015,2*half,245 if through else 123,.015,"616769")
    # Huilai Rd Sec. 2 (x=-93.475) is a T-junction where 市政北五路 ends at the east side;
    # only paint the east crosswalk across 市政北五路, plus north/south crosswalks across Huilai Rd.
    cross_xs = (x+half+2.2,) if through else (x-half-2.2, x+half+2.2)
    for sx in cross_xs:
        for j in range(-9,10):
            ground.box(sx,j*.76,.045,3.0,.39,.015,"ebe6d4")
    if not through:
        ground.box(x-half-4.55,-3.7,.045,.24,7.5,.012,"f3ebd5")
    ground.box(x+half+4.55,3.7,.045,.24,7.5,.012,"f3ebd5")
    if through:
        ground.box(x-half/2,13.0,.045,half-.4,.22,.012,"f3ebd5")
        ground.box(x+half/2,-13.0,.045,half-.4,.22,.012,"f3ebd5")
        # Double yellow centerline along Huilai Rd Sec. 2
        for dx in (-.16, .16):
            ground.box(x+dx, 68.0, .032, .12, 108.0, .012, "e9b557")
            ground.box(x+dx, -68.0, .032, .12, 108.0, .012, "e9b557")
        # Pedestrian crosswalks across Huilai Rd Sec. 2 north and south of 市政北五路
        for cy in (-10.2, 10.2):
            for j in range(-5, 6):
                ground.box(x+j*half/5.7, cy, .045, .40, 2.6, .014, "ebe6d4")
    else:
        # Transverse pedestrian crossing along the positive-Y frontage sidewalk.
        for j in range(-5,6):
            ground.box(x+j*half/5.7,10.7,.045,.40,2.2,.014,"ebe6d4")
for x in range(-86,175,8):
    if min(abs(x-j) for j,_,_ in JUNCTIONS)<12: continue
    for y in (-.16,.16): ground.box(x,y,.03,8.05,.12,.012,"e9b557")
    for y in (-4.05,4.05): ground.box(x,y,.03,3.2,.11,.012,"e4e3d5")
for x in range(-87,177,3):
    for y in (-8.03,8.03):
        if any(abs(x-j)<half+1.5 and (through or y>0) for j,half,through in JUNCTIONS):continue
        ground.box(x,y,.025,2.95,.19,.15,"bf6353" if x%15<6 else "bdb7aa")
    for y in (-9.65,-12.1,9.65):
        if any(abs(x-j)<half+1.5 and (through or y>0) for j,half,through in JUNCTIONS):continue
        ground.box(x,y,.166,2.99,.025,.009,"a69e91")
    for y in (-10.7,10.7):
        if any(abs(x-j)<half+.1 and (through or y>0) for j,half,through in JUNCTIONS):continue
        ground.box(x,y,.166,.022,4.8,.008,"aba599")
road=ground.finish("Roads_crossings_and_sidewalks")
road["control_centers_x_m"]=[j[0] for j in JUNCTIONS]

city=Mesh()
theatre=Mesh()
theatre_glass=Mesh()
theatre_mullion=Mesh()
theatre_glow=Mesh()
footprints=json.loads((ROOT/"footprints.json").read_text(encoding="utf-8"))
for item in footprints:
    ring=item["ring"]
    if ring[0]==ring[-1]:ring=ring[:-1]
    # glTF splitting for batches preserves detailed roof perimeter, even for
    # concave plans, using Blender's tessellator on the planar n-gon.
    area=sum(x*q-y*p for (x,y),(p,q) in zip(ring,ring[1:]+ring[:1]))
    if area<0: ring=list(reversed(ring))
    h=item["height"]
    if len(ring)<3:continue
    color=rng.choice(("c9c3b7","c7c2b6","c8c8c1","a7b5b1","acb9b7","c8bca9"))
    if item["id"]=="222636759":
        # Keep the exact mapped OSM footprint and author a sculpted catenoid curve-wall silhouette.
        # Stepped plaza plinth under the theatre so front and oblique angles sit cleanly on grade.
        plinth=[(x+(.8 if x>-190 else -.8), y+(.8 if y>-30 else -.8)) for x,y in ring]
        theatre.hull([[(x,y,.02) for x,y in plinth],[(x,y,.42) for x,y in plinth]],"c9c4b6")
        inner=[(x-5.6 if x>-190 else x,y) for x,y in ring]
        theatre.hull([[(x,y,.36) for x,y in inner],[(x,y,13.15) for x,y in inner]],"dfd9cb")
        # Smooth white upper cornice & rooftop sky-garden terrace with rounded skylight pods.
        roof=[(x,y,13.15) for x,y in ring]
        theatre.hull([roof,[(x,y,14.08) for x,y,_ in roof]],"f2ede3")
        theatre.hull([[(x,y,14.08) for x,y in ring],[(x+(.0 if x<-215 else -.5),y,14.28) for x,y in ring]],"f7f4ec")
        for y in (-74,-41,-8,15):
            theatre.ellipsoid(-204,y,14.22,10.5,6.4,.62,"ece6d9",5,14)
            theatre.ellipsoid(-204,y,14.52,8.4,4.8,.32,"6f8961",4,12)
        continue
    city.hull([[(x,y,0) for x,y in ring],[(x,y,h) for x,y in ring]],color)
    cx=sum(p[0] for p in ring)/len(ring); cy=sum(p[1] for p in ring)/len(ring)
    if not (-160<cx<220 and -125<cy<175): continue
    for j,(a,b) in enumerate(zip(ring,ring[1:]+ring[:1])):
        dx,dy=b[0]-a[0],b[1]-a[1]; length=math.hypot(dx,dy)
        if length<4.5: continue
        u,v=dx/length,dy/length
        for z in range(4,int(h-1.8),4):
            # One glass ribbon per floor; ledges and reveals keep its shape legible.
            p=(a[0]+.35*u+.028*v,a[1]+.35*v-.028*u)
            q=(b[0]-.35*u+.028*v,b[1]-.35*v-.028*u)
            city.shape([(*p,z),(*q,z),(*q,z+1.55),(*p,z+1.55)],[(0,1,2,3)],
                       rng.choice(("788e93","8da0a0","6e8387","919f9c")))
city.finish("OSM_building_footprints_and_facade_bands")

# National Taichung Theater sculpted catenoid "sound cave" openings:
# 7-ring smooth trumpet transitions with bright cream outer rim, deep curved wall shading,
# dark reflective glazing recessed 4.7 m inside, warm lobby glow bands, and fine mullions.
def add_sound_cave(cx, cy, bay_w, aperture, height, normal_axis="east", slope_k=0.0247):
    center_z = 6.72
    samples = 64
    # (inset_m, radial_scale, z_scale, color_hex)
    rings_spec = [
        (0.00, 1.00, 1.00, "f8f5ed"),  # crisp bright sunlit outer plane
        (0.24, 0.985, 0.99, "faf7f0"), # bright chamfered curved rim highlight
        (0.75, 0.92, 0.97, "ece6da"),  # upper-outer trumpet curve
        (1.65, 0.84, 0.94, "d5cfc1"),  # mid-curve sunlit/shaded transition
        (2.75, 0.78, 0.91, "b4afa3"),  # deep throat shadow
        (3.85, 0.75, 0.89, "87877e"),  # inner cave wall
        (4.65, 0.74, 0.88, "626765"),  # glazing reveal shadow
    ]
    profiles = [[] for _ in range(len(rings_spec) + 1)]
    for j in range(samples):
        theta = TAU * j / samples
        c, s = math.cos(theta), math.sin(theta)
        # Outer rectangular bay frame
        rad_rect = min((bay_w / 2) / max(.0001, abs(c)), 6.42 / max(.0001, abs(s)))
        oy, oz = c * rad_rect, center_z + s * rad_rect
        # Organic hourglass sound-cave contour
        throat = 1 - .30 * math.exp(-((s - .22) / .29) ** 2) + .065 * math.sin(theta * 3 + .7)
        ay, az = aperture * c * throat, height * s
        if normal_axis == "east":
            def pt(u_off, z_val, inset):
                wy = cy + u_off
                return (-162.55 + (wy + 93.22) * slope_k - inset, wy, z_val)
        elif normal_axis == "north":
            def pt(u_off, z_val, inset):
                return (cx + u_off, cy - inset, z_val)
        else:  # south
            def pt(u_off, z_val, inset):
                return (cx + u_off, cy + inset, z_val)
        profiles[0].append(pt(oy, oz, 0.0))
        for ri, (inset, rs, zs, _) in enumerate(rings_spec, start=1):
            # Smoothly blend from outer aperture rim into the catenoid throat
            profiles[ri].append(pt(ay * rs, center_z + az * zs, inset))

    # Connect outer bay frame to bright rim, then connect each curved trumpet ring
    ring_colors = ["f5f1e7"] + [spec[3] for spec in rings_spec]
    for idx in range(len(profiles) - 1):
        a, b = profiles[idx], profiles[idx + 1]
        shade = ring_colors[idx]
        theatre.shape(a + b, [(j, (j + 1) % samples, (j + 1) % samples + samples, j + samples)
                              for j in range(samples)], shade)

    # Recessed dark reflective glass curtain wall (curved slightly concave for oblique sheen)
    inner = profiles[-1]
    if normal_axis == "east":
        hub = (-162.55 + (cy + 93.22) * slope_k - 4.95, cy, center_z)
    elif normal_axis == "north":
        hub = (cx, cy - 4.95, center_z)
    else:
        hub = (cx, cy + 4.95, center_z)
    # Build triangulated fan with vertical sky-to-lobby color gradient
    g_verts = [hub] + inner
    g_faces = [(0, 1 + j, 1 + (j + 1) % samples) for j in range(samples)]
    start = len(theatre_glass.vertices)
    theatre_glass.vertices.extend(g_verts)
    theatre_glass.faces.extend([tuple(start + i for i in f) for f in g_faces])
    theatre_glass.colors.append(rgb("203540"))
    for vx, vy, vz in inner:
        t_sky = max(0.0, min(1.0, (vz - (center_z - height)) / (2 * height)))
        if t_sky > 0.58:
            theatre_glass.colors.append(rgb("385a6b"))  # sky reflection band
        elif t_sky > 0.25:
            theatre_glass.colors.append(rgb("243c48"))  # deep reflective blue-slate
        else:
            theatre_glass.colors.append(rgb("3c3a32"))  # warm dark lobby interior reflection

    # Subtle warm interior lobby ambiance deep behind the lower glazing (soft, non-glaring)
    if normal_axis == "east":
        gx = -162.55 + (cy + 93.22) * slope_k - 4.78
        theatre_glow.box(gx, cy, center_z - height * 0.56, .06, aperture * 0.92, 2.45, "6c593e")
    elif normal_axis == "north":
        theatre_glow.box(cx, cy - 4.78, center_z - height * 0.56, aperture * 0.92, .06, 2.45, "6c593e")
    else:
        theatre_glow.box(cx, cy + 4.78, center_z - height * 0.56, aperture * 0.92, .06, 2.45, "6c593e")

    # Fine architectural mullions across the recessed glass aperture
    for j in range(-4, 5):
        u_off = j * aperture * .145
        bottom = center_z - height * .76 + abs(j) * .20
        top = center_z + height * .76 - abs(j) * .35
        mh = max(.2, top - bottom)
        if normal_axis == "east":
            wy = cy + u_off
            mx = -162.55 + (wy + 93.22) * slope_k - 4.48
            theatre_mullion.box(mx, wy, bottom, .14, .09, mh, "c5b694")
        elif normal_axis == "north":
            theatre_mullion.box(cx + u_off, cy - 4.48, bottom, .09, .14, mh, "c5b694")
        else:
            theatre_mullion.box(cx + u_off, cy + 4.48, bottom, .09, .14, mh, "c5b694")
    for dz in (-2.75, -0.55, 1.65, 3.45):
        span = aperture * (1.28 if abs(dz) < 1.8 else 0.96)
        if normal_axis == "east":
            mx = -162.55 + (cy + 93.22) * slope_k - 4.44
            theatre_mullion.box(mx, cy, center_z + dz, .15, span, .09, "b9aa89")
        elif normal_axis == "north":
            theatre_mullion.box(cx, cy - 4.44, center_z + dz, span, .15, .09, "b9aa89")
        else:
            theatre_mullion.box(cx, cy + 4.44, center_z + dz, span, .15, .09, "b9aa89")

# Main east plaza facade (4 iconic sound caves)
for center_y, bay_width, aperture, height in [
    (-72.7, 39.6, 15.2, 5.90),
    (-35.2, 35.4, 13.8, 5.75),
    (-5.0,  25.0,  9.8, 5.50),
    (13.3,  11.4,  4.2, 5.30),
]:
    add_sound_cave(-162.55, center_y, bay_width, aperture, height, "east")

# Side wing sound caves positioned cleanly along the enclosed north/south facades
# without opening corner gaps on the OSM hull.
for cx_s, cy_s, ax in ((-184.0, 29.10, "north"), (-212.0, 29.55, "north"), (-184.0, -92.45, "south"), (-212.0, -91.95, "south")):
    # Shallow sealed trumpet alcove mounted flush on side wall
    c_z = 6.72
    s_n = 48
    profs = [[], [], []]
    for j in range(s_n):
        th = TAU * j / s_n
        cc, ss = math.cos(th), math.sin(th)
        throat = 1 - .28 * math.exp(-((ss - .22) / .29) ** 2)
        u_o, z_o = 11.2 * cc * throat, c_z + 5.2 * ss
        d_sign = 1.0 if ax == "north" else -1.0
        profs[0].append((cx_s + u_o * 1.16, cy_s + d_sign * .06, c_z + (z_o - c_z) * 1.12))
        profs[1].append((cx_s + u_o, cy_s + d_sign * .28, z_o))
        profs[2].append((cx_s + u_o * .88, cy_s - d_sign * .08, c_z + (z_o - c_z) * .92))
    for a, b, sh in ((profs[0], profs[1], "f6f2e9"), (profs[1], profs[2], "c5bfb2")):
        theatre.shape(a + b, [(j, (j + 1) % s_n, (j + 1) % s_n + s_n, j + s_n) for j in range(s_n)], sh)
    theatre_glass.shape(profs[2], [tuple(range(s_n))], "243c48")

landmark = theatre.finish("National_Taichung_Theatre_curved_silhouette", smooth=True)
plaster = solid.copy()
plaster.name = "Pale theatre walls and reflected plaza light"
shader = plaster.node_tree.nodes.get("Principled BSDF")
shade = next(node for node in plaster.node_tree.nodes if node.type == "VERTEX_COLOR")
plaster.node_tree.links.new(shade.outputs["Color"], shader.inputs["Base Color"])
plaster.node_tree.links.new(shade.outputs["Color"], shader.inputs["Emission Color"])
shader.inputs["Emission Strength"].default_value = .22
shader.inputs["Roughness"].default_value = .62
landmark.data.materials[0] = plaster

tglass_obj = theatre_glass.finish("National_Taichung_Theatre_recessed_glazing", smooth=True)
tglass_mat = solid.copy()
tglass_mat.name = "Theatre dark reflective glazing"
tg_bsdf = tglass_mat.node_tree.nodes.get("Principled BSDF")
tg_bsdf.inputs["Roughness"].default_value = .12
tg_bsdf.inputs["Metallic"].default_value = .32
tg_bsdf.inputs["Specular IOR Level"].default_value = .88
tglass_obj.data.materials[0] = tglass_mat

theatre_mullion.finish("National_Taichung_Theatre_mullions")
tglow_obj = theatre_glow.finish("National_Taichung_Theatre_lobby_glow")
tglow_mat = solid.copy()
tglow_mat.name = "Theatre warm interior glow"
tgl_bsdf = tglow_mat.node_tree.nodes.get("Principled BSDF")
tgl_vc = next(node for node in tglow_mat.node_tree.nodes if node.type == "VERTEX_COLOR")
tglow_mat.node_tree.links.new(tgl_vc.outputs["Color"], tgl_bsdf.inputs["Emission Color"])
tgl_bsdf.inputs["Emission Strength"].default_value = .16
tglow_obj.data.materials[0] = tglow_mat


front = Mesh()
arcade_lights = Mesh()
night_windows = [Mesh(), Mesh(), Mesh()]  # 0: early, 1: mid, 2: late staggered lighting phases
shop_glass = []
upper_glass = []
frontage_rings = []
# Small profile details are batched into one vertex-painted mesh. The changing
# setback, roofline, arcade depth and bay widths do the work at street distance.
def arch(x, y, width, spring, color, depth=0.78, accent="cfc4ab"):
    r=width/2
    for i in range(14):
        a=math.pi*i/14; b=math.pi*(i+1)/14
        ring=[(x+(r+t)*math.cos(angle), y, spring+(r+t)*math.sin(angle))
              for t,angle in ((0,a),(.30,a),(.30,b),(0,b))]
        front.shape(ring+[(vx,y+depth,vz) for vx,_,vz in ring],
                    [(0,1,2,3),(7,6,5,4),(0,4,5,1),(1,5,6,2),(2,6,7,3),(3,7,4,0)],color)
    # Sculpted keystone & moulded outer archivolt highlight at crown
    front.box(x,y-.05,spring+r+.04,.34,.22,.40,accent)
    front.box(x,y+depth*.5,spring+r+.32,width+.56,depth+.06,.22,accent)

def window(x,y,z,w,h,trim,glass,balcony=False):
    front.box(x,y-.065,z-.12,w+.24,.23,h+.24,trim)
    front.box(x,y-.205,z,w,.115,h,glass)
    upper_pane(x,y-.266,z,w,h,int(abs(x+z))%4)
    front.box(x,y-.284,z,.052,.07,h,trim)
    front.box(x,y-.277,z+h*.68,w,.072,.07,trim)
    front.box(x,y-.26,z-.17,w+.36,.50,.12,"afa995")
    if balcony:
        front.box(x,y-.56,z-.22,w+.53,1.15,.16,"b9b29e")
        for f in (-.5,-.25,0,.25,.5):
            cx=x+f*(w+.40)
            front.box(cx,y-1.05,z-.06,.045,.06,.83,"566762")
        front.box(x,y-1.05,z+.73,w+.50,.10,.075,"718078")

def window_wall(x,y,z,w,h,bays,trim,seed):
    tones=("537780","64828a","446872","718b90","55727a")
    pitch=w/bays
    for i in range(bays):
        cx=x-w/2+(i+.5)*pitch
        front.box(cx,y-.17,z,pitch-.10,.12,h,tones[(i+seed)%len(tones)])
        upper_pane(cx,y-.235,z,pitch-.12,h,(i+seed)%4)
        front.box(cx+pitch/2-.04,y-.30,z,.11,.19,h,trim)
        front.box(cx,y-.26,z+h*.71,pitch,.10,.09,trim)
    front.box(x,y-.15,z-.16,w+.15,.49,.16,trim)

def planter(x,y,z,w,depth=1.0):
    front.box(x,y,z,w,depth,.38,"877c67")
    front.box(x,y,z+.38,w-.14,depth-.12,.07,"514e3c")
    n=max(2,round(w/1.25))
    for i in range(n):
        f=(i+.5)/n
        front.ellipsoid(x+w*(f-.5),y,z+.57,w/n*.55,depth*.48,.32,
                        ("57674b","667954","768260")[i%3],3,7)

def glass_pane(x,y,z,w,h,tile,frame="525d58",lintel="8f998c",recess=0.34):
    # Crop a single design from the four-column original shopfront photograph.
    # A 1.1–1.5 m portal keeps the photographed view close to its native aspect,
    # recessed inside a true 3D jamb & transom reveal for crisp lateral parallax.
    u=.25*tile
    shop_glass.append(([(x-w/2,y,z),(x+w/2,y,z),(x+w/2,y,z+h),(x-w/2,y,z+h)],
                       [(u+.002,.012),(u+.248,.012),(u+.248,.98),(u+.002,.98)]))
    front.box(x-w/2-.055,y-recess*.45,z-.06,.11,recess,h+.14,frame)
    front.box(x+w/2+.055,y-recess*.45,z-.06,.11,recess,h+.14,frame)
    front.box(x,y-recess*.45,z+h,w+.22,recess,.11,lintel)
    front.box(x,y-recess*.42,z-.14,w+.22,recess,.14,"6e695c")

def upper_pane(x,y,z,w,h,tile):
    u=tile/4
    upper_glass.append(([(x-w/2,y,z),(x+w/2,y,z),(x+w/2,y,z+h),(x-w/2,y,z+h)],
                        [(u+.003,.005),(u+.247,.005),(u+.247,.995),(u+.003,.995)]))
    # Assign ~72% of upper-floor windows into 3 staggered night-lighting phases (early/mid/late)
    # with distinct realistic color temperatures (2700K warm amber, 3400K soft warm, 4200K office white).
    h_idx = abs(int(round(x * 7.3)) * 31 + int(round(z * 11.7)) * 17 + tile * 13)
    if (h_idx % 10) < 7:
        phase = h_idx % 3
        col = ("ffd384", "ffe9bc", "d9ebff")[(h_idx // 3) % 3]
        pad_w, pad_h = w * .90, h * .86
        night_windows[phase].box(x, y - .014, z + h * .07, pad_w, .022, pad_h, col)

def sign_type(label,x,y,z,w,h,color,font=None):
    curve=bpy.data.curves.new("Letter shapes","FONT")
    curve.body=label;curve.align_x="CENTER";curve.align_y="CENTER";curve.resolution_u=4
    if font: curve.font=font
    lettering=bpy.data.objects.new("Temporary type outline",curve)
    scene.collection.objects.link(lettering)
    evaluated=lettering.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh=evaluated.to_mesh()
    try:
        if not mesh.vertices: return
        lo=min(v.co.x for v in mesh.vertices);hi=max(v.co.x for v in mesh.vertices)
        low=min(v.co.y for v in mesh.vertices);high=max(v.co.y for v in mesh.vertices)
        scale=min(w/max(.01,hi-lo),h/max(.01,high-low))
        vertices=[(x+(v.co.x-(lo+hi)/2)*scale,y,z+(v.co.y-(low+high)/2)*scale) for v in mesh.vertices]
        mesh.calc_loop_triangles();front.shape(vertices,[tuple(t.vertices) for t in mesh.loop_triangles],color)
    finally:
        evaluated.to_mesh_clear();bpy.data.objects.remove(lettering,do_unlink=True);bpy.data.curves.remove(curve)

font_paths=[Path("C:/Windows/Fonts/msjhbd.ttc"),Path("/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc")]
cjk=next((bpy.data.fonts.load(str(f)) for f in font_paths if f.exists()),None)
signs=[("林間書房","PARK BOOKS"),("茶與日常","TEA ROOM"),("穀日麵包","GRAIN BAKERY"),("木庭茶舖","TIMBER TEA"),
       ("晴光花室","FLORAL ATELIER"),("澄光藝廊","PARKSIDE GALLERY"),("蒔光植栽","GREEN HOUSE"),("日向工房","DAYLIGHT STUDIO")]
for k,(x,w,y,h,style,wall,trim,tile) in enumerate(FRONTAGES):
    left=x-w/2;right=x+w/2;depth=9.3 if k<4 else 10
    frontage_rings.append([[left,y-2.2],[right,y-2.2],[right,y+depth],[left,y+depth]])
    # Primary three adjacent hero storefronts (k=1 terrace, k=2 stone_arcade, k=3 tea_house)
    # open a true 2.65–2.75 m walkable recessed 1F arcade loggia (aligned with TC-C3 & procedural-tw-v4)
    # so lateral camera motion reveals unmistakable 3D parallax across piers, mullions, and recessed doors.
    deep_arcade = k in (1, 2, 3)
    arcade_recess = 1.35 if deep_arcade else 0.0
    arcade_ceiling_z = 3.58 if k == 2 else 3.36
    if deep_arcade:
        # 1F recessed interior shell behind true open loggia
        front.box(x, y+arcade_recess+(depth-arcade_recess)/2, .16, w, depth-arcade_recess, arcade_ceiling_z-.16, wall)
        # 2F+ upper mass overhanging flush to street wall line y
        front.box(x, y+depth/2, arcade_ceiling_z, w, depth, h-.60-arcade_ceiling_z+.16, wall)
        # Loggia paving, shadowed coffered ceiling soffit, and side party walls
        front.box(x, y-.12, .165, w-.08, 2.95, .04, "b2a996")
        front.box(x, y-.12, arcade_ceiling_z-.14, w-.12, 2.95, .14, "6d6558" if k == 2 else "5a493c")
        for sx in (left+.16, right-.16):
            front.box(sx, y-.05, .18, .30, 2.75, arcade_ceiling_z-.22, "a89c86" if k != 3 else "6c5647")
        # Recessed warm ceiling downlights inside the shadowed loggia
        n_lights = max(3, round(w / 4.2))
        for li in range(n_lights):
            lx = left + (li + .5) * w / n_lights
            arcade_lights.box(lx, y-.12, arcade_ceiling_z-.19, .58, .58, .05, "ffe3aa")
            front.box(lx, y-.12, arcade_ceiling_z-.16, .74, .74, .035, "4a443b")
    else:
        front.box(x,y+depth/2,.16,w,depth,h-.60,wall)
    front.box(x,y+depth/2,h-.42,w-.32,depth-.32,.18,"867f70")
    for sy in (y+.12,y+depth-.12):
        front.box(x,sy,h-.43,w,.25,.48,trim)
    for sx in (left+.11,right-.11):
        front.box(sx,y+depth/2,h-.43,.23,depth,.48,trim)
    front.box(x,y+.02,h-.12,w+.26,.4,.17,trim)
    if k not in (0,2):
        front.box(x+w*.14,y+depth*.67,h-.24,w*.25,depth*.32,.86,wall)
        front.box(x+w*.14,y+depth*.67,h+.60,w*.25+.22,depth*.32+.22,.13,trim)
    # Parapet returns, drain stacks and the condenser fan guards are visible
    # from a block away as well as from the elevated game board.
    for i in range(2):
        cx=left+1.9+i*1.35
        front.box(cx,y+depth*.70,h-.23,1.08,1.24,.62,"a7aba1")
        front.pole((cx,y+depth*.70,h+.39),(cx,y+depth*.70,h+.43),.40,"687169",sides=14)
        for rib in (-.23,-.09,.09,.23):
            front.box(cx+rib,y+depth*.70,h+.435,.034,.59,.024,"a6a99b")
    front.pole((right-.21,y-.17,.25),(right-.21,y-.17,h-.45),.08,trim,sides=8)
    # Recessed storefronts fill individual bays with genuine 3D door/window reveals.
    bays=max(3,round(w/3.6));spacing=(w-.65)/bays
    shop_y = y + arcade_recess - .06 if deep_arcade else y - .09
    frame_col = "4c3b31" if k == 3 else ("595449" if k == 2 else "525d58")
    for b in range(bays):
        bx=x+(b-(bays-1)/2)*spacing
        # Alternate slightly deeper door portal on middle bay for extra 3D depth
        door_extra = .22 if (deep_arcade and b == bays // 2) else 0.0
        glass_pane(bx-.64,shop_y+door_extra,.31,1.18,2.44,tile,frame=frame_col,recess=.38 if deep_arcade else .20)
        glass_pane(bx+.64,shop_y+door_extra,.31,1.18,2.44,(tile+(b==bays-1))%4,frame=frame_col,recess=.38 if deep_arcade else .20)
        if deep_arcade:
            # Warm shopfront interior glow accent bar above recessed transom
            arcade_lights.box(bx,shop_y-.05,2.78,2.2,.08,.07,"ffdea0")
    arcade=style in ("brick_arcade","stone_arcade")
    if arcade:
        n=max(3,round(w/3.75));pitch=w/n; soffit=2.24
        pier_y = y - 1.50
        for b in range(n):
            cx=left+(b+.5)*pitch
            arch(cx,pier_y-.36,pitch-.52,soffit,trim,depth=.78 if k==2 else .52)
        for i in range(n+1):
            cx=left+i*pitch
            front.box(cx,pier_y,.16,.56,.78,2.18,wall)
            front.box(cx,pier_y,.16,.70,.92,.28,"9c907b" if k==2 else trim)
            front.box(cx,pier_y,2.12,.72,.94,.24,trim)
            if k==2:
                # Chamfered stone pedestal & inner arcade pilaster band
                front.box(cx,pier_y,.44,.64,.86,.12,"c4b698")
                front.box(cx,y+arcade_recess-.10,.18,.42,.24,arcade_ceiling_z-.24,wall)
        front.box(x,y-.62,3.95,w+.32,3.15,.30,trim)
        if k==2:
            # Classical stone stringcourse belt moldings between 2F and 3F
            front.box(x,y-.08,4.16,w+.36,.44,.16,"c9bc9f")
            front.box(x,y-.06,7.55,w+.28,.34,.14,"c9bc9f")
            front.box(x,y-.12,h-.58,w+.36,.52,.24,"d3c6aa")
        if style=="brick_arcade":
            # Staggered terracotta panel joints and a stepped masonry cornice.
            for level in range(9):
                for b in range(8):
                    bx=left+.90+(b+(level%2)*.44)*2.37
                    if bx<right-.6:front.box(bx,y-.028,4.32+level*.85,.83,.08,.10,"b98164")
            for i in range(15):front.box(left+.42+i*w/15,y-.19,h-.67,.33,.56,.39,trim)
        for r in range(2):
            for i in range(n):
                window(left+(i+.5)*pitch,y,4.65+r*3.35,pitch*.60,2.24,trim,
                       ("546b6e","6b7f7c","53686b")[(r+i)%3],style=="stone_arcade" and r==0)
    elif style in ("terrace","garden_bays"):
        if deep_arcade:
            # Ground-level warm stone colonnade framing the 2.65 m shaded loggia
            n_col = 5
            for i in range(n_col + 1):
                cx = left + i * (w / n_col)
                front.box(cx, y-1.35, .16, .48, .58, 3.16, "b9a88d")
                front.box(cx, y-1.35, .16, .60, .70, .28, "8d7f6a")
                front.box(cx, y-1.35, 3.10, .58, .68, .22, trim)
            front.box(x, y-.70, 3.30, w+.24, 1.90, .26, trim)
        for r in range(2):
            z=4.7+r*3.10;n=4 if k<4 else 3; pitch=w/n
            window_wall(x,y,z,w-.70,2.18,n*2,trim,r)
            front.box(x,y-.73,z-.29,w-.18,1.72,.23,wall)
            for i in range(n):
                bx=left+(i+.5)*pitch
                front.box(bx,y-1.40,z-.06,pitch-.62,.22,.60,trim)
                planter(bx,y-1.35,z+.48,pitch*.58,.47)
            if not deep_arcade:
                front.box(x,y-.77,3.32,w+.1,1.68,.23,trim)
    elif style in ("glass_gallery","fins"):
        n=4 if style=="glass_gallery" else 5
        for r in range(2):
            z=4.38+r*2.65
            window_wall(x,y,z,w-.48,2.53,n*2,trim,k+r)
        if style=="fins":
            for i in range(22):
                bx=left+.43+i*(w-.86)/21
                front.box(bx,y-.55,4.22,.12,.92,5.37,"9c8769")
        else:
            for i in (0,2,4):
                bx=left+.22+i*(w-.44)/4
                front.box(bx,y-.37,3.56,.32,.68,h-3.63,trim)
        front.box(x,y-.74,3.46,w+.12,1.72,.21,trim)
    else:
        # Timber Tea House (k=3) upgraded with deep 2.65 m timber-and-stone arcade,
        # washed-stone framing pilasters (procedural-tw-v4 palette), deep window reveal,
        # varied cedar louvers, projecting eave rafters, and planter rail.
        if style == "tea_house":
            n_col = 4
            for i in range(n_col + 1):
                cx = left + .24 + i * (w - .48) / n_col
                front.box(cx, y-1.36, .16, .46, .52, .52, "9e9a8f")  # washed-stone plinth
                front.box(cx, y-1.36, .68, .34, .38, 2.58, "4f3b2f")  # dark walnut timber post
                front.box(cx, y-1.36, 3.16, .48, .56, .20, "6b5140")  # timber bracket capital
            # Projecting timber canopy with visible wooden rafters underneath
            front.box(x, y-.76, 3.36, w+.42, 2.25, .24, "564135")
            for ri in range(13):
                rx = left + .45 + ri * (w - .90) / 12
                front.box(rx, y-.92, 3.24, .09, 1.85, .14, "745742")
            # Washed-stone vertical edge frames & upper cornice breaking the brown box
            for sx in (left+.34, right-.34):
                front.box(sx, y-.06, 3.55, .68, .44, h-3.75, "c5bfb2")
            front.box(x, y-.09, 3.60, w+.14, .42, .22, "c5bfb2")
            front.box(x, y-.18, h-.55, w+.34, .68, .24, "5c4538")
            window_wall(x, y, 4.18, w-1.55, 2.72, 8, "4a3a32", k)
            # Staggered warm cedar vertical sun-louvers leaving central window bay open for depth
            for i in range(round(w*1.6)):
                bx = left + .82 + i * .58
                if bx < right - .82 and not (x - 2.1 < bx < x + 2.1):
                    front.box(bx, y-.48, 4.02, .11, .56, 3.05, "6e4f3b" if i % 2 else "5c4334")
            planter(x, y-.85, 3.62, 4.1, .58)
        else:
            window_wall(x,y,4.28,w-.62,2.35,max(4,round(w/1.5)),trim,k)
            for i in range(round(w*1.5)):
                bx=left+.32+i*.61
                if bx<right-.22:front.box(bx,y-.43,4.13,.10,.53,2.72,trim)
            front.box(x,y-.78,3.35,w+.30,1.87,.22,trim)
        if style=="lantern":
            for b in range(3):
                bx=left+(b+.5)*w/3
                front.hull([chamfer(bx,y+5,h-.35,2.04,3.82,.18),chamfer(bx+.44,y+5,h+.73,1.24,3.62,.14)],"839d9c")
    # Small original signage and grounded shop furnishing breaks repeat patterns.
    board_z=3.38 if arcade else (3.14 if style=="tea_house" else 3.02)
    board_y=y-1.88 if arcade else (y-1.66 if deep_arcade else y-.18)
    front.box(x,board_y,board_z-.32,min(5.15,w*.53),.16,.65,("445a52","684c3d","716146","345c5f")[k%4])
    label,latin=signs[k]
    sign_type(label if cjk else latin,x,board_y-.088,board_z+.09,w*.36,.32,"f0e5c8",cjk)
    sign_type(latin,x,board_y-.09,board_z-.19,min(3.3,w*.36),.11,"d4c7a9")
    planter(right-1.12,y-1.06,.17,1.38,.72)
    front.box(left+.72,y-1.06,.19,.71,.11,.75,"776850")
    front.box(left+.72,y-1.14,.30,.51,.045,.52,"4a5d52")
    for n in range(3):front.box(left+.72,y-1.176,.43+.095*n,.30-n*.03,.01,.018,"d3bf8b")
    if y>24:
        # Footprint 336673482 steps back 18 m: dressed pedestrian forecourt
        # occupies that recess rather than pulling the surveyed wall to the curb.
        front.box(x,(13+y)/2,.157,w,y-13,.045,"b3a894")
        for i in range(5):
            front.box(x,14.2+i*3.7,.203,w-.12,.055,.012,"928b79")
        for sx in (left+1.75,right-1.75):planter(sx,19,.21,2.15,2.5)
        for sx in (x-2.3,x+2.3):
            front.box(sx,21.5,.22,2.28,.55,.35,"8b8170")
            front.box(sx,21.5,.57,2.46,.64,.10,"a48665")
facades=front.finish("Arcades_balconies_glazing_and_shops")
facades["shop_x"]=json.dumps(SHOP_XS)
facades["frontage_rings"]=json.dumps(frontage_rings)
facades["frontage_styles"]=json.dumps([unit[4] for unit in FRONTAGES])
facades["reference_way"]="336673482; street elevations are original illustrations"

alights_obj = arcade_lights.finish("Arcade_warm_recessed_lights")
alights_mat = solid.copy()
alights_mat.name = "Warm recessed arcade downlights"
al_bsdf = alights_mat.node_tree.nodes.get("Principled BSDF")
al_vc = next(node for node in alights_mat.node_tree.nodes if node.type == "VERTEX_COLOR")
alights_mat.node_tree.links.new(al_vc.outputs["Color"], al_bsdf.inputs["Emission Color"])
al_bsdf.inputs["Emission Strength"].default_value = .95
alights_obj.data.materials[0] = alights_mat

# 3 staggered night-window meshes controlled independently by the single day/night timeline
for phase_idx, phase_name in enumerate(("early", "mid", "late")):
    nw_obj = night_windows[phase_idx].finish(f"Frontage_night_windows_{phase_name}")
    nw_mat = solid.copy()
    nw_mat.name = f"Frontage night windows ({phase_name})"
    nw_bsdf = nw_mat.node_tree.nodes.get("Principled BSDF")
    nw_vc = next(node for node in nw_mat.node_tree.nodes if node.type == "VERTEX_COLOR")
    nw_mat.node_tree.links.new(nw_vc.outputs["Color"], nw_bsdf.inputs["Emission Color"])
    nw_bsdf.inputs["Emission Strength"].default_value = 1.15
    nw_mat.surface_render_method = "BLENDED"
    nw_obj.data.materials[0] = nw_mat

park=Mesh()
park_foliage_smooth=Mesh()
canopies=[]
hero_tree_xs=[]
for k in range(62):
    if k<16:
        x=-81+k*9.0; y=rng.uniform(-15.0,-13.1)
    else:
        x=rng.uniform(-130,128); y=rng.uniform(-69,-22)
    if abs(x-JUNCTIONS[0][0])<8:continue
    # Keep trees off the Theater reflecting pools (-143..-121) and out of Huilai Rd
    if -145 < x < -118 and -82 < y < 22: continue
    is_row = k < 16
    is_hero = is_row and (-38 <= x <= 14)
    h=rng.uniform(4.7,6.2) if is_row else rng.uniform(4.3,6.5)
    # Sunlit warm olive-green crown gradient vs deep shaded underside for natural depth
    tree=rng.choice((
        ["385f3c","4f7c44","69944c","88ad58"],
        ["345843","497550","628e58","7ea664"],
        ["43643b","5c8343","789d51","93b360"]
    ))
    canopies.append([round(x,2),round(y,2),round(h+.45,2),1 if is_hero else 0])
    if is_row:
        hero_tree_xs.append((x, y, h))
        # Dressed stone tree pit curb on the park sidewalk
        park.box(x,y,.17,1.55,1.55,.11,"9f9788")
        park.box(x,y,.26,1.25,1.25,.05,"5d5646")
    # Tapered organic trunk with root flare & fork into spreading scaffold limbs
    mid_x, mid_y, mid_z = x+.12, y+.06, h*.58
    park.pole((x,y,.17),(mid_x,mid_y,mid_z),.26 if is_hero else .20,"6e5e48",.16 if is_hero else .14,sides=10 if is_hero else 8)
    park.pole((mid_x,mid_y,mid_z),(x+.24,y+.14,h),.16 if is_hero else .14,"75654e",.09,sides=8)
    rings_n, segs_n = (7, 12) if is_hero else (5, 9)
    # Shaded lower-inner crown core + warm sunlit upper canopy clusters (smooth shaded!)
    park_foliage_smooth.ellipsoid(x,y,h+.45,2.25 if is_hero else 1.94,2.05 if is_hero else 1.78,1.38,tree[0],rings_n,segs_n,.09)
    park_foliage_smooth.ellipsoid(x+.35,y+.30,h+1.35,2.15 if is_hero else 1.72,1.95 if is_hero else 1.58,1.18,tree[3],rings_n,segs_n,.08)
    n_boughs = 14 if is_hero else 10
    for j in range(n_boughs):
        ang=j*(TAU/n_boughs) + (k*.37)
        distance=rng.uniform(1.15,3.10 if is_hero else 2.55)
        dx=distance*math.cos(ang); dy=distance*math.sin(ang)
        ht=h+rng.uniform(-.35,1.55 if is_hero else 1.18)
        if j < (6 if is_hero else 5):
            park.pole((mid_x,mid_y,mid_z+.4),(x+dx*.82,y+dy*.82,ht-.15),.11 if is_hero else .095,"72624c",.034,7 if is_hero else 6)
        # Upper and sun-facing (-X/-Y afternoon sun) clusters get brighter warm-green vertex color
        sun_side = 1 if (dx < .4 or ht > h + .45) else 0
        c_idx = 3 if (ht > h + .85) else (2 if sun_side else (1 if j % 2 else 0))
        rad_c = rng.uniform(1.12, 1.48) if is_hero else 1.13
        park_foliage_smooth.ellipsoid(x+dx,y+dy,ht,rad_c,rad_c*.95,rad_c*.82,tree[c_idx],6 if is_hero else 5,10 if is_hero else 8,.14)
for x in range(-78,60,9):
    park.box(x,-19,.20,6.8,.83,.50,"718653")
    if x%3==0:
        for y in (-.18,0,.18):
            park.box(x,-13.1+y,.58,1.86,.14,.09,"966c45")
        for dx in (-.67,.67):
            park.box(x+dx,-13.1,.16,.13,.45,.42,"595f56")
        park.box(x,-13.35,.8,1.86,.09,.29,"a17b51")
lamp_bulbs = Mesh()
lamp_positions = []
for x in range(-72,91,26):
    for y in (-8.6,8.75):
        park.pole((x,y,.16),(x,y,6.0),.10,"686e66",.072)
        sign=1 if y<0 else -1
        park.pole((x,y,5.77),(x,y+sign*1.36,6.12),.068,"828780",.05)
        park.box(x,y+sign*1.36,6.02,.4,.69,.13,"565e5c")
        # Emissive underside luminaire diffuser for dusk/night fade-in
        lamp_bulbs.box(x,y+sign*1.36,5.96,.34,.60,.07,"ffe0a3")
        lamp_positions.append([round(x,2), round(y+sign*1.36,2), 6.0])
for x,half,through in JUNCTIONS:
    for sign in (-1,1):
        y=sign*8.7
        park.pole((x+sign*6,y,.16),(x+sign*6,y,5.44),.12,"6d766f",.09)
        park.pole((x+sign*6,y,5.38),(x+sign*6,sign*2.5,5.38),.07,"717c78",.05)
        park.box(x+sign*6,sign*3.45,4.91,.37,1.16,.53,"3e4847")
items=park.finish("Park_trees_benches_lamps_and_signals")
items["crowns"]=json.dumps([[c[0],c[1],c[2]] for c in canopies],separators=(",",":"))
bulbs_obj=lamp_bulbs.finish("Park_streetlamp_bulbs")
bulbs_obj["lamp_positions"]=json.dumps(lamp_positions,separators=(",",":"))
bulbs_mat=solid.copy()
bulbs_mat.name="Warm streetlamp luminaires"
bl_bsdf=bulbs_mat.node_tree.nodes.get("Principled BSDF")
bl_vc=next(node for node in bulbs_mat.node_tree.nodes if node.type=="VERTEX_COLOR")
bulbs_mat.node_tree.links.new(bl_vc.outputs["Color"],bl_bsdf.inputs["Emission Color"])
bl_bsdf.inputs["Emission Strength"].default_value=1.45
bulbs_obj.data.materials[0]=bulbs_mat
canopy_obj=park_foliage_smooth.finish("Park_tree_canopies_smooth",smooth=True)
canopy_mat=solid.copy()
canopy_mat.name="Sunlit park camphor crowns"
cm_bsdf=canopy_mat.node_tree.nodes.get("Principled BSDF")
cm_bsdf.inputs["Roughness"].default_value=.84
canopy_obj.data.materials[0]=canopy_mat

# Light shelter and information board at the model bus stop; passengers and
# vehicle path are separate from its footprint.
stop=Mesh()
for x in (-10.2,-6.0):
    stop.box(x,-11.95,.16,.11,.14,2.7,"61675d")
    stop.box(x,-10.67,2.81,.10,2.70,.11,"637066")
stop.box(-8.1,-11.26,2.88,5.22,2.57,.14,"d0cab5")
stop.box(-8.1,-12.1,.35,4.3,.09,1.82,"7e9186")
stop.box(-8.1,-11.62,.62,3.12,.38,.09,"a7845e")
for x in (-9.2,-7.0):stop.box(x,-11.62,.16,.10,.32,.45,"535f5a")
stop.pole((-11.8,-9.12,.16),(-11.8,-9.12,2.9),.063,"737e73")
stop.box(-11.8,-9.12,2.32,.61,.08,.63,"427d70")
for x in range(-76,60,8):
    if abs(x-.157)<6:continue
    stop.box(x,11.75,.16,.7,.72,.44,"a79680")
    for offset in (0,.25,-.19):
        stop.ellipsoid(x+offset,11.75,.79,.29,.30,.44,"648158",4,7,.12)
stop.finish("Bus_shelter_stop_and_planters")


def vehicle(bus=False):
    body=Mesh(); title="Bus" if bus else "Car"
    if bus:
        body.hull([chamfer(0,0,.37,10.75,2.4,.24),chamfer(0,0,.64,11.05,2.48,.24),
                   chamfer(0,0,2.81,11.05,2.48,.24),chamfer(0,0,3.1,10.8,2.4,.24)],"dfd7bd")
        for side in (-1,1):
            y=1.245*side
            body.box(0,y,.56,10.48,.04,.59,"167772")
            body.box(0,y,1.13,10.48,.045,.12,"e5ae55")
            body.box(0,y,1.38,10.5,.035,1.38,"29454d")
            for j in range(7):
                body.box(-4.43+j*1.38,y+side*.027,1.48,1.21,.028,1.11,
                         ("547b7d","476b72","698485")[j%3])
            for j in (1.9,2.61,3.32):
                body.box(j,y+side*.05,.59,.59,.035,1.98,"344e53")
            for x in (-4.8,-4.3,-3.8,-3.3):
                body.box(x,y+side*.049,.73,.28,.04,.055,"334d4d")
        for x in (-5.55,5.55):
            body.box(x,0,1.39,.04,2.01,1.28,"3c5961")
            for y in (-.83,.83): body.box(x*1.001,y,.84,.065,.41,.16,"fff0be" if x>0 else "b35b4b")
            body.box(x,0,.45,.10,1.98,.13,"3d5152")
        body.box(5.59,0,2.29,.05,1.83,.33,"34423c")
        body.box(-.59,0,3.08,3.1,1.58,.28,"c0c3b8")
        for j in range(8):body.box(-1.7+j*.31,0,3.36,.12,.95,.04,"677a78")
        wheels=(-3.3,3.5);wy=1.20;wr=.54
    else:
        body.hull([chamfer(0,0,.24,4.42,1.71,.27),chamfer(0,0,.49,4.61,1.86,.25),
                   chamfer(0,0,.91,4.42,1.78,.31)],"e9e7d8")
        body.hull([chamfer(-.19,0,.90,2.94,1.65,.28),chamfer(-.26,0,1.44,1.76,1.38,.19)],"4c6366")
        body.hull([chamfer(-.26,0,1.43,1.80,1.40,.19),chamfer(-.26,0,1.49,1.62,1.26,.19)],"e5e2d5")
        for side in (-1,1):
            body.box(-.31,side*.80,.91,.095,.05,.50,"7b8b88")
            body.box(.72,side*.95,.94,.24,.13,.12,"d7d7cb")
            body.box(.12,side*.895,.79,.2,.04,.04,"647472")
            body.box(2.18,side*.58,.66,.13,.47,.15,"fff2cd")
            body.box(-2.17,side*.55,.62,.12,.51,.16,"a85246")
        body.box(2.23,0,.39,.10,.79,.16,"36494c")
        wheels=(-1.4,1.42);wy=.88;wr=.32
    for x in wheels:
        for side in (-1,1):
            body.pole((x,side*(wy-.12),wr),(x,side*(wy+.105),wr),wr,"333b3c",sides=16)
            body.pole((x,side*(wy+.108),wr),(x,side*(wy+.12),wr),wr*.54,"a7aca2",sides=14)
            body.pole((x,side*(wy+.125),wr),(x,side*(wy+.131),wr),wr*.19,"4e5a58",sides=10)
    return body.finish(title)


vehicle(True)
vehicle()
for n,(top,pants,skin,hair) in enumerate((("dba654","49575d","c29072","3f3b34"),
                                           ("627c8d","6c6c5e","c99c7d","403e38"),
                                           ("b07460","465955","bb876a","514336"))):
    person=origin("Walker_"+str(n))
    torso=Mesh()
    torso.ellipsoid(0,0,1.14,.155,.211,.335,top,5,9)
    torso.pole((.01,0,1.36),(.02,0,1.5),.083,skin)
    torso.ellipsoid(.025,0,1.56,.122,.118,.17,skin,5,9)
    torso.ellipsoid(-.007,0,1.65,.124,.121,.101,hair,4,9)
    torso.finish("Body_"+str(n),person)
    for j,side in enumerate((-1,1)):
        leg=Mesh()
        leg.pole((0,0,0),(.013,0,-.40),.088,pants,.065)
        leg.pole((.013,0,-.40),(-.013,0,-.79),.065,pants,.046)
        leg.ellipsoid(.051,0,-.823,.135,.064,.060,"514c42",4,8)
        leg.finish(f"Leg{n}{j}",person,(0,side*.091,.89))
        arm=Mesh()
        arm.pole((0,0,0),(-.041,side*.031,-.22),.074,top,.057)
        arm.pole((-.041,side*.031,-.22),(.034,side*.038,-.438),.052,skin,.037)
        arm.ellipsoid(.044,side*.038,-.447,.049,.042,.057,skin,4,7)
        arm.finish(f"Arm{n}{j}",person,(-.012,side*.185,1.345))

def picture_material(name,filename,transparent=False):
    mat=bpy.data.materials.new(name); mat.use_nodes=True
    shader=mat.node_tree.nodes.get("Principled BSDF")
    image=bpy.data.images.load(str(filename),check_existing=True)
    tex=mat.node_tree.nodes.new("ShaderNodeTexImage");tex.image=image
    mat.node_tree.links.new(tex.outputs["Color"],shader.inputs["Base Color"])
    if transparent:
        cut=mat.node_tree.nodes.new("ShaderNodeMath");cut.operation="GREATER_THAN"
        cut.inputs[1].default_value=.34
        mat.node_tree.links.new(tex.outputs["Alpha"],cut.inputs[0])
        mat.node_tree.links.new(cut.outputs[0],shader.inputs["Alpha"])
        shader.inputs["Roughness"].default_value=.92
        mat.surface_render_method="DITHERED"
        mat.use_backface_culling=False
    else:
        shader.inputs["Roughness"].default_value=.46
    return mat

def quads(name,surfaces,mat):
    mesh=bpy.data.meshes.new(name)
    pts=[];faces=[]
    for vertices,uvs in surfaces:
        off=len(pts); pts.extend(vertices);faces.append(tuple(range(off,off+4)))
    mesh.from_pydata(pts,[],faces);mesh.update()
    uv=mesh.uv_layers.new(name="UVMap")
    for i,(_,uvs) in enumerate(surfaces):
        for j in range(4): uv.data[4*i+j].uv=uvs[j]
    obj=bpy.data.objects.new(name,mesh);scene.collection.objects.link(obj)
    mesh.materials.append(mat)
    return obj


shopmat=picture_material("Original shopfront inset atlas",ROOT/"shopfronts.jpg")
quads("Frontage_door_and_display_insets",shop_glass,shopmat)

def baked_texture(name,w,h,pixels,roughness):
    image=bpy.data.images.new(name,w,h)
    image.pixels.foreach_set(pixels)
    image.file_format="PNG";image.pack()
    material=bpy.data.materials.new(name);material.use_nodes=True
    shader=material.node_tree.nodes.get("Principled BSDF")
    tex=material.node_tree.nodes.new("ShaderNodeTexImage");tex.image=image
    material.node_tree.links.new(tex.outputs["Color"],shader.inputs["Base Color"])
    shader.inputs["Roughness"].default_value=roughness
    return material

# Upper windows use original park foliage reflections sampled from the top of the
# existing image, graded as architectural glass with four distinct curtain states.
source_image=bpy.data.images.load(str(ROOT/"shopfronts.jpg"),check_existing=True)
sw,sh=source_image.size
samples=array("f",[0.])*len(source_image.pixels);source_image.pixels.foreach_get(samples)
colors=array("f")
for row in range(128):
    v=row/127
    for col in range(512):
        design=col//128;u=(col%128)/127
        sx=min(sw-1,int((design+.05+.90*u)*sw/4))
        sy=min(sh-1,int((.68+.29*v)*sh))
        i=4*(sy*sw+sx);r,g,b=samples[i:i+3]
        haze=.03+.06*v
        tint=[.043+haze*.66+r*.22,.067+haze*.83+g*.22,.082+haze+b*.19]
        curtain=(design==0 and u<.23) or (design==2 and u>.70)
        if curtain:
            fold=.36+.09*math.cos(u*math.pi*43)
            tint=[.07+fold*.48+r*.09,.08+fold*.45+g*.09,.08+fold*.39+b*.1]
        if design==3 and v>.67:
            stripe=.14 if int((1-v)*96)%2 else .23
            tint=[.09+stripe*.6,.095+stripe*.63,.10+stripe*.6]
        colors.extend((*tint,1))
quads("Frontage_upper_reflections_and_curtains",upper_glass,
      baked_texture("Upper glazing from original park reflections",512,128,colors,.36))

# A metre-scaled seamless sunlit aggregate replaces the overly dark flat swatch.
# Calibrated in display-referred tones so afternoon daylight asphalt reads as warm medium slate.
grain=random.Random(87355);pixels=array("f")
for j in range(128):
    for i in range(128):
        wheel_wear = 1.04 + .05 * math.cos(j * TAU / 64)
        local=(.88+.22*grain.random()+.05*math.cos(i*TAU/128)*math.sin(j*TAU/128)) * wheel_wear
        if grain.random()<.035:local+=.24
        pixels.extend((min(1.0,.335*local),min(1.0,.348*local),min(1.0,.358*local),1))
asphalt=baked_texture("Original fine asphalt aggregate",128,128,pixels,.88)
road_surfaces=[]
def road_patch(x0,x1,y0,y1,z):
    ring=[(x0,y0,z),(x1,y0,z),(x1,y1,z),(x0,y1,z)]
    road_surfaces.append((ring,[(x/2.3,y/2.3) for x,y,_ in ring]))
road_patch(ROAD_START,ROAD_END,-8,8,.014)
for x,half,through in JUNCTIONS:
    road_patch(x-half,x+half,-122.5 if through else 0,122.5 if through else 123,.033)
quads("Roadbed_aggregate_below_markings",road_surfaces,asphalt)

# Dappled afternoon tree canopy shade cast from the 15:38 SW sun onto the park sidewalk
# and roadside asphalt edge (local sun cast direction ~ (+0.49, +0.87)).
shade_rng = random.Random(44219)
shade_w = 128
shade_px = array("f")
for j in range(shade_w):
    ny = (j / (shade_w - 1)) * 2.0 - 1.0
    for i in range(shade_w):
        nx = (i / (shade_w - 1)) * 2.0 - 1.0
        r = math.hypot(nx, ny)
        if r >= 0.98:
            alpha = 0.0
        else:
            # Soft mottled leaf-gap dapple using multi-frequency interference
            dapple = (
                0.55
                + 0.22 * math.sin(nx * 7.5 + ny * 4.2) * math.cos(ny * 8.1 - nx * 3.7)
                + 0.16 * math.sin(nx * 14.3 - ny * 11.7)
                + 0.07 * (shade_rng.random() - 0.5)
            )
            falloff = max(0.0, 1.0 - r * r) ** 1.45
            alpha = max(0.0, min(0.54, falloff * dapple * 0.62))
        shade_px.extend((0.055, 0.085, 0.075, alpha))
shade_img = bpy.data.images.new("Park dappled canopy shade", shade_w, shade_w, alpha=True)
shade_img.pixels.foreach_set(shade_px)
shade_img.file_format = "PNG"; shade_img.pack()
shade_mat = bpy.data.materials.new("Park dappled canopy shade")
shade_mat.use_nodes = True
sh_bsdf = shade_mat.node_tree.nodes.get("Principled BSDF")
sh_tex = shade_mat.node_tree.nodes.new("ShaderNodeTexImage"); sh_tex.image = shade_img
shade_mat.node_tree.links.new(sh_tex.outputs["Color"], sh_bsdf.inputs["Base Color"])
shade_mat.node_tree.links.new(sh_tex.outputs["Alpha"], sh_bsdf.inputs["Alpha"])
sh_bsdf.inputs["Roughness"].default_value = 0.96
shade_mat.surface_render_method = "BLENDED"
shade_mat.use_backface_culling = False

shade_quads = []
for tx, ty, th in hero_tree_xs:
    # Cast shadow across the park sidewalk (z=0.174) and spilling softly onto road shoulder (z=0.048)
    sx, sy = tx + 2.4, ty + 4.3
    rx, ry = 4.6, 3.8
    ring_sw = [(sx-rx, max(-15.8, sy-ry), .174), (sx+rx, max(-15.8, sy-ry), .174),
               (sx+rx, min(-8.12, sy+ry), .174), (sx-rx, min(-8.12, sy+ry), .174)]
    if ring_sw[2][1] > ring_sw[0][1] + 0.5:
        shade_quads.append((ring_sw, [(0,0),(1,0),(1,1),(0,1)]))
    # Soft dappled spillover onto nearest asphalt lane edge
    rx2, ry2 = 4.2, 2.3
    sy2 = -6.2
    ring_rd = [(sx+1.1-rx2, sy2-ry2, .052), (sx+1.1+rx2, sy2-ry2, .052),
               (sx+1.1+rx2, sy2+ry2, .052), (sx+1.1-rx2, sy2+ry2, .052)]
    shade_quads.append((ring_rd, [(0,0),(1,0),(1,1),(0,1)]))
quads("Park_dappled_shade_decals", shade_quads, shade_mat)

leafmap=ROOT/"source"/"leaf-spray.png"
if leafmap.is_file():
    foliage=picture_material("Perforated camphor foliage | procedural leaf strokes",leafmap,True)
    foliage_rng=random.Random(1601); cards=[]
    for x,y,h,is_hero in canopies:
        n_cards = 36 if is_hero else 24
        for j in range(n_cards):
            a=2.39996*j; v=.95-1.91*j/(n_cards-1)
            radius=math.sqrt(max(0.0,1-v*v))*((3.25 if is_hero else 2.91)+foliage_rng.random()*.42)
            center=Vector((x+math.cos(a)*radius,y-math.sin(a)*radius,h+v*(1.68 if is_hero else 1.51)))
            size=(2.15 if is_hero else 1.9)+foliage_rng.random()*.65
            side=Vector((-math.sin(a),-math.cos(a),foliage_rng.uniform(-.22,.22))).normalized()*size*.5
            up=Vector((0,0,size*.41))
            cards.append(([center-side-up,center+side-up,center+side+up,center-side+up],
                          [(0,0),(1,0),(1,1),(0,1)]))
    quads("Park_camphor_leaf_sprays",cards,foliage)


scene["attribution"]="Building footprints and street alignment © OpenStreetMap contributors, ODbL 1.0. Facades, actors, foliage and motion are illustrative."
scene["origin_lon_lat"]=[120.6423417,24.1622620]
scene["metres_per_unit"]=1.0
target=ROOT/"park-edge.glb"
bpy.ops.export_scene.gltf(filepath=str(target),export_format="GLB",export_yup=True,
                          export_extras=True,export_animations=False,
                          export_texcoords=True, export_normals=True,
                          export_draco_mesh_compression_enable=True,
                          export_draco_mesh_compression_level=6,
                          export_draco_position_quantization=18,
                          export_draco_color_quantization=8)
print("STREET_ASSET", target, target.stat().st_size, len(scene.objects))


def make_source_scene():
    """Save an editable native scene after the web GLB has been exported."""
    source_dir=ROOT/"source"
    source_dir.mkdir(exist_ok=True)
    bpy.context.preferences.filepaths.save_version=0
    scene.render.fps=24; scene.frame_start=1; scene.frame_end=241
    scene.unit_settings.system="METRIC"

    def collection(label):
        group=bpy.data.collections.new(label)
        scene.collection.children.link(group)
        return group

    infrastructure=collection("01 | Real street alignment & OSM footprints")
    authored=collection("02 | Facades, roadside and planting")
    moving=collection("03 | Simulated bus, car and people")
    lighting=collection("04 | Cameras and afternoon sunlight")
    for obj in list(scene.objects):
        group=(infrastructure if obj.name.startswith(("OSM_","Roads_")) else
               authored if obj.name.startswith(("Arcades_","Park_","Bus_shelter","Frontage_","National_Taichung_")) else moving)
        for old in list(obj.users_collection): old.objects.unlink(obj)
        group.objects.link(obj)

    def location_keys(obj,a,b):
        for frame,point in ((1,a),(241,b)):
            obj.location=point;obj.keyframe_insert(data_path="location",frame=frame)

    bus=bpy.data.objects["Bus"];car=bpy.data.objects["Car"]
    bus.rotation_euler.z=math.pi
    location_keys(bus,(-11,2.7,.035),(-67,2.7,.035))
    location_keys(car,(-22,-3.1,.035),(42,-3.1,.035))
    for i in range(3):
        obj=bpy.data.objects[f"Walker_{i}"];start=(-27,-12,-2)[i];speed=.93+.1*i
        y=10.7 if i==2 else -(9.0+i*.52)
        for frame in range(1,242,4):
            t=(frame-1)/24; x=start+speed*t
            height=.17
            if i==2: height=.055+.115*min(1,max(0,(abs(x-.157)-4.4)/.52))
            obj.location=(x,y,height);obj.keyframe_insert(data_path="location",frame=frame)
            stride=math.sin((t*speed+(30,45,55)[i])*5.35+i*.79)
            for j in (0,1):
                sign=1 if j else -1
                for tag,value in (("Leg",-.31),("Arm",.37)):
                    limb=bpy.data.objects[f"{tag}{i}{j}"]
                    limb.rotation_euler.y=sign*stride*value
                    limb.keyframe_insert(data_path="rotation_euler",index=1,frame=frame)

    scene.world=bpy.data.worlds.new("East district afternoon")
    scene.world.use_nodes=True
    bg=scene.world.node_tree.nodes.get("Background")
    bg.inputs[0].default_value=(.52,.65,.75,1);bg.inputs[1].default_value=.60
    sunlight=bpy.data.lights.new("Afternoon sun","SUN")
    sunlight.energy=3.0;sunlight.angle=math.radians(4)
    sunlight.color=(1,.91,.76)
    sun=bpy.data.objects.new("Sun | park-side afternoon",sunlight);lighting.objects.link(sun)
    sun.location=(-57,-53,74)
    sun.rotation_euler=(Vector((-4,0,0))-sun.location).to_track_quat("-Z","Y").to_euler()
    for name,eye,target,fov in [
            ("Camera 01 | Park sidewalk",(-35,-10.2,3.1),(3,2.3,3.7),54),
            ("Camera 02 | Huizhong crosswalk",(73,-10.8,2.25),(36,.8,3.25),56),
            ("Camera 03 | Survey",(-42,-31,23),(-1,2.4,1),50)]:
        data=bpy.data.cameras.new(name);data.angle=math.radians(fov)
        data.clip_end=1500
        cam=bpy.data.objects.new(name,data);lighting.objects.link(cam)
        cam.location=eye;cam.rotation_euler=(Vector(target)-cam.location).to_track_quat("-Z","Y").to_euler()
        if scene.camera is None:scene.camera=cam
    scene.render.engine="CYCLES"
    scene.cycles.samples=12
    scene.render.resolution_x=1440;scene.render.resolution_y=810
    scene.render.resolution_percentage=100
    scene.frame_set(1)
    bpy.ops.object.select_all(action='DESELECT')
    bus.select_set(True);bpy.context.view_layer.objects.active=bus
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type=="VIEW_3D":
                s=area.spaces.active;s.region_3d.view_perspective="CAMERA"
                s.clip_end=1600;s.overlay.show_overlays=False
                s.shading.type="MATERIAL"
    bpy.ops.file.pack_all()
    for img in bpy.data.images:
        if img.packed_file and img.name.startswith("leaf-spray"): img.filepath="//leaf-spray.png"
        if img.packed_file and img.name.startswith("shopfronts"): img.filepath="//../shopfronts.jpg"
    bpy.ops.wm.save_as_mainfile(filepath=str(source_dir/"taichung-park.blend"),compress=True)
    print("EDITABLE_STREET",len(scene.objects),scene.camera.name)


if "--web-only" not in sys.argv:
    make_source_scene()
