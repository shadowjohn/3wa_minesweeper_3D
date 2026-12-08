"""Build the four runtime districts from an E8 extract, OSM XML and Terrain-RGB.

Dependencies: Python 3.10+, Shapely 2, Pillow. See README.md for inputs.
"""
import argparse
import hashlib
import json
import math
import re
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path

from PIL import Image
from shapely import make_valid, wkt
from shapely.affinity import affine_transform
from shapely.geometry import LineString, Point, Polygon, box
from shapely.geometry.polygon import orient
from shapely.ops import polygonize, unary_union
from shapely.strtree import STRtree


ORIGIN = [120.6423417, 24.162262]
BOUNDS = [120.6355, 24.1558, 120.6497, 24.1688]
LAT_M = math.radians(1)*6371008.8
LON_M = LAT_M*math.cos(math.radians(ORIGIN[1]))
HEADING = math.atan2((120.6428679-120.6415581)*math.cos(math.radians(ORIGIN[1])),
                     24.1619756-24.1626921)
SIN, COS = math.sin(HEADING), math.cos(HEADING)
ROOT = Path(__file__).resolve().parent
DEFAULT_WIDTH = {"motorway":17,"trunk":16,"primary":14,"secondary":12,
                 "tertiary":10,"residential":7,"service":4,"path":2}
DEFAULT_LANES = {"motorway":3,"trunk":3,"primary":3,"secondary":2,
                 "tertiary":2,"residential":2,"service":1,"path":0}


def en(lon,lat):
    return (lon-ORIGIN[0])*LON_M,(lat-ORIGIN[1])*LAT_M


def street_xy(x,y):
    return SIN*x-COS*y,COS*x+SIN*y


WEST,SOUTH = en(*BOUNDS[:2])
EAST,NORTH = en(*BOUNDS[2:])
BOARD = box(WEST,SOUTH,EAST,NORTH)


def dump(path,payload):
    path.write_text(json.dumps(payload,ensure_ascii=False,separators=(",",":"),
                               allow_nan=False)+"\n",encoding="utf-8",newline="\n")


def pieces(geom,kind):
    if geom.is_empty:
        return
    if geom.geom_type==kind:
        yield geom
    elif hasattr(geom,"geoms"):
        for child in geom.geoms:
            yield from pieces(child,kind)


class Terrain:
    def __init__(self,folder,patch):
        self.pixels={}
        for path in sorted(folder.glob("14-*.png")):
            _,x,y=path.stem.split("-")
            if (x,y)==("13682","7058"):
                path=patch
            with Image.open(path) as source:
                self.pixels[int(x),int(y)]=source.convert("RGB").tobytes()

    def pixel(self,x,y):
        raw=self.pixels[x//256,y//256]
        i=3*((y%256)*256+x%256)
        return (int.from_bytes(raw[i:i+3],"big")-100000)*.1

    def sample(self,e,n):
        lon=ORIGIN[0]+e/LON_M;lat=ORIGIN[1]+n/LAT_M
        x=(lon+180)/360*4194304-.5
        y=(1-math.asinh(math.tan(math.radians(lat)))/math.pi)*2097152-.5
        i,j=math.floor(x),math.floor(y);u=x-i;v=y-j
        return round((1-v)*((1-u)*self.pixel(i,j)+u*self.pixel(i+1,j))+
                     v*((1-u)*self.pixel(i,j+1)+u*self.pixel(i+1,j+1)),1)

    def vertex(self,e,n):
        return [round(e,2),round(n,2),self.sample(e,n)]

    def rings(self,polygon):
        polygon=orient(polygon,sign=1.0)
        return [[self.vertex(*p[:2]) for p in ring.coords]
                for ring in (polygon.exterior,*polygon.interiors)]

    def grid(self):
        step=12
        west=math.floor(WEST/step)*step-step;south=math.floor(SOUTH/step)*step-step
        cols=math.ceil((EAST-west)/step)+2;rows=math.ceil((NORTH-south)/step)+2
        return dict(origin=ORIGIN,west=west,south=south,step=step,cols=cols,rows=rows,scale=.1,
                    heights=[round(10*self.sample(west+i*step,south+j*step))
                             for j in range(rows) for i in range(cols)])


def tags(element):
    return {t.get("k"):t.get("v") for t in element.findall("tag")}


def number(raw):
    if raw and re.fullmatch(r"\s*\d+(\.\d+)?\s*(m|公尺)?\s*",raw):
        return float(re.search(r"\d+(\.\d+)?",raw).group())
    return None


def road_class(value):
    value=value.removesuffix("_link")
    if value in DEFAULT_WIDTH:
        return value
    if value in ("unclassified","living_street","road"): return "residential"
    if value in ("track","busway"): return "service"
    if value in ("footway","pedestrian","steps","cycleway","bridleway"): return "path"
    return None


def area_class(t):
    if t.get("leisure") in ("park","garden","recreation_ground","nature_reserve"):
        return t["leisure"]
    if t.get("landuse") in ("grass","meadow","forest","village_green"):
        return t["landuse"]
    if t.get("natural") in ("wood","grassland","scrub"):
        return t["natural"]
    return None


def osm_data(xml,terrain):
    tree=ET.parse(xml)
    nodes={n.get("id"):en(float(n.get("lon")),float(n.get("lat"))) for n in tree.findall("node")}
    ways={w.get("id"):([n.get("ref") for n in w.findall("nd")],tags(w)) for w in tree.findall("way")}
    roads=[];parks=[];contexts=[];crossings=[]
    for node in tree.findall("node"):
        t=tags(node);kind=t.get("highway")
        if kind not in ("crossing","traffic_signals"): continue
        pt=Point(nodes[node.get("id")])
        if BOARD.covers(pt):
            crossings.append((pt,dict(id="osm-node-"+node.get("id"),kind=kind,point=terrain.vertex(pt.x,pt.y))))

    def collect_area(id_,polygon,t):
        if not polygon.is_valid: polygon=make_valid(polygon)
        if polygon.is_empty or not polygon.intersects(BOARD):return
        green=area_class(t)
        for i,part in enumerate(pieces(polygon.intersection(BOARD),"Polygon")):
            if part.area<1:continue
            if green:
                parks.append((part,dict(id=id_+(f":{i}" if i else ""),name=t.get("name",""),
                                        **{"class":green},rings=terrain.rings(part))))
            label=t.get("building","")
            if label and label not in ("yes","no") and label!="construction":
                contexts.append((part,label,"osm-building"))
            elif t.get("landuse") in ("residential","commercial","retail","industrial","education"):
                contexts.append((part,t["landuse"],"osm-landuse"))

    area_members=set()
    for rel in tree.findall("relation"):
        t=tags(rel)
        if t.get("type")!="multipolygon" or not (area_class(t) or "landuse" in t or "building" in t):continue
        edges={"inner":[],"outer":[]};member_ids=[]
        for m in rel.findall("member"):
            ref=m.get("ref");role=m.get("role") or "outer"
            if m.get("type")!="way" or ref not in ways or role not in edges:continue
            coords=[nodes[i] for i in ways[ref][0] if i in nodes]
            if len(coords)>1:edges[role].append(LineString(coords));member_ids.append(ref)
        outer=unary_union(list(polygonize(edges["outer"])))
        if outer.is_empty:continue
        inner=unary_union(list(polygonize(edges["inner"])))
        collect_area("osm-relation-"+rel.get("id"),outer.difference(inner),t)
        if area_class(t):area_members.update(member_ids)

    for id_,(refs,t) in ways.items():
        coords=[nodes[i] for i in refs if i in nodes]
        if len(coords)<2:continue
        if refs[0]==refs[-1] and len(coords)>=4 and id_ not in area_members and (
                area_class(t) or "landuse" in t or "building" in t):
            collect_area("osm-way-"+id_,Polygon(coords),t)
        cls=road_class(t.get("highway",""))
        if not cls or t.get("area")=="yes" or t.get("tunnel") in ("yes","building_passage"): continue
        line=LineString(coords)
        if not line.intersects(BOARD):continue
        oneway={"yes":1,"true":1,"1":1,"-1":-1,"no":0}.get(t.get("oneway"),
               1 if t.get("junction")=="roundabout" else 0)
        lanes=int(number(t.get("lanes")) or (1 if oneway and cls!="path" else DEFAULT_LANES[cls]))
        width=number(t.get("width"));width_source="osm-width" if width is not None else "class-estimate"
        if width is None:
            width=max(DEFAULT_WIDTH[cls] if not oneway else DEFAULT_WIDTH[cls]*.65, lanes*3.1)
        for i,part in enumerate(pieces(line.intersection(BOARD),"LineString")):
            if part.length<.75:continue
            dense=part.segmentize(24)
            feature=dict(id="osm-way-"+id_+(f":{i}" if i else ""),name=t.get("name",""),
                         **{"class":cls},width=round(width,1),widthSource=width_source,
                         lanes=lanes,oneway=oneway,points=[terrain.vertex(*p) for p in dense.coords])
            if t.get("bridge") not in (None,"no"):feature["bridge"]=True
            roads.append((part,feature))
    return roads,parks,contexts,crossings


def source_sample():
    data=json.loads((ROOT.parent/"street"/"footprints.json").read_text(encoding="utf-8"))
    polygons=[Polygon([street_xy(*point) for point in feat["ring"]]) for feat in data]
    # Same CG courtyard and shop face extents as the Blender source. The OSM
    # facade shell has a separate footprint from the illustrative frontage.
    for x,w,y,depth in [(-75.6,19.4,31.50,9.3),(-55.7,19.4,31.43,9.3),(-34.4,21.4,13.30,9.3),
                         (-14.9,15.4,13.94,9.3),(12.6,11.8,14.12,10),(25.8,13.9,15.40,10),
                         (40,13.8,14.32,10),(52.1,9.5,15.18,10)]:
        polygons.append(Polygon([street_xy(a,b) for a,b in
                        [(x-w/2,y-2.2),(x+w/2,y-2.2),(x+w/2,y+depth),(x-w/2,y+depth)]]))
    return unary_union(polygons)


def frontage(poly,road_tree,roads):
    ring=list(orient(poly,sign=1.).exterior.coords)
    centre=poly.representative_point()
    nearby=road_tree.query(centre.buffer(70))
    if len(nearby)==0:nearby=[road_tree.nearest(centre)]
    best=None
    for i,(a,b) in enumerate(zip(ring,ring[1:])):
        dx=b[0]-a[0];dy=b[1]-a[1];length=math.hypot(dx,dy)
        if length<1:continue
        mid=Point((a[0]+b[0])/2,(a[1]+b[1])/2)
        for r in nearby:
            line,feature=roads[r];near=line.interpolate(line.project(mid));dist=near.distance(mid)
            facing=((near.x-mid.x)*dy-(near.y-mid.y)*dx)/(max(.1,dist)*length)
            score=dist+max(0,.65-facing)*24+max(0,3-length)*4
            if feature["class"]=="service":score+=4
            candidate=(score,i,feature["class"])
            if best is None or candidate<best:best=candidate
    if best is None: return [0,1],"residential"
    return [best[1],best[1]+1],best[2]


def district(point):
    return ("n" if point.y>=(NORTH+SOUTH)/2 else "s")+("e" if point.x>=(EAST+WEST)/2 else "w")


def compile_city(extract,xml,dem,output):
    terrain=Terrain(dem,ROOT.parent/"street"/"terrain-patch.png")
    roads,parks,contexts,crossings=osm_data(xml,terrain)
    routable=[r for r in roads if r[1]["class"]!="path"]
    road_tree=STRtree([r[0] for r in routable]);ctx_tree=STRtree([c[0] for c in contexts])
    sample=source_sample(); buildings=[];seen=set()
    for id_,height,levels,source_code,outline_source,vintage,raw_type,geometry in json.loads(extract.read_text(encoding="utf-8")):
        geo=affine_transform(wkt.loads(geometry),[LON_M,0,0,LAT_M,-ORIGIN[0]*LON_M,-ORIGIN[1]*LAT_M])
        if not geo.is_valid:geo=make_valid(geo)
        polygons=list(pieces(geo,"Polygon"))
        if not polygons:continue
        if len(polygons)!=1:raise ValueError(f"Review multipart E8 building {id_}")
        poly=polygons[0]
        if poly.area<1 or not poly.intersects(BOARD):continue
        if id_ in seen:raise ValueError(f"Duplicate E8 building {id_}")
        seen.add(id_)
        centre=poly.representative_point();kind="building";kind_src="unclassified"
        if raw_type not in (None,"","NA"):
            kind,kind_src=raw_type,"e8-buildtype"
        else:
            possible=[]
            for idx in ctx_tree.query(poly,predicate="intersects"):
                other,label,origin=contexts[idx];overlap=poly.intersection(other).area/poly.area
                if overlap>=.50:possible.append((origin=="osm-building",overlap,label,origin))
            if possible:_,_,kind,kind_src=max(possible)
        hsrc="e8-build_h"
        if not height or height<=0:
            height=levels*3.2 if levels and levels>0 else 6.4;hsrc="floors-estimate" if levels and levels>0 else "default-estimate"
        edge,rclass=frontage(poly,road_tree,routable)
        feature=dict(id=id_,type=kind,typeSource=kind_src,height=round(height,2),heightSource=hsrc,
                     heightSourceCode=source_code,floors=levels or 0,outlineSource=outline_source,
                     vintage=vintage,ground=terrain.sample(centre.x,centre.y),rings=terrain.rings(poly),
                     frontEdge=edge,roadClass=rclass,sample=sample.intersects(poly) and
                     sample.intersection(poly).area/poly.area>=.4)
        buildings.append((centre,feature))
    output.mkdir(exist_ok=True,parents=True)
    files={key:dict(origin=ORIGIN,buildings=[],roads=[],parks=[],crossings=[]) for key in ("nw","ne","sw","se")}
    for key,group in (("buildings",buildings),("roads",roads),("parks",parks),("crossings",crossings)):
        for geom,feature in group:
            pt=geom if geom.geom_type=="Point" else geom.interpolate(.5,normalized=True) if key=="roads" else geom.representative_point()
            files[district(pt)][key].append(feature)
    for q,data in files.items():
        for key in ("buildings","roads","parks","crossings"):data[key].sort(key=lambda f:f["id"])
        dump(output/(q+".json"),data)
    dump(output/"terrain.json",terrain.grid())
    counts={q:{k:len(d[k]) for k in ("buildings","roads","parks","crossings")} for q,d in files.items()}
    metadata=dict(origin=ORIGIN,bounds=BOUNDS,metresPerDegree=[LON_M,LAT_M],counts=counts,
                  heights=dict(Counter(f["heightSource"] for _,f in buildings)),
                  types=dict(Counter(f["type"] for _,f in buildings)),sampleCovered=sum(f["sample"] for _,f in buildings),
                  roadClasses=dict(Counter(f["class"] for _,f in roads)),
                  hashes={f.name:hashlib.sha256(f.read_bytes()).hexdigest() for f in (xml,extract)})
    dump(output/"metadata.json",metadata)
    print(json.dumps(metadata,ensure_ascii=False,indent=2))


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("buildings",type=Path);parser.add_argument("osm",type=Path)
    parser.add_argument("terrain_folder",type=Path);parser.add_argument("--output",type=Path,default=ROOT)
    a=parser.parse_args();compile_city(a.buildings,a.osm,a.terrain_folder,a.output)
