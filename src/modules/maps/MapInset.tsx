import { memo, useMemo, useRef, useState } from 'react';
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
 * interactive itself: drag it to another corner, tap it to go back to the full map.
 */
export default memo(function MapInset({ mapStyle, route, area, focus, showPosition, label = 'Map', onPress, width = 260, height = 190, corner: initial = 'br' }: Props) {
  const [corner, setCorner] = useState<Corner>(initial);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [drag, setDrag] = useState<{ dx: number; dy: number } | null>(null);
  const moved = useRef(false);

  const onLayout = (e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    if (w !== box.w || h !== box.h) setBox({ w, h });
  };

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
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
          // Snap to the corner nearest to where it was dropped.
          setCorner((c) => {
            const left = c[1] === 'l';
            const top = c[0] === 't';
            const x = (left ? 0 : 1) * box.w + g.dx;
            const y = (top ? 0 : 1) * box.h + g.dy;
            return `${y < box.h / 2 ? 't' : 'b'}${x < box.w / 2 ? 'l' : 'r'}` as Corner;
          });
        },
        onPanResponderTerminate: () => setDrag(null),
      }),
    [box, onPress],
  );

  const bounds = focus?.bbox ?? routeBounds(route.waypoints);
  const single = bounds && bounds[0] === bounds[2] && bounds[1] === bounds[3];
  const pos = {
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
