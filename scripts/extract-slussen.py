"""Offline municipal LOD1 extract. See docs/slussen-3d.md for sources and reproduction."""
import hashlib
import io
import json
import math
import sys
import zipfile
from pathlib import Path

import shapefile
from pyproj import Transformer
from shapely.geometry import Polygon
from shapely.geometry.polygon import orient

archive = Path(sys.argv[1])
if hashlib.sha256(archive.read_bytes()).hexdigest() != "7bdbda059f72cd45e4dcddd9235fc927e429a5990481e62ba63d4dc3b4640758":
    raise ValueError("Review source revision and exclusions before refreshing")
with zipfile.ZipFile(archive) as source:
    district = shapefile.Reader(**{
        ext: io.BytesIO(source.read(f"Södermalm_StadsModell_shp/Byggnad.{ext}"))
        for ext in ("shp", "shx", "dbf")
    })

project = Transformer.from_crs(3011, 4326, always_xy=True)
# Unconfirmed structures around the redevelopment, locks and waterfront.
excluded = {
    50489007, 50489010, 50489011, 50489390, 50459019, 50459018, 50459020,
    50489133, 78383565, 78383566, 79435273, 82186231, 71126276, 60478415,
}


def roof(shape):
    ceiling = max(shape.z)
    rings = []
    for start, end, kind in zip(shape.parts, [*shape.parts[1:], len(shape.points)], shape.partTypes):
        if min(shape.z[start:end]) != ceiling:
            continue
        if kind not in ((3,) if rings else (2, 4)):
            raise ValueError("Unexpected roof topology; review rather than joining separate parts")
        rings.append([tuple(round(c, 7) for c in project.transform(x, y)) for x, y in shape.points[start:end]])
    polygon = Polygon(rings[0], rings[1:])
    return orient(polygon).__geo_interface__ if polygon.is_valid else None


features = []
for item in district.iterShapeRecords():
    shape, row = item.shape, item.record
    west, south, east, north = shape.bbox
    lon, lat = project.transform((west + east) / 2, (south + north) / 2)
    if not (18.063 < lon < 18.080 and 59.3165 < lat < 59.3265) or row.OID in excluded:
        continue
    geometry = roof(shape)
    if not geometry:
        continue
    height = row.BYGG_H
    if not height or not math.isfinite(height) or height < 0 or abs(height - (max(shape.z) - min(shape.z))) > 0.051:
        height = 0
    features.append(dict(type="Feature", id=row.OID, properties={"height": height}, geometry=geometry))

with open("public/data/slussen.geojson", "w") as out:
    json.dump(dict(type="FeatureCollection", features=features), out, separators=(",", ":"), allow_nan=False)
    out.write("\n")
