"""Build the original park-edge street study. Run in Blender 4.3+ with -b -P.

Metres, Z up. Origin 120.6423417 E / 24.1622620 N. X follows OSM way
315140658 toward Huizhong 2nd Street. Negative Y faces park way 222636760.
Building footprints are © OpenStreetMap contributors, ODbL. Facades, plants,
vehicles, people and their motion are authored illustrative assets.
"""
import json
import math
import random
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parent
rng = random.Random(31257)
TAU = 2 * math.pi
JUNCTIONS = [(-93.475,5.6,True), (.157,4.4,False), (62.587,5.2,False)]
SHOP_XS = [x for x in range(-79,59,9) if abs(x-.157) >= 9.1]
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

    def finish(self,name,parent=None,location=(0,0,0)):
        data=bpy.data.meshes.new(name)
        data.from_pydata(self.vertices,[],self.faces)
        data.update()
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


# The principal corridor is 154 m between intersections. Short extensions
# behind each junction hide actor resets from the three public cameras.
ground=Mesh()
ground.box(0,0,-.45,1400,1250,.35,"8a9a75")
ground.box(0,0,-.1,530,16,.11,"596164")
def ribbon(y,depth,z,thickness,color,both_sides=False):
    edge=-255
    for x,half,through in JUNCTIONS:
        if both_sides and not through:continue
        end=x-half
        ground.box((edge+end)/2,y,z,end-edge,depth,thickness,color)
        edge=x+half
    ground.box((edge+255)/2,y,z,255-edge,depth,thickness,color)

ribbon(-14,12,-.06,.22,"c7beb0",True)
ribbon(13,10,-.06,.22,"d0c4af")
ribbon(-65,93,-.08,.28,"869d62",True)
for x,half,through in JUNCTIONS:
    ground.box(x,0 if through else 61.5,.015,2*half,245 if through else 123,.015,"616769")
    for sx in (x-half-2.2,x+half+2.2):
        for j in range(-9,10):
            ground.box(sx,j*.76,.045,3.0,.39,.015,"ebe6d4")
        ground.box(sx-2,3.7,.045,.24,7.5,.012,"f3ebd5")
        ground.box(sx+2,-3.7,.045,.24,7.5,.012,"f3ebd5")
    # Transverse pedestrian crossing along the positive-Y frontage sidewalk.
    for j in range(-5,6):
        ground.box(x+j*half/5.7,10.7,.045,.40,2.2,.014,"ebe6d4")
for x in range(-202,204,8):
    if min(abs(x-j) for j,_,_ in JUNCTIONS)<12: continue
    for y in (-.16,.16): ground.box(x,y,.03,8.05,.12,.012,"e9b557")
    for y in (-4.05,4.05): ground.box(x,y,.03,3.2,.11,.012,"e4e3d5")
for x in range(-180,182,3):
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


front=Mesh()
shopcolors=("327d74","995a49","747849","a48b51","457886","8f6048")
for k,x in enumerate(SHOP_XS):
    # The close facades are authored architectural studies along the +Y frontage.
    depth=8.6
    floors=rng.choice((3,4,4,5))
    height=3.7+floors*3
    stone=rng.choice(("d0be9e","bfad96","c8c3b1","b2b6aa","bfafa4"))
    front.box(x,17.5,.16,8.85,depth,height,stone)
    front.box(x,13.12,4.1,9.04,.42,.24,"eee0c9")
    front.box(x,12.15,3.8,9.02,2.15,.28,"a59c89")
    for col in (-3.9,3.9):
        front.box(x+col,11.33,.16,.35,.44,3.62,"c3b7a1")
    front.box(x,13.06,.29,7.72,.11,2.69,"465758")
    for col in (-3.3,-1.65,0,1.65,3.3):
        front.box(x+col,12.96,.28,.085,.1,2.7,"b6b6a3")
    front.box(x,12.94,2.96,8,.13,.72,shopcolors[k%len(shopcolors)])
    # Woven shade over the arcade.
    for col in range(11):
        front.box(x-3.9+col*.77,12.53,2.88,.75,.85,.09,
                  "d5c9ab" if col%4==0 else shopcolors[k%len(shopcolors)])
    for floor in range(floors):
        z=4.46+3*floor
        for col in (-2.70,0,2.7):
            front.box(x+col,13.08,z,1.84,.16,1.72,"526968")
            front.box(x+col+.81,12.96,z+.07,.065,.12,1.65,"d9d1be")
            front.box(x+col,12.94,z+.8,1.8,.09,.06,"a2a99f")
            front.box(x+col,12.88,z-.1,2.04,.39,.12,"e7dcc4")
        if (floor+k)%2==0:
            front.box(x-2.7,12.56,z-.13,2.7,1.12,.17,"c2baa9")
            for dx in (-1.22,-.73,-.22,.29,.78,1.22):
                front.box(x-2.7+dx,12.07,z,.045,.035,.77,"71766e")
            front.box(x-2.7,12.07,z+.74,2.56,.055,.065,"697572")
        front.box(x+3.75,12.87,z+.14,.76,.46,.51,"c6c8b9")
    front.box(x,17.5,height+.18,9.03,8.85,.21,"e4dbca")
    front.box(x+1,17.8,height+.43,3.4,3.7,1.1,"b4ad96")
    if k%2==0:
        front.pole((x+1,18,height+1.5),(x+1,18,height+3.15),.83,"babbb1",sides=14)
        front.box(x-3.95,12.45,4.25,.63,.54,2.27,shopcolors[(k+2)%6])
facades=front.finish("Arcades_balconies_glazing_and_shops")
facades["shop_x"]=json.dumps(SHOP_XS)

park=Mesh()
canopies=[]
for k in range(62):
    if k<16:
        x=-81+k*9.0; y=rng.uniform(-15.2,-13.0)
    else:
        x=rng.uniform(-130,128); y=rng.uniform(-69,-22)
    if abs(x-JUNCTIONS[0][0])<8:continue
    h=rng.uniform(4.3,6.5)
    tree=rng.choice((["426941","587c45","648548","799950"],["375c49","4d7351","618358","79905d"],["516b40","668343","7e9454","8e9f5c"]))
    canopies.append([round(x,2),round(y,2),round(h+.35,2)])
    park.pole((x,y,.17),(x+.2,y+.08,h),.19,"766b53",.10)
    park.ellipsoid(x,y,h+.68,1.94,1.78,1.34,tree[1],5,9,.11)
    for j in range(10):
        ang=j*2.4
        distance=rng.uniform(1.0,2.55)
        dx=distance*math.cos(ang); dy=distance*math.sin(ang)
        ht=h+rng.uniform(-.45,1.18)
        if j<5: park.pole((x+.07,y,h-2.5),(x+dx,y+dy,ht),.10,"776e54",.032,6)
        park.ellipsoid(x+dx,y+dy,ht,1.13,1.10,1.04,
                       tree[(j+1)%len(tree)],5,8,.16)
for x in range(-78,60,9):
    park.box(x,-19,.20,6.8,.83,.50,"718653")
    if x%3==0:
        for y in (-.18,0,.18):
            park.box(x,-13.1+y,.58,1.86,.14,.09,"966c45")
        for dx in (-.67,.67):
            park.box(x+dx,-13.1,.16,.13,.45,.42,"595f56")
        park.box(x,-13.35,.8,1.86,.09,.29,"a17b51")
for x in range(-72,91,26):
    for y in (-8.6,8.75):
        park.pole((x,y,.16),(x,y,6.0),.10,"686e66",.072)
        sign=1 if y<0 else -1
        park.pole((x,y,5.77),(x,y+sign*1.36,6.12),.068,"828780",.05)
        park.box(x,y+sign*1.36,6.02,.4,.69,.13,"565e5c")
for x,half,through in JUNCTIONS:
    for sign in (-1,1):
        y=sign*8.7
        park.pole((x+sign*6,y,.16),(x+sign*6,y,5.44),.12,"6d766f",.09)
        park.pole((x+sign*6,y,5.38),(x+sign*6,sign*2.5,5.38),.07,"717c78",.05)
        park.box(x+sign*6,sign*3.45,4.91,.37,1.16,.53,"3e4847")
        for i, shade in enumerate(("52615d","6d6653","70b88c")):
            park.pole((x+sign*6-.19,sign*3.45-.39+i*.39,5.18),
                      (x+sign*6-.22,sign*3.45-.39+i*.39,5.18),.14,shade,sides=10)
items=park.finish("Park_trees_benches_lamps_and_signals")
items["crowns"]=json.dumps(canopies,separators=(",",":"))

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

scene["attribution"]="Building footprints and street alignment © OpenStreetMap contributors, ODbL 1.0. Facades, actors, foliage and motion are illustrative."
scene["origin_lon_lat"]=[120.6423417,24.1622620]
scene["metres_per_unit"]=1.0
target=ROOT/"park-edge.glb"
bpy.ops.export_scene.gltf(filepath=str(target),export_format="GLB",export_yup=True,
                          export_extras=True,export_animations=False,
                          export_texcoords=False, export_normals=True,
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
               authored if obj.name.startswith(("Arcades_","Park_","Bus_shelter")) else moving)
        for old in list(obj.users_collection): old.objects.unlink(obj)
        group.objects.link(obj)

    def picture_material(name,filename,transparent=False):
        mat=bpy.data.materials.new(name); mat.use_nodes=True
        shader=mat.node_tree.nodes.get("Principled BSDF")
        image=bpy.data.images.load(str(filename),check_existing=True)
        tex=mat.node_tree.nodes.new("ShaderNodeTexImage");tex.image=image
        mat.node_tree.links.new(tex.outputs["Color"],shader.inputs["Base Color"])
        if transparent:
            mat.node_tree.links.new(tex.outputs["Alpha"],shader.inputs["Alpha"])
            shader.inputs["Roughness"].default_value=.92
            mat.surface_render_method="DITHERED"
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
        obj=bpy.data.objects.new(name,mesh);authored.objects.link(obj)
        mesh.materials.append(mat)
        return obj

    if (ROOT/"shopfronts.jpg").is_file():
        shopmat=picture_material("Ground-floor shopfront atlas | original generated reference",ROOT/"shopfronts.jpg")
        panes=[]
        for i,x in enumerate(SHOP_XS):
            offset=(i%4)*.25
            verts=[(x-3.84,12.90,.32),(x+3.84,12.90,.32),
                   (x+3.84,12.90,2.92),(x-3.84,12.90,2.92)]
            panes.append((verts,[(offset,.07),(offset+1,.07),(offset+1,.72),(offset,.72)]))
        quads("Editable shop windows",panes,shopmat)
    leafmap=source_dir/"leaf-spray.png"
    if leafmap.is_file():
        foliage=picture_material("Perforated camphor foliage | procedural leaf strokes",leafmap,True)
        foliage_rng=random.Random(1601); cards=[]
        for x,y,h in canopies:
            for j in range(32):
                a=2.39996*j; v=.95-1.91*j/31
                radius=math.sqrt(1-v*v)*(2.91+foliage_rng.random()*.39)
                center=Vector((x+math.cos(a)*radius,y-math.sin(a)*radius,h+v*1.51))
                size=1.9+foliage_rng.random()*.62
                side=Vector((-math.sin(a),-math.cos(a),foliage_rng.uniform(-.2,.2))).normalized()*size*.5
                up=Vector((0,0,size*.395))
                cards.append(([center-side-up,center+side-up,center+side+up,center-side+up],
                              [(0,0),(1,0),(1,1),(0,1)]))
        quads("Editable crown leaf clusters",cards,foliage)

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
        if img.packed_file: img.filepath="//"+("leaf-spray.png" if "leaf-spray" in img.name else "../shopfronts.jpg")
    bpy.ops.wm.save_as_mainfile(filepath=str(source_dir/"taichung-park.blend"),compress=True)
    print("EDITABLE_STREET",len(scene.objects),scene.camera.name)


make_source_scene()
