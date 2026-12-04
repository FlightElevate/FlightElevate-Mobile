import { memo, useMemo } from 'react';
import { GeoJSONSource, Layer } from '@maplibre/maplibre-react-native';

import type { FlightPlanState } from './flightPlan';
import { useRouteHints } from './hints';
import { buildRouteGeo, greatCircle, missedLine } from './routeGeo';

// Same colours as the website's light map theme: the route is magenta, legs already flown grey.
const C = { route: '#d81bd8', casing: '#ffffff', past: '#8b929c', halo: '#ffffff' };
const FONT = ['Noto Sans Medium'];

// Expressions: pick a value by the leg / point state. The zoom has to be the outer expression
// (MapLibre rejects zoom inside "match"), so the state choice sits inside each stop.
const byState = (active: unknown, next: unknown, past: unknown) => ['match', ['get', 'state'], 'active', active, 'past', past, next];
const widths = (active: number[], next: number[], past: number[]) => [
  'interpolate',
  ['linear'],
  ['zoom'],
  3,
  byState(active[0], next[0], past[0]),
  8,
  byState(active[1], next[1], past[1]),
  12,
  byState(active[2], next[2], past[2]),
];

type Props = { route: FlightPlanState };

/**
 * The planned route: a magenta great-circle line (active leg heaviest, legs flown grey), a dot and
 * the identifier at each waypoint, and distance / course along each leg still to fly. Layers are
 * always mounted (empty data when there is no route). Layer ids start with `fe-route-`.
 * Memoised: re-renders only when the waypoints or the active leg change.
 */
export const RouteLayers = memo(function RouteLayers({ route }: Props) {
  const { waypoints, activeLeg } = route;
  const geo = useMemo(() => buildRouteGeo(waypoints, activeLeg), [waypoints, activeLeg]);
  const missed = useMemo(() => missedLine(route.approach?.points.length && waypoints.some((w) => w.proc === '@APP') ? route.approach.missed : null), [route.approach, waypoints]);
  const hints = useRouteHints();
  // Legs the parser couldn't join (only while the route is the one they were found for).
  const bad = useMemo(() => {
    const features = (hints.route === route.route ? hints.badLegs : []).flatMap(([a, b]) => {
      const i = waypoints.findIndex((w, k) => k > 0 && waypoints[k - 1].ident === a && w.ident === b);
      if (i < 1) return [];
      const p = waypoints[i - 1];
      const q = waypoints[i];
      return [{ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: greatCircle([p.lon, p.lat], [q.lon, q.lat]) } }];
    });
    return { type: 'FeatureCollection' as const, features };
  }, [hints.route, hints.badLegs, route.route, waypoints]);
  // Where a typed waypoint would go: dashed lines to it from its neighbours, and a hollow point.
  const preview = useMemo(() => {
    const pv = hints.preview;
    const lines: [number, number][][] = [];
    if (pv?.from) lines.push(greatCircle([pv.from.lon, pv.from.lat], [pv.point.lon, pv.point.lat]));
    if (pv?.to) lines.push(greatCircle([pv.point.lon, pv.point.lat], [pv.to.lon, pv.to.lat]));
    return {
      lines: { type: 'FeatureCollection' as const, features: lines.map((coordinates) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates } })) },
      point: {
        type: 'FeatureCollection' as const,
        features: pv ? [{ type: 'Feature' as const, properties: { name: pv.point.ident }, geometry: { type: 'Point' as const, coordinates: [pv.point.lon, pv.point.lat] } }] : [],
      },
    };
  }, [hints.preview]);
  const sortKey = byState(2, 1, 0);

  return (
    <>
      <GeoJSONSource id="fe-route-legs" data={geo.legs}>
        <Layer
          id="fe-route-casing"
          type="line"
          layout={{ 'line-cap': 'round', 'line-join': 'round', 'line-sort-key': sortKey } as never}
          paint={{
            'line-color': C.casing,
            'line-width': widths([5.5, 7.5, 9.5], [4.5, 6, 7.5], [4, 5, 6]) as never,
            'line-opacity': byState(0.95, 0.85, 0.6) as never,
          }}
        />
        <Layer
          id="fe-route-line"
          type="line"
          layout={{ 'line-cap': 'round', 'line-join': 'round', 'line-sort-key': sortKey } as never}
          paint={{
            'line-color': byState(C.route, C.route, C.past) as never,
            'line-width': widths([3, 4.5, 6], [2.5, 3.5, 4.5], [2, 3, 3.5]) as never,
          }}
        />
        <Layer
          id="fe-route-leg-label"
          type="symbol"
          filter={['!=', ['get', 'state'], 'past'] as never}
          layout={
            {
              'symbol-placement': 'line-center',
              'text-field': ['get', 'label'],
              'text-font': FONT,
              'text-size': 12,
              'text-offset': [0, -0.9],
              'text-keep-upright': true,
              'text-allow-overlap': false,
            } as never
          }
          paint={{ 'text-color': C.route, 'text-halo-color': C.halo, 'text-halo-width': 2 }}
        />
      </GeoJSONSource>
      <GeoJSONSource id="fe-route-missed" data={missed as never}>
        <Layer
          id="fe-route-missed-line"
          type="line"
          layout={{ 'line-cap': 'round', 'line-join': 'round' } as never}
          paint={{ 'line-color': C.route, 'line-width': 2.5, 'line-dasharray': [2, 1.6], 'line-opacity': 0.8 } as never}
        />
      </GeoJSONSource>
      <GeoJSONSource id="fe-route-bad" data={bad as never}>
        <Layer
          id="fe-route-bad-line"
          type="line"
          layout={{ 'line-cap': 'butt' } as never}
          paint={{ 'line-color': '#e24b4a', 'line-width': 5, 'line-dasharray': [1.6, 1.2] } as never}
        />
      </GeoJSONSource>
      <GeoJSONSource id="fe-route-preview" data={preview.lines as never}>
        <Layer
          id="fe-route-preview-line"
          type="line"
          paint={{ 'line-color': C.route, 'line-width': 3, 'line-dasharray': [2, 1.5], 'line-opacity': 0.9 } as never}
        />
      </GeoJSONSource>
      <GeoJSONSource id="fe-route-preview-point" data={preview.point as never}>
        <Layer
          id="fe-route-preview-circle"
          type="circle"
          paint={{ 'circle-radius': 6, 'circle-color': '#ffffff', 'circle-stroke-color': C.route, 'circle-stroke-width': 2.5 } as never}
        />
        <Layer
          id="fe-route-preview-label"
          type="symbol"
          layout={{ 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 12, 'text-offset': [0, 1.2], 'text-anchor': 'top' } as never}
          paint={{ 'text-color': C.route, 'text-halo-color': C.halo, 'text-halo-width': 1.5 }}
        />
      </GeoJSONSource>
      <GeoJSONSource id="fe-route-points" data={geo.points}>
        <Layer
          id="fe-route-point"
          type="circle"
          paint={
            {
              'circle-pitch-alignment': 'map',
              'circle-pitch-scale': 'map',
              'circle-radius': byState(5.5, 4.5, 3.5),
              'circle-color': byState(C.route, C.route, C.past),
              'circle-stroke-color': C.casing,
              'circle-stroke-width': 1.5,
            } as never
          }
        />
        <Layer
          id="fe-route-label"
          type="symbol"
          layout={
            {
              'text-field': ['get', 'name'],
              'text-font': FONT,
              'text-size': byState(12, 11, 10),
              'text-offset': [0, 1.1],
              'text-anchor': 'top',
              'text-optional': true,
            } as never
          }
          paint={{ 'text-color': byState(C.route, C.route, C.past) as never, 'text-halo-color': C.halo, 'text-halo-width': 1.5 }}
        />
      </GeoJSONSource>
    </>
  );
});

export default RouteLayers;
