import { createObservationBuffer, parseRecording, RecordingError } from './observationBuffer';

export const SLUSSEN_POLL_MS = 30_000;

// Fictional SL observations at Slussen (WGS84, Södermalmstorg and
// Katarinavägen). No route geometry or stop membership is implied.
function bus(number, line, latitude, longitude) {
  return {
    id: `demo:${number}`, operator: 'sl', mode: 'bus', line,
    tripId: `demo-trip:${number}`, latitude, longitude,
  };
}

function buildRecording() {
  const buffer = createObservationBuffer();
  const start = Date.parse('2026-06-15T14:17:00+02:00');
  for (let seconds = 0; seconds <= 930; seconds += SLUSSEN_POLL_MS / 1000) {
    // Missing samples between 14:18 and 14:21. Both initial stalls begin
    // after the gap; the third bus joins at 14:27:30 and flags at 14:32:30.
    if (seconds > 60 && seconds < 240) continue;
    const time = start + seconds * 1000;
    const vehicles = [
      seconds < 300 ? bus(1, '2', 59.3185, 18.0746) : bus(1, '2', 59.3199, 18.0721),
      seconds < 300 ? bus(2, '3', 59.3191, 18.0738) : bus(2, '3', 59.3194, 18.0731),
    ];
    if (seconds >= 630) vehicles.push(bus(3, '53', 59.3205, 18.0712));
    buffer.append({ time, vehicles: vehicles.map(v => ({ ...v, timestamp: time / 1000 })) });
  }
  return buffer.exportRecording();
}

export const slussenRecording = buildRecording();

// The shared Recording format validates the envelope, not the contents of a
// Vehicle. Refuse invalid coordinates before handing anything to the map.
export function validateSlussenRecording(input) {
  const { snapshots } = parseRecording(input);
  const valid = snapshots.length > 0 && snapshots.every(({ time, vehicles }, i) =>
    Number.isFinite(new Date(time).getTime()) &&
    (i === 0 || snapshots[i - 1].time < time) &&
    vehicles.every(v => typeof v?.id === 'string' && v.id.startsWith('demo:') &&
      v.mode === 'bus' && typeof v.line === 'string' && typeof v.tripId === 'string' &&
      v.timestamp === time / 1000 &&
      Number.isFinite(v.latitude) && Math.abs(v.latitude) <= 90 &&
      Number.isFinite(v.longitude) && Math.abs(v.longitude) <= 180));
  if (!valid || !snapshots.some(s => s.vehicles.length)) {
    throw new RecordingError('Invalid Slussen observations.');
  }
}
