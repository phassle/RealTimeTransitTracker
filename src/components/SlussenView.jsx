import { useEffect, useRef, useState } from 'react';
import { MUNICIPAL_METADATA } from '../config/endpoints';
import { useSlussenGeometry } from '../hooks/useSlussenGeometry';

export function SlussenView({ leaflet, tilt, center, zoom, theme, onUnavailable, onBoundsChange, ...evidence }) {
  const container = useRef(null);
  const [scene, setScene] = useState(null);
  const { blocks, error } = useSlussenGeometry();
  const latest = useRef(null);
  useEffect(() => {
    latest.current = { onUnavailable, onBoundsChange, evidence, tilt, center, zoom, theme };
  });

  useEffect(() => {
    if (error) return latest.current.onUnavailable();
    if (scene) return;
    const timeout = setTimeout(() => latest.current.onUnavailable(), 15000);
    return () => clearTimeout(timeout);
  }, [scene, error]);

  useEffect(() => {
    if (!blocks) return;
    let disposed = false;
    let view;
    const fail = () => { if (!disposed) latest.current.onUnavailable(); };
    import('./slussenScene').then(({ createScene }) => {
      if (disposed) return;
      const map = leaflet.current.stop();
      const focus = latest.current.center;
      view = createScene(container.current, map.getCenter(), map.getZoom(), blocks, latest, fail, () => {
        if (disposed) return;
        if (focus !== latest.current.center) view.focus(latest.current.center, latest.current.zoom);
        setScene(view);
      });
    }).catch(fail);
    return () => {
      disposed = true;
      if (!view) return;
      view.close(leaflet.current);
    };
  }, [leaflet, blocks]);

  useEffect(() => {
    scene?.focus(center, zoom);
  }, [center, zoom]);
  useEffect(() => { scene?.setPitch(tilt); }, [scene, tilt]);
  useEffect(() => {
    scene?.updateEvidence(evidence);
  }, [scene, evidence.vehicles, evidence.highlighted, evidence.predicted, evidence.trails, evidence.area]);

  return (
    <div className="slussen-view">
      <div ref={container} style={{ height: '100%', visibility: scene ? 'visible' : 'hidden' }} />
      {!scene && <span role="status">Loading Slussen 3D…</span>}
      {scene && (
        <div className="slussen-view__credit">
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
          {theme === 'dark' && <> · <a href="https://carto.com/attributions" target="_blank" rel="noreferrer">© CARTO</a></>}
          {' · '}<a href="https://trafiklab.se" target="_blank" rel="noreferrer">Trafiklab</a>
          {' · '}<a href={MUNICIPAL_METADATA} target="_blank" rel="noreferrer">
            SBK 3D-Byggnader (LOD1) generaliserade © Stockholms stad, Stadsbyggnadskontoret, bearbetad (2022 laserdata)
          </a>
        </div>
      )}
    </div>
  );
}
