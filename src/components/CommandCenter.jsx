import { useEffect, useMemo, useRef, useState } from 'react';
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
import { SLUSSEN_POLL_MS, validateSlussenRecording } from '../services/slussenRecording';
import { SWEDEN_CENTER } from '../config/operators';
import './CommandCenter.css';

const INCIDENT_FOCUS_ZOOM = 14;
const SLUSSEN_CENTER = [59.32, 18.072];
const EMPTY = [];
// SL's Site is an anchor, not a perimeter. See docs/investigation-area.md.
const SLUSSEN_AREA = { name: 'Slussen', geometry: null };

// `MapComponent` is injectable so tests can assert the focus wiring without a
// real Leaflet instance. `now` is forwarded to useIncidents for deterministic
// tests.
// `cameras` is injectable so tests can supply a fixed webcam list without the
// fetch; in the app it falls back to the curated/live webcam sources.
export function CommandCenter({ vehicles = EMPTY, feeds = EMPTY, now, demoRecording, onExitDemo, investigationArea, ...props }) {
  // A place link initializes the camera, not the identity of a Live Incident.
  const live = useIncidents(vehicles, { now, feeds, investigationArea });
  if (demoRecording !== undefined) {
    return <DemoSession input={demoRecording} onExit={onExitDemo} investigationArea={investigationArea} {...props} />;
  }
  return <Workspace session={live} {...props} />;
}

// Keep the Live session mounted but import only into this disposable session.
// A stable empty input prevents poll effects from appending to the Recording.
function DemoSession({ input, onExit, investigationArea = SLUSSEN_AREA, ...props }) {
  const session = useIncidents(EMPTY, { investigationArea });
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    try {
      validateSlussenRecording(input);
      session.recording.import(input);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [input, session.recording.import]);
  if (failed) {
    return (
      <div role="alert" className="command-center__demo-error">
        Slussen demo recording could not be loaded.
        <button type="button" onClick={onExit}>Return to live</button>
      </div>
    );
  }
  if (!session.replay.isReplaying) return null;
  const missingPoll = session.replay.viewedTime - session.replay.snapshotTime >= SLUSSEN_POLL_MS;
  const demo = {
    ...session,
    displayedVehicles: missingPoll ? EMPTY : session.displayedVehicles.map(v => ({ ...v, demoRecording: true })),
    incidents: session.incidents.map(i => ({ ...i, demo: true, demoRecording: true })),
    selectedIncident: session.selectedIncident && { ...session.selectedIncident, demo: true, demoRecording: true },
    replay: { ...session.replay, isDemo: true, step: SLUSSEN_POLL_MS, missingPoll, returnToLive: onExit },
  };
  return <Workspace {...props} cameras={EMPTY} session={demo} />;
}

function Workspace({ session, place, theme = 'light', onBoundsChange, onBackToMap, MapComponent = Map, cameras: camerasProp }) {
  const [sheet, setSheet] = useState('inbox');
  const detailButton = useRef(null);
  function showDetail() {
    setSheet('detail');
    detailButton.current.focus({ preventScroll: true });
  }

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
  const live = !replay.isReplaying && !replay.isDemo;
  const scenarioActive = live && scenario.active != null;
  const trails = scenarioActive ? null : session.trails;
  const scenarioArea = scenarioActive ? scenario.active.area : null;

  // Fetch the webcam list once (only when not injected); no polling, no impact
  // on the feed budget. Nearby ranking is a pure derivation over the selection.
  const { cameras: fetchedCameras } = useWebcams(live && camerasProp === undefined);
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
  const slussen = replay.isDemo || place === 'slussen';
  const [tilt, setTilt] = useState(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    const mobile = window.matchMedia?.('(max-width: 700px), (max-height: 500px)');
    const reset = () => { if (mobile.matches) setTilt(null); };
    mobile?.addEventListener('change', reset);
    return () => mobile?.removeEventListener('change', reset);
  }, []);
  // Focus once per selection. A different membership at the playhead must not
  // move a manually panned camera, even before the Incident first appeared.
  const { center, zoom } = useMemo(() => {
    const focused = scenarioActive || (focus ? !focus.isDataProblem : slussen);
    return {
      center: [...(areaCenter ?? focus?.center ?? (slussen ? SLUSSEN_CENTER : SWEDEN_CENTER))],
      zoom: replay.isDemo ? 16 : focused ? INCIDENT_FOCUS_ZOOM : 6,
    };
  }, [selectedIncidentId, scenarioActive, slussen, replay.isDemo]);
  // Municipal extract coverage, not the Investigation area.
  const canTilt = !scenarioActive && center[0] >= 59.3165 && center[0] <= 59.3265 &&
    center[1] >= 18.063 && center[1] <= 18.080;
  useEffect(() => {
    if (!canTilt) setTilt(null);
  }, [canTilt]);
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

  const referenceTime = replay.viewedTime ?? replay.sessionEnd;
  return (
    <div className="command-center" data-sheet={sheet}>
      <header className="command-center__header">
        <strong>Transit</strong><span> / Command Center</span>
        {onBackToMap && <button type="button" onClick={onBackToMap}>Back to map</button>}
        <b>{replay.isDemo ? 'Demo' : live ? 'LIVE' : 'Replay'}</b>
        {referenceTime != null && (
          <time dateTime={new Date(referenceTime).toISOString()}>
            {new Date(referenceTime).toLocaleTimeString('sv-SE', {
              timeZone: replay.isDemo ? 'Europe/Stockholm' : undefined,
            })}
          </time>
        )}
      </header>
      <div className="command-center__rail">
        <div className="command-center__switcher">
          <button type="button" aria-expanded={sheet === 'inbox'}
            aria-controls={replay.isDemo ? 'incident-inbox' : 'incident-inbox incident-tools'}
            onClick={() => setSheet(sheet === 'inbox' ? '' : 'inbox')}>
            Inbox · {incidents.length}
          </button>
          <button type="button" ref={detailButton} aria-expanded={sheet === 'detail'} aria-controls="incident-detail"
            onClick={() => setSheet(sheet === 'detail' ? '' : 'detail')}>
            {scenarioActive ? 'Scenario' : 'Incident detail'}
          </button>
        </div>
        <aside id="incident-inbox" className="command-center__inbox" aria-label="Incident inbox">
          <h2 className="command-center__title"><span>{replay.isDemo ? 'Demo incidents' : 'Incidents'}</span> <span>{incidents.length}</span></h2>
          <IncidentInbox
            incidents={incidents}
            selectedIncidentId={selectedIncidentId}
            onSelect={(id) => {
              if (scenarioActive) scenario.exit();
              selectIncident(id);
              showDetail();
            }}
          />
        </aside>
        <aside id="incident-detail" className="command-center__detail" aria-label="Incident detail">
          {scenarioActive ? (
            <ScenarioPanel scenario={scenario.active} impact={scenario.impact} />
          ) : (
            <IncidentDetail incident={selectedIncident} replay={replay} webcams={live ? nearby : null} onVerify={verifyWebcam} />
          )}
        </aside>
        {!replay.isDemo && <details id="incident-tools" className="command-center__tools">
          <summary>Feeds &amp; tools</summary>
          <FeedStatus statuses={feedStatuses} />
          <RecordingControls recording={recording} />
          {live && (
            <>
              <button type="button" className="command-center__inject" onClick={injectIncident}>
                ⚠ Inject demo incident
              </button>
              <button type="button" className="command-center__scenario" onClick={() => {
                scenario.loadPreset();
                showDetail();
              }}>
                ◆ Close Slussen (what-if)
              </button>
            </>
          )}
        </details>}
      </div>
      <main className="command-center__map" aria-label="Map">
        <MapComponent
          tilt={canTilt ? tilt : null}
          onTiltUnavailable={() => {
            setTilt(null);
            setUnavailable(true);
          }}
          vehicles={displayedVehicles}
          center={center}
          zoom={zoom}
          theme={theme}
          onBoundsChange={onBoundsChange}
          highlightedVehicleIds={highlightedVehicleIds}
          predictedVehicleIds={predictedVehicleIds}
          observedTrails={trails?.segments ?? EMPTY}
          scenarioArea={scenarioArea}
          investigationGeometry={scenarioActive ? null : selectedIncident?.investigation?.geometry ?? null}
        />
        {canTilt && (
          <div className="command-center__perspective">
            <button type="button" onClick={() => {
              setUnavailable(false);
              setTilt(tilt === null ? 45 : null);
            }}>
              {tilt === null ? '3D' : '2D'}
            </button>
            {unavailable && <span role="status">3D unavailable · Showing 2D</span>}
            {tilt !== null && (
              <label>Tilt
                <input aria-label="Tilt" type="range" min="0" max="60" value={tilt} onChange={event => setTilt(Number(event.target.value))} />
                {tilt}°
              </label>
            )}
          </div>
        )}
        {(replay.isDemo || selectedIncident?.demo) && !scenarioActive && (
          <div className="command-center__demo-overlay" role="note">
            {replay.isDemo ? 'Slussen demo — fictional observations' : 'Demo incident — synthetic content'}
          </div>
        )}
        {scenarioActive && <ScenarioBanner scenario={scenario.active} onExit={scenario.exit} />}
      </main>
      <footer aria-label="Replay timeline">
        <ReplayControls replay={replay} selectedIncident={scenarioActive ? null : selectedIncident} trails={trails} />
      </footer>
    </div>
  );
}
