let request;

async function fetchGeometry() {
  const response = await fetch('/data/slussen.geojson');
  if (!response.ok) return null;
  const blocks = await response.json();
  if (blocks?.type !== 'FeatureCollection' || !blocks.features?.length ||
      !blocks.features.every(f => f.geometry?.type === 'Polygon' && f.geometry.coordinates?.[0]?.length >= 4)) {
    return null;
  }
  return blocks;
}

export function loadSlussenGeometry() {
  // Share the in-flight request as well as the result across 3D mounts.
  return request ??= fetchGeometry().catch(() => null);
}
