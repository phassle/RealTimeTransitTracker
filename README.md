# Real-Time Transit Tracker — Sweden

Client-only React app for viewing real-time public-transport vehicles across Sweden on a Leaflet map. The app polls Trafiklab GTFS-RT feeds, fetches only operators whose regions overlap the current viewport, and also includes a Command Center view for incident-style monitoring.

## Features

- Sweden-wide vehicle map with **15 regional operators**
- **Viewport-driven polling** of only visible operators
- **2s base polling**, auto-scaled by operator count to stay under rate limits
- Filters by **transport mode** and **line**
- **Favourite lines** persisted between visits
- **Region shortcuts** for jumping around Sweden
- Optional **webcam layer** with type filters
- **Command Center** view with incidents, replay, and feed-status monitoring
  - Open `/?place=slussen` to start Live at Slussen. The link shares a location, not history. Choose an Incident to focus its Vehicles without rewinding. Orange marks the selection, start and latest detection within the session window; dashed violet marks Expected impact. Feeds & tools contains Recording and demo controls.
- **Dark/light theme**, **offline banner**, **update prompt**, and **user location**
- PWA build via Vite PWA

### Slussen 3D (desktop)

At `/?place=slussen`, `/?demo=slussen` or after selecting an Incident in
the extract, choose **3D**, adjust **Tilt** (0–60°), pan or zoom, then
choose **2D** to return. The same investigation stays selected. Buildings are
generalised municipal blocks from 2022 laser data, not current construction.
Geometry loads on first tilt and is reused in memory. Both views follow the
map theme (OpenStreetMap in light mode, CARTO Dark Matter in dark mode).
Mobile and unsupported browsers keep the Leaflet investigation.
[Coverage, sources, rights and offline extraction](docs/slussen-3d.md).

### Slussen walkthrough

Open [the Slussen demo](http://localhost:3000/?demo=slussen) on the Vite server,
or append `?demo=slussen` to the deployed URL. The Command Center opens a
fictional, in-memory Recording on real geography. Select the three-bus Incident
and compare 14:32:30 with 14:27 Stockholm time. Observations are missing between
14:18 and 14:21. **Return to live** discards the demo and starts Live polling.
The ordinary map never loads demo observations into its history.

The solid line with white dots is an Observed trail, not a route or forecast.
Hatching marks missing observations; expand **Missing observations** for the Vehicles and time intervals.
Missing Vehicles, failed polls, stale positions and gaps longer than two minutes
break the trail and stationary evidence. **Spela från start** plays at 30×
from the Incident start or the earliest remaining relevant observation.
A missing beginning is labeled. Before the first detection, Replay shows
the observations but not the later Incident or its membership. Scrubbing
stops playback; reaching the end does not automatically return to Live.

On phones, select a row in **Inbox** to open **Incident detail**. Tap the active
sheet button to collapse it for a larger map. Reopen either panel without
leaving Replay. **Feeds & tools** is below the Inbox outside the Slussen demo.

### Optional Swedish phrasing

Ask **Vad händer vid Slussen?**, **Vilka fordon berörs?** or **Vilken tid gäller?**
with or without **Hämta lokal AI**. The button downloads the 570-byte
[Swedish exemplar model](public/models/sv-phrasing.json) from this site.
These original, hand-labelled synthetic questions and the
[inference code](src/services/localPhrasing.js) are distributed under the
project's ISC license. No third-party model, service or additional attribution
is involved. The size shown is the model payload, before transfer compression.

This is a CPU-only nearest-neighbour classifier, not generative AI. It compares
character trigrams of the question to labelled examples to choose a phrasing
(e.g. count versus list). Only an allowed style for the supported question can
render; all values come from the same selected-time facts as the standard answer.
Unknown causes and unsupported questions bypass inference. The **Lokal AI**
label marks model-assisted answers. No GPU, account or cloud fallback is needed.

The download requires Fetch and explicit opt-in. Changing Incidents reuses
the model in memory but clears the question. The service worker skips the
model, the request bypasses HTTP caching, and neither the model choice nor
investigation questions or observations are persisted by this feature. Only
the static model is requested; inference is synchronous in this tab. No change
to the [cookieless Privacy Notice](docs/adr/0001-cookieless-no-consent-popup.md).

## Current transport modes

- Metro
- Bus
- Train
- Tram
- Ferry
- Other

## Tech stack

- **UI**: React 19, JSX
- **Build**: Vite 7, ES modules
- **Map**: Leaflet 1.9; optional MapLibre GL JS 5 for Slussen 3D
- **Data**: Trafiklab GTFS-RT protobuf feeds
- **Parsing**: `gtfs-realtime-bindings`
- **Tests**: Vitest + Testing Library
- **Runtime**: Node.js **>= 20.19**

## Getting started

### 1. Install

- Node.js ≥ 20.19 (≥ 22.13 to run the Aspire AppHost — the default below)
- The [Aspire CLI](https://aspire.dev) and the .NET SDK (provides the `aspire` command)
- Trafiklab API keys (see below)

### 2. Configure environment

```bash
cp .env.example .env
```

Fill in the keys you need from:

- https://developer.trafiklab.se/
- https://data.trafikverket.se
- https://api.windy.com/webcams

### 3. Run locally

```bash
npm run dev
```

4. Start the site (via Aspire — the default):
   ```bash
   npm run aspire:start
   ```
   This launches the app through the Aspire AppHost and opens the Aspire
   dashboard (it also streams the browser console/network). Open the app from
   the URL shown on the dashboard.

   Or run the Vite dev server directly, without Aspire:
   ```bash
   npm run dev
   ```
   then open http://localhost:3000/ in your browser.

```bash
npm run dev         # Vite dev server
npm test            # Vitest single run
npm run build       # Production build to dist/
npm run typecheck   # Alias for vite build
npm run preview     # Preview production build
npm run aspire:start
npm run aspire:build
npm run aspire:dev
```

- `npm run aspire:start` - **Default.** Start the site via the Aspire AppHost (dashboard + browser-log capture)
- `npm run dev` - Start the Vite dev server only (http://localhost:3000/)
- `npm run build` - Build for production
- `npm run preview` - Preview production build
- `npm test` - Run the test suite

```bash
node test-api.js
node explore-routes.js
node find-buses.js
node scripts/build-trip-mapping.js
```

## Environment variables

See `.env.example`.

| Variable | Purpose |
|---|---|
| `VITE_TRAFIKLAB_API_KEY` | Client-side GTFS-RT realtime feeds |
| `VITE_GTFS_REGIONAL_REALTIME_KEY` | Regional realtime key |
| `VITE_GTFS_REGIONAL_STATIC_KEY` | Regional static key |
| `GTFS_REGIONAL_API_KEY` | Build-time key for `scripts/build-trip-mapping.js` |
| `VITE_TRAFIKVERKET_API_KEY` | Trafikverket webcam source |
| `VITE_WINDY_API_KEY` | Windy webcam source |

`VITE_` variables are bundled into the client by design.

## Data flow

```text
Trafiklab per-operator GTFS-RT feeds + static trip mapping
  -> src/services/trafiklab.js
  -> src/hooks/useRealtimeVehicles.js
  -> src/App.jsx
  -> map / control panel / command center
```

## Data sources

- **Trafiklab GTFS Sweden 3** — vehicle positions
- **GTFS static data** — trip/route enrichment
- **Trafikverket** — webcam data
- **Windy** — webcam metadata
- **OpenStreetMap / CARTO** — map tiles

## Notes

- No backend; everything runs in the browser
- Privacy model is cookieless except for essential storage such as theme / favourites / notice acknowledgement
- Production build ships without sourcemaps

## Attribution

- Data: [Trafiklab.se](https://trafiklab.se)
- Traffic cameras: [Trafikverket](https://www.trafikverket.se/)
- Map: [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors
- Dark tiles: [CARTO](https://carto.com/)
