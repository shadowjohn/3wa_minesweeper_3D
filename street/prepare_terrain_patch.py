"""Create E8-MINE3's display-only Terrain-RGB correction. Requires Pillow.

Usage: python prepare_terrain_patch.py input-14-13682-7058.png terrain-patch.png
"""
import argparse
import hashlib
import math
from pathlib import Path

from PIL import Image


SOURCE_SHA256 = "52f084f44714a5c12baab5f686a728c44a6eb522e17eaa5159c2f4b952a3399f"
TILE_X, TILE_Y, Z = 13682, 7058, 14
ANCHOR = (120.6423417, 24.162262)
RADIUS = 6371008.8
BEARING = math.atan2((120.6428679-120.6415581)*math.cos(math.radians(ANCHOR[1])),
                     24.1619756-24.1626921)
FLAT = (-108, 82, -35, 55)  # metres along and across the two street blocks
FEATHER = 22.0
CEILING = 80.7  # H0=80.83; nearest decimetre below H0-0.12 m


def local_at_pixel(i, j, size):
    u=(TILE_X+(i+.5)/size)/2**Z
    v=(TILE_Y+(j+.5)/size)/2**Z
    lon=u*360-180
    lat=math.degrees(math.atan(math.sinh(math.pi*(1-2*v))))
    east=math.radians(lon-ANCHOR[0])*RADIUS*math.cos(math.radians(ANCHOR[1]))
    north=math.radians(lat-ANCHOR[1])*RADIUS
    return (east*math.sin(BEARING)+north*math.cos(BEARING),
            -east*math.cos(BEARING)+north*math.sin(BEARING))


def prepare(source, output):
    digest=hashlib.sha256(source.read_bytes()).hexdigest()
    if digest != SOURCE_SHA256:
        raise ValueError("Terrain source SHA-256 differs from the surveyed tile")
    with Image.open(source) as image:
        if image.size != (256,256) or image.mode != "RGB":
            raise ValueError("Expected an RGB 256 x 256 Terrain-RGB image")
        patch=image.copy()
    pixels=patch.load()
    west,east,south,north=FLAT
    ceiling_code=round((CEILING+10000)*10)
    changed=[]
    for j in range(patch.height):
        for i in range(patch.width):
            x,y=local_at_pixel(i,j,patch.width)
            outside=math.hypot(max(west-x,0,x-east),max(south-y,0,y-north))
            if outside>=FEATHER:
                continue
            r,g,b=pixels[i,j]
            code=(r<<16)+(g<<8)+b
            if code<=ceiling_code:
                continue
            t=1-outside/FEATHER
            weight=t*t*(3-2*t)
            adjusted=round(code-(code-ceiling_code)*weight)
            if adjusted!=code:
                pixels[i,j]=(adjusted>>16,(adjusted>>8)&255,adjusted&255)
                changed.append(((code-adjusted)/10,i,j))
    patch.save(output,format="PNG",compress_level=9)
    print("source",digest)
    print("output",hashlib.sha256(output.read_bytes()).hexdigest())
    print("changed pixels",len(changed),"of",patch.width*patch.height)
    print("maximum lowering in metres, column, row",max(changed))


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source",type=Path)
    parser.add_argument("output",type=Path)
    args=parser.parse_args()
    if args.source.resolve()==args.output.resolve():
        parser.error("Choose an output other than the original terrain tile.")
    prepare(args.source,args.output)
