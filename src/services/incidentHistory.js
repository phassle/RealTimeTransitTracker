import { createObservationBuffer, parseRecording, RecordingError } from './observationBuffer';
import { detectStationaryAnomalies, learnDwellSpots } from './anomalyRules';
import { detectFeedOutageAnomalies } from './feedOutageRules';
import { clusterIncidents } from './incidentClustering';

// Capture what was known at receipt, not at the vehicle's reported timestamp
// or the backdated start of a stall. Re-running detection on a later window
// would lose earlier context (including learned dwell spots and stale flags).
export function createIncidentHistory() {
  const buffer = createObservationBuffer();
  const frames = [];
  let incidents = [];

  function capture(time, anomalies) {
    incidents = clusterIncidents(incidents, anomalies, time);
    // Clustering clones metadata and only appends to each timeline. Keep its
    // prefix length rather than retaining a growing array for every poll.
    const rows = incidents.map(({ anomalies, ...row }) => ({ row, count: anomalies.length }));
    frames.push({ time, rows });
    const start = buffer.range()?.start;
    while (frames.length && frames[0].time < start) frames.shift();
  }

  return {
    buffer,
    latest: () => incidents,
    inject: capture,
    append(snapshot) {
      buffer.append(snapshot);
      const snapshots = buffer.snapshots();
      capture(snapshot.time, [
        ...detectStationaryAnomalies(snapshots, snapshot.time, { dwellSpots: learnDwellSpots(snapshots) }),
        ...detectFeedOutageAnomalies(snapshots, snapshot.time),
      ]);
    },
    at(time) {
      const snapshot = buffer.snapshots().findLast((poll) => poll.time <= time);
      const frame = frames.findLast((poll) => poll.time <= time);
      if (!snapshot || !frame) return null;
      return {
        ...snapshot,
        incidents: frame.rows.map(({ row, count }, index) => ({
          ...row,
          anomalies: incidents[index].anomalies.slice(0, count),
        })),
      };
    },
  };
}

export function recordingHistory(input) {
  const { snapshots } = parseRecording(input);
  if (!snapshots.length) throw new RecordingError('Recording has no observations.');
  const history = createIncidentHistory();
  for (const { time, vehicles } of [...snapshots].sort((a, b) => a.time - b.time)) {
    history.append({ time, vehicles });
  }
  return history;
}
