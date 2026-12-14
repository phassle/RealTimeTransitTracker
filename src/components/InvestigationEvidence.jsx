import { useId, useState } from 'react';
import { investigationAnswer } from '../services/investigationAnswer';
import { downloadPhrasingModel, localPhrasing } from '../services/localPhrasing';
import './InvestigationEvidence.css';

const positionLabels = {
  inside: 'inom området',
  outside: 'utanför området',
  unclassified: 'område ej bedömt',
  missing: 'position saknas',
  stale: 'inaktuell position',
};

export function InvestigationEvidence({ incident, replay }) {
  const [question, setQuestion] = useState('');
  const [ai, setAi] = useState({ status: typeof fetch === 'function' ? 'off' : 'unavailable' });
  const id = useId();
  const facts = investigationAnswer(incident, replay, question);
  const { topic, source, mode, timeZone, referenceTime, areaName, inside, total, unknown, startedAt, stale, observations } = facts;
  const time = t => new Date(t).toLocaleTimeString('sv-SE', { timeZone });
  const canPhrase = ai.model && topic && !['cause', 'unsupported'].includes(topic);
  const phrasing = canPhrase && localPhrasing(ai.model, question, facts, time);
  async function enable() {
    setAi({ status: 'loading' });
    try {
      setAi(await downloadPhrasingModel());
    } catch {
      setAi({ status: 'failed' });
    }
  }
  const responses = {
    place: `Den valda händelsen omfattar ${total} fordon.`,
    area: inside == null ? 'Antalet inom området är okänt.' : `${inside} berörda fordon observerades inom området.`,
    vehicles: `Berörda fordon: ${total}. Se observationerna nedan.`,
    start: `Händelsen började ${time(startedAt)} enligt underlaget.`,
    time: `Vald tid är ${time(referenceTime)}.`,
    cause: 'Orsaken är okänd.',
    unsupported: 'Frågan stöds inte. Fråga om plats, tid eller berörda fordon.',
  };

  return (
    <section lang="sv" aria-label="Undersökningsområde" className="investigation">
      <h3 className="incident-detail__heading">{areaName || 'Vald händelse'}</h3>
      <form onSubmit={event => {
        event.preventDefault();
        setQuestion(event.currentTarget.elements.question.value);
      }}>
        <input name="question" aria-label="Fråga om händelsen" placeholder="Vad händer här?" autoComplete="off"
          spellCheck={false} maxLength={180} required onChange={() => setQuestion('')} />
        <button>Fråga</button>
      </form>
      {ai.status === 'off' && (
        <div className="investigation__model">
          <div>Lokal AI väljer svensk formulering (0,57 kB). Frågor och observationer stannar i fliken.</div>
          <button type="button" onClick={enable}>Hämta lokal AI</button>
          <button type="button" onClick={() => setAi({ status: 'declined' })}>Nej tack</button>
        </div>
      )}
      {ai.status === 'unavailable' && <div>Webbläsaren saknar stöd för lokal AI. Svar visas utan AI.</div>}
      {ai.status === 'loading' && <div role="status">Hämtar lokal AI…</div>}
      {ai.status === 'failed' && <div role="status">Modellen kunde inte hämtas. Svar visas utan AI.</div>}
      {ai.status === 'invalid' && <div role="status">Modellen kunde inte användas. Svar visas utan AI.</div>}
      {canPhrase && !phrasing && <div role="status">Modellen kunde inte formulera ett säkert svar. Svar visas utan AI.</div>}
      {ai.status === 'ready' && <button type="button" onClick={() => setAi({ status: 'off' })}>Stäng av lokal AI</button>}
      <section aria-label={topic ? 'Svar' : 'Fakta'}>
        <div aria-live="polite">{phrasing ? `Lokal AI · ${phrasing}` : responses[topic] ?? 'Fakta'}</div>
        <div>{source} · {mode} · {time(referenceTime)}</div>
        {stale && <div>Datakällan är inaktuell. Läget kan ha ändrats.</div>}
        {topic !== 'start' && <div>Start {time(startedAt)}</div>}
        {areaName && <div>Valt område: {areaName}</div>}
        {observations.some(o => o.detection?.ruleId === 'stationary-on-active-trip') &&
          <div>Registrerat: stillastående fordon på aktiv tur.</div>}
        <strong>
          {inside != null && `${inside} inom området, `}
          {total} i händelsen
        </strong>
        {inside == null && <div>Områdesgräns saknas</div>}
        {unknown > 0 && <div>{unknown === 1 ? '1 okänd position' : `${unknown} okända positioner`}</div>}
        <div>
          Underlag:
          {observations.map(({ vehicleId, observedAt }, index) => (
            <a key={vehicleId} href={`#${id}-${index}`}
              aria-label={`Visa ${observedAt == null ? 'underlag' : 'observation'} för ${vehicleId}`}
              onClick={event => {
                event.preventDefault();
                const row = document.getElementById(`${id}-${index}`);
                row.open = true;
                row.querySelector('summary').focus();
              }}>
              [{index + 1}]
            </a>
          ))}
        </div>
        {observations.map(({ vehicleId, line, latitude, longitude, observedAt, receivedAt, status, detection }, index) => (
          <details key={vehicleId} id={`${id}-${index}`}>
            <summary>{vehicleId}{observedAt != null && ` · ${time(observedAt)}`} · {positionLabels[status]}</summary>
            {detection && (
              <div>Start {time(detection.startedAt)} · registrerat {time(detection.detectedAt)}
                {detection.ruleId === 'stationary-on-active-trip' && ` · stillastående i ${Math.floor(detection.measuredStationaryMs / 60000)} min`}
              </div>
            )}
            {receivedAt != null && (
              <div>
                {line && `Linje ${line} · `}Mottagen {time(receivedAt)}
                {status !== 'missing' && <div>{latitude}, {longitude}</div>}
              </div>
            )}
          </details>
        ))}
      </section>
    </section>
  );
}
