import { OBSERVATION_FRESH_MS, observationGap, observedPosition } from './observationContinuity';

// Only use membership known at the playhead. Include the approach to the
// incident, but never start playback before the incident itself.
export function observedTrails(snapshots, incident, through) {
  if (incident?.subject.kind !== 'geographic') return null;
  const tracks = new Map(incident.vehicleIds.map(id => [id, {}]));
  const segments = [];
  const gaps = [];
  let playbackStart = null;
  for (const snapshot of snapshots) {
    const { time } = snapshot;
    if (time > through) break;
    for (const vehicle of snapshot.vehicles) {
      const track = tracks.get(vehicle.id);
      if (!track || !observedPosition(vehicle, snapshot)) continue;
      track.presentAt = time;
      if (track.time === time || (vehicle.timestamp != null && track.timestamp === Number(vehicle.timestamp))) continue;
      if (track.missing || observationGap(track.time, track.timestamp, time, vehicle.timestamp)) {
        gaps.push({ id: vehicle.id, start: track.time, end: time });
        track.segment = null;
      }
      if (!track.segment) {
        track.segment = { id: vehicle.id, points: [] };
        segments.push(track.segment);
      }
      track.segment.points.push({ time, latitude: vehicle.latitude, longitude: vehicle.longitude });
      track.time = time;
      track.timestamp = vehicle.timestamp == null ? null : Number(vehicle.timestamp);
      track.missing = false;
      if (time >= incident.startedAt) playbackStart ??= time;
    }
    for (const track of tracks.values()) {
      if (track.time != null && track.presentAt !== time) track.missing = true;
    }
  }
  for (const [id, track] of tracks) {
    if (track.missing || through - track.time > OBSERVATION_FRESH_MS) {
      gaps.push({ id, start: track.time, end: through });
    }
  }
  return { segments, gaps, playbackStart, startedAt: incident.startedAt };
}
