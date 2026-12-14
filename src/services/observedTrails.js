import { OBSERVATION_FRESH_MS, fixTime, observedPosition } from './observationContinuity';

export function observedTrails(snapshots, incident, through) {
  if (incident?.subject.kind !== 'geographic') return null;
  const tracks = new Map(incident.vehicleIds.map(id => [id, { fixes: new Map(), breaks: [] }]));
  const segments = [];
  const gaps = [];
  let playbackStart = null;
  let previousReceipt;
  for (const snapshot of snapshots) {
    const { time } = snapshot;
    if (time > through) break;
    for (const vehicle of snapshot.vehicles) {
      const track = tracks.get(vehicle.id);
      if (!track || !observedPosition(vehicle, snapshot)) continue;
      track.presentAt = time;
      const observedAt = fixTime(vehicle, time);
      if (!track.fixes.has(observedAt) && time >= incident.startedAt) playbackStart ??= time;
      track.fixes.set(observedAt, { time: observedAt, latitude: vehicle.latitude, longitude: vehicle.longitude });
    }
    for (const track of tracks.values()) {
      if (track.presentAt !== time) track.breaks.push(time);
      else if (time - previousReceipt > OBSERVATION_FRESH_MS) track.breaks.push(previousReceipt + 1);
    }
    previousReceipt = time;
  }

  // A delayed fix belongs between its neighbours, not at the end of the
  // trail. Keep missing polls as breaks even when adjacent fixes are close.
  for (const [id, { fixes, breaks }] of tracks) {
    let segment;
    let previous;
    let nextBreak = 0;
    for (const point of [...fixes.values()].sort((a, b) => a.time - b.time)) {
      if (previous != null && (point.time - previous > OBSERVATION_FRESH_MS || breaks[nextBreak] <= point.time)) {
        gaps.push({ id, start: previous, end: point.time });
        segment = null;
      }
      while (breaks[nextBreak] <= point.time) nextBreak++;
      if (!segment) {
        segment = { id, points: [] };
        segments.push(segment);
      }
      segment.points.push(point);
      previous = point.time;
    }
    if (previous != null && (nextBreak < breaks.length || through - previous > OBSERVATION_FRESH_MS)) {
      gaps.push({ id, start: previous, end: through });
    }
  }
  return { segments, gaps, playbackStart, startedAt: incident.startedAt };
}
