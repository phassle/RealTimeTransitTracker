import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { createIncidentHistory, recordingHistory } from '../services/incidentHistory';
import { observedTrails } from '../services/observedTrails';
import { OBSERVATION_FRESH_MS, latestObservations } from '../services/observationContinuity';
import { predictImpact } from '../services/etaProjection';
import { investigatePositions } from '../services/investigationArea';
import { computeScenarioImpact, buildPresetScenario } from '../services/scenarioImpact';
import { buildInjectedAnomalies } from '../services/injectedIncident';
import { operatorFeedStatuses } from '../services/feedStatus';
import { OPERATORS, OPERATOR_MAP, SWEDEN_CENTER } from '../config/operators';

// useIncidents — wires the polling output (vehicle snapshots) through the
// command-center pipeline: observation buffer → anomaly rules → incident
// clustering. State ownership follows the established pattern: the hook owns
// it, components present it. Everything lives in memory (ADR 0003 / ADR 0001).
//
// Selecting an Incident exposes a `focus` (map centre + involved vehicle ids)
// so the view can focus the map on the subject and highlight the vehicles.
export function useIncidents(vehicles, { now = () => Date.now(), feeds = [], investigationArea } = {}) {
  const [history] = useState(createIncidentHistory);

  // Latest per-operator fetch outcomes, read inside the poll effect. Kept in a
  // ref so the effect (keyed on the vehicles reference, which changes with each
  // poll) always sees the matching feeds without a stale closure.
  const feedsRef = useRef(feeds);
  feedsRef.current = feeds;

  const [liveIncidents, setLiveIncidents] = useState([]);
  const [selectedIncidentId, setSelectedIncidentId] = useState(null);

  // Verifications a human marked, keyed by incident id. Kept here (not on the
  // clustered Incident, which is rebuilt fresh each poll) so they survive
  // re-derivation. Each is { webcamId, webcamName, verifiedAt }.
  const [verificationsById, setVerificationsById] = useState({});

  // Replay state. `replayTime` is the scrubbed past moment, or null when live.
  // Session bounds mirror the buffer's rolling window so the scrub control can
  // never imply history outside "since tab open, capped at the window".
  const [replayTime, setReplayTime] = useState(null);
  const [playback, setPlayback] = useState(null);
  const [liveRange, setLiveRange] = useState(null);
  const [imported, setImported] = useState(null);
  const source = imported ?? history;
  const sessionRange = imported ? imported.buffer.range() : liveRange;

  // Scenario state (PRD #143). A Scenario is the user-initiated sibling of a
  // Projection (ADR 0005): a transient what-if premised on an invented area
  // closure. It is owned here as a top-level field — NOT tied to any Incident,
  // never part of `incidents`, never persisted. `activeScenario` is the premise
  // (id/name/source/demo/area); the blast-radius impact is derived per poll from
  // the live buffer and retracts on exit. A monotonic counter gives each loaded
  // scenario a fresh transient id without a clock/random dependency.
  const [activeScenario, setActiveScenario] = useState(null);
  const scenarioSeqRef = useRef(0);

  // Each new poll (new vehicles reference) appends a snapshot and re-derives
  // incidents. Live polling keeps filling the buffer even while replaying.
  // `now` is read inside the effect; it is intentionally not a dep.
  useEffect(() => {
    history.append({ time: now(), vehicles, feeds: feedsRef.current });
    setLiveIncidents(history.latest());
    setLiveRange(history.buffer.range());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vehicles]);

  const isReplaying = replayTime !== null;
  const playing = playback != null && !playback.paused && replayTime < playback.end &&
    replayTime >= sessionRange?.start;
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      setReplayTime(time => Math.min(time + 30_000, playback.end));
    }, 1000);
    return () => clearInterval(timer);
  }, [playing, playback]);

  const past = useMemo(() => isReplaying ? source.at(replayTime) : null,
    [source, isReplaying, replayTime, sessionRange?.start]);
  const incidents = isReplaying ? past?.incidents ?? [] : liveIncidents;
  const missingPoll = past != null && replayTime - past.time > OBSERVATION_FRESH_MS;
  const feedStatuses = operatorFeedStatuses(isReplaying ? past?.feeds ?? [] : feeds, OPERATORS);

  const replay = useMemo(() => ({
    isReplaying,
    viewedTime: replayTime,
    snapshotTime: past?.time ?? null,
    missingPoll,
    isRecording: Boolean(imported),
    hasNewerUpdates: isReplaying && !imported && sessionRange?.end > replayTime,
    historyUnavailable: isReplaying && !past,
    playback,
    playing,
    playFromStart: ({ startedAt, playbackStart }) => {
      setPlayback({ startedAt, playbackStart, end: sessionRange.end });
      setReplayTime(playbackStart);
    },
    togglePause: () => setPlayback(previous => ({ ...previous, paused: !previous.paused })),
    sessionStart: sessionRange?.start ?? null,
    sessionEnd: sessionRange?.end ?? null,
    // Scrub to a past moment, bounded to the session window so the view never
    // claims data from before the session started.
    scrubTo: (time) => {
      const range = source.buffer.range();
      if (!range) return;
      const clamped = Math.min(Math.max(time, range.start), range.end);
      setPlayback(null);
      setReplayTime(clamped);
    },
    returnToLive: () => {
      if (imported) setSelectedIncidentId(null);
      setImported(null);
      setPlayback(null);
      setReplayTime(null);
    },
  }), [source, imported, isReplaying, replayTime, sessionRange, past, playback, playing, missingPoll]);

  const referenceTime = replayTime ?? sessionRange?.end;
  const displayedVehicles = useMemo(() => {
    if (missingPoll || referenceTime == null) return [];
    const snapshots = source.buffer.snapshots();
    const current = isReplaying ? past : snapshots.at(-1);
    const ids = current?.vehicles.map(v => v.id) ?? [];
    const latest = latestObservations(ids, snapshots, referenceTime);
    return Array.from(latest.values(), observation => observation?.vehicle).filter(Boolean);
  }, [source, isReplaying, past, missingPoll, referenceTime, sessionRange]);
  const selectedIncident = useMemo(() => {
    const base = incidents.find((i) => i.id === selectedIncidentId) ?? null;
    if (!base) return null;
    // Expected impact Projection: a transient, forward-looking forecast derived
    // per poll for the selected Incident only. It is NOT an Anomaly and never
    // joins the timeline — it is recomputed from the live buffer each render and
    // becomes null the moment the disruption clears (ADR 0005, PRD #136).
    const projection = replayTime === null
      ? predictImpact(base, history.buffer, history.buffer.range()?.end ?? now())
      : null;
    const verifications = imported ? [] : (verificationsById[base.id] ?? [])
      .filter((entry) => replayTime === null || entry.verifiedAt <= replayTime);
    const investigation = investigatePositions(base, source.buffer.snapshots(), referenceTime, investigationArea);
    return { ...base, verifications, projection, investigation };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incidents, selectedIncidentId, verificationsById, replayTime, imported, source, referenceTime, investigationArea]);

  const trails = useMemo(() => observedTrails(source.buffer.snapshots(), selectedIncident, referenceTime),
    [source, selectedIncident, referenceTime, sessionRange?.start]);

  // Mark a Webcam as a Verification of the selected Incident; lands on the
  // Incident's timeline (PRD #84 story 21). No-op if nothing is selected.
  const verifyWebcam = (camera) => {
    if (isReplaying || !selectedIncidentId || !camera) return;
    const entry = { webcamId: camera.id, webcamName: camera.name, verifiedAt: now() };
    setVerificationsById((prev) => ({
      ...prev,
      [selectedIncidentId]: [...(prev[selectedIncidentId] ?? []), entry],
    }));
  };

  // Inject a demo Incident (PRD #84 stories 26–28). Synthetic anomalies enter
  // through the SAME clustering seam as real detections, carrying a `demo`
  // marker that survives into every presenter, so the audience sees the real
  // pipeline (inbox → map → panel → timeline → webcams) — just with seeded
  // input. Live, non-injected incidents are untouched.
  const injectIncident = () => {
    const t = now();
    history.inject(t, buildInjectedAnomalies(t));
    setLiveIncidents(history.latest());
  };

  // Recording export/import (PRD #84 stories 25, 30). Export serializes the
  // buffer to a versioned envelope for the operator to save to disk. Import
  // loads such a file back so Replay can scrub the captured window; it
  // validates before mutating, so a malformed/wrong-version file throws and
  // leaves the live buffer and Incidents untouched.
  const importRecording = useCallback((input) => {
    const loaded = recordingHistory(input);
    setPlayback(null);
    setImported(loaded);
    setReplayTime(loaded.buffer.range().end);
    setSelectedIncidentId(null);
  }, []);
  const recording = useMemo(() => ({
    export: () => source.buffer.exportRecording(),
    import: importRecording,
  }), [source, importRecording]);

  // Scenario blast radius: recomputed against the live buffer each poll (keyed
  // on `incidents`, which is a fresh array every poll) for the active Scenario
  // only, exactly like the Projection. Never enters `clusterIncidents`, produces
  // no Anomaly, and lands on no Incident timeline — it is provably disjoint from
  // the pipeline (PRD #143, ADR 0005). Null when no Scenario is active.
  const scenarioImpact = useMemo(() => {
    if (!activeScenario) return null;
    const range = history.buffer.range();
    return computeScenarioImpact(activeScenario, history.buffer, range?.end ?? now());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeScenario, incidents]);

  const scenario = useMemo(() => ({
    active: activeScenario,
    impact: scenarioImpact,
    // Load the "close Slussen" preset. A preset is demo content (demo: true),
    // like an Injected Incident. Entered from the live view; retracts fully on
    // exit, leaving the live operational picture untouched.
    loadPreset: () => {
      scenarioSeqRef.current += 1;
      setActiveScenario(buildPresetScenario(`scenario:preset:${scenarioSeqRef.current}`));
    },
    exit: () => setActiveScenario(null),
  }), [activeScenario, scenarioImpact]);

  const focus = useMemo(() => {
    if (!selectedIncident) return null;
    const subject = selectedIncident.subject;
    // Operator-subject (feed outage) Incidents carry no ground geometry: indicate
    // the operator's REGION, never a traffic point, and present as a data problem.
    if (subject.kind === 'operator') {
      const op = OPERATOR_MAP.get(subject.operator);
      return {
        center: op ? op.center : SWEDEN_CENTER,
        vehicleIds: [],
        isDataProblem: true,
      };
    }
    return {
      center: [subject.latitude, subject.longitude],
      vehicleIds: selectedIncident.vehicleIds,
      isDataProblem: false,
    };
  }, [selectedIncident]);

  return {
    incidents,
    feedStatuses,
    selectedIncidentId,
    selectIncident: id => {
      setPlayback(null);
      setSelectedIncidentId(id);
    },
    selectedIncident,
    trails,
    focus,
    replay,
    recording,
    scenario,
    displayedVehicles,
    verifyWebcam: isReplaying ? null : verifyWebcam,
    injectIncident,
  };
}
