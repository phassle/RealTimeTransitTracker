import pointInPolygon from 'point-in-polygon-hao';
import { OBSERVATION_FRESH_MS, latestObservations } from './observationContinuity';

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
  const latest = latestObservations(incident.vehicleIds, snapshots, referenceTime);
  const positions = Array.from(latest, ([vehicleId, observation]) => ({
    vehicleId, ...observation, status: classify(observation, geometry, referenceTime),
  }));
  return {
    referenceTime, positions, total: positions.length, areaName: area?.name, geometry,
    inside: geometry ? positions.filter(p => p.status === 'inside').length : null,
    unknown: positions.filter(p => p.status === 'missing' || p.status === 'stale').length,
  };
}
