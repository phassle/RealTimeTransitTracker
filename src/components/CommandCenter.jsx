import { useEffect, useMemo, useState } from 'react';
import { Map } from './Map';
import { IncidentInbox } from './IncidentInbox';
import { IncidentDetail } from './IncidentDetail';
import { ScenarioPanel } from './ScenarioPanel';
import { ScenarioBanner } from './ScenarioBanner';
import { ReplayControls } from './ReplayControls';
import { FeedStatus } from './FeedStatus';
import { RecordingControls } from './RecordingControls';
import { useIncidents } from '../hooks/useIncidents';
import { useWebcams } from '../hooks/useWebcams';
import { nearbyWebcams } from '../services/nearbyWebcams';
import { validateSlussenRecording } from '../services/slussenRecording';
import { SWEDEN_CENTER } from '../config/operators';
import './CommandCenter.css';

const INCIDENT_FOCUS_ZOOM = 14;
const EMPTY = [];
const SLUSSEN_CENTER = [59.3199, 18.0721];

// Command Center view — left: Incident Inbox, center: map, right: Incident
// detail (Why-flagged evidence panel + timeline). The existing map view is
// untouched; this is an additive, separate view (PRD #84). Selecting an
// Incident focuses the map on its subject and highlights involved vehicles.
//
// `MapComponent` is injectable so tests can assert the focus wiring without a
// real Leaflet instance. `now` is forwarded to useIncidents for deterministic
// tests.
// `cameras` is injectable so tests can supply a fixed webcam list without the
// fetch; in the app it falls back to the curated/live webcam sources.
export function CommandCenter({ vehicles = EMPTY, feeds = EMPTY, now, demoRecording, onExitDemo, ...props }) {
  const live = useIncidents(vehicles, { now, feeds });
  if (demoRecording !== undefined) {
    return <DemoSession input={demoRecording} onExit={onExitDemo} {...props} />;
  }
  return <Workspace session={live} {...props} />;
}

// Keep the Live session mounted but import only into this disposable session.
// A stable empty input prevents poll effects from appending to the Recording.
function DemoSession({ input, onExit, ...props }) {
  const session = useIncidents(EMPTY);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    try {
      const end = validateSlussenRecording(input);
      session.recording.import(input);
      session.replay.scrubTo(end);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [input]);
  if (failed) {
    return (
      <div role="alert" className="command-center__demo-error">
        Slussen demo recording could not be loaded.
        <button type="button" onClick={onExit}>Return to live</button>
      </div>
    );
  }
  if (!session.replay.isReplaying) return null;
  const demo = {
    ...session,
    displayedVehicles: session.displayedVehicles.map(v => ({ ...v, demoRecording: true })),
    incidents: session.incidents.map(i => ({ ...i, demo: true, demoRecording: true })),
    selectedIncident: session.selectedIncident && { ...session.selectedIncident, demo: true, demoRecording: true },
    replay: { ...session.replay, isDemo: true, returnToLive: onExit },
  };
  return <Workspace {...props} cameras={EMPTY} session={demo} />;
}

function Workspace({ session, theme = 'light', MapComponent = Map, cameras: camerasProp }) {
  const {
    incidents,
    feedStatuses,
    selectedIncidentId,
    selectIncident,
    selectedIncident,
    focus,
    replay,
    recording,
    scenario,
    displayedVehicles,
    verifyWebcam,
    injectIncident,
  } = session;

  // Scenario mode (PRD #143): a transient what-if closure. When active it takes
  // over the map accent + right panel — the closed box is shaded, its in-area
  // vehicles are accented (reusing the highlight channel), and the ScenarioPanel
  // replaces the IncidentDetail. It never touches the Incident pipeline.
  const scenarioActive = scenario.active != null;
  const scenarioArea = scenarioActive ? scenario.active.area : null;

  // Fetch the webcam list once (only when not injected); no polling, no impact
  // on the feed budget. Nearby ranking is a pure derivation over the selection.
  const { cameras: fetchedCameras } = useWebcams(camerasProp === undefined);
  const cameras = camerasProp ?? fetchedCameras;
  const nearby = useMemo(
    () => nearbyWebcams(selectedIncident?.subject, cameras),
    [selectedIncident, cameras],
  );

  // Scenario accent takes precedence: while a closure is active the highlight
  // channel carries its in-area vehicles, and the map centres on the closed box.
  const areaCenter = scenarioArea
    ? [(scenarioArea.south + scenarioArea.north) / 2, (scenarioArea.west + scenarioArea.east) / 2]
    : null;
  const center = areaCenter ?? focus?.center ?? (replay.isDemo ? SLUSSEN_CENTER : SWEDEN_CENTER);
  const zoom = replay.isDemo ? 16 : scenarioActive || focus ? INCIDENT_FOCUS_ZOOM : 6;
  const highlightedVehicleIds = scenarioActive
    ? scenario.impact?.inAreaVehicleIds ?? []
    : focus
      ? focus.vehicleIds
      : [];

  // Downstream accent (PRD #136, stories 11/12): the deduped union of the
  // selected Incident projection's Downstream vehicles, surfaced through a
  // channel separate from the highlight so a forecast never reads as an
  // observation on the map. Empty when there is no projection — operator-subject
  // Incidents (projection always null) and retracted forecasts disappear for
  // free. The highlighted (stalled) vehicles are excluded so a vehicle is never
  // both selected and predicted.
  const predictedVehicleIds = useMemo(() => {
    const affected = selectedIncident?.projection?.affected;
    if (!affected) return [];
    const highlighted = new Set(highlightedVehicleIds);
    const ids = [];
    const seen = new Set();
    for (const a of affected) {
      for (const id of a.downstreamVehicleIds ?? []) {
        if (highlighted.has(id) || seen.has(id)) continue;
        seen.add(id);
        ids.push(id);
      }
    }
    return ids;
  }, [selectedIncident, highlightedVehicleIds]);

  return (
    <div className="command-center">
      <aside className="command-center__inbox" aria-label="Incident inbox">
        <h2 className="command-center__title">Incidents</h2>
        <IncidentInbox
          incidents={incidents}
          selectedIncidentId={selectedIncidentId}
          onSelect={selectIncident}
        />
        {!replay.isDemo && (
          <>
            <FeedStatus statuses={feedStatuses} />
            <button type="button" className="command-center__inject" onClick={injectIncident}>
              ⚠ Inject demo incident
            </button>
            <button type="button" className="command-center__scenario" onClick={scenario.loadPreset}>
              ◆ Close Slussen (what-if)
            </button>
          </>
        )}
      </aside>
      <main className="command-center__map" aria-label="Map">
        <MapComponent
          vehicles={displayedVehicles}
          center={center}
          zoom={zoom}
          theme={theme}
          highlightedVehicleIds={highlightedVehicleIds}
          predictedVehicleIds={predictedVehicleIds}
          scenarioArea={scenarioArea}
        />
        {(replay.isDemo || selectedIncident?.demo) && !scenarioActive && (
          <div className="command-center__demo-overlay" role="note">
            {replay.isDemo ? 'Slussen demo — fictional observations' : 'Demo incident — synthetic content'}
          </div>
        )}
        <ScenarioBanner scenario={scenario.active} onExit={scenario.exit} />
        <ReplayControls replay={replay} />
        {!replay.isDemo && <RecordingControls recording={recording} />}
      </main>
      <aside className="command-center__detail" aria-label="Incident detail">
        {scenarioActive ? (
          <ScenarioPanel scenario={scenario.active} impact={scenario.impact} />
        ) : (
          <IncidentDetail incident={selectedIncident} webcams={nearby} onVerify={verifyWebcam} />
        )}
      </aside>
    </div>
  );
}
