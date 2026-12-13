import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { JobMapPin } from '../../types/job';
import JobsMapCanvas from './JobsMapCanvas';

const engine = vi.hoisted(() => ({
  setData: vi.fn(),
  setStyle: vi.fn(),
  events: new Map<string, (...args: unknown[]) => void>(),
  remove: vi.fn(),
  addSource: vi.fn(),
  initialize: vi.fn(),
  setFilter: vi.fn(),
  flyTo: vi.fn(),
  hasHalo: false,
  canvas: null as HTMLCanvasElement | null,
}));
vi.mock('maplibre-gl', () => ({
  setWorkerUrl: vi.fn(), NavigationControl: class {},
  Map: class {
    constructor() { engine.initialize(); }
    addControl() {}
    on(event: string, callbackOrLayer: string | ((...args: unknown[]) => void), listener?: (...args: unknown[]) => void) {
      const callback = typeof callbackOrLayer === 'function' ? callbackOrLayer : listener;
      if (callback) engine.events.set(event, callback);
    }
    setStyle = engine.setStyle;
    addSource = engine.addSource;
    addLayer() {}
    getSource() { return { setData: engine.setData }; }
    getLayer() { return engine.hasHalo ? {} : undefined; }
    getCanvas() { return engine.canvas; }
    setFilter = engine.setFilter;
    flyTo = engine.flyTo;
    getBounds() { return { getEast: () => -5, getWest: () => -11, getSouth: () => 51, getNorth: () => 56 }; }
    getZoom() { return 7.5; }
    resize() {}
    remove = engine.remove;
  },
}));
vi.mock('./job-map-style', async (original) => ({ ...await original<Record<string, unknown>>(), jobMapPalette: () => ({ point: 'blue', ring: 'white' }) }));
const pin: JobMapPin = { latitude: 53, longitude: -6, count: 2, job_ids: [1], title: 'Synthetic role', company: 'Synthetic employer', sector: 'Engineering', precision: 'city' };
const props = { scope: 'first', selectedPin: null, onSelectPin: vi.fn() };
beforeEach(() => {
  engine.setData.mockClear();
  engine.setStyle.mockClear();
  engine.events.clear();
  engine.addSource.mockClear();
  engine.initialize.mockReset();
  engine.setFilter.mockClear();
  engine.flyTo.mockClear();
  engine.hasHalo = false;
  engine.canvas = document.createElement('canvas');
});
it('retains dots while the next camera response is pending, but clears errors and identity/filter changes', () => {
  const { rerender } = render(<JobsMapCanvas {...props} pins={[pin]} />);
  engine.setData.mockClear();
  rerender(<JobsMapCanvas {...props} pins={undefined} />);
  expect(engine.setData).not.toHaveBeenCalled();
  rerender(<JobsMapCanvas {...props} pins={[]} />);
  expect(engine.setData).toHaveBeenLastCalledWith({ type: 'FeatureCollection', features: [] });
  rerender(<JobsMapCanvas {...props} pins={[pin]} />);
  engine.setData.mockClear();
  rerender(<JobsMapCanvas {...props} scope="another-user-or-filter" pins={undefined} />);
  expect(engine.setData).toHaveBeenLastCalledWith({ type: 'FeatureCollection', features: [] });
});
it('restores job layers and current points when a basemap style is reloaded', () => {
  render(<JobsMapCanvas {...props} pins={[pin]} />);
  act(() => engine.events.get('style.load')?.());
  act(() => engine.events.get('style.load')?.());
  expect(engine.addSource).toHaveBeenCalledTimes(2);
  expect(engine.addSource).toHaveBeenLastCalledWith('jobpulse-jobs', expect.objectContaining({ data: expect.objectContaining({ features: [expect.objectContaining({ properties: { key: '-6:53', count: 2 }, geometry: { type: 'Point', coordinates: [-6, 53] } })] }) }));
});

it('offers a retry for missing tiles and recovers after the source loads', () => {
  render(<JobsMapCanvas {...props} pins={[pin]} />);
  const style = engine.setStyle.mock.lastCall?.[0];

  act(() => engine.events.get('error')?.());
  expect(screen.getByRole('alert')).toHaveTextContent('Map tiles could not be loaded.');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(engine.setStyle).toHaveBeenCalledTimes(2);
  expect(engine.setStyle.mock.lastCall?.[0]).toBe(style);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();

  // An incomplete load must not clear a subsequent tile error.
  act(() => engine.events.get('error')?.());
  act(() => engine.events.get('sourcedata')?.({ isSourceLoaded: false }));
  expect(screen.getByRole('alert')).toBeVisible();
  act(() => engine.events.get('sourcedata')?.({ isSourceLoaded: true }));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('directs users to the list instead of retrying when map graphics are unavailable', async () => {
  engine.initialize.mockImplementationOnce(() => { throw new Error('Synthetic graphics failure'); });
  render(<JobsMapCanvas {...props} pins={[pin]} />);

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Map graphics are unavailable in this browser. Use list view to browse jobs.'
  );
  expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  expect(engine.setStyle).not.toHaveBeenCalled();
});

it('keeps selection and camera in sync with the current pin', () => {
  engine.hasHalo = true;
  const { rerender } = render(<JobsMapCanvas {...props} pins={[pin]} selectedPin={pin} />);
  expect(engine.setFilter).toHaveBeenLastCalledWith('jobpulse-job-halo', ['==', ['get', 'key'], '-6:53']);
  expect(engine.flyTo).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ center: [-6, 53], zoom: 12 }));

  rerender(<JobsMapCanvas {...props} pins={[pin]} selectedPin={null} />);
  expect(engine.setFilter).toHaveBeenLastCalledWith('jobpulse-job-halo', ['==', ['get', 'key'], '']);
  expect(engine.flyTo).toHaveBeenCalledTimes(1);
});

it('selects only a visible pin through the current callback and shows a pointer over it', () => {
  const prior = vi.fn();
  const current = vi.fn();
  const { rerender } = render(<JobsMapCanvas {...props} pins={[pin]} onSelectPin={prior} />);
  rerender(<JobsMapCanvas {...props} pins={[pin]} onSelectPin={current} />);

  act(() => engine.events.get('click')?.({ features: [{ properties: { key: 'not-visible' } }] }));
  expect(current).not.toHaveBeenCalled();

  act(() => engine.events.get('mouseenter')?.());
  expect(engine.canvas?.style.cursor).toBe('pointer');
  act(() => engine.events.get('click')?.({ features: [{ properties: { key: '-6:53' } }] }));
  expect(current).toHaveBeenCalledExactlyOnceWith(pin);
  expect(prior).not.toHaveBeenCalled();
  act(() => engine.events.get('mouseleave')?.());
  expect(engine.canvas?.style.cursor).toBe('');
});
