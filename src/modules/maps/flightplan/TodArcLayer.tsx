import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { GeoJSONSource, Layer, LocationManager, type GeolocationPosition } from '@maplibre/maplibre-react-native';

import type { Waypoint } from './flightPlan';
import type { Profile } from './profile';
import { liveBanana, plannedBanana, routeLine, verticalSpeed, type Banana, type LiveFix } from './todArc';

type Props = {
  waypoints: readonly Waypoint[];
  profile: Profile | null;
  arrElevFt: number;
  descentFpm: number;
  /** The map is showing your position: listen to the GPS for the live arc. */
  live: boolean;
};

const GREEN = '#16a34a';
const FONT = ['Noto Sans Medium'];
const M_TO_FT = 3.28084;
const MS_TO_KT = 1.943844;
/** GPS altitudes kept for the vertical speed. */
const VS_WINDOW_MS = 20000;
/** No GPS update for this long: the live arc goes (back to the planned one). */
const STALE_MS = 30000;

/**
 * The green "banana" (Garmin's arc to altitude): at the planned top of descent on the route, or,
 * while flying, the live arc ahead of you (see todArc.ts). Listens to the GPS itself, so position
 * updates re-render only this layer, not the map screen. Layer ids start with `fe-route-tod`.
 */
export const TodArcLayer = memo(function TodArcLayer({ waypoints, profile, arrElevFt, descentFpm, live }: Props) {
  const line = useMemo(() => routeLine(waypoints), [waypoints]);
  const planned = useMemo(() => plannedBanana(line, profile?.todDist), [line, profile?.todDist]);

  // Latest GPS fix in flight (null on the ground, or when the position is off).
  const [fix, setFix] = useState<LiveFix | null>(null);
  const samples = useRef<{ t: number; altFt: number }[]>([]);
  useEffect(() => {
    if (!live) {
      setFix(null);
      return undefined;
    }
    let stale: ReturnType<typeof setTimeout> | undefined;
    const onUpdate = (p: GeolocationPosition) => {
      clearTimeout(stale);
      stale = setTimeout(() => setFix(null), STALE_MS);
      const c = p.coords;
      const gsKt = c.speed != null && c.speed >= 0 ? c.speed * MS_TO_KT : 0;
      const t = p.timestamp || Date.now();
      const altOk = c.altitude != null && Number.isFinite(c.altitude) && (c.altitudeAccuracy == null || (c.altitudeAccuracy >= 0 && c.altitudeAccuracy < 60));
      const altFt = altOk ? (c.altitude as number) * M_TO_FT : null;
      if (altFt != null) {
        samples.current = [...samples.current.filter((s) => t - s.t <= VS_WINDOW_MS), { t, altFt }];
      } else {
        samples.current = [];
      }
      // Below 30 kt you are on the ground (or walking): no live arc, keep the planned one.
      setFix(
        gsKt > 30 && c.heading != null && c.heading >= 0
          ? { pos: [c.longitude, c.latitude], altFt, gsKt, courseDeg: c.heading, vsFpm: altFt != null ? verticalSpeed(samples.current) : null }
          : null,
      );
    };
    LocationManager.addListener(onUpdate);
    return () => {
      LocationManager.removeListener(onUpdate);
      clearTimeout(stale);
      samples.current = [];
    };
  }, [live]);

  const banana: Banana | null = useMemo(() => {
    if (!profile) return null;
    if (fix) {
      return liveBanana(
        { line, todDist: profile.todDist, topAltFt: profile.topAltFt, pointDist: profile.pointDist, pointAlt: profile.pointAlt, arrElevFt, arrLabel: waypoints.at(-1)?.ident, descentFpm },
        fix,
      );
    }
    return planned;
  }, [fix, line, planned, profile, arrElevFt, descentFpm, waypoints]);

  const data = useMemo(() => {
    const mid = banana ? banana.coords[Math.floor(banana.coords.length / 2)] : null;
    return {
      line: {
        type: 'FeatureCollection' as const,
        features: banana ? [{ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: banana.coords } }] : [],
      },
      label: {
        type: 'FeatureCollection' as const,
        features: banana && mid ? [{ type: 'Feature' as const, properties: { label: banana.label }, geometry: { type: 'Point' as const, coordinates: mid } }] : [],
      },
    };
  }, [banana]);

  return (
    <>
      <GeoJSONSource id="fe-route-tod" data={data.line as never}>
        <Layer
          id="fe-route-tod-casing"
          type="line"
          layout={{ 'line-cap': 'round', 'line-join': 'round' } as never}
          paint={{ 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 5, 10, 8] as never, 'line-opacity': 0.9 }}
        />
        <Layer
          id="fe-route-tod-line"
          type="line"
          layout={{ 'line-cap': 'round', 'line-join': 'round' } as never}
          paint={{ 'line-color': GREEN, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 3, 10, 5] as never }}
        />
      </GeoJSONSource>
      <GeoJSONSource id="fe-route-tod-point" data={data.label as never}>
        <Layer
          id="fe-route-tod-label"
          type="symbol"
          layout={{ 'text-field': ['get', 'label'], 'text-font': FONT, 'text-size': 12, 'text-offset': [0, -1.1], 'text-anchor': 'bottom', 'text-allow-overlap': true } as never}
          paint={{ 'text-color': GREEN, 'text-halo-color': '#ffffff', 'text-halo-width': 2 }}
        />
      </GeoJSONSource>
    </>
  );
});

export default TodArcLayer;
