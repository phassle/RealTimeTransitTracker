import { useNoticeAcknowledgement } from '../hooks/useNoticeAcknowledgement';
import { MUNICIPAL_METADATA } from '../config/endpoints';
import './PrivacyNotice.css';

export function PrivacyNotice() {
  const { acknowledged, acknowledge } = useNoticeAcknowledgement();

  if (acknowledged) return null;

  return (
    <section
      className="privacy-notice"
      role="region"
      aria-label="Privacy and data notice"
    >
      <div className="privacy-notice__body">
        <p className="privacy-notice__text">
          Live transit data:{' '}
          <a
            href="https://www.trafiklab.se/"
            target="_blank"
            rel="noopener noreferrer"
          >
            Trafiklab
          </a>{' '}
          (CC-BY 4.0). Map tiles:{' '}
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noopener noreferrer"
          >
            OpenStreetMap
          </a>
          . Slussen 3D:{' '}
          <a href={MUNICIPAL_METADATA} target="_blank" rel="noopener noreferrer">
            Stockholms stad, Stadsbyggnadskontoret
          </a>{' '}
          (adapted open LOD1 data, 2022 laser scan). Webcam data:{' '}
          <a
            href="https://www.trafikverket.se/"
            target="_blank"
            rel="noopener noreferrer"
          >
            Trafikverket
          </a>{' '}
          (hotlinked stills, fetched only when the Webcams layer is enabled),{' '}
          <a
            href="https://www.windy.com/webcams"
            target="_blank"
            rel="noopener noreferrer"
          >
            Windy
          </a>{' '}
          and a curated webcam catalogue (camera listings and links only — no
          media is fetched from them). Aircraft data:{' '}
          <a
            href="https://airplanes.live/"
            target="_blank"
            rel="noopener noreferrer"
          >
            airplanes.live
          </a>{' '}
          (Non-Commercial Use, no SLA; fetched only while zoomed in). This site
          stores no tracking cookies.
        </p>
        <button
          type="button"
          className="privacy-notice__dismiss"
          onClick={acknowledge}
        >
          Got it
        </button>
      </div>
    </section>
  );
}
