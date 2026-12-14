function questionTopic(question, areaName) {
  if (!question) return null;
  const q = question.toLocaleLowerCase('sv-SE').trim().replace(/\?$/, '').replace(/\s+/g, ' ');
  const suffix = areaName && ` vid ${areaName.toLocaleLowerCase('sv-SE')}`;
  const local = suffix && q.endsWith(suffix) ? q.slice(0, -suffix.length) : q;
  if (/^vad (händer|hände)( här)?$/.test(local) || local === 'var är händelsen') return 'place';
  if (/^när (började|startade|inträffade) (det|händelsen)$/.test(local)) return 'start';
  if (/^vilken tid( gäller| är vald)?$/.test(local)) return 'time';
  if (/^(vilka|hur många) fordon( (är|finns))? i området$/.test(local) ||
      (local !== q && /^(vilka|hur många) fordon( (är|finns))?$/.test(local))) return 'area';
  if (/^(vilka|hur många) fordon( (berörs|påverkas|är berörda|ingår i händelsen))?$/.test(local)) return 'vehicles';
  if (/^(varför (står (bussarna|fordonen) stilla?|hände det|händer det)|vad är orsaken|varför)$/.test(local)) return 'cause';
  return 'unsupported';
}

// The only inputs for phrasing an answer: selected-time observations and
// their Incident membership evidence. Never pass through the Projection.
export function investigationAnswer(incident, replay, question) {
  const { areaName, referenceTime, inside, total, unknown, positions } = incident.investigation;
  const detections = new Map();
  for (const anomaly of incident.anomalies) {
    if (!detections.has(anomaly.vehicleId)) detections.set(anomaly.vehicleId, anomaly);
  }
  const source = incident.demoRecording ? 'Demoinspelning · Slussen' : incident.demo ? 'Syntetisk demo'
    : replay.isRecording ? 'Importerad inspelning' : 'Trafiklab · den här fliken';
  return {
    topic: questionTopic(question, areaName),
    source, mode: replay.isReplaying ? 'Replay' : 'Live',
    timeZone: incident.demoRecording ? 'Europe/Stockholm' : undefined,
    referenceTime, areaName, inside, total, unknown,
    startedAt: incident.startedAt, stale: incident.stale,
    observations: positions.map(({ vehicleId, vehicle, status, observedAt, receivedAt }) => ({
      vehicleId, status, observedAt, receivedAt,
      line: vehicle?.line, latitude: vehicle?.latitude, longitude: vehicle?.longitude,
      detection: detections.get(vehicleId),
    })),
  };
}
