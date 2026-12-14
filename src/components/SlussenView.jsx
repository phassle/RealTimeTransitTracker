import { useEffect, useRef, useState } from 'react';
import { MUNICIPAL_METADATA } from '../config/endpoints';

export function SlussenView({ leaflet, tilt, center, zoom, onUnavailable, onBoundsChange, ...evidence }) {
  const container = useRef(null);
  const [scene, setScene] = useState(null);
  const latest = useRef(null);
  useEffect(() => {
    latest.current = { onUnavailable, onBoundsChange, evidence, tilt, center, zoom };
  });

  useEffect(() => {
    let disposed = false;
    let view;
    const fail = () => { if (!disposed) latest.current.onUnavailable(); };
    const timeout = setTimeout(fail, 15000);
    const controller = new AbortController();
    Promise.all([
      import('./slussenScene'),
      fetch('/data/slussen.geojson', { signal: controller.signal }).then(r => r.ok ? r.json() : null),
    ]).then(([{ createScene }, blocks]) => {
      if (disposed) return;
      if (blocks?.type !== 'FeatureCollection' || !blocks.features?.length ||
          !blocks.features.every(f => f.geometry?.type === 'Polygon' && f.geometry.coordinates?.[0]?.length >= 4)) {
        return fail();
      }
      const map = leaflet.current.stop();
      const focus = latest.current.center;
      view = createScene(container.current, map.getCenter(), map.getZoom(), blocks, latest, fail, () => {
        if (disposed) return;
        clearTimeout(timeout);
        if (focus !== latest.current.center) view.focus(latest.current.center, latest.current.zoom);
        setScene(view);
      });
    }).catch(fail);
    return () => {
      disposed = true;
      clearTimeout(timeout);
      controller.abort();
      if (!view) return;
      view.close(leaflet.current);
    };
  }, [leaflet]);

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
          {' · '}<a href="https://trafiklab.se" target="_blank" rel="noreferrer">Trafiklab</a>
          {' · '}<a href={MUNICIPAL_METADATA} target="_blank" rel="noreferrer">
            SBK 3D-Byggnader (LOD1) generaliserade © Stockholms stad, Stadsbyggnadskontoret, bearbetad (2022 laserdata)
          </a>
        </div>
      )}
    </div>
  );
}
