import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { Camera, Map as MapLibreMap, NativeUserLocation } from '@maplibre/maplibre-react-native';

import type { StyleSpecification } from '@maplibre/maplibre-react-native';
import { RouteLayers } from './flightplan';
import { routeBounds, type FlightPlanState } from './flightplan/flightPlan';

export type Corner = 'tl' | 'tr' | 'bl' | 'br';

type Props = {
  /** Same style object as the main map (basemap and, when on, the sectional). */
  mapStyle: StyleSpecification;
  route: FlightPlanState;
  /** Area the inset may sit in (screen points from each edge of the parent). */
  area: { top: number; bottom: number; left: number; right: number };
  /** What to frame: the route (default), one leg, or a point (e.g. the airport of an airport diagram). */
  focus?: { bbox?: [number, number, number, number]; center?: [number, number]; zoom?: number };
  /** Show the position dot (needs location permission already granted). */
  showPosition?: boolean;
  label?: string;
  /** Tap: open the full map (swap). */
  onPress: () => void;
  width?: number;
  height?: number;
  corner?: Corner;
};

const MARGIN = 10;

/**
 * Small live map in a corner, used when panels leave too little of the main map visible (a chart
 * in portrait, the full planner form, a phone). Shows the route and your position; not
 * interactive itself: drag it anywhere, tap it to go back to the full map.
 */
/** Where the pop-up was last dropped, kept while the app runs so it reopens there. */
let lastSpot: { x: number; y: number } | null = null;

export default memo(function MapInset({ mapStyle, route, area, focus, showPosition, label = 'Map', onPress, width = 260, height = 190, corner: initial = 'br' }: Props) {
  const [corner] = useState<Corner>(initial);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [drag, setDrag] = useState<{ dx: number; dy: number } | null>(null);
  const moved = useRef(false);

  const onLayout = (e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    if (w !== box.w || h !== box.h) setBox({ w, h });
  };

  // Where it sits: a corner at first, then wherever it was dropped (kept on screen).
  const [spot, setSpotState] = useState<{ x: number; y: number } | null>(lastSpot);
  const setSpot = (v: { x: number; y: number } | null) => {
    lastSpot = v;
    setSpotState(v);
  };
  const base = () => {
    if (spot) return spot;
    return {
      x: corner[1] === 'l' ? MARGIN : box.w - width - MARGIN,
      y: corner[0] === 't' ? MARGIN : box.h - height - MARGIN,
    };
  };
  const clamp = (v: number, max: number) => Math.min(Math.max(MARGIN, v), Math.max(MARGIN, max - MARGIN));

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          moved.current = false;
        },
        onPanResponderMove: (_, g) => {
          if (Math.abs(g.dx) + Math.abs(g.dy) > 6) moved.current = true;
          setDrag({ dx: g.dx, dy: g.dy });
        },
        onPanResponderRelease: (_, g) => {
          setDrag(null);
          if (!moved.current) {
            onPress();
            return;
          }
          const b = base();
          setSpot({ x: clamp(b.x + g.dx, box.w - width), y: clamp(b.y + g.dy, box.h - height) });
        },
        onPanResponderTerminate: () => setDrag(null),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [box, onPress, spot, corner, width, height],
  );

  // Keep it on screen when the space around it changes (rotation, fold, panels).
  useEffect(() => {
    if (spot && box.w && box.h) {
      const x = clamp(spot.x, box.w - width);
      const y = clamp(spot.y, box.h - height);
      if (x !== spot.x || y !== spot.y) setSpot({ x, y });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [box.w, box.h, width, height]);

  const bounds = focus?.bbox ?? routeBounds(route.waypoints);
  const single = bounds && bounds[0] === bounds[2] && bounds[1] === bounds[3];
  const pos = spot
    ? { left: spot.x, top: spot.y }
    : {
        [corner[0] === 't' ? 'top' : 'bottom']: MARGIN,
        [corner[1] === 'l' ? 'left' : 'right']: MARGIN,
      };

  return (
    <View style={[StyleSheet.absoluteFill, { top: area.top, bottom: area.bottom, left: area.left, right: area.right }]} pointerEvents="box-none" onLayout={onLayout}>
      <View
        style={[styles.inset, { width, height }, pos, drag && { transform: [{ translateX: drag.dx }, { translateY: drag.dy }] }]}
        {...pan.panHandlers}
        accessibilityRole="button"
        accessibilityLabel={`${label}. Tap to open the full map, drag to move.`}
      >
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <MapLibreMap style={styles.fill} mapStyle={mapStyle} dragPan={false} touchZoom={false} doubleTapZoom={false} doubleTapHoldZoom={false} touchRotate={false} touchPitch={false} logo={false} attribution={false} compass={false} scaleBar={false}>
            <Camera
              {...(focus?.center
                ? { center: focus.center, zoom: focus.zoom ?? 12 }
                : bounds && !single
                  ? { bounds, padding: { top: 24, bottom: 24, left: 24, right: 24 } }
                  : bounds
                    ? { center: [bounds[0], bounds[1]] as [number, number], zoom: 9 }
                    : { zoom: 6 })}
              duration={300}
            />
            <RouteLayers route={route} />
            {showPosition ? <NativeUserLocation /> : null}
          </MapLibreMap>
        </View>
        <View style={styles.tag} pointerEvents="none">
          <Text style={styles.tagText}>{label}</Text>
        </View>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  fill: { flex: 1 },
  inset: {
    position: 'absolute',
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: '#fff',
    backgroundColor: '#e8eee4',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 8,
  },
  tag: { position: 'absolute', left: 6, top: 6, backgroundColor: 'rgba(255,255,255,0.92)', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  tagText: { fontSize: 12, fontWeight: '600', color: '#1a1f26' },
});
