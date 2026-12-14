import { Map, NavigationControl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { tileLayerConfig } from './tileLayerConfig';

function observations({ vehicles, highlighted, predicted, trails, area }) {
  const features = [];
  function add(geometry, properties = {}) {
    features.push({ type: 'Feature', properties, geometry });
  }
  if (area) add(area);
  for (const { points } of trails) {
    const coordinates = [];
    for (const { longitude, latitude } of points) {
      const last = coordinates.at(-1);
      if (last && last[0] === longitude && last[1] === latitude) continue;
      const point = [longitude, latitude];
      coordinates.push(point);
      add({ type: 'Point', coordinates: point }, { trail: true });
    }
    if (coordinates.length > 1) add({ type: 'LineString', coordinates });
  }
  const selected = new Set(highlighted);
  const downstream = new Set(predicted);
  for (const { id, latitude, longitude } of vehicles) {
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
    add({ type: 'Point', coordinates: [longitude, latitude] }, {
      selected: selected.has(id), predicted: downstream.has(id), id,
    });
  }
  return { type: 'FeatureCollection', features };
}

const layers = [
  { id: 'base', type: 'raster', source: 'osm', paint: { 'raster-saturation': -0.45, 'raster-fade-duration': 0 } },
  {
    id: 'buildings', type: 'fill-extrusion', source: 'blocks',
    paint: {
      'fill-extrusion-color': '#bac9d4', 'fill-extrusion-opacity': 0.82,
      'fill-extrusion-height': ['max', 0, ['number', ['get', 'height'], 0]],
    },
  },
  {
    id: 'area', type: 'fill', source: 'evidence', filter: ['==', '$type', 'Polygon'],
    paint: { 'fill-color': '#006960', 'fill-opacity': 0.12 },
  },
  {
    id: 'boundary', type: 'line', source: 'evidence', filter: ['==', '$type', 'Polygon'],
    paint: { 'line-color': '#006960', 'line-width': 3 },
  },
  {
    id: 'trails', type: 'line', source: 'evidence', filter: ['==', '$type', 'LineString'],
    paint: { 'line-color': '#a93c00', 'line-width': 3 },
  },
  {
    id: 'observations', type: 'circle', source: 'evidence', filter: ['has', 'trail'],
    paint: { 'circle-color': '#fff', 'circle-radius': 3, 'circle-stroke-color': '#a93c00', 'circle-stroke-width': 2 },
  },
  {
    id: 'vehicles', type: 'circle', source: 'evidence', filter: ['has', 'id'],
    layout: { 'circle-sort-key': ['case', ['get', 'selected'], 1, 0] },
    paint: {
      'circle-radius': ['case', ['get', 'selected'], 9, 5],
      'circle-color': ['case', ['get', 'selected'], '#ff7218', ['get', 'predicted'], '#7d42b7', '#005d92'],
      'circle-stroke-color': '#fff', 'circle-stroke-width': 2,
    },
  },
];

export function createScene(container, center, zoom, blocks, latest, fail, ready) {
  const { theme } = latest.current;
  const tileUrl = tileLayerConfig(theme).url.replace('{s}.', theme === 'dark' ? 'a.' : '').replace('{r}', '');
  // Leaflet's 256px world at z corresponds to MapLibre's 512px world at z-1.
  const map = new Map({
    container, center, zoom: zoom - 1, maxZoom: 18, pitch: latest.current.tilt,
    attributionControl: false, dragRotate: false, touchPitch: false, pitchWithRotate: false,
    style: {
      version: 8, transition: { duration: 0, delay: 0 },
      sources: {
        osm: { type: 'raster', tiles: [tileUrl], tileSize: 256, maxzoom: 19 },
        blocks: { type: 'geojson', data: blocks, tolerance: 0 },
        evidence: { type: 'geojson', data: observations(latest.current.evidence), tolerance: 0 },
      },
      layers,
    },
  });
  map.on('error', fail);
  map.on('webglcontextlost', fail);
  map.keyboard.disableRotation();
  map.touchZoomRotate.disableRotation();
  map.addControl(new NavigationControl({ showCompass: false }));
  const resize = new ResizeObserver(() => map.resize());
  resize.observe(container);
  map.once('remove', () => resize.disconnect());
  function report() {
    const bounds = map.getBounds();
    latest.current.onBoundsChange?.({
      south: bounds.getSouth(), north: bounds.getNorth(), west: bounds.getWest(), east: bounds.getEast(),
      zoom: map.getZoom() + 1,
    });
  }
  map.on('moveend', report);
  map.once('load', () => {
    report();
    ready();
  });
  return {
    updateEvidence: data => map.getSource('evidence').setData(observations(data)),
    setPitch: tilt => map.setPitch(tilt),
    focus: ([lat, lng], level) => map.jumpTo({ center: [lng, lat], zoom: level - 1 }),
    close(leaflet) {
      const { lat, lng } = map.getCenter();
      leaflet?.setView([lat, lng], map.getZoom() + 1, { animate: false });
      map.remove();
    },
  };
}
