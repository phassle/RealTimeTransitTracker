# Slussen investigation area (#184)

**Boundary unavailable (2026-12-14).** No verified, redistributable perimeter for
the whole interchange was found. Live and the demo show Incident totals and
unknown positions, but neither an inside count nor an overlay. No geographic
data from the following sources is bundled as a boundary.

- [SL Transport](https://www.trafiklab.se/api/other-apis/sl/transport/):
  [Site 9192](https://transport.integration.sl.se/v1/sites?expand=true)
  groups StopAreas 1011, 306, 11002, 44000, 8054 and 44200. Its point and
  the individual [stop points](https://transport.integration.sl.se/v1/stop-points)
  do not define a perimeter. [SL interchange maps](https://sl.se/reseplanering/kartor/hallplatslagen-vid-bytespunkter)
  are schematic.
- OpenStreetMap's [stop area](https://www.openstreetmap.org/relation/7647336)
  and [ferry relation](https://www.openstreetmap.org/relation/21140965)
  are groups of stops and platforms, not interchange polygons. Neither a
  building footprint nor a construction project boundary defines the interchange.
- [Trafikverket TransferNode](https://www.geodata.se/geodataportalen/GetMetaDataById?id=bb7f185e-445e-4b42-a7db-b5efe5390dfb)
  describes transfer and stop points; the publisher warns of incomplete,
  outdated test data. [National Stops NeTEx](https://www.trafiklab.se/api/netex-datasets/stops-data/)
  requires separate authorized access and remains unverified.

Before enabling `SLUSSEN_AREA.geometry` in `CommandCenter`, obtain the full
interchange perimeter from SL/Region Stockholm. Record its scope, CRS, effective
dates (including redevelopment), attribution and redistribution rights. Verify
the converted WGS84 GeoJSON Polygon or MultiPolygon against that source at
different zooms and after panning. Never derive it from a radius, hull,
Incident, or Scenario. The controlled polygon in tests is not geographic evidence.

`selectedIncident.investigation` is null for operator subjects. Otherwise it
contains `referenceTime`, `areaName`, `geometry`, `total`, `inside` (null when
unavailable), `unknown`, and one entry per affected Vehicle in `positions`.
Each entry has `vehicleId`, `status` (`inside`, `outside`, `unclassified`,
`stale`, `missing`) and, where available, the original `vehicle`, `receivedAt`
and `observedAt` in milliseconds. Receipt controls availability, not the reported
fix time. Among available fixes, the newest observation wins, not the last
packet. Fixes dated after receipt are discarded. The two-minute freshness limit
applies at the selected time to the reported fix, falling back to receipt if
no timestamp was supplied. Missing and
stale positions are unknown; fresh positions without a boundary are unclassified.
Polygon edges, including hole edges, count as inside.

## Swedish evidence (#186)

Select a geographic Incident to read the facts or ask e.g. “Vad händer vid
Slussen?”, “När började händelsen?”, “Vilka fordon berörs?” or “Vad är
orsaken?”. The place must match the selected Investigation area. The Slussen
demo has a named setting; `?place=slussen` only sets the Live camera. Without
independent place evidence the name is unknown. A selected area is not
proof that the Incident occurred inside it. Change time with the Replay slider,
not the prompt. Numbered references open each Vehicle's first detection and
latest available position (including stale or missing status).

`investigationAnswer(incident, replay, question)` produces the structured
facts for `InvestigationEvidence` from the selected Incident only. `topic`
identifies a supported question, `unsupported`, or `null` for the default
facts. Keep the source, mode, reference time, unknowns and observation links
visible independently of any optional local phrasing. No question or answer
history, feed calls, or model is needed. Operator subjects have no area panel.
