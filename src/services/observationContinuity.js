export const OBSERVATION_FRESH_MS = 2 * 60 * 1000;

// Repeated receipts of one frozen position must not bridge an outage.
export function observationGap(previousTime, previousTimestamp, time, timestamp) {
  return time - previousTime > OBSERVATION_FRESH_MS ||
    (previousTimestamp != null && timestamp != null &&
      (Number(timestamp) - Number(previousTimestamp)) * 1000 > OBSERVATION_FRESH_MS);
}

// Receipt time determines availability; a cached GTFS position cannot
// establish another observation after its source timestamp goes stale.
export function observedPosition(vehicle, snapshot) {
  if (!Number.isFinite(vehicle?.latitude) || !Number.isFinite(vehicle.longitude)) return false;
  if (Math.abs(vehicle.latitude) > 90 || Math.abs(vehicle.longitude) > 180) return false;
  if (snapshot.feeds?.some(f => f.operator === vehicle.operator && !f.ok)) return false;
  return vehicle.timestamp == null || snapshot.time - Number(vehicle.timestamp) * 1000 <= OBSERVATION_FRESH_MS;
}
