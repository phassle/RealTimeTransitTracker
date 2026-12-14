import { useState } from 'react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import { CommandCenter } from './CommandCenter';
import { slussenRecording } from '../services/slussenRecording';
import { vehiclePopupContent } from '../services/vehicleAdapter';

const MIN = 60 * 1000;
// Artificial test polygon only. Demo 1 inside, 2 on the east edge, 3 outside.
const testArea = {
  name: 'Testyta',
  geometry: {
    type: 'Polygon',
    coordinates: [[[18.072, 59.319], [18.0731, 59.319], [18.0731, 59.321], [18.072, 59.321], [18.072, 59.319]]],
  },
};

// Fresh array each poll so useIncidents' effect re-runs.
function stuck() {
  return [
    { id: 'sl:bus-1', operator: 'sl', line: '4', tripId: 'trip-abc', latitude: 59.3293, longitude: 18.0686 },
  ];
}

function movingAt(lng) {
  return [{ id: 'sl:bus-1', operator: 'sl', line: '4', tripId: 'trip-abc', latitude: 59.3, longitude: lng }];
}

// Records the props it last received so the test can assert the focus wiring
// without a real Leaflet map.
function makeFakeMap() {
  const props = { last: null };
  const FakeMap = (p) => {
    props.last = p;
    return <div data-testid="fake-map" />;
  };
  return { FakeMap, props };
}

describe('CommandCenter', () => {
  it('honors dark tiles on both the flat and tilted demo map', () => {
    const { FakeMap, props } = makeFakeMap();
    render(<CommandCenter demoRecording={slussenRecording} theme="dark" MapComponent={FakeMap} />);
    expect(props.last.theme).toBe('dark');
    fireEvent.click(screen.getByRole('button', { name: '3D' }));
    expect(props.last.theme).toBe('dark');
  });

  it('exposes missing intervals without hovering and announces the scrubbed clock time', () => {
    const { FakeMap } = makeFakeMap();
    render(<CommandCenter demoRecording={slussenRecording} MapComponent={FakeMap} />);
    fireEvent.click(screen.getByRole('button', { name: /Demo.*3 vehicles/ }));
    const intervals = screen.getByText(/▧ Missing observations/);
    fireEvent.click(intervals);
    expect(intervals.closest('details').open).toBe(true);
    expect(screen.getByText('demo:1 · 14:18:00–14:21:00')).toBeDefined();
    const slider = screen.getByRole('slider');
    fireEvent.change(slider, { target: { value: Date.parse('2026-06-15T14:19:00+02:00') } });
    expect(slider.getAttribute('aria-valuetext')).toBe('14:19:00');
    expect(within(screen.getByLabelText('Replay timeline')).getByRole('status').textContent).toContain('Missing observations');
  });

  it('keeps the selected time, trails and answer while switching or collapsing the Incident sheet', () => {
    const { FakeMap, props } = makeFakeMap();
    render(<CommandCenter demoRecording={slussenRecording} MapComponent={FakeMap} />);
    const inbox = screen.getByRole('button', { name: /Inbox/ });
    expect(inbox.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: /Demo.*3 vehicles/ }));
    const detail = screen.getByRole('button', { name: 'Incident detail' });
    expect(detail.getAttribute('aria-expanded')).toBe('true');
    const time = Date.parse('2026-06-15T14:27:00+02:00');
    fireEvent.change(screen.getByRole('slider'), { target: { value: time } });
    fireEvent.change(screen.getByLabelText('Fråga om händelsen'), { target: { value: 'Vilka fordon berörs?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fråga' }));
    fireEvent.click(detail);
    expect(detail.getAttribute('aria-expanded')).toBe('false');
    expect(inbox.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('slider').value).toBe(String(time));
    expect([...new Set(props.last.observedTrails.map(t => t.id))]).toEqual(['demo:1', 'demo:2']);
    fireEvent.click(inbox);
    expect(inbox.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(detail);
    expect(screen.getByLabelText('Svar').textContent).toMatch(/Berörda fordon: 2.*14:27:00.*Områdesgräns saknas/);
    fireEvent.click(screen.getByRole('link', { name: 'Visa observation för demo:2' }));
    expect(document.activeElement.textContent).toMatch(/demo:2.*14:27:00/);
  });

  describe('optional local phrasing', () => {
    afterEach(() => vi.unstubAllGlobals());

    function ask() {
      const { FakeMap } = makeFakeMap();
      render(<CommandCenter demoRecording={slussenRecording} MapComponent={FakeMap} />);
      fireEvent.click(screen.getByRole('button', { name: /Demo.*3 vehicles/ }));
      fireEvent.change(screen.getByLabelText('Fråga om händelsen'), { target: { value: 'Vilka fordon berörs?' } });
      fireEvent.click(screen.getByRole('button', { name: 'Fråga' }));
      return screen.getByLabelText('Svar');
    }

    it('discloses download size and keeps the evidence usable when declined, without fetching', () => {
      const network = vi.fn();
      vi.stubGlobal('fetch', network);
      const answer = ask();
      expect(screen.getByText(/lokal AI.*\d+.*kB/i)).toBeDefined();
      fireEvent.click(screen.getByRole('button', { name: 'Nej tack' }));
      expect(answer.textContent).toMatch(/Berörda fordon: 3.*Demoinspelning.*Replay.*14:32:30/);
      expect(within(answer).getAllByRole('link')).toHaveLength(3);
      expect(network).not.toHaveBeenCalled();
    });

    it('explains unavailable browser support without blocking the answer', () => {
      vi.stubGlobal('fetch', undefined);
      const answer = ask();
      expect(screen.getByText(/webbläsaren saknar stöd/i)).toBeDefined();
      expect(screen.queryByRole('button', { name: 'Hämta lokal AI' })).toBeNull();
      expect(answer.textContent).toContain('Berörda fordon: 3');
      expect(within(answer).getAllByRole('link')).toHaveLength(3);
    });

    it('downloads only the model on opt-in and phrases the current selection even if the playhead moved', async () => {
      let finishDownload;
      const download = new Promise(resolve => { finishDownload = resolve; });
      const network = vi.fn(() => download);
      vi.stubGlobal('fetch', network);
      const answer = ask();
      expect(network).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Hämta lokal AI' }));
      expect(network).toHaveBeenCalledWith('/models/sv-phrasing.json', expect.objectContaining({
        cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      }));
      fireEvent.change(screen.getByRole('slider'), { target: { value: Date.parse('2026-06-15T14:27:00+02:00') } });
      await act(async () => finishDownload(Response.json([['vilka fordon', 'list']])));
      expect(answer.textContent).toContain('Lokal AI');
      expect(answer.textContent).toMatch(/Demoinspelning.*Replay.*14:27:00.*2 i händelsen.*demo:1.*demo:2/);
      expect(answer.textContent).not.toMatch(/demo:3|14:32/);
      expect(within(answer).getAllByRole('link')).toHaveLength(2);
      expect(network).toHaveBeenCalledTimes(1);
    });

    it('keeps the opted-in model but not the question when changing incidents', async () => {
      const network = vi.fn(async () => Response.json([['vilka fordon', 'list']]));
      vi.stubGlobal('fetch', network);
      const { FakeMap } = makeFakeMap();
      const poll = minute => (
        <CommandCenter vehicles={[...stuck(), { ...stuck()[0], id: 'sl:other', line: '8', latitude: 59.45 }]}
          now={() => minute * MIN} cameras={[]} MapComponent={FakeMap} />
      );
      const { rerender } = render(poll(0));
      for (let t = 1; t <= 5; t++) rerender(poll(t));
      fireEvent.click(screen.getByRole('button', { name: /Line 4/ }));
      fireEvent.change(screen.getByLabelText('Fråga om händelsen'), { target: { value: 'Vilka fordon?' } });
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Hämta lokal AI' })));
      fireEvent.click(screen.getByRole('button', { name: /Line 8/ }));
      expect(screen.getByLabelText('Fråga om händelsen').value).toBe('');
      expect(screen.getByRole('button', { name: 'Stäng av lokal AI' })).toBeDefined();
      expect(network).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['download failure', () => new Response(null, { status: 503 }), /kunde inte hämtas/i],
      ['invalid model', () => Response.json([null]), /kunde inte användas/i],
      ['unsupported prediction', () => Response.json([['vilka fordon', 'Olycka vid Slussen']]), /kunde inte formulera/i],
      ['wrong topic', () => Response.json([['vilka fordon', 'clock']]), /kunde inte formulera/i],
    ])('keeps the model-free answer and links on %s without cloud fallback', async (_, respond, message) => {
      const network = vi.fn(async () => respond());
      vi.stubGlobal('fetch', network);
      const answer = ask();
      const original = answer.textContent;
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Hämta lokal AI' })));
      expect(screen.getByText(message).textContent).toContain('utan AI');
      expect(answer.textContent).toBe(original);
      expect(within(answer).getAllByRole('link')).toHaveLength(3);
      expect(network).toHaveBeenCalledTimes(1);
    });
  });

  it('offers tilt on selecting Slussen from the regular Command Center while staying Live', () => {
    const { FakeMap, props } = makeFakeMap();
    const poll = minute => (
      <CommandCenter vehicles={[{ ...stuck()[0], latitude: 59.32, longitude: 18.072 }]}
        now={() => minute * MIN} cameras={[]} MapComponent={FakeMap} />
    );
    const { rerender } = render(poll(0));
    for (let minute = 1; minute <= 5; minute++) rerender(poll(minute));
    fireEvent.click(screen.getByRole('button', { name: /Line 4/ }));
    fireEvent.click(screen.getByRole('button', { name: '3D' }));
    expect(screen.getByText('LIVE')).toBeDefined();
    expect(props.last.highlightedVehicleIds).toEqual(['sl:bus-1']);
    const tilt = props.last.tilt;
    fireEvent.change(within(screen.getByLabelText('Replay timeline')).getByRole('slider'), { target: { value: 3 * MIN } });
    expect(props.last.tilt).toBe(tilt);
    expect(props.last.highlightedVehicleIds).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: /return to live/i }));
    expect(props.last.tilt).toBe(tilt);
    expect(props.last.highlightedVehicleIds).toEqual(['sl:bus-1']);
  });

  it('falls back to the complete Live investigation if the tilted map fails', () => {
    const { FakeMap, props } = makeFakeMap();
    const rows = slussenRecording.snapshots.at(-1).vehicles.map(({ timestamp, ...v }) => v);
    const poll = minute => (
      <CommandCenter vehicles={[...rows]} now={() => minute * MIN} cameras={[]} place="slussen"
        investigationArea={testArea} MapComponent={FakeMap} />
    );
    const { rerender } = render(poll(0));
    for (let minute = 1; minute <= 5; minute++) rerender(poll(minute));
    fireEvent.click(screen.getByRole('button', { name: /3 vehicles/ }));
    fireEvent.click(screen.getByRole('button', { name: '3D' }));
    const { center, observedTrails, highlightedVehicleIds } = props.last;
    act(() => props.last.onTiltUnavailable());
    expect(screen.getByText(/3D unavailable/)).toBeDefined();
    expect(screen.getByText('LIVE')).toBeDefined();
    expect(props.last).toMatchObject({ tilt: null, center, vehicles: rows, observedTrails, highlightedVehicleIds, investigationGeometry: testArea.geometry });
    fireEvent.change(screen.getByRole('slider'), { target: { value: 4 * MIN } });
    expect(props.last.highlightedVehicleIds).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: /return to live/i }));
    expect(screen.getByText('2 inom området, 3 i händelsen')).toBeDefined();
  });

  it('keeps the selected Recording evidence anchored across tilt, scrubbing and return to 2D', () => {
    const { FakeMap, props } = makeFakeMap();
    render(<CommandCenter demoRecording={slussenRecording} investigationArea={testArea} MapComponent={FakeMap} />);
    fireEvent.click(screen.getByRole('button', { name: /Demo.*3 vehicles/ }));
    const { center, vehicles, observedTrails, highlightedVehicleIds } = props.last;
    const playhead = screen.getByRole('slider');
    const end = playhead.value;
    fireEvent.click(screen.getByRole('button', { name: '3D' }));
    fireEvent.change(screen.getByLabelText('Tilt'), { target: { value: '55' } });
    expect(playhead.value).toBe(end);
    expect(props.last).toMatchObject({ tilt: 55, center, vehicles, observedTrails, highlightedVehicleIds, investigationGeometry: testArea.geometry });
    fireEvent.change(playhead, { target: { value: Date.parse('2026-06-15T14:27:00+02:00') } });
    expect(props.last.highlightedVehicleIds).toEqual(['demo:1', 'demo:2']);
    expect(props.last.center).toEqual(center);
    const earlier = props.last;
    fireEvent.click(screen.getByRole('button', { name: '2D' }));
    expect(props.last).toMatchObject({
      tilt: null, center: earlier.center, vehicles: earlier.vehicles, observedTrails: earlier.observedTrails,
      highlightedVehicleIds: earlier.highlightedVehicleIds, investigationGeometry: testArea.geometry,
    });
    expect(screen.getByText('2 inom området, 2 i händelsen')).toBeDefined();
  });

  it('keeps Replay answers fixed through an outage and reports stale evidence on return to Live', () => {
    const { FakeMap } = makeFakeMap();
    const at = minute => new Date(2026, 6, 1, 14, minute).getTime();
    const poll = (minute, ok) => (
      <CommandCenter vehicles={ok ? stuck() : []} now={() => at(minute)} MapComponent={FakeMap} cameras={[]}
        feeds={[{ operator: 'sl', ok, vehicleCount: ok ? 1 : 0 }]} place="slussen" />
    );
    const { rerender } = render(poll(21, true));
    for (const minute of [23, 25, 27]) rerender(poll(minute, true));
    fireEvent.click(screen.getByRole('button', { name: /Line 4/ }));
    for (const minute of [28, 29, 32]) rerender(poll(minute, false));
    fireEvent.change(screen.getByRole('slider'), { target: { value: at(27) } });
    fireEvent.change(screen.getByLabelText('Fråga om händelsen'), { target: { value: 'Vad händer vid Slussen?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fråga' }));
    const answer = () => screen.getByLabelText('Svar').textContent;
    expect(answer()).toMatch(/Trafiklab.*Replay.*14:27:00/);
    rerender(poll(33, false));
    expect(answer()).not.toMatch(/14:33|inaktuell/i);
    fireEvent.click(screen.getByRole('button', { name: /return to live/i }));
    expect(answer()).toMatch(/Trafiklab.*Live.*14:33:00/);
    expect(answer()).toContain('Datakällan är inaktuell');
    expect(answer()).toMatch(/1 okänd position.*sl:bus-1.*14:27:00.*inaktuell position/);
  });

  it('does not use a Slussen entry link as evidence about a different region', () => {
    const { FakeMap } = makeFakeMap();
    const poll = minute => (
      <CommandCenter place="slussen" cameras={[]} MapComponent={FakeMap} now={() => minute * MIN}
        vehicles={[{ ...stuck()[0], operator: 'vasttrafik', id: 'vt:1', latitude: 57.7, longitude: 11.97 }]} />
    );
    const { rerender } = render(poll(0));
    for (let t = 1; t <= 5; t++) rerender(poll(t));
    fireEvent.click(screen.getByRole('button', { name: /Line 4/ }));
    const ask = value => {
      fireEvent.change(screen.getByLabelText('Fråga om händelsen'), { target: { value } });
      fireEvent.click(screen.getByRole('button', { name: 'Fråga' }));
      return screen.getByLabelText('Svar').textContent;
    };
    expect(ask('Vad händer vid Slussen?')).toContain('Frågan stöds inte');
    expect(ask('Var är händelsen?')).toContain('Platsen är okänd');
    expect(screen.getByLabelText('Undersökningsområde').textContent).not.toContain('Slussen');
  });

  it('answers Swedish time, place and vehicle questions, not unrelated questions or guessed causes', () => {
    const { FakeMap } = makeFakeMap();
    render(<CommandCenter demoRecording={slussenRecording} MapComponent={FakeMap} />);
    fireEvent.click(screen.getByRole('button', { name: /Demo.*3 vehicles/ }));
    const ask = value => {
      fireEvent.change(screen.getByLabelText('Fråga om händelsen'), { target: { value } });
      fireEvent.click(screen.getByRole('button', { name: 'Fråga' }));
      return screen.getByLabelText('Svar').textContent;
    };
    expect(ask('När började händelsen?')).toContain('Händelsen började 14:22:00');
    expect(ask('Vilken tid gäller?')).toContain('Vald tid är 14:32:30');
    expect(ask('Vilka fordon berörs?')).toMatch(/Berörda fordon: 3.*demo:3/);
    expect(ask('Hur många fordon finns vid Slussen?')).toContain('Antalet inom området är okänt');
    expect(ask('Vad händer vid Slussen?')).toMatch(/stillastående.*Områdesgräns saknas/);
    expect(ask('Varför står bussarna stilla?')).toContain('Orsaken är okänd');
    expect(ask('Vad händer vid Odenplan?')).toContain('Frågan stöds inte');
    expect(ask('Hur blir vädret vid Slussen?')).toContain('Frågan stöds inte');
  });

  it('answers from the selected observations and lets the investigator inspect them without asking', () => {
    const { FakeMap } = makeFakeMap();
    render(<CommandCenter demoRecording={slussenRecording} investigationArea={{ ...testArea, name: 'Slussen' }} MapComponent={FakeMap} />);
    fireEvent.click(screen.getByRole('button', { name: /Demo.*3 vehicles/ }));
    fireEvent.change(screen.getByRole('slider'), { target: { value: Date.parse('2026-06-15T14:27:00+02:00') } });
    const area = screen.getByLabelText('Undersökningsområde');
    expect(area.textContent).toContain('2 inom området, 2 i händelsen');
    fireEvent.click(within(area).getByRole('link', { name: 'Visa observation för demo:2' }));
    expect(document.activeElement.textContent).toMatch(/demo:2.*14:27:00/);
    expect(within(area).getByText(/59.3194, 18.0731/)).toBeDefined();
    fireEvent.change(screen.getByLabelText('Fråga om händelsen'), { target: { value: 'Vad händer vid Slussen?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fråga' }));
    const answer = screen.getByLabelText('Svar');
    expect(answer.textContent).toMatch(/Demoinspelning.*Replay.*14:27:00/);
    expect(answer.textContent).toContain('2 inom området, 2 i händelsen');
    expect(answer.textContent).toMatch(/demo:1.*demo:2/);
    expect(within(answer).getAllByRole('link')).toHaveLength(2);
    expect(answer.textContent).not.toMatch(/demo:3|14:32/);
  });

  it('marks a missing beginning and an outage, updating only observed segments through Replay and Live', () => {
    const { FakeMap, props } = makeFakeMap();
    const at = minute => new Date(2026, 6, 1, 14, minute).getTime();
    const poll = (minute, vehicles = stuck()) => (
      <CommandCenter vehicles={vehicles} now={() => at(minute)} MapComponent={FakeMap} cameras={[]}
        feeds={[{ operator: 'sl', ok: !!vehicles.length, vehicleCount: vehicles.length }]} />
    );
    const { rerender } = render(poll(0));
    for (const minute of [2, 4, 6]) rerender(poll(minute));
    for (const minute of [7, 8, 9]) rerender(poll(minute, []));
    rerender(poll(10));
    rerender(poll(11, movingAt(18.07)));
    rerender(poll(33, movingAt(18.08)));
    fireEvent.click(screen.getByRole('button', { name: /Line 4/ }));
    expect(screen.getByText('LIVE')).toBeDefined();
    const segments = () => props.last.observedTrails.map(s => s.points.map(p => [p.time, p.longitude]));
    const first = [[at(4), 18.0686], [at(6), 18.0686]];
    expect(segments()).toEqual([first, [[at(10), 18.0686], [at(11), 18.07]], [[at(33), 18.08]]]);
    expect(screen.getByText(/Missing beginning.*14:00:00.*14:04:00/)).toBeDefined();
    expect(screen.getByLabelText(/Missing observations.*14:06:00.*14:10:00/)).toBeDefined();
    expect(screen.getByLabelText('Last detection').dateTime).toBe(new Date(at(6)).toISOString());
    fireEvent.change(screen.getByRole('slider'), { target: { value: at(20) } });
    expect(props.last.vehicles).toEqual([]);
    expect(within(screen.getByLabelText('Replay timeline')).getByRole('status').textContent).toMatch(/Missing observations/);
    fireEvent.change(screen.getByRole('slider'), { target: { value: at(8) } });
    expect(segments()).toEqual([first]);
    expect(screen.queryByLabelText(/Missing observations.*14:10:00/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /return to live/i }));
    expect(segments()).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Spela från start' }));
    expect(screen.getByRole('slider').value).toBe(String(at(4)));
    expect(screen.getByText(/Missing beginning.*14:00:00.*14:04:00/)).toBeDefined();
    expect(screen.getByText('No incidents')).toBeDefined();
    expect(segments()).toEqual([]);
  });

  it('plays the demo from the actual start without revealing future membership and pauses on scrub', () => {
    vi.useFakeTimers();
    try {
      const { FakeMap, props } = makeFakeMap();
      render(<CommandCenter MapComponent={FakeMap} demoRecording={slussenRecording} />);
      fireEvent.click(screen.getByRole('button', { name: /Demo.*3 vehicles/ }));
      expect(screen.getAllByLabelText(/Missing observations.*14:18:00.*14:21:00/)).toHaveLength(2);
      fireEvent.click(screen.getByRole('button', { name: 'Spela från start' }));
      const slider = screen.getByRole('slider');
      const start = Date.parse('2026-06-15T14:22:00+02:00');
      expect(slider.value).toBe(String(start));
      expect(props.last.highlightedVehicleIds).toEqual([]);
      act(() => vi.advanceTimersByTime(1000));
      expect(Number(slider.value)).toBeGreaterThan(start);
      fireEvent.change(slider, { target: { value: start + 5 * MIN } });
      act(() => vi.advanceTimersByTime(2000));
      expect(slider.value).toBe(String(start + 5 * MIN));
      expect([...new Set(props.last.observedTrails.map(t => t.id))]).toEqual(['demo:1', 'demo:2']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not count a silent interval or a frozen position toward a stationary Incident', () => {
    const { FakeMap } = makeFakeMap();
    const poll = (minute, timestamp = minute * 60) => (
      <CommandCenter vehicles={[{ ...stuck()[0], timestamp }]} now={() => minute * MIN} MapComponent={FakeMap} cameras={[]} />
    );
    const { rerender } = render(poll(0));
    rerender(poll(6));
    expect(screen.getByText('No incidents')).toBeDefined();
    for (let minute = 7; minute <= 8; minute++) rerender(poll(minute, 360));
    for (let minute = 9; minute <= 12; minute++) rerender(poll(minute));
    expect(screen.getByText('No incidents')).toBeDefined();
    for (let minute = 13; minute <= 14; minute++) rerender(poll(minute));
    expect(screen.getByRole('button', { name: /Line 4/ })).toBeDefined();
  });

  it('ages the last position at the playhead, never counting a later poll with a backdated fix', () => {
    const { FakeMap } = makeFakeMap();
    const vehicles = slussenRecording.snapshots.at(-1).vehicles.map(({ timestamp, ...v }) => v);
    const poll = (minute, rows = vehicles) => (
      <CommandCenter vehicles={[...rows]} cameras={[]} MapComponent={FakeMap} now={() => minute * MIN} investigationArea={testArea} />
    );
    const { rerender } = render(poll(0));
    for (let t = 1; t <= 5; t++) rerender(poll(t));
    fireEvent.click(screen.getByRole('button', { name: /3 vehicles/ }));
    expect(screen.getByText('2 inom området, 3 i händelsen')).toBeDefined();
    const pair = vehicles.slice(0, 2);
    rerender(poll(7, pair));
    expect(screen.queryByText(/okänd position/)).toBeNull();
    rerender(poll(8, pair));
    expect(screen.getByText('1 okänd position')).toBeDefined();
    expect(screen.getByText('2 inom området, 3 i händelsen')).toBeDefined();
    rerender(poll(9, [...pair, { ...vehicles[2], longitude: 18.0725, timestamp: 8 * 60 }]));
    expect(screen.getByText('3 inom området, 3 i händelsen')).toBeDefined();
    fireEvent.change(screen.getByRole('slider'), { target: { value: 8 * MIN } });
    expect(screen.getByText('2 inom området, 3 i händelsen')).toBeDefined();
    expect(screen.getByText('1 okänd position')).toBeDefined();
    fireEvent.change(screen.getByRole('slider'), { target: { value: 7 * MIN } });
    expect(screen.queryByText(/okänd position/)).toBeNull();
  });

  it('uses the same boundary for the overlay and inclusive counts as Replay membership changes', () => {
    const { FakeMap, props } = makeFakeMap();
    render(<CommandCenter demoRecording={slussenRecording} investigationArea={testArea} MapComponent={FakeMap} />);
    fireEvent.click(screen.getByRole('button', { name: /Demo.*3 vehicles/ }));
    expect(screen.getByText('2 inom området, 3 i händelsen')).toBeDefined();
    expect(props.last.investigationGeometry).toEqual(testArea.geometry);
    fireEvent.change(screen.getByRole('slider'), { target: { value: Date.parse('2026-06-15T14:27:00+02:00') } });
    expect(screen.getByText('2 inom området, 2 i händelsen')).toBeDefined();
    fireEvent.change(screen.getByRole('slider'), { target: { value: Date.parse('2026-06-15T14:20:00+02:00') } });
    expect(screen.queryByLabelText('Undersökningsområde')).toBeNull();
    expect(props.last.investigationGeometry).toBeNull();
  });

  it('orders available fixes by observation time across the map, trail and area', () => {
    const { FakeMap, props } = makeFakeMap();
    const poll = (received, observed, longitude = 18.0725) => (
      <CommandCenter vehicles={[{ ...stuck()[0], latitude: 59.32, longitude, timestamp: observed }]}
        now={() => received * 1000} cameras={[]} MapComponent={FakeMap} investigationArea={testArea} />
    );
    const { rerender } = render(poll(0, 0));
    for (let t = 60; t <= 300; t += 60) rerender(poll(t, t));
    fireEvent.click(screen.getByRole('button', { name: /Line 4/ }));
    rerender(poll(315, 270, 18.075));
    const times = () => props.last.observedTrails.flatMap(s => s.points.map(p => p.time));
    expect(times().slice(-3)).toEqual([240000, 270000, 300000]);
    expect(props.last.vehicles[0].timestamp).toBe(300);
    expect(screen.getByText('1 inom området, 1 i händelsen')).toBeDefined();
    rerender(poll(320, 360, 18.076));
    expect(times().at(-1)).toBe(300000);
    expect(props.last.vehicles[0].timestamp).toBe(300);
    fireEvent.change(screen.getByRole('slider'), { target: { value: 300000 } });
    expect(times()).not.toContain(270000);
    expect(props.last.vehicles[0].timestamp).toBe(300);
  });

  it('does not refresh a frozen fix or fall back from missing coordinates to a prior position', () => {
    const { FakeMap } = makeFakeMap();
    const poll = (minute, fix) => (
      <CommandCenter vehicles={[{ ...stuck()[0], ...fix }]} cameras={[]} MapComponent={FakeMap}
        now={() => minute * MIN} place="slussen" />
    );
    const { rerender } = render(poll(0));
    for (let t = 1; t <= 5; t++) rerender(poll(t, { timestamp: t * 60 }));
    fireEvent.click(screen.getByRole('button', { name: /Line 4/ }));
    expect(screen.getByText('Områdesgräns saknas')).toBeDefined();
    for (let t = 6; t <= 8; t++) rerender(poll(t, { timestamp: 300 }));
    expect(screen.getByText('1 okänd position')).toBeDefined();
    rerender(poll(9, { timestamp: 540 }));
    expect(screen.queryByText('1 okänd position')).toBeNull();
    rerender(poll(10, { latitude: null }));
    expect(screen.getByText('1 okänd position')).toBeDefined();
  });

  it('never treats a Site point as an Investigation area', () => {
    const { FakeMap, props } = makeFakeMap();
    const site = { name: 'Test', geometry: { type: 'Point', coordinates: [18, 59] } };
    render(<CommandCenter demoRecording={slussenRecording} investigationArea={site} MapComponent={FakeMap} />);
    fireEvent.click(screen.getByRole('button', { name: /Demo.*3 vehicles/ }));
    expect(screen.getByText('Områdesgräns saknas')).toBeDefined();
    expect(props.last.investigationGeometry).toBeNull();
  });

  it('keeps totals without inventing an area or positions for an injected Incident', () => {
    const { FakeMap, props } = makeFakeMap();
    render(<CommandCenter vehicles={[]} cameras={[]} MapComponent={FakeMap} now={() => 1000} />);
    fireEvent.click(screen.getByRole('button', { name: /Inject demo incident/ }));
    fireEvent.click(screen.getByRole('button', { name: /Demo.*2 vehicles/ }));
    const area = screen.getByLabelText('Undersökningsområde');
    expect(area.textContent).toContain('Områdesgräns saknas');
    expect(area.textContent).toContain('2 i händelsen');
    expect(area.textContent).toContain('2 okända positioner');
    expect(area.textContent).not.toContain('inom området');
    expect(props.last.investigationGeometry).toBeNull();
  });

  it('scrubs the whole Incident to 14:27, excluding later arrivals and resolution until Live', () => {
    const { FakeMap, props } = makeFakeMap();
    const at = (minute) => new Date(2026, 6, 1, 14, minute).getTime();
    let time = at(21);
    const poll = (vehicles) => <CommandCenter vehicles={vehicles} now={() => time} MapComponent={FakeMap} cameras={[]} />;
    const { rerender } = render(poll(stuck()));
    const both = () => [...stuck(), { ...stuck()[0], id: 'sl:bus-2', line: '7' }];
    time = at(22) + 500;
    rerender(poll(both()));
    time = at(24);
    rerender(poll(both()));
    time = at(26);
    rerender(poll(both()));
    time = at(27) + 500;
    const late = { ...stuck()[0], id: 'sl:late', timestamp: at(25) / 1000 };
    rerender(poll([...both(), late]));
    time = at(32) + 500;
    rerender(poll(movingAt(19)));
    fireEvent.click(screen.getByRole('button', { name: /Line 4, 7/ }));
    expect(screen.getByText('Resolved')).toBeDefined();

    const scrub = (value) => fireEvent.change(screen.getByRole('slider'), { target: { value } });
    scrub(at(28));
    expect(props.last.vehicles).toContainEqual(late);
    expect(screen.getByLabelText('Incident timeline').textContent).toContain('sl:bus-2');
    scrub(at(27));
    expect(props.last.highlightedVehicleIds).toEqual(['sl:bus-1']);
    expect(props.last.vehicles).toEqual(both());
    expect(screen.queryByText('Resolved')).toBeNull();
    expect(screen.getByText('1 vehicle')).toBeDefined();
    expect(screen.getByLabelText('Incident timeline').textContent).not.toContain('sl:bus-2');

    time = at(33);
    rerender(poll(movingAt(20)));
    expect(screen.getByRole('slider').value).toBe(String(at(27)));
    expect(props.last.highlightedVehicleIds).toEqual(['sl:bus-1']);
    expect(screen.getByText(/newer live updates/i)).toBeDefined();
    scrub(at(24));
    expect(screen.getByText('No incidents')).toBeDefined();
    expect(props.last.highlightedVehicleIds).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: /return to live/i }));
    expect(props.last.vehicles).toEqual(movingAt(20));
    expect(props.last.highlightedVehicleIds).toEqual(['sl:bus-1', 'sl:bus-2']);
    expect(screen.getByText('Resolved')).toBeDefined();
  });

  it('labels an expired playhead without substituting a newer poll', () => {
    const { FakeMap, props } = makeFakeMap();
    let time = 0;
    const poll = (lng) => <CommandCenter vehicles={movingAt(lng)} now={() => time} MapComponent={FakeMap} cameras={[]} />;
    const { rerender } = render(poll(18));
    time = MIN;
    rerender(poll(19));
    fireEvent.change(screen.getByRole('slider'), { target: { value: 0 } });
    time = 31 * MIN;
    rerender(poll(20));
    expect(screen.getByText(/history unavailable/i)).toBeDefined();
    expect(props.last.vehicles).toEqual([]);
    expect(screen.getByRole('slider').value).toBe('0');
    fireEvent.click(screen.getByRole('button', { name: /return to live/i }));
    expect(props.last.vehicles).toEqual(movingAt(20));
  });

  it('replays a Recording through its own Incident lifecycle while Live keeps polling', async () => {
    const { FakeMap, props } = makeFakeMap();
    let time = 20 * MIN;
    const poll = (lng) => <CommandCenter vehicles={movingAt(lng)} now={() => time} MapComponent={FakeMap} cameras={[]} />;
    const { rerender } = render(poll(20));
    const file = {
      text: async () => JSON.stringify({
        format: 'rtt-recording', version: 1,
        snapshots: [
          { time: 0, vehicles: stuck() },
          { time: 2 * MIN, vehicles: stuck() },
          { time: 4 * MIN, vehicles: stuck() },
          { time: 6 * MIN, vehicles: stuck() },
          { time: 12 * MIN, vehicles: movingAt(19) },
        ],
      }),
    };
    fireEvent.change(screen.getByLabelText(/import recording/i), { target: { files: [file] } });
    await screen.findByText('Resolved');
    expect(props.last.vehicles).toEqual(movingAt(19));
    fireEvent.change(screen.getByRole('slider'), { target: { value: 6 * MIN } });
    expect(screen.queryByText('Resolved')).toBeNull();
    expect(screen.getByText('1 vehicle')).toBeDefined();
    time = 45 * MIN;
    rerender(poll(21));
    expect(props.last.vehicles).toEqual(stuck());
    expect(screen.queryByText(/newer live updates/i)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /return to live/i }));
    expect(props.last.vehicles).toEqual(movingAt(21));
    expect(screen.getByText('No incidents')).toBeDefined();
  });

  it('opens Slussen as a Live location without importing history or selecting an Incident', () => {
    const { FakeMap, props } = makeFakeMap();
    render(<CommandCenter place="slussen" vehicles={[]} cameras={[]} MapComponent={FakeMap} now={() => 12_000} />);
    expect(props.last.center).toEqual([59.32, 18.072]);
    expect(props.last.zoom).toBeGreaterThanOrEqual(14);
    expect(screen.getByText('No incidents')).toBeDefined();
    expect(screen.getByRole('slider').min).toBe('12000');
    expect(screen.getByRole('slider').max).toBe('12000');
  });

  it('labels the Recording through scrubbing and drops all demo evidence on exit', () => {
    const { FakeMap, props } = makeFakeMap();
    function Presenter() {
      const [demo, setDemo] = useState(slussenRecording);
      return <CommandCenter vehicles={stuck()} MapComponent={FakeMap} cameras={[]}
        demoRecording={demo} onExitDemo={() => setDemo(undefined)} />;
    }
    render(<Presenter />);
    const map = screen.getByRole('main');
    expect(within(map).getByRole('note').textContent).toMatch(/Slussen demo/i);
    const timeline = screen.getByLabelText('Replay timeline');
    expect(within(timeline).getByRole('status').textContent).toMatch(/demo.*14:32:30/i);
    const popup = vehiclePopupContent(props.last.vehicles[0]);
    expect(popup).toMatch(/demo recording.*14:32:30/is);
    expect(popup).not.toMatch(/Follow|Bearing|Speed/);
    fireEvent.click(screen.getByRole('button', { name: /Demo.*3 vehicles.*14:32/ }));
    const detail = screen.getByLabelText('Incident detail');
    expect(within(detail).getByRole('note').textContent).toMatch(/demo recording/i);
    expect(within(detail).getByLabelText('Incident timeline').textContent).toMatch(/Demo.*14:32/);
    fireEvent.change(screen.getByRole('slider'), { target: { value: Date.parse('2026-06-15T14:27:00+02:00') } });
    expect(props.last.vehicles.map(v => v.id)).toEqual(['demo:1', 'demo:2']);
    expect(within(timeline).getByRole('status').textContent).toMatch(/demo.*14:27:00/i);
    expect(props.last.highlightedVehicleIds).toEqual(['demo:1', 'demo:2']);
    expect(detail.textContent).not.toContain('demo:3');
    fireEvent.change(screen.getByRole('slider'), { target: { value: Date.parse('2026-06-15T14:20:00+02:00') } });
    expect(within(timeline).getByRole('status').textContent).toMatch(/missing observations/i);
    expect(props.last.vehicles).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: /Return to live/i }));
    expect(props.last.vehicles).toEqual(stuck());
    expect(props.last.highlightedVehicleIds).toEqual([]);
    expect(screen.queryByText(/demo:|Slussen demo|Demo recording/i)).toBeNull();
  });

  it.each([
    null,
    { ...slussenRecording, version: -1 },
    { ...slussenRecording, snapshots: [] },
    { ...slussenRecording, snapshots: [{ time: 1, vehicles: [null] }] },
  ])('rejects a broken demo without showing Live or replacing its history (%#)', (input) => {
    const { FakeMap, props } = makeFakeMap();
    const view = (time, demoRecording) => (
      <CommandCenter vehicles={stuck()} now={() => time} MapComponent={FakeMap} demoRecording={demoRecording} />
    );
    const { rerender } = render(view(0));
    rerender(view(2 * MIN));
    rerender(view(4 * MIN));
    rerender(view(5 * MIN, input));
    expect(screen.getByRole('alert').textContent).toMatch(/Slussen.*could not be loaded/);
    expect(screen.queryByTestId('fake-map')).toBeNull();
    rerender(view(6 * MIN));
    fireEvent.click(screen.getByRole('button', { name: /Line 4/ }));
    expect(props.last.highlightedVehicleIds).toEqual(['sl:bus-1']);
    expect(screen.getByRole('slider').min).toBe('0');
  });

  it('reopens the same isolated Slussen evidence despite different Live polls', () => {
    const { FakeMap, props } = makeFakeMap();
    const open = (vehicles) => (
      <CommandCenter vehicles={vehicles} MapComponent={FakeMap} demoRecording={slussenRecording} />
    );
    const first = render(open(stuck()));
    fireEvent.click(screen.getByRole('button', { name: /Demo.*3 vehicles/ }));
    const evidence = () => screen.getByLabelText('Why flagged?').textContent;
    const original = evidence();
    expect(original).toContain('demo:3');
    expect(props.last.highlightedVehicleIds).toEqual(['demo:1', 'demo:2', 'demo:3']);
    first.rerender(open(movingAt(19)));
    expect(props.last.vehicles.map(v => v.id)).toEqual(['demo:1', 'demo:2', 'demo:3']);
    expect(evidence()).toBe(original);
    first.unmount();
    render(open([]));
    fireEvent.click(screen.getByRole('button', { name: /Demo.*3 vehicles/ }));
    expect(evidence()).toBe(original);
  });

  it('renders the inbox and the map side by side', () => {
    const { FakeMap } = makeFakeMap();
    render(<CommandCenter vehicles={stuck()} MapComponent={FakeMap} now={() => 0} />);
    expect(screen.getByText('Incidents')).toBeDefined();
    expect(screen.getByTestId('fake-map')).toBeDefined();
  });

  it('selecting an Incident focuses the map on its subject and highlights its vehicles', () => {
    const { FakeMap, props } = makeFakeMap();
    let t = 0;
    const now = () => t;

    const { rerender } = render(
      <CommandCenter vehicles={stuck()} MapComponent={FakeMap} now={now} />,
    );

    // Advance past the stationary threshold so an Incident is raised.
    for (const minute of [2, 4, 6]) {
      t = minute * MIN;
      rerender(<CommandCenter vehicles={stuck()} MapComponent={FakeMap} now={now} />);
    }

    // Before selection: map is not yet focused on the incident.
    expect(props.last.highlightedVehicleIds).toEqual([]);

    // Select the incident row.
    fireEvent.click(screen.getByRole('button', { name: /Line 4/ }));

    expect(props.last.center).toEqual([59.3293, 18.0686]);
    expect(props.last.highlightedVehicleIds).toEqual(['sl:bus-1']);
    const timeline = screen.getByLabelText('Replay timeline');
    expect(within(timeline).getByLabelText('Incident start').dateTime).toBe(new Date(0).toISOString());
    expect(within(timeline).getByLabelText('Last detection').dateTime).toBe(new Date(t).toISOString());

    t = 7 * MIN;
    rerender(<CommandCenter vehicles={movingAt(18.2)} MapComponent={FakeMap} now={now} />);
    expect(props.last.vehicles).toEqual(movingAt(18.2));
    expect(screen.getByRole('slider').value).toBe(String(t));
    expect(screen.queryByText(/viewing the past/i)).toBeNull();

    fireEvent.change(screen.getByRole('slider'), { target: { value: String(6 * MIN) } });
    expect(screen.queryByLabelText('Nearby webcams')).toBeNull();
  });

  describe('downstream accent on the map (PRD #136)', () => {
    // A stalled bus plus a same-line+direction downstream bus near enough to be
    // forecast as degrading. The downstream bus keeps moving (it is approaching,
    // not stalled) so it forms no Incident of its own — leaving exactly one
    // "Line 4" row to select. `poll` shifts its position so it never trips the
    // stationary rule. Mirrors the useIncidents projection fixture.
    const stalledPlusDownstream = (stalledLng = 18.0686, poll = 0) => [
      { id: 'sl:bus-1', operator: 'sl', line: '4', direction: '0', tripId: 'trip-abc', latitude: 59.3293, longitude: stalledLng },
      { id: 'sl:bus-2', operator: 'sl', line: '4', direction: '0', tripId: 'trip-def', latitude: 59.31, longitude: 18.06 + poll * 0.001 },
    ];

    it('accents the selected geographic Incident\'s downstream (forecast) vehicles, distinct from the highlight', () => {
      const { FakeMap, props } = makeFakeMap();
      let t = 0;
      const now = () => t;

      const { rerender } = render(
        <CommandCenter vehicles={stalledPlusDownstream(18.0686, 0)} MapComponent={FakeMap} now={now} />,
      );
      for (const minute of [2, 4, 6]) {
        t = minute * MIN;
        rerender(<CommandCenter vehicles={stalledPlusDownstream(18.0686, 1)} MapComponent={FakeMap} now={now} />);
      }

      // No selection yet ⇒ no forecast accent.
      expect(props.last.predictedVehicleIds).toEqual([]);

      fireEvent.click(screen.getByRole('button', { name: /Line 4/ }));

      // The Downstream vehicle is accented, and the accent channel is separate
      // from the selection/highlight channel (the stalled bus is highlighted,
      // the downstream bus is predicted — never the same id in both).
      expect(props.last.predictedVehicleIds).toContain('sl:bus-2');
      expect(props.last.predictedVehicleIds).not.toContain('sl:bus-1');
      expect(props.last.highlightedVehicleIds).toContain('sl:bus-1');

      t = 7 * MIN;
      rerender(<CommandCenter vehicles={stalledPlusDownstream(18.0686, 2)} MapComponent={FakeMap} now={now} />);
      expect(screen.getByLabelText('Expected impact')).toBeDefined();
      expect(screen.getByLabelText('Fakta').textContent).not.toContain('sl:bus-2');
      fireEvent.change(screen.getByRole('slider'), { target: { value: 6 * MIN } });
      expect(props.last.predictedVehicleIds).toEqual([]);
      expect(screen.queryByLabelText('Expected impact')).toBeNull();
      expect(props.last.highlightedVehicleIds).toEqual(['sl:bus-1']);
    });

    it('shows no downstream accent when the projection retracts between polls', () => {
      const { FakeMap, props } = makeFakeMap();
      let t = 0;
      const now = () => t;

      const { rerender } = render(
        <CommandCenter vehicles={stalledPlusDownstream(18.0686, 0)} MapComponent={FakeMap} now={now} />,
      );
      for (const minute of [2, 4, 6]) {
        t = minute * MIN;
        rerender(<CommandCenter vehicles={stalledPlusDownstream(18.0686, 1)} MapComponent={FakeMap} now={now} />);
      }
      fireEvent.click(screen.getByRole('button', { name: /Line 4/ }));
      expect(props.last.predictedVehicleIds).toContain('sl:bus-2');

      // Next poll: the stalled bus has driven away — the projection retracts.
      act(() => { t = 7 * MIN; });
      rerender(<CommandCenter vehicles={stalledPlusDownstream(18.2, 2)} MapComponent={FakeMap} now={now} />);

      expect(props.last.predictedVehicleIds).toEqual([]);
    });

    it('shows no downstream accent for an operator-subject (feed outage) Incident', () => {
      const { FakeMap, props } = makeFakeMap();
      let t = 0;
      const now = () => t;
      const failFeeds = () => [{ operator: 'sl', ok: false, vehicleCount: 0, dataTimestamp: null }];

      const { rerender } = render(
        <CommandCenter vehicles={[]} feeds={failFeeds()} MapComponent={FakeMap} now={now} />,
      );
      for (let i = 1; i <= 3; i++) {
        act(() => { t = i * MIN; });
        rerender(<CommandCenter vehicles={[]} feeds={failFeeds()} MapComponent={FakeMap} now={now} />);
      }

      fireEvent.click(screen.getByRole('button', { name: /Feed outage · SL/ }));

      expect(props.last.predictedVehicleIds).toEqual([]);
      expect(props.last.highlightedVehicleIds).toEqual([]);
      expect(props.last.investigationGeometry).toBeNull();
      expect(screen.queryByLabelText('Undersökningsområde')).toBeNull();
      expect(props.last.zoom).toBeLessThan(12);
    });
  });

  it('shows the selected Incident\'s why-flagged panel and timeline', () => {
    const { FakeMap } = makeFakeMap();
    let t = 0;
    const now = () => t;

    const { rerender } = render(
      <CommandCenter vehicles={stuck()} MapComponent={FakeMap} now={now} />,
    );
    for (const minute of [2, 4, 6]) {
      t = minute * MIN;
      rerender(<CommandCenter vehicles={stuck()} MapComponent={FakeMap} now={now} />);
    }

    // Before selection: no detail rendered, just the placeholder.
    expect(screen.getByText(/Select an incident/)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Line 4/ }));

    const detail = screen.getByLabelText('Incident detail');
    expect(detail).toBeDefined();
    expect(screen.getByLabelText('Why flagged?')).toBeDefined();
    expect(screen.getByLabelText('Incident timeline')).toBeDefined();
    expect(screen.getAllByText('Stationary on active trip').length).toBeGreaterThan(0);
  });

  it('raises a Feed outage Incident from repeated fetch failures and shows feed status', () => {
    const { FakeMap } = makeFakeMap();
    let t = 0;
    const now = () => t;
    const okFeeds = () => [{ operator: 'sl', ok: true, vehicleCount: 50, dataTimestamp: 1000 }];
    const failFeeds = () => [{ operator: 'sl', ok: false, vehicleCount: 0, dataTimestamp: null }];

    const { rerender } = render(
      <CommandCenter vehicles={[]} feeds={okFeeds()} MapComponent={FakeMap} now={now} />,
    );
    for (let i = 1; i <= 3; i++) {
      act(() => { t = i * MIN; });
      rerender(<CommandCenter vehicles={[]} feeds={failFeeds()} MapComponent={FakeMap} now={now} />);
    }

    // A Feed outage Incident appears in the inbox as a data problem.
    expect(screen.getByText(/Feed outage · SL/)).toBeDefined();

    // Feed status panel reads SL as a watched feed and an unwatched region as "not watched".
    const statusPanel = screen.getByLabelText('Feed status');
    expect(within(statusPanel).getByText('SL')).toBeDefined();
    expect(within(statusPanel).getAllByText(/not watched/i).length).toBeGreaterThan(0);

    t = 9 * MIN;
    rerender(<CommandCenter vehicles={[]} feeds={okFeeds()} MapComponent={FakeMap} now={now} />);
    expect(within(statusPanel).queryByText('Feed issue')).toBeNull();
    fireEvent.change(screen.getByRole('slider'), { target: { value: 3 * MIN } });
    expect(within(statusPanel).getByText('Feed issue')).toBeDefined();
    expect(screen.queryByText('Resolved')).toBeNull();
    fireEvent.change(screen.getByRole('slider'), { target: { value: 2 * MIN } });
    expect(screen.queryByText(/Feed outage · SL/)).toBeNull();
  });

  it('lists nearby webcams for the selected Incident and records a Verification on its timeline', () => {
    const { FakeMap } = makeFakeMap();
    let t = 0;
    const now = () => t;

    // A traffic camera near the stuck bus (59.3293, 18.0686).
    const cameras = [
      {
        id: 'trafikverket:1', name: 'E4 Norrtull', type: 'traffic', media: 'image',
        lat: 59.335, lon: 18.07, imageUrl: 'https://cam.example.com/e4.jpg',
        pageUrl: 'https://cam.example.com/e4', source: 'trafikverket', attribution: 'Trafikverket',
      },
    ];

    const { rerender } = render(
      <CommandCenter vehicles={stuck()} MapComponent={FakeMap} now={now} cameras={cameras} />,
    );
    for (const minute of [2, 4, 6]) {
      t = minute * MIN;
      rerender(<CommandCenter vehicles={stuck()} MapComponent={FakeMap} now={now} cameras={cameras} />);
    }

    fireEvent.click(screen.getByRole('button', { name: /Line 4/ }));

    // Nearby webcam appears in the detail panel.
    const webcamSection = screen.getByLabelText('Nearby webcams');
    expect(within(webcamSection).getByText('E4 Norrtull')).toBeDefined();

    // Mark it as a Verification; it lands on the timeline naming the webcam.
    act(() => { t = 7 * MIN; });
    fireEvent.click(within(webcamSection).getByRole('button', { name: /mark as verification/i }));

    const timeline = screen.getByLabelText('Incident timeline');
    expect(within(timeline).getByText(/Verified via E4 Norrtull/)).toBeDefined();

    t = 8 * MIN;
    rerender(<CommandCenter vehicles={stuck()} MapComponent={FakeMap} now={now} cameras={cameras} />);
    fireEvent.change(screen.getByRole('slider'), { target: { value: 6 * MIN } });
    expect(screen.getByLabelText('Incident timeline').textContent).not.toContain('Verified via');
    expect(screen.queryByRole('button', { name: /mark as verification/i })).toBeNull();
    fireEvent.change(screen.getByRole('slider'), { target: { value: 7 * MIN } });
    expect(screen.getByLabelText('Incident timeline').textContent).toContain('Verified via E4 Norrtull');
  });

  describe('injected (demo) incidents', () => {
    // A traffic camera near the demo scene (central Stockholm) so the nearby-
    // webcam panel has content when the injected incident is selected.
    const demoCameras = [
      {
        id: 'trafikverket:demo', name: 'Sergels torg', type: 'traffic', media: 'image',
        lat: 59.3326, lon: 18.0649, imageUrl: 'https://cam.example.com/s.jpg',
        pageUrl: 'https://cam.example.com/s', source: 'trafikverket', attribution: 'Trafikverket',
      },
    ];

    it('activating the demo control raises an Injected Incident through the real pipeline', () => {
      const { FakeMap } = makeFakeMap();
      render(<CommandCenter vehicles={[]} MapComponent={FakeMap} now={() => 0} cameras={demoCameras} />);

      // No incidents until the presenter injects one.
      expect(screen.getByText('No incidents')).toBeDefined();

      fireEvent.click(screen.getByRole('button', { name: /inject demo/i }));

      // It appears in the inbox, labelled as demo content.
      expect(screen.getByText('Demo')).toBeDefined();

      // Selecting it shows evidence, timeline and nearby webcams like any Incident.
      fireEvent.click(screen.getByRole('button', { name: /Line/ }));
      expect(screen.getByLabelText('Why flagged?')).toBeDefined();
      expect(screen.getByLabelText('Incident timeline')).toBeDefined();
      const webcamSection = screen.getByLabelText('Nearby webcams');
      expect(within(webcamSection).getByText('Sergels torg')).toBeDefined();
    });

    it('labels the injected incident as demo on the map once it is focused', () => {
      const { FakeMap } = makeFakeMap();
      render(<CommandCenter vehicles={[]} MapComponent={FakeMap} now={() => 0} cameras={demoCameras} />);
      fireEvent.click(screen.getByRole('button', { name: /inject demo/i }));

      const mapRegion = screen.getByLabelText('Map');
      // Not labelled until the demo incident is selected/focused.
      expect(within(mapRegion).queryByText(/demo/i)).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: /Line/ }));
      expect(within(mapRegion).getByText(/demo/i)).toBeDefined();
      expect(screen.getByText('No observations available for playback')).toBeDefined();
      expect(screen.queryByRole('button', { name: 'Spela från start' })).toBeNull();
    });
  });

  describe('scenario mode (preset closure — PRD #143)', () => {
    // Two SL vehicles inside the Slussen preset box, on lines 2 and 4.
    const inSlussen = () => [
      { id: 'sl:bus-2', operator: 'sl', line: '2', tripId: 'trip-2', latitude: 59.320, longitude: 18.071 },
      { id: 'sl:bus-4', operator: 'sl', line: '4', tripId: 'trip-4', latitude: 59.319, longitude: 18.070 },
    ];
    const loadSlussen = () =>
      fireEvent.click(screen.getByRole('button', { name: /close slussen/i }));

    it('loads the preset closure and shows the blast radius', () => {
      const { FakeMap, props } = makeFakeMap();
      render(<CommandCenter vehicles={inSlussen()} MapComponent={FakeMap} now={() => 0} />);

      loadSlussen();

      // A scenario-active banner with a one-click exit.
      const banner = screen.getByRole('status', { name: /scenario active/i });
      expect(banner.textContent).toMatch(/scenario|what-if/i);
      expect(screen.getByRole('button', { name: /exit scenario/i })).toBeDefined();

      // The closed area is shaded on the map (passed as a scenarioArea overlay).
      expect(props.last.scenarioArea).toEqual({ south: 59.317, west: 18.065, north: 59.323, east: 18.078 });

      // The in-area vehicles are accented via the highlight channel.
      expect(props.last.highlightedVehicleIds).toEqual(['sl:bus-2', 'sl:bus-4']);

      // The ScenarioPanel lists lines 2 and 4, operator SL, and the count.
      const panel = screen.getByLabelText(/scenario blast radius/i);
      expect(within(panel).getByText(/Line 2/)).toBeDefined();
      expect(within(panel).getByText(/Line 4/)).toBeDefined();
      expect(within(panel).getAllByText(/SL/).length).toBeGreaterThan(0);

      // Every scenario surface is worded as a hypothesis / labelled demo.
      expect(panel.textContent).toMatch(/what-if|hypothesis|would/i);
      expect(panel.textContent).toMatch(/demo/i);
    });

    it('exits the scenario and restores the live picture', () => {
      const { FakeMap, props } = makeFakeMap();
      render(<CommandCenter vehicles={inSlussen()} MapComponent={FakeMap} now={() => 0} />);

      loadSlussen();
      expect(screen.queryByRole('status', { name: /scenario active/i })).not.toBeNull();

      fireEvent.click(screen.getByRole('button', { name: /exit scenario/i }));

      // Shaded area, accents, banner, and panel are all gone.
      expect(props.last.scenarioArea).toBeNull();
      expect(props.last.highlightedVehicleIds).toEqual([]);
      expect(screen.queryByLabelText(/scenario blast radius/i)).toBeNull();
      expect(screen.queryByRole('button', { name: /exit scenario/i })).toBeNull();
      // Live vehicles are shown exactly as before.
      expect(props.last.vehicles).toEqual(inSlussen());
    });

    it('produces no Incident and leaves the Inbox count unchanged', () => {
      const { FakeMap } = makeFakeMap();
      render(<CommandCenter vehicles={inSlussen()} MapComponent={FakeMap} now={() => 0} />);

      const inboxBefore = screen.getByLabelText(/incident inbox/i).textContent;
      loadSlussen();
      const inboxAfter = screen.getByLabelText(/incident inbox/i).textContent;
      expect(inboxAfter).toBe(inboxBefore);
    });

    it('a closed area with no vehicles yields an empty impact without error', () => {
      const { FakeMap } = makeFakeMap();
      // A vehicle well outside the Slussen box.
      const outside = [{ id: 'sl:bus-9', operator: 'sl', line: '9', tripId: 't9', latitude: 59.40, longitude: 18.20 }];
      render(<CommandCenter vehicles={outside} MapComponent={FakeMap} now={() => 0} />);

      loadSlussen();

      const panel = screen.getByLabelText(/scenario blast radius/i);
      expect(panel.textContent).toMatch(/no affected lines|0 vehicle|zero/i);
      // Banner still shown.
      expect(screen.getByRole('button', { name: /exit scenario/i })).toBeDefined();
    });
  });

  it('exposes recording export/import controls over the map', () => {
    const { FakeMap } = makeFakeMap();
    render(<CommandCenter vehicles={movingAt(18.0)} MapComponent={FakeMap} now={() => 0} />);
    expect(screen.getByRole('button', { name: /export recording/i })).toBeDefined();
    expect(screen.getByLabelText(/import recording/i)).toBeDefined();
  });

  it('scrubbing renders past positions and shows the past-mode indicator', () => {
    const { FakeMap, props } = makeFakeMap();
    let t = 0;
    const now = () => t;

    const { rerender } = render(
      <CommandCenter vehicles={movingAt(18.0)} MapComponent={FakeMap} now={now} />,
    );
    act(() => { t = 2 * 60 * 1000; });
    rerender(<CommandCenter vehicles={movingAt(19.0)} MapComponent={FakeMap} now={now} />);

    // Live: map renders current positions, no past indicator.
    expect(props.last.vehicles).toEqual(movingAt(19.0));
    expect(screen.queryByText(/viewing the past/i)).toBeNull();

    // Scrub to the start of the session.
    fireEvent.change(screen.getByRole('slider'), { target: { value: '0' } });

    // Map now renders the past snapshot; an unmistakable past indicator shows.
    expect(props.last.vehicles).toEqual(movingAt(18.0));
    expect(screen.getByText(/viewing the past/i)).toBeDefined();
    expect(screen.queryByRole('button', { name: /inject demo|close slussen/i })).toBeNull();

    // One click returns to live.
    fireEvent.click(screen.getByRole('button', { name: /return to live/i }));
    expect(props.last.vehicles).toEqual(movingAt(19.0));
    expect(screen.queryByText(/viewing the past/i)).toBeNull();
  });
});
