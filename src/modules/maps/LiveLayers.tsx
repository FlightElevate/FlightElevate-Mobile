import { memo, useEffect, useState } from 'react';
import { GeoJSONSource, Layer, RasterSource } from '@maplibre/maplibre-react-native';

import { loadMetars, loadTfrs } from './aviation';

/**
 * Live layers (need signal), same sources and colours as the website:
 *  - Radar: US NEXRAD composite tiles from the Iowa Environmental Mesonet.
 *  - SIGMET / AIRMET and G-AIRMET polygons from aviationweather.gov (the app can call it
 *    directly; the website needs a proxy for CORS).
 *  - METAR flight-category dots and TFRs from our backend (liveData keeps the last good copy
 *    on the device, so without signal they show the last known state).
 * Refreshed every REFRESH_MS while switched on. Memoised: re-renders only when a switch changes.
 */
const REFRESH_MS = 10 * 60 * 1000;
const RADAR_TILES = 'https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913/{z}/{x}/{y}.png';
const AWC = 'https://aviationweather.gov/api/data';

const FLIGHT_CAT = { VFR: '#2E9E54', MVFR: '#2F73C4', IFR: '#C0392B', LIFR: '#B5389E' };
const WX = { convective: '#d62828', sigmet: '#e8590c', sierra: '#7b2cbf', tango: '#8d6e2e', zulu: '#0096c7' };
const TFR = '#d62020';
const HALO = '#ffffff';

// Fewer METAR dots when zoomed out (rank from rankStations): a spread-out sample below zoom 7.
const METAR_THIN_FILTER = [
  'any',
  ['!', ['has', 'rank']],
  ['>=', ['zoom'], 7],
  ['all', ['>=', ['zoom'], 6], ['<=', ['get', 'rank'], 2]],
  ['all', ['>=', ['zoom'], 5], ['<=', ['get', 'rank'], 1]],
  ['==', ['get', 'rank'], 0],
];

type FC = { type: 'FeatureCollection'; features: unknown[] };
const isFC = (v: unknown): v is FC =>
  !!v && typeof v === 'object' && (v as FC).type === 'FeatureCollection' && Array.isArray((v as FC).features);

const vis = (on: boolean) => (on ? 'visible' : 'none') as 'visible' | 'none';

/** A tick that changes every REFRESH_MS while `active`, to reload live data. */
function useRefreshTick(active: boolean) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!active) return undefined;
    const id = setInterval(() => setTick((t) => t + 1), REFRESH_MS);
    return () => clearInterval(id);
  }, [active]);
  return tick;
}

/** Loads a FeatureCollection while `active`, reloading every REFRESH_MS; keeps the last good one. */
function useLiveCollection(active: boolean, load: () => Promise<unknown>) {
  const tick = useRefreshTick(active);
  const [data, setData] = useState<FC | null>(null);
  useEffect(() => {
    if (!active) return undefined;
    let live = true;
    load()
      .then((result) => {
        if (live && isFC(result)) setData({ type: 'FeatureCollection', features: result.features });
      })
      .catch(() => {
        // Keep what we have; the next tick tries again.
      });
    return () => {
      live = false;
    };
  }, [active, tick, load]);
  return data;
}

type Props = { metars: boolean; tfrs: boolean; radar: boolean; sigwx: boolean; radarOpacity?: number };

export default memo(function LiveLayers({ metars, tfrs, radar, sigwx, radarOpacity = 0.6 }: Props) {
  const metarData = useLiveCollection(metars, loadMetars);
  const tfrData = useLiveCollection(tfrs, loadTfrs);
  const wxTick = useRefreshTick(sigwx);

  const gColor = ['match', ['get', 'product'], 'SIERRA', WX.sierra, 'TANGO', WX.tango, 'ZULU', WX.zulu, '#666666'];
  const sColor = ['case', ['==', ['get', 'hazard'], 'CONVECTIVE'], WX.convective, WX.sigmet];

  return (
    <>
      {radar && (
        <RasterSource
          id="fe-radar"
          tiles={[RADAR_TILES]}
          tileSize={256}
          maxzoom={10}
          attribution="Radar: NWS NEXRAD via Iowa Environmental Mesonet"
        >
          <Layer id="fe-radar-raster" type="raster" paint={{ 'raster-opacity': radarOpacity }} />
        </RasterSource>
      )}

      {sigwx && (
        <>
          <GeoJSONSource key={`gairmet-${wxTick}`} id="fe-gairmet" data={`${AWC}/gairmet?format=geojson`}>
            <Layer id="fe-gairmet-fill" type="fill" paint={{ 'fill-color': gColor as never, 'fill-opacity': 0.07 }} />
            <Layer
              id="fe-gairmet-line"
              type="line"
              paint={{ 'line-color': gColor as never, 'line-width': 1.5, 'line-dasharray': [4, 2] }}
            />
          </GeoJSONSource>
          <GeoJSONSource key={`sigmet-${wxTick}`} id="fe-sigmet" data={`${AWC}/airsigmet?format=geojson`}>
            <Layer id="fe-sigmet-fill" type="fill" paint={{ 'fill-color': sColor as never, 'fill-opacity': 0.12 }} />
            <Layer id="fe-sigmet-line" type="line" paint={{ 'line-color': sColor as never, 'line-width': 2 }} />
            <Layer
              id="fe-wx-label"
              type="symbol"
              minzoom={5}
              layout={
                {
                  'text-field': ['concat', ['get', 'airSigmetType'], ' ', ['get', 'hazard']],
                  'text-font': ['Noto Sans Medium'],
                  'text-size': 11,
                } as never
              }
              paint={{ 'text-color': sColor as never, 'text-halo-color': HALO, 'text-halo-width': 1.5 }}
            />
          </GeoJSONSource>
        </>
      )}

      {metarData && (
        <GeoJSONSource id="fe-metars" data={metarData as never}>
          <Layer
            id="fe-metars-circle"
            type="circle"
            filter={['all', ['has', 'cat'], METAR_THIN_FILTER] as never}
            layout={{ visibility: vis(metars) }}
            paint={{
              'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 2.5, 6, 5, 10, 10.5, 14, 13.5] as never,
              'circle-color': [
                'match',
                ['get', 'cat'],
                'VFR',
                FLIGHT_CAT.VFR,
                'MVFR',
                FLIGHT_CAT.MVFR,
                'IFR',
                FLIGHT_CAT.IFR,
                'LIFR',
                FLIGHT_CAT.LIFR,
                '#9aa3ad',
              ] as never,
              'circle-stroke-color': HALO,
              'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 3, 0.5, 8, 1] as never,
            }}
          />
        </GeoJSONSource>
      )}

      {tfrData && (
        <GeoJSONSource id="fe-tfrs" data={tfrData as never}>
          <Layer id="fe-tfrs-fill" type="fill" layout={{ visibility: vis(tfrs) }} paint={{ 'fill-color': TFR, 'fill-opacity': 0.14 }} />
          <Layer
            id="fe-tfrs-line"
            type="line"
            layout={{ visibility: vis(tfrs) }}
            paint={{ 'line-color': TFR, 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 1.2, 10, 2.5] as never }}
          />
          <Layer
            id="fe-tfrs-label"
            type="symbol"
            minzoom={7}
            layout={
              {
                'text-field': ['concat', 'TFR ', ['get', 'type']],
                'text-font': ['Noto Sans Medium'],
                'text-size': 11,
                visibility: vis(tfrs),
              } as never
            }
            paint={{ 'text-color': TFR, 'text-halo-color': HALO, 'text-halo-width': 1.8 }}
          />
        </GeoJSONSource>
      )}
    </>
  );
});
