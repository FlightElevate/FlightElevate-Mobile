import { forwardRef, memo, useImperativeHandle, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';

/** What the map tells the compass, and what the compass reports back. */
export type CompassHandle = {
  /** The map moved: its centre, bearing (deg, clockwise from north) and pitch (deg). */
  set: (center: [number, number], bearing: number, pitch: number) => void;
  get: () => { center: [number, number]; bearing: number; pitch: number } | null;
};

type Props = {
  /** Following your position: show which way the map is held. */
  following: boolean;
  northUp: boolean;
  onPress: () => void;
};

/**
 * The map's compass, on the tool rail (as the website's compass): the needle turns with the map
 * and always points north. Map moves come in through the handle and turn the needle with an
 * Animated value, so rotating the map does not re-render the map screen.
 */
const CompassButton = forwardRef<CompassHandle, Props>(function CompassButton({ following, northUp, onPress }, ref) {
  const turn = useRef(new Animated.Value(0)).current;
  const view = useRef<{ center: [number, number]; bearing: number; pitch: number } | null>(null);
  // Only these re-render the button: rotated or not, tilted or not (for the label).
  const [state, setState] = useState({ turned: false, pitched: false });

  useImperativeHandle(
    ref,
    () => ({
      set: (center, bearing, pitch) => {
        view.current = { center, bearing, pitch };
        turn.setValue(-bearing);
        // Bearing as -180..180: anything but ~0 is turned.
        const turned = Math.abs(((((bearing % 360) + 540) % 360) - 180)) > 0.5;
        const pitched = pitch > 0.5;
        setState((s) => (s.turned === turned && s.pitched === pitched ? s : { turned, pitched }));
      },
      get: () => view.current,
    }),
    [turn],
  );

  const rotate = turn.interpolate({ inputRange: [-360, 360], outputRange: ['-360deg', '360deg'] });
  const label = following
    ? northUp
      ? 'North up. Tap for track up'
      : 'Track up. Tap for north up'
    : state.turned
      ? 'Rotate map to north up'
      : state.pitched
        ? 'Flatten map'
        : 'Map is north up';

  return (
    <Pressable onPress={onPress} style={styles.btn} accessibilityRole="button" accessibilityLabel={label} hitSlop={2}>
      <Animated.View style={[styles.rose, { transform: [{ rotate }] }]}>
        <Text style={styles.n}>N</Text>
        <View style={styles.north} />
        <View style={styles.south} />
      </Animated.View>
      {/* While following: which way the map is held. */}
      {following ? <Text style={[styles.mode, !northUp && styles.modeTrack]}>{northUp ? 'N UP' : 'TRK'}</Text> : null}
    </Pressable>
  );
});

export default memo(CompassButton);

const NEEDLE_W = 6;
const NEEDLE_H = 11;
const styles = StyleSheet.create({
  btn: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  rose: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1.5,
    borderColor: '#c3cad5',
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  n: { position: 'absolute', top: -1, fontSize: 8, fontWeight: '800', color: '#d32f2f' },
  // Needle: a red triangle pointing north over a grey one pointing south.
  north: {
    width: 0,
    height: 0,
    borderLeftWidth: NEEDLE_W,
    borderRightWidth: NEEDLE_W,
    borderBottomWidth: NEEDLE_H,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderBottomColor: '#d32f2f',
    marginTop: 4,
  },
  south: {
    width: 0,
    height: 0,
    borderLeftWidth: NEEDLE_W,
    borderRightWidth: NEEDLE_W,
    borderTopWidth: NEEDLE_H,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderTopColor: '#9aa3b2',
  },
  mode: {
    position: 'absolute',
    bottom: -3,
    paddingHorizontal: 3,
    borderRadius: 4,
    overflow: 'hidden',
    backgroundColor: '#1a1f26',
    color: '#fff',
    fontSize: 8,
    fontWeight: '800',
  },
  modeTrack: { backgroundColor: '#208AEF' },
});
