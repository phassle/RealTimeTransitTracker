import pointInPolygon from 'point-in-polygon-hao';
import { OBSERVATION_FRESH_MS } from './observationContinuity';

function classify(observation, geometry, referenceTime) {
  const vehicle = observation?.vehicle;
  if (!Number.isFinite(vehicle?.latitude) || Math.abs(vehicle.latitude) > 90 ||
      !Number.isFinite(vehicle.longitude) || Math.abs(vehicle.longitude) > 180) return 'missing';
  if (referenceTime - observation.observedAt > OBSERVATION_FRESH_MS) return 'stale';
  if (!geometry) return 'unclassified';
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  const point = [vehicle.longitude, vehicle.latitude];
  // The predicate returns 0 on an edge (including hole boundaries).
  return polygons.some(polygon => pointInPolygon(point, polygon) !== false) ? 'inside' : 'outside';
}

export function investigatePositions(incident, snapshots, referenceTime, area) {
  if (incident.subject.kind !== 'geographic') return null;
  const geometry = ['Polygon', 'MultiPolygon'].includes(area?.geometry?.type) &&
    area.geometry.coordinates?.length ? area.geometry : null;
  const latest = new Map(incident.vehicleIds.map(id => [id, null]));
  let pending = latest.size;
  for (let i = snapshots.length - 1; i >= 0 && pending > 0; i--) {
    const { time, vehicles } = snapshots[i];
    if (time > referenceTime) continue;
    for (const vehicle of vehicles) {
      if (latest.get(vehicle.id) !== null) continue;
      // Receipt determines availability. A repeated GTFS timestamp (seconds)
      // must not turn an old fix into a fresh one on every successful poll.
      const observedAt = vehicle.timestamp == null ? time : Number(vehicle.timestamp) * 1000;
      if (!Number.isFinite(observedAt) || observedAt > referenceTime) continue;
      latest.set(vehicle.id, { vehicle, receivedAt: time, observedAt });
      pending--;
    }
  }
  const positions = Array.from(latest, ([vehicleId, observation]) => ({
    vehicleId, ...observation, status: classify(observation, geometry, referenceTime),
  }));
  return {
    referenceTime, positions, total: positions.length, areaName: area?.name, geometry,
    inside: geometry ? positions.filter(p => p.status === 'inside').length : null,
    unknown: positions.filter(p => p.status === 'missing' || p.status === 'stale').length,
  };
}
