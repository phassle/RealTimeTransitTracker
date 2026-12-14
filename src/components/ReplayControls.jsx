import './ReplayControls.css';

// ReplayControls — scrub the session observation window (PRD #84, stories 22-24).
// A slider bounded to the session window reads the buffer at a chosen past
// moment; an unmistakable past-mode indicator plus a one-click return to live
// keep the operator from acting on stale positions believing they are current.
// Bounded to "since tab open, capped at the rolling window" — never implies
// history it does not have.

export function ReplayControls({ replay, selectedIncident, trails }) {
  const { isReplaying, viewedTime, sessionStart, sessionEnd, isDemo } = replay;
  const formatTime = t => new Date(t).toLocaleTimeString('sv-SE', {
    timeZone: isDemo ? 'Europe/Stockholm' : undefined,
  });

  // No observations yet → nothing to scrub.
  if (sessionStart == null || sessionEnd == null) return null;

  const value = viewedTime ?? sessionEnd;
  const origin = replay.playback ?? trails;
  const position = time => 100 * (time - sessionStart) / (sessionEnd - sessionStart || 1);
  const markers = [
    ['Incident start', selectedIncident?.startedAt],
    ['Last detection', selectedIncident?.lastUpdate],
  ].filter(([, time]) => time != null && time >= sessionStart && time <= sessionEnd);

  return (
    <div className={`replay-controls${isReplaying ? ' replay-controls--past' : ''}`}>
      {isReplaying && (
        <div className="replay-controls__indicator" role="status">
          <span className="replay-controls__badge">{isDemo ? '● Demo recording · Stockholm' : '● Viewing the past'}</span>
          {replay.isRecording && !isDemo && <span>Recording</span>}
          <span className="replay-controls__time">{formatTime(viewedTime)}</span>
          {replay.missingPoll && <span>Missing observations</span>}
          {replay.historyUnavailable && <span>History unavailable — outside the rolling window</span>}
          {replay.hasNewerUpdates && <span>Newer Live updates available</span>}
        </div>
      )}
      {origin && (
        <div className="replay-controls__observations">
          {replay.playback && value < replay.playback.end && !replay.historyUnavailable ? (
            <button type="button" onClick={replay.togglePause}>
              {replay.playing ? 'Pause' : 'Resume'} · 30×
            </button>
          ) : trails?.playbackStart != null && (
            <button type="button" onClick={() => replay.playFromStart(trails)}>Spela från start</button>
          )}
          {trails && (trails.playbackStart == null
            ? <span>No observations available for playback</span>
            : <span>○─○ Observed trails</span>)}
          {origin.playbackStart != null && origin.playbackStart > origin.startedAt && (
            <span>Missing beginning · {formatTime(origin.startedAt)}–{formatTime(origin.playbackStart)}</span>
          )}
          {trails?.gaps.length > 0 && (
            <details className="replay-controls__intervals">
              <summary>▧ Missing observations</summary>
              <ul>
                {trails.gaps.map(({ id, start, end }) => (
                  <li key={`${id}:${start}`}>{id} · {formatTime(start)}–{formatTime(end)}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
      <div className="replay-controls__markers">
        {trails?.gaps.map(({ id, start, end }) => {
          const label = `Missing observations · ${id} · ${formatTime(start)}–${formatTime(end)}`;
          return <span className="replay-controls__gap" role="img" key={`${id}:${start}`}
            aria-label={label} title={label}
            style={{ left: `${position(start)}%`, width: `${position(end) - position(start)}%` }} />;
        })}
        {markers.map(([label, time]) => (
          <time
            key={label}
            aria-label={label}
            dateTime={new Date(time).toISOString()}
            title={`${label} · ${formatTime(time)}`}
            style={{ left: `${position(time)}%` }}
          />
        ))}
      </div>
      <input
        className="replay-controls__slider"
        type="range"
        min={replay.historyUnavailable ? viewedTime : sessionStart}
        max={sessionEnd}
        value={value}
        step={replay.step ?? 'any'}
        aria-label="Scrub the session window"
        aria-valuetext={formatTime(value)}
        onChange={(e) => replay.scrubTo(Number(e.target.value))}
      />
      <div className="replay-controls__ends">
        <span>{formatTime(sessionStart)}</span>
        {isReplaying ? (
          <button
            type="button"
            className="replay-controls__live"
            onClick={replay.returnToLive}
          >
            Return to live
          </button>
        ) : (
          <span className="replay-controls__live-label">● Live</span>
        )}
        <span>{formatTime(sessionEnd)}</span>
      </div>
    </div>
  );
}
