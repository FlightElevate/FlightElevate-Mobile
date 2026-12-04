import { memo } from 'react';
import { GeoJSONSource, Layer } from '@maplibre/maplibre-react-native';

import type { AviationUris } from './aviationData';

// Same colours as the website's light map theme.
const C = {
  classB: '#1f5fa8',
  classC: '#a3307a',
  sua: '#2d4fb8',
  moa: '#9c3d8c',
  vor: '#1f5fa8',
  ndb: '#8a3b12',
  airport: '#1f5fa8',
  label: '#1b2a4a',
  halo: '#ffffff',
};
const FONT = ['Noto Sans Regular'];

const vis = (on: boolean) => (on ? 'visible' : 'none') as 'visible' | 'none';
const isClass = (...classes: string[]) => ['any', ...classes.map((c) => ['==', ['get', 'class'], c])];
const isType = (...types: string[]) => ['any', ...types.map((t) => ['==', ['get', 'type'], t])];
const isKind = (...kinds: string[]) => ['any', ...kinds.map((k) => ['==', ['get', 'kind'], k])];

const labelLayout = (field: unknown, size = 11) => ({
  'text-field': field,
  'text-font': FONT,
  'text-size': size,
  'text-optional': true,
});
const labelPaint = (color: string) => ({ 'text-color': color, 'text-halo-color': C.halo, 'text-halo-width': 1.5 });

type Props = { data: AviationUris; airports: boolean; airspace: boolean; sua: boolean; navaids: boolean };

/**
 * Airports, airspace B/C/D/E, special use airspace and navaids, drawn from the files saved on the
 * phone (see aviationData.ts). Layers are always mounted; filters only switch visibility.
 * Memoised: re-renders only when the data or an on/off switch changes.
 * Filters use expression syntax (["==", ["get", ...], ...]), which MapLibre iOS parses safely.
 */
export default memo(function AviationLayers({ data, ...show }: Props) {
  const { airspace, sua, navaids, airports } = data;

  return (
    <>
      {airspace && (
        <GeoJSONSource key={`airspace-${airspace.version}`} id="fe-airspace" data={airspace.uri}>
          <Layer
            id="fe-airspace-fill"
            type="fill"
            filter={isClass('B', 'C') as never}
            layout={{ visibility: vis(show.airspace) }}
            paint={{
              'fill-color': ['case', ['==', ['get', 'class'], 'B'], C.classB, C.classC] as never,
              'fill-opacity': 0.06,
            }}
          />
          <Layer
            id="fe-airspace-line-solid"
            type="line"
            filter={isClass('B', 'C') as never}
            layout={{ visibility: vis(show.airspace) }}
            paint={{
              'line-color': ['case', ['==', ['get', 'class'], 'B'], C.classB, C.classC] as never,
              'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1, 10, 2.5] as never,
            }}
          />
          <Layer
            id="fe-airspace-line-dashed"
            type="line"
            minzoom={6}
            filter={isClass('D', 'E2') as never}
            layout={{ visibility: vis(show.airspace) }}
            paint={{
              'line-color': ['case', ['==', ['get', 'class'], 'D'], C.classB, C.classC] as never,
              'line-width': 1.5,
              'line-dasharray': [3, 2],
            }}
          />
          <Layer
            id="fe-airspace-label"
            type="symbol"
            minzoom={8}
            layout={{ ...labelLayout(['get', 'name']), 'symbol-placement': 'line', visibility: vis(show.airspace) } as never}
            paint={labelPaint(C.label)}
          />
        </GeoJSONSource>
      )}

      {sua && (
        <GeoJSONSource key={`sua-${sua.version}`} id="fe-sua" data={sua.uri}>
          <Layer
            id="fe-sua-fill"
            type="fill"
            layout={{ visibility: vis(show.sua) }}
            paint={{
              'fill-color': ['case', ['==', ['get', 'type'], 'MOA'], C.moa, C.sua] as never,
              'fill-opacity': ['case', isType('P', 'R'), 0.12, 0.05] as never,
            }}
          />
          <Layer
            id="fe-sua-line"
            type="line"
            layout={{ visibility: vis(show.sua) }}
            paint={{
              'line-color': ['case', ['==', ['get', 'type'], 'MOA'], C.moa, C.sua] as never,
              'line-width': 1.5,
            }}
          />
          <Layer
            id="fe-sua-label"
            type="symbol"
            minzoom={7}
            layout={{ ...labelLayout(['get', 'name']), visibility: vis(show.sua) } as never}
            paint={labelPaint(C.sua)}
          />
        </GeoJSONSource>
      )}

      {navaids && (
        <GeoJSONSource key={`navaids-${navaids.version}`} id="fe-navaids" data={navaids.uri}>
          <Layer
            id="fe-navaids-point"
            type="circle"
            minzoom={6}
            layout={{ visibility: vis(show.navaids) }}
            // Hollow rings (airports are solid dots), like the navaid symbols on sectionals.
            paint={{
              'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 3, 10, 6] as never,
              'circle-color': C.halo,
              'circle-stroke-color': ['case', isKind('NDB', 'NDB/DME'), C.ndb, C.vor] as never,
              'circle-stroke-width': 2,
            }}
          />
          <Layer
            id="fe-navaids-label"
            type="symbol"
            minzoom={8}
            layout={{ ...labelLayout(['get', 'ident'], 10), 'text-offset': [0, 1.1], visibility: vis(show.navaids) } as never}
            paint={labelPaint(C.vor)}
          />
        </GeoJSONSource>
      )}

      {airports && (
        <GeoJSONSource key={`airports-${airports.version}`} id="fe-airports" data={airports.uri}>
          {/* Large and medium airports from zoom 4; small airports and seaplane bases from zoom 8. */}
          <Layer
            id="fe-airports-major"
            type="circle"
            minzoom={4}
            filter={isKind('L', 'M') as never}
            layout={{ visibility: vis(show.airports) }}
            paint={{
              'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 2.5, 10, 6] as never,
              'circle-color': C.airport,
              'circle-stroke-color': C.halo,
              'circle-stroke-width': 1.5,
            }}
          />
          <Layer
            id="fe-airports-minor"
            type="circle"
            minzoom={8}
            filter={isKind('S', 'W') as never}
            layout={{ visibility: vis(show.airports) }}
            paint={{
              'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 2, 12, 4.5] as never,
              'circle-color': C.classC,
              'circle-stroke-color': C.halo,
              'circle-stroke-width': 1,
            }}
          />
          <Layer
            id="fe-airports-major-label"
            type="symbol"
            minzoom={6}
            filter={isKind('L', 'M') as never}
            layout={{ ...labelLayout(['get', 'code'], 11), 'text-offset': [0, 1.2], visibility: vis(show.airports) } as never}
            paint={labelPaint(C.label)}
          />
          <Layer
            id="fe-airports-minor-label"
            type="symbol"
            minzoom={9}
            filter={isKind('S', 'W') as never}
            layout={{ ...labelLayout(['get', 'code'], 10), 'text-offset': [0, 1.1], visibility: vis(show.airports) } as never}
            paint={labelPaint(C.label)}
          />
        </GeoJSONSource>
      )}
    </>
  );
});
