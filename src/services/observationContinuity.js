export const OBSERVATION_FRESH_MS = 2 * 60 * 1000;

export function fixTime(vehicle, receivedAt) {
  return vehicle.timestamp == null ? receivedAt : Number(vehicle.timestamp) * 1000;
}

// Snapshots are chronological by receipt, not by fix. Stop only once no
// earlier poll could contain a newer fix for any requested vehicle.
export function latestObservations(ids, snapshots, through) {
  const latest = new Map(ids.map(id => [id, null]));
  let pending = latest.size;
  let oldest = Infinity;
  for (let i = snapshots.length - 1; i >= 0; i--) {
    const { time, vehicles } = snapshots[i];
    if (time > through) continue;
    if (!pending && time <= oldest) break;
    for (const vehicle of vehicles) {
      const previous = latest.get(vehicle.id);
      if (previous === undefined) continue;
      const observedAt = fixTime(vehicle, time);
      if (!Number.isFinite(observedAt) || observedAt > time || previous?.observedAt >= observedAt) continue;
      latest.set(vehicle.id, { vehicle, receivedAt: time, observedAt });
      if (!previous) pending--;
      oldest = Math.min(oldest, observedAt);
    }
  }
  return latest;
}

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
  const age = snapshot.time - fixTime(vehicle, snapshot.time);
  return age >= 0 && age <= OBSERVATION_FRESH_MS;
}
