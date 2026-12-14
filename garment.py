"""Build a closed, textured display mesh from one isolated front-view product photo."""
from array import array
from collections import Counter
from io import BytesIO
import json
import math
import re
import struct
import sys

from PIL import Image, ImageChops, ImageFilter, ImageOps, ImageStat, UnidentifiedImageError


CAPACITY = {"tops": 6, "bottoms": 6, "dresses": 6, "accessories": 4}
DIMENSIONS = {  # maximum width, height, thickness, in metres
    "tops": (0.67, 0.72, 0.10), "bottoms": (0.52, 1.0, 0.11),
    "dresses": (0.69, 1.18, 0.12), "accessories": (0.41, 0.43, 0.15),
}
WORDS = {
    "tops": "top tops shirt shirts blouse blouses tee tees tshirt sweater cardigan jacket hoodie tunic kurta",
    "bottoms": "trousers trouser pants pant jeans denim skirt skirts shorts leggings palazzo salwar",
    "dresses": "dress dresses gown gowns maxi frock sundress jumpsuit anarkali",
    "accessories": "bag bags handbag handbags tote clutch purse satchel scarf belt accessory accessories",
}
MAX_FILE = 8 * 1024 * 1024


def largest_component(mask):
    # Isolated dark specks and photography equipment should not become geometry.
    mask = mask.copy()
    mask.thumbnail((360, 360), Image.Resampling.NEAREST)
    w, h = mask.size
    pixels = bytearray(mask.tobytes())
    largest = []
    for i, value in enumerate(pixels):
        if not value:
            continue
        pixels[i] = 0
        group = [i]
        for p in group:
            x, y = p % w, p // w
            for q in (p-1 if x else -1, p+1 if x<w-1 else -1,
                      p-w if y else -1, p+w if y<h-1 else -1):
                if q >= 0 and pixels[q]:
                    pixels[q] = 0
                    group.append(q)
        if len(group) > len(largest):
            largest = group
    result = bytearray(w * h)
    for i in largest:
        result[i] = 255
    return Image.frombytes("L", (w, h), bytes(result))


def foreground(image):
    alpha = image.getchannel("A")
    histogram = alpha.histogram()
    if sum(histogram[:64]) > image.width * image.height * 0.025:
        initial = alpha.point(lambda x: 255 if x >= 90 else 0)
    else:
        small = image.convert("RGB")
        small.thumbnail((360, 360))
        w, h = small.size
        colours = list(small.getdata())
        rim = (colours[:w] + colours[-w:] + colours[::w] + colours[w-1::w])
        # Several rim colours accommodate gently varying studio backdrops.
        bins = Counter(tuple(c // 24 for c in pixel) for pixel in rim)
        selected = [k for k, n in bins.most_common(8) if n >= len(rim) * 0.035]
        if not selected:
            raise ValueError("The backdrop is busy. Use an isolated garment on a plain contrasting background or upload a transparent PNG.")
        candidates = []
        for key in selected:
            group = [p for p in rim if tuple(c // 24 for c in p) == key]
            candidates.append(tuple(sum(p[d] for p in group) // len(group) for d in range(3)))
        # Identify background both at the border and through holes such as a bag handle.
        initial = None
        for c in candidates:
            diff = ImageChops.difference(small, Image.new("RGB", (w,h), c))
            r,g,b = diff.split()
            distance = ImageChops.lighter(ImageChops.lighter(r,g),b)
            initial = distance if initial is None else ImageChops.darker(initial,distance)
        initial = initial.point(lambda x: 255 if x > 30 else 0)
    initial = largest_component(initial.filter(ImageFilter.MedianFilter(3)))
    mask = initial.resize(image.size, Image.Resampling.BILINEAR)
    if sum(histogram[:64]) > image.width * image.height * 0.025:
        # Preserve the clean edges in transparent source art.
        mask = ImageChops.darker(mask.filter(ImageFilter.MaxFilter(5)), alpha)
    box = mask.point(lambda x: 255 if x > 90 else 0).getbbox()
    if not box or min(box[2]-box[0], box[3]-box[1]) < 16:
        raise ValueError("The garment outline is too small. Crop more closely or use a photo with better contrast.")
    area = ImageStat.Stat(mask).sum[0] / (255 * image.width * image.height)
    if area < .02 or area > .96:
        raise ValueError("The garment outline could not be isolated. Use a plain contrasting background or a transparent PNG.")
    padding = max(2, round(.014 * max(box[2]-box[0], box[3]-box[1])))
    box = (max(0,box[0]-padding), max(0,box[1]-padding),
           min(image.width,box[2]+padding), min(image.height,box[3]+padding))
    cut = image.crop(box)
    cut.putalpha(mask.crop(box))
    return cut


def infer_category(cut, hint):
    tokens = set(re.findall(r"[a-z]+", hint.lower()))
    for category, words in WORDS.items():
        if tokens.intersection(words.split()):
            return category, "name"
    mask = cut.getchannel("A").resize((64,96)).point(lambda x: 255 if x > 110 else 0)
    widths, spans = [], []
    for y in range(mask.height):
        row = [x for x in range(64) if mask.getpixel((x,y))]
        widths.append(row[-1]-row[0]+1 if row else 0)
        s = "".join("1" if x in row else "0" for x in range(64)).strip("0")
        spans.append(len([run for run in s.split("00") if run.count("1") >= 4]))
    ratio = cut.height / cut.width
    top = sum(widths[15:32])/17
    middle = sum(widths[40:54])/14
    hem = sum(widths[73:87])/14
    if sum(n >= 2 for n in spans[66:89]) >= 12 and ratio > 1.08:
        category = "bottoms"
    elif ratio >= 1.45 and hem > middle*1.13:
        category = "dresses"
    elif ratio > 1.8 and top < hem*.86:
        category = "dresses"
    elif (top < hem*.72 and ratio < 1.4) or ratio < .65:
        category = "accessories"
    elif ratio >= 1.8 and hem <= middle*1.1:
        category = "bottoms"
    else:
        category = "tops"
    return category, "outline"


def cloth_colour(cut):
    colour = cut.convert("RGB").quantize(colors=32, method=Image.Quantize.MEDIANCUT).convert("RGB")
    counts = Counter(p for p,a in zip(colour.getdata(),cut.getchannel("A").getdata()) if a > 210)
    if not counts:
        raise ValueError("The foreground is too faint to build a model.")
    return counts.most_common(1)[0][0]


class GLB:
    def __init__(self):
        self.data = bytearray()
        self.views = []
        self.accessors = []

    def chunk(self, data, target=None):
        self.data.extend(bytes(-len(self.data) % 4))
        view = {"buffer": 0, "byteOffset": len(self.data), "byteLength": len(data)}
        if target:
            view["target"] = target
        self.views.append(view)
        self.data.extend(data)
        return len(self.views)-1

    def numbers(self, rows, kind, components, bounds=False):
        data = array(kind)
        for row in rows:
            data.extend(row)
        if sys.byteorder != "little":
            data.byteswap()
        floating = kind == "f"
        accessor = {"bufferView":self.chunk(data.tobytes(),34962 if floating else 34963),
                    "componentType":5126 if floating else 5125, "count":len(data)//components,
                    "type":{1:"SCALAR",2:"VEC2",3:"VEC3"}[components]}
        if bounds:
            accessor.update(min=[min(c) for c in zip(*rows)],max=[max(c) for c in zip(*rows)])
        self.accessors.append(accessor)
        return len(self.accessors)-1

    def finish(self, doc):
        doc.update(bufferViews=self.views,accessors=self.accessors,buffers=[{"byteLength":len(self.data)}])
        j = json.dumps(doc,separators=(",",":"),ensure_ascii=True).encode()
        j += b" " * (-len(j)%4)
        self.data.extend(bytes(-len(self.data)%4))
        total = 28+len(j)+len(self.data)
        return (struct.pack("<4sII",b"glTF",2,total)+struct.pack("<I4s",len(j),b"JSON")+j+
                struct.pack("<I4s",len(self.data),b"BIN\0")+self.data)


def contour_mesh(cut, category):
    aspect = cut.width / cut.height
    wmax,hmax,depth = DIMENSIONS[category]
    height = min(hmax, wmax/aspect)
    width = height*aspect
    long_side = 68
    nx, ny = (long_side,max(16,round(long_side/aspect))) if aspect >= 1 else (max(16,round(long_side*aspect)),long_side)
    opacity = cut.getchannel("A").resize((nx+1, ny+1), Image.Resampling.LANCZOS)
    alpha = list(opacity.getdata())
    # Keep one ring of transparent samples even when the subject touches the photo edge.
    for y in range(ny+1):
        for x in range(nx+1):
            if x in (0,nx) or y in (0,ny):
                alpha[y*(nx+1)+x] = 0
    uv, source_ids, faces = [], {}, []

    def coord(i):
        return ((i % (nx+1))/nx,(i // (nx+1))/ny)

    def point(a,b):
        key = min(a,b),max(a,b)
        if key not in source_ids:
            u,v = coord(a)
            if a != b:
                s,t = coord(b)
                ratio = (127.5-alpha[a])/(alpha[b]-alpha[a])
                u,v = u+(s-u)*ratio,v+(t-v)*ratio
            source_ids[key] = len(uv)
            uv.append((u,v))
        return source_ids[key]

    def clipped(tri):
        poly = []
        prev = tri[-1]
        for i in tri:
            if (alpha[i]>127) != (alpha[prev]>127):
                poly.append(point(prev,i))
            if alpha[i]>127:
                poly.append(point(i,i))
            prev = i
        for j in range(1,len(poly)-1):
            faces.append((poly[0],poly[j],poly[j+1]))

    for y in range(ny):
        for x in range(nx):
            a = y*(nx+1)+x
            b,c,d = a+1,a+nx+1,a+nx+2
            clipped((a,c,d))
            clipped((a,d,b))
    if not faces:
        raise ValueError("The photo has too little visible garment detail.")

    min_u,max_u = min(p[0] for p in uv),max(p[0] for p in uv)
    max_v = max(p[1] for p in uv)
    front,back = [],[]
    for u,v in uv:
        x,y = (u-(min_u+max_u)/2)*width,(max_v-v)*height
        side = max(0.,1.-(2*u-1)**2)
        body = math.sqrt(side) * math.sin(math.pi * max(.01,min(.99,v)))**.38
        fold = math.sin(u*29+math.sin(v*3.6)*.7)*.007*(.28+.72*v)
        if category == "accessories":
            fold *= .25
        thickness = depth*(.11+.39*body)
        front.append((x,y,thickness+fold))
        back.append((x,y,-thickness+fold))
    positions = front+back
    n = len(front)
    reverse = [(c+n,b+n,a+n) for a,b,c in faces]
    edges = set()
    for a,b,c in faces:
        for i,j in ((a,b),(b,c),(c,a)):
            if (j,i) in edges:
                edges.remove((j,i))
            else:
                edges.add((i,j))
    for i,j in sorted(edges):
        reverse.extend(((j,i,i+n),(j,i+n,j+n)))
    normals = [[0.,0.,0.] for _ in positions]
    for a,b,c in faces+reverse:
        ab = [positions[b][k]-positions[a][k] for k in range(3)]
        ac = [positions[c][k]-positions[a][k] for k in range(3)]
        cross = (ab[1]*ac[2]-ab[2]*ac[1],ab[2]*ac[0]-ab[0]*ac[2],ab[0]*ac[1]-ab[1]*ac[0])
        for i in (a,b,c):
            for k in range(3):
                normals[i][k] += cross[k]
    normals = [tuple(v / (math.hypot(*p) or 1) for v in p) for p in normals]
    extents = [max(c)-min(c) for c in zip(*positions)]
    return positions,normals,uv+uv,faces,reverse,extents


def build_model(cut, category, colour):
    positions,normals,uv,front,back,extents = contour_mesh(cut, category)
    glb = GLB()
    attrs = {"POSITION":glb.numbers(positions,"f",3,True),
             "NORMAL":glb.numbers(normals,"f",3),"TEXCOORD_0":glb.numbers(uv,"f",2)}
    primitives = [{"attributes":attrs,"indices":glb.numbers(f,"I",1),"material":i}
                  for i,f in enumerate((front,back))]
    texture = Image.new("RGB",cut.size,colour)
    texture.paste(cut,mask=cut.getchannel("A"))
    texture.thumbnail((1024,1024))
    raw = BytesIO()
    texture.save(raw,format="JPEG",quality=90,optimize=True)
    image_view = glb.chunk(raw.getvalue())
    linear = [((c/255+.055)/1.055)**2.4 if c/255>.04045 else c/255/12.92 for c in colour]
    doc = {"asset":{"version":"2.0","generator":"Mera Kapda silhouette reconstruction"},
           "scene":0,"scenes":[{"nodes":[0]}],"nodes":[{"mesh":0,"name":category.title()+" display model"}],
           "meshes":[{"primitives":primitives}],"images":[{"bufferView":image_view,"mimeType":"image/jpeg"}],
           "textures":[{"source":0,"sampler":0}],"samplers":[{"wrapS":33071,"wrapT":33071}],
           "materials":[{"name":"Photographed front","pbrMetallicRoughness":{"baseColorTexture":{"index":0},
                         "metallicFactor":0,"roughnessFactor":.85}},
                        {"name":"Estimated reverse","pbrMetallicRoughness":{"baseColorFactor":linear+[1],
                         "metallicFactor":0,"roughnessFactor":.9}}]}
    return glb.finish(doc),extents


def convert_image(raw, hint, category=None):
    try:
        with Image.open(BytesIO(raw)) as image:
            if image.format not in ("JPEG","PNG","WEBP"):
                raise ValueError("Use a JPEG, PNG, or WebP photo.")
            if image.width*image.height > 20_000_000 or min(image.size) < 32:
                raise ValueError("Use a photo between 32 pixels per side and 20 megapixels.")
            image = ImageOps.exif_transpose(image).convert("RGBA")
            image.thumbnail((1200,1200),Image.Resampling.LANCZOS)
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError):
        raise ValueError("This file could not be opened as a product photo.") from None
    cut = foreground(image)
    auto, basis = infer_category(cut,hint)
    category = category or auto
    colour = cloth_colour(cut)
    model,extents = build_model(cut,category,colour)
    # Keep the clean cutout for future category changes and a small transparent catalogue card.
    source = BytesIO()
    cut.save(source,format="PNG")
    cut.thumbnail((360,360),Image.Resampling.LANCZOS)
    thumb = BytesIO()
    cut.save(thumb,format="PNG")
    return category,basis,model,extents,source.getvalue(),thumb.getvalue()
