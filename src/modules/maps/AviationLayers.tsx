import { memo } from 'react';
import { GeoJSONSource, Layer } from '@maplibre/maplibre-react-native';

import type { AviationUris } from './aviationData';
import { navaidFilter } from './countries';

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

type Props = {
  data: AviationUris;
  airports: boolean;
  airspace: boolean;
  sua: boolean;
  navaids: boolean;
  airwaysLow: boolean;
  airwaysHigh: boolean;
  fixes: boolean;
};

// Airways like IFR enroute charts (same colours as the website): conventional routes solid,
// RNAV (T and Q) dashed, ident (and MEA from zoom 8) along the line.
const AWY = { low: '#3d6f8e', high: '#2e7d4f' };
const FIX = '#3d4a5c';
const awyWidth = ['interpolate', ['linear'], ['zoom'], 5, 0.6, 9, 1.4, 12, 2];

function AirwayLevel({ level, minzoom, visible }: { level: 'low' | 'high'; minzoom: number; visible: boolean }) {
  const color = AWY[level];
  const base = ['==', ['get', level], true];
  return (
    <>
      <Layer
        id={`fe-airways-${level}-line`}
        type="line"
        minzoom={minzoom}
        filter={['all', base, ['!=', ['get', 'rnav'], true]] as never}
        layout={{ visibility: vis(visible) }}
        paint={{ 'line-color': color, 'line-width': awyWidth as never, 'line-opacity': 0.85 }}
      />
      <Layer
        id={`fe-airways-${level}-rnav`}
        type="line"
        minzoom={minzoom}
        filter={['all', base, ['==', ['get', 'rnav'], true]] as never}
        layout={{ visibility: vis(visible) }}
        paint={{ 'line-color': color, 'line-width': awyWidth as never, 'line-opacity': 0.85, 'line-dasharray': [4, 2] }}
      />
      <Layer
        id={`fe-airways-${level}-label`}
        type="symbol"
        minzoom={minzoom + 2}
        filter={base as never}
        layout={
          {
            'symbol-placement': 'line',
            'symbol-spacing': 320,
            'text-field': [
              'step',
              ['zoom'],
              ['get', 'ident'],
              8,
              ['case', ['!=', ['get', 'mea'], ''], ['concat', ['get', 'ident'], '  ', ['get', 'mea']], ['get', 'ident']],
            ],
            'text-font': ['Noto Sans Medium'],
            'text-size': 10.5,
            'text-rotation-alignment': 'map',
            'text-keep-upright': true,
            visibility: vis(visible),
          } as never
        }
        paint={labelPaint(color)}
      />
    </>
  );
}

// Fixes follow the airways shown (low, high or all enroute); terminal-only fixes from zoom 11.
function fixFilter(low: boolean, high: boolean) {
  const enroute =
    low && !high ? ['==', ['get', 'low'], true] : high && !low ? ['==', ['get', 'high'], true] : ['==', ['get', 'enroute'], true];
  return ['any', enroute, ['>=', ['zoom'], 11]];
}

/**
 * Airports, airspace B/C/D/E, special use airspace and navaids, drawn from the files saved on the
 * phone (see aviationData.ts). Layers are always mounted; filters only switch visibility.
 * Memoised: re-renders only when the data or an on/off switch changes.
 * Filters use expression syntax (["==", ["get", ...], ...]), which MapLibre iOS parses safely.
 */
export default memo(function AviationLayers({ data, ...show }: Props) {
  const { airspace, sua, navaids, airports } = data;
  const shown = navaidFilter() as never;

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

      {data.airways && (
        <GeoJSONSource key={`airways-${data.airways.version}`} id="fe-airways" data={data.airways.uri} maxzoom={12}>
          <AirwayLevel level="low" minzoom={6} visible={show.airwaysLow} />
          <AirwayLevel level="high" minzoom={4} visible={show.airwaysHigh} />
        </GeoJSONSource>
      )}

      {data.fixes && (
        <GeoJSONSource key={`fixes-${data.fixes.version}`} id="fe-fixes" data={data.fixes.uri} maxzoom={12}>
          <Layer
            id="fe-fixes-point"
            type="circle"
            minzoom={8}
            filter={fixFilter(show.airwaysLow, show.airwaysHigh) as never}
            layout={{ visibility: vis(show.fixes) }}
            paint={{
              'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 2.2, 12, 4] as never,
              'circle-color': ['case', ['==', ['get', 'compulsory'], true], FIX, C.halo] as never,
              'circle-stroke-color': FIX,
              'circle-stroke-width': 1.2,
            }}
          />
          <Layer
            id="fe-fixes-label"
            type="symbol"
            minzoom={9}
            filter={fixFilter(show.airwaysLow, show.airwaysHigh) as never}
            layout={{ ...labelLayout(['get', 'ident'], 9.5), 'text-offset': [0, 0.9], 'text-anchor': 'top', visibility: vis(show.fixes) } as never}
            paint={labelPaint(FIX)}
          />
        </GeoJSONSource>
      )}

      {navaids && (
        <GeoJSONSource key={`navaids-${navaids.version}`} id="fe-navaids" data={navaids.uri}>
          <Layer
            id="fe-navaids-point"
            type="circle"
            minzoom={6}
            filter={shown}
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
            filter={shown}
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
