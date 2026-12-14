import { useState, useMemo, useEffect } from 'react';
import { Map } from './components/Map';
import { CommandCenter } from './components/CommandCenter';
import { slussenRecording } from './services/slussenRecording';
import { ControlPanel } from './components/ControlPanel';
// PROTOTYPE — fancy-interface variants, dev-only. Remove with src/components/prototype/. See NOTES.md.
import { FancyControlPanel } from './components/prototype/FancyControlPanel';
const PanelComponent = import.meta.env.DEV ? FancyControlPanel : ControlPanel;
import { LocateControl } from './components/LocateControl';
import { OfflineBanner } from './components/OfflineBanner';
import { UpdateToast } from './components/UpdateToast';
import { PrivacyNotice } from './components/PrivacyNotice';
import { useRealtimeVehicles } from './hooks/useRealtimeVehicles';
import { useFilterSelection } from './hooks/useFilterSelection';
import { useTheme } from './hooks/useTheme';
import { useConnectivity } from './hooks/useConnectivity';
import { useGeolocation } from './hooks/useGeolocation';
import { useUpdatePrompt } from './hooks/useUpdatePrompt';
import { useWebcams } from './hooks/useWebcams';
import { useAircraft } from './hooks/useAircraft';
import { useDeadReckoning } from './hooks/useDeadReckoning';
import { useFollowVehicle } from './hooks/useFollowVehicle';
import { deriveAircraftQuery } from './services/aircraft';
import {
  CAMERA_TYPE_DEFINITIONS,
  cameraCountsByType,
  filterCamerasByType,
} from './services/cameraTypeFilter';
import { OPERATORS, OPERATOR_MAP, SWEDEN_CENTER, SWEDEN_ZOOM, getVisibleOperators } from './config/operators';

function App() {
  const { theme, toggleTheme } = useTheme();
  const { isOnline } = useConnectivity();
  const { locate, position: userLocation, status: geolocationStatus } = useGeolocation();
  const { needRefresh, updateServiceWorker, dismissUpdate } = useUpdatePrompt();
  const [mapCenter, setMapCenter] = useState([59.3293, 18.0686]);
  const [mapZoom, setMapZoom] = useState(11);
  const [viewportBounds, setViewportBounds] = useState(null);
  const params = new URLSearchParams(window.location.search);
  const place = params.get('place');
  const [view, setView] = useState(params.get('demo') === 'slussen' ? 'demo' : place === 'slussen' ? 'command' : 'map');
  const isDemo = view === 'demo';
  const exitInvestigation = (nextView) => {
    const url = new URL(window.location.href);
    if (isDemo) url.searchParams.delete('demo');
    if (nextView === 'map' && place === 'slussen') url.searchParams.delete('place');
    window.history.replaceState(window.history.state, '', url);
    setView(nextView);
  };
  const [webcamsEnabled, setWebcamsEnabled] = useState(false);
  const [enabledCameraTypes, setEnabledCameraTypes] = useState(
    CAMERA_TYPE_DEFINITIONS.map(t => t.id),
  );
  // Followed vehicle (PRD #165, issue #167): a session-only singleton — a single
  // selected id + follow flag, held in memory only and forgotten on reload. It
  // is orthogonal to the Command-Center selection/highlight.
  const [selectedVehicleId, setSelectedVehicleId] = useState(null);
  const [followMode, setFollowMode] = useState(false);

  const stopFollowing = () => {
    setFollowMode(false);
    setSelectedVehicleId(null);
  };

  // Popup Follow/Stop toggle: follow the clicked Vehicle, or stop if it is the
  // one already being followed.
  const handleFollowToggle = (vehicleId) => {
    setSelectedVehicleId((currentId) => {
      const alreadyFollowing = followMode && currentId === vehicleId;
      setFollowMode(!alreadyFollowing);
      return alreadyFollowing ? null : vehicleId;
    });
  };

  // Fly to the User location when a fix arrives, at city-level zoom (~12).
  // This reuses the existing center/zoom → Map flyTo seam; moving the viewport
  // also triggers the viewport→operators fetch, so the user's region loads
  // its vehicles with no geolocation-specific polling code (PRD #111).
  useEffect(() => {
    if (userLocation) {
      setMapCenter([userLocation.latitude, userLocation.longitude]);
      setMapZoom(12);
    }
  }, [userLocation]);

  const { cameras, error: webcamsError, errors: webcamsErrors, loading: webcamsLoading } = useWebcams(webcamsEnabled);

  const cameraCounts = useMemo(() => cameraCountsByType(cameras), [cameras]);
  const filteredCameras = useMemo(
    () => filterCamerasByType(cameras, enabledCameraTypes),
    [cameras, enabledCameraTypes],
  );

  // ponytail: trivial derivation, no memo needed
  const visibleOperators = viewportBounds ? getVisibleOperators(viewportBounds) : ['sl'];

  const { vehicles: allVehicles, feedOutcomes, error, loading, lastUpdate, refresh, activeOperators, effectiveInterval } =
    useRealtimeVehicles(visibleOperators, 2000, isOnline && !isDemo);

  // Live aircraft overlay (PRD #165). Zoom-gated and viewport-bounded: below
  // AIRCRAFT_MIN_ZOOM the query is null, so the hook issues no request at all and
  // shows no aircraft (protecting the 1 req/s budget at country view). At/above
  // it, the query centre/radius derive from the current viewport bounds, capped
  // at 250 nm. Polled on a fixed ~2 s cadence; merged into the map's Vehicle list
  // below — but deliberately kept OUT of the Command Center, which only ever sees
  // transit Vehicles.
  // Gate on the LIVE viewport zoom (reported with the bounds on zoomend), not
  // the programmatic flyTo target (mapZoom): mapZoom only changes on geolocation
  // / region-select, so gating on it left aircraft fetching at country view
  // after a user zoomed out via the map controls — defeating the zoom gate and
  // the 1 req/s budget (PRD #165, slice 2).
  const aircraftQuery = useMemo(
    () => deriveAircraftQuery(viewportBounds, viewportBounds?.zoom),
    [viewportBounds],
  );
  // Poll airplanes.live slowly (10 s) to sip the 1 req/s budget, then dead-reckon
  // each aircraft forward along its track between polls so markers glide instead
  // of jumping/flickering (idea #51). A throttled poll keeps the last-good list,
  // so prediction simply keeps extrapolating from the last real fix.
  const { aircraft, fetchedAt } = useAircraft(aircraftQuery, { enabled: isOnline && view === 'map', intervalMs: 10000 });
  const predictedAircraft = useDeadReckoning(aircraft, fetchedAt);

  // Map Vehicle list = transit Vehicles ⧺ (predicted) aircraft Vehicles.
  const mapVehicles = useMemo(() => [...allVehicles, ...predictedAircraft], [allVehicles, predictedAircraft]);

  const {
    enabledModes,
    toggleMode,
    selectedLines,
    isLineSelected,
    toggleLine,
    clearLines,
    isLineFavourite,
    toggleFavourite,
    clearFavourites,
    availableLines,
    filteredVehicles,
  } = useFilterSelection(mapVehicles);

  // Resolve the followed Vehicle's live position (for the map's panTo seam) and
  // detect feed-exit. Tracks the full UNFILTERED merged list (mapVehicles =
  // transit ⧺ aircraft), not the mode/line-filtered list — so a deliberately
  // followed Vehicle is not lost to a filter, AND a followed Aircraft (which
  // lives only in mapVehicles, not allVehicles) actually pans and exits (story
  // 18). onExit fires once when the followed Vehicle leaves the feed — follow
  // ends silently (selection cleared, no error surfaced; story 17).
  const { followedPosition } = useFollowVehicle({
    vehicles: mapVehicles,
    selectedVehicleId,
    followMode,
    onExit: stopFollowing,
  });

  const followedVehicleIds = useMemo(
    () => (followMode && selectedVehicleId ? [selectedVehicleId] : []),
    [followMode, selectedVehicleId],
  );

  const handleCameraTypeToggle = (typeId) => {
    setEnabledCameraTypes(prev =>
      prev.includes(typeId)
        ? prev.filter(t => t !== typeId)
        : [...prev, typeId],
    );
  };

  const handleRegionSelect = (slug) => {
    if (slug === null) {
      setMapCenter(SWEDEN_CENTER);
      setMapZoom(SWEDEN_ZOOM);
    } else {
      const op = OPERATOR_MAP.get(slug);
      if (op) {
        setMapCenter(op.center);
        setMapZoom(10);
      }
    }
  };

  const viewToggle = (
    <button
      type="button"
      className="view-toggle"
      onClick={() => setView('command')}
      style={{
        position: 'absolute', top: 10, right: 56, zIndex: 1001,
        padding: '6px 12px', cursor: 'pointer',
      }}
    >
      Open Command Center
    </button>
  );

  if (view === 'command' || isDemo) {
    return (
      <div className="command-workspace">
        <CommandCenter
          theme={theme}
          vehicles={allVehicles}
          feeds={feedOutcomes}
          place={place}
          onBoundsChange={setViewportBounds}
          demoRecording={isDemo ? slussenRecording : undefined}
          onExitDemo={() => exitInvestigation('command')}
          onBackToMap={() => exitInvestigation('map')}
        />
        <OfflineBanner isOnline={isOnline} />
        <PrivacyNotice />
      </div>
    );
  }

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      {viewToggle}
      <Map
        vehicles={filteredVehicles}
        cameras={webcamsEnabled ? filteredCameras : []}
        center={mapCenter}
        zoom={mapZoom}
        onBoundsChange={setViewportBounds}
        theme={theme}
        userLocation={userLocation}
        followedVehicleIds={followedVehicleIds}
        onFollowToggle={handleFollowToggle}
        followPosition={followedPosition}
        onMapClick={stopFollowing}
      />
      <PanelComponent
        vehicles={filteredVehicles}
        loading={loading}
        error={error}
        lastUpdate={lastUpdate}
        onRefresh={refresh}
        enabledModes={enabledModes}
        onModeToggle={toggleMode}
        availableLines={availableLines}
        selectedLines={selectedLines}
        isLineSelected={isLineSelected}
        onLineToggle={toggleLine}
        onClearLines={clearLines}
        isLineFavourite={isLineFavourite}
        onFavouriteToggle={toggleFavourite}
        onClearFavourites={clearFavourites}
        operators={OPERATORS}
        activeOperators={activeOperators}
        onRegionSelect={handleRegionSelect}
        effectiveInterval={effectiveInterval}
        theme={theme}
        onToggleTheme={toggleTheme}
        webcamsEnabled={webcamsEnabled}
        onWebcamsToggle={() => setWebcamsEnabled(v => !v)}
        webcamsLoading={webcamsLoading}
        webcamsError={webcamsError}
        webcamsErrors={webcamsErrors}
        webcamCount={filteredCameras.length}
        cameraTypeDefinitions={CAMERA_TYPE_DEFINITIONS}
        enabledCameraTypes={enabledCameraTypes}
        cameraCounts={cameraCounts}
        onCameraTypeToggle={handleCameraTypeToggle}
      />
      <LocateControl status={geolocationStatus} onLocate={locate} theme={theme} />
      <OfflineBanner isOnline={isOnline} />
      <UpdateToast isVisible={needRefresh} onReload={updateServiceWorker} onDismiss={dismissUpdate} />
      <PrivacyNotice />
    </div>
  );
}

export default App;
