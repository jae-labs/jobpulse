import type { StyleSpecification } from 'maplibre-gl';
import { describe, expect, it, vi } from 'vitest';
import { styleJobBasemap } from './job-map-style';

vi.mock('../../lib/chart-theme', () => ({
  getCachedCssVar: (name: string) => ({
    '--jp-map-water': '#101020',
    '--jp-map-land': '#202030',
    '--jp-map-road': '#303040',
    '--jp-map-label': '#404050',
    '--jp-map-point': '#505060',
    '--jp-map-point-ring': '#606070',
  })[name],
}));

describe('styleJobBasemap', () => {
  it('recolors the provider layers without changing their geography, layout, or other paint', () => {
    const style: StyleSpecification = {
      version: 8,
      sources: { map: { type: 'vector', tiles: ['https://example.test/{z}/{x}/{y}'] } },
      layers: [
        { id: 'bg', type: 'background', paint: { 'background-color': '#ffffff' } },
        { id: 'water', type: 'fill', source: 'map', 'source-layer': 'water', paint: { 'fill-opacity': 0.6 } },
        { id: 'land', type: 'fill', source: 'map', 'source-layer': 'land' },
        { id: 'roads', type: 'line', source: 'map', 'source-layer': 'roads', paint: { 'line-width': 3 } },
        { id: 'labels', type: 'symbol', source: 'map', 'source-layer': 'places', layout: { 'text-field': 'Name' } },
        { id: 'poi', type: 'circle', source: 'map', 'source-layer': 'places', paint: { 'circle-color': '#777777' } },
      ],
    };
    const styled = styleJobBasemap(style);

    expect(styled.sources).toEqual(style.sources);
    expect(styled.layers.map(({ id }) => id)).toEqual(style.layers.map(({ id }) => id));
    expect(styled.layers).toEqual([
      { ...style.layers[0], paint: { 'background-color': '#202030' } },
      { ...style.layers[1], paint: { 'fill-opacity': 0.6, 'fill-color': '#101020' } },
      { ...style.layers[2], paint: { 'fill-color': '#202030' } },
      { ...style.layers[3], paint: { 'line-width': 3, 'line-color': '#303040' } },
      { ...style.layers[4], paint: { 'text-color': '#404050', 'text-halo-color': '#101020', 'text-halo-width': 1.5 } },
      style.layers[5],
    ]);
    expect(style.layers[0]).toHaveProperty('paint.background-color', '#ffffff');
  });
});
