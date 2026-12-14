# Slussen geography and usage rights (#187)

Source checks (2026-12-14) preceded renderer selection. The free municipal
data cover both sides of the water. No subscription, 3D tile service,
client-side height estimation or new runtime data provider is required.

- **Streets, shoreline, bridges and labels**: existing georeferenced
  [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)
  raster basemap (XYZ, EPSG:3857). Follow the
  [standard tile policy](https://operations.osmfoundation.org/policies/tiles/);
  no bulk download. Dark mode uses [CARTO](https://carto.com/attributions)
  Dark Matter per [ADR 0002](adr/0002-dark-mode-tile-provider.md). Keep
  attribution visible in both modes.
- **Blocks**: SBK 3D-Byggnader (LOD1) generaliserade © Stockholms stad,
  Stadsbyggnadskontoret, bearbetad (2022 laserdata).
  [ISO metadata and lineage](https://dataportalen.stockholm.se/dataportalen/srv/api/records/88d3b57c-a914-4922-97a6-a9a76b1e0175/formatters/xml)
  describe generalised Stadskartan footprints and median roofs from the
  2022 airborne laser survey (revision 2023-01-25). The
  [city catalogue](https://kartor.stockholm/kartor-geodata/) lists
  “3D-byggnader generaliserade, LOD1” as open geodata.
  [City terms](https://start.stockholm/om-stockholms-stad/utredningar-statistik-och-fakta/oppna-data/)
  allow use, reuse and sharing, including digital services. No specific CC
  version inferred. This does not cover LOD2 or paid products.
- **Evidence**: Trafiklab observations or explicitly labelled fictional
  Recording, never route reconstruction. The two renderers receive the same
  selected-time Vehicles, Observed trail segments, selection and optional
  GeoJSON [Investigation area](investigation-area.md). No perimeter is bundled.

## Reproduce the static extract

From the project root, in a Python environment with `pyshp==3.1.10`,
`pyproj==3.6.1` and `shapely==2.0.7`:

```sh
curl -fL https://dataportalen.stockholm.se/dataportalen/Data/Stadsbyggnadskontoret/LOD1_stadsdelsnamnder_SHP.zip -o sbk.zip
python scripts/extract-slussen.py sbk.zip
```

The script pins the ZIP SHA-256, pairs the Södermalm `Byggnad` MultiPatch
records with their DBF rows, and selects whole blocks by bounding-box midpoint
(18.063–18.080° E, 59.3165–59.3265° N). This is display coverage only.
It keeps the top horizontal face and inner rings, discards walls/ground,
and transforms SWEREF99 18 00 (EPSG:3011, XY) to GeoJSON WGS84 `[lon, lat]`.
Only municipal geometry and attributes are distributed. `id` is the source
OID; `height` is `BYGG_H` in metres, **not** `MARK_Z` or absolute roof
elevation. Nonpositive, missing, nonfinite or inconsistent heights (outside
0.051 m rounding tolerance from Z range) stay flat. No terrain or roof detail.

The extract contains 806 blocks, 36 with holes; all retained heights are
positive. OID 77569021 is 9.8 m, with a vertex at [18.071868, 59.3200483].
Compared the redevelopment and waterfront with the current OSM map and
excluded 14 unconfirmed structures by OID rather than displaying questionable
volumes. Recheck exclusions and alignment when refreshing. The dataset is
neither a complete building inventory nor a survey of present-day Slussen.

## Rendering and acceptance

MapLibre GL JS (BSD-3-Clause) and the local extract load on request only.
Leaflet stays mounted for fallback. Both maps are north-up; MapLibre zoom
equals Leaflet zoom minus one (512 vs 256 pixel world). Returning restores
the geographic centre at Leaflet's nearest zoom step. The 3D scene uses
no camera flights. A load failure, timeout or WebGL context loss returns
to 2D without changing evidence.

For a desktop check, compare `/?demo=slussen` at 14:32:30 in both views:
Slussbron east of Söderströmsbron and Centralbron, Gamla stan to the north,
Södermalm to the south. Tilt to 60°, pan, scrub back one step and verify
three orange Vehicles become two orange and one unselected. Check the
linked credits, return to 2D and compare the centre. Test missing heights
by omitting `properties.height` in a browser response override only; abort
the GeoJSON request to test fallback. Repeat with reduced motion enabled.
