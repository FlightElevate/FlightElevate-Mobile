import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';

/**
 * Radar loop control: play/pause, tappable and draggable frame ticks (oldest left, now right) and
 * a label with the frame's clock time. Frames are the IEM composite every 5 minutes, 50 minutes
 * back to now, as on the website. `value` is minutes ago (0 = now); feed it to
 * LiveLayers' radarMinutesAgo. Playing loops oldest to now every ~700 ms, pausing 1.5 s on now.
 */
const STEP = 5;
const MAX = 50;
// Oldest first, 0 = now.
const FRAMES = Array.from({ length: MAX / STEP + 1 }, (_, i) => MAX - i * STEP);
const FRAME_MS = 700;
const HOLD_MS = 1500;

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export default function RadarTimeline({ value, onChange }: { value: number; onChange: (minutesAgo: number) => void }) {
  const [playing, setPlaying] = useState(false);
  const [width, setWidth] = useState(0);
  // The latest composite is on a 5-minute mark, about one step behind the clock.
  const [latest] = useState(() => Math.floor((Date.now() - STEP * 60000) / (STEP * 60000)) * STEP * 60000);

  const index = Math.max(0, Math.min(FRAMES.length - 1, FRAMES.indexOf(Math.round(value / STEP) * STEP)));
  const minutes = FRAMES[index];

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const widthRef = useRef(0);
  widthRef.current = width;

  // Play: step oldest -> now, hold on now, loop.
  useEffect(() => {
    if (!playing) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let i = index;
    const step = () => {
      i = i >= FRAMES.length - 1 ? 0 : i + 1;
      onChangeRef.current(FRAMES[i]);
      timer = setTimeout(step, i === FRAMES.length - 1 ? HOLD_MS : FRAME_MS);
    };
    timer = setTimeout(step, index === FRAMES.length - 1 ? HOLD_MS : FRAME_MS);
    return () => {
      if (timer) clearTimeout(timer);
    };
    // Restart only when play toggles; later index changes come from the timer itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  const pick = useCallback((x: number) => {
    const w = widthRef.current;
    if (w <= 0) return;
    const i = Math.round((Math.max(0, Math.min(w, x)) / w) * (FRAMES.length - 1));
    onChangeRef.current(FRAMES[i]);
  }, []);

  const trackRef = useRef<View>(null);
  // Left edge of the track in window coordinates, to turn pageX into a track position.
  const trackLeft = useRef(0);
  const trackPan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
          setPlaying(false);
          trackRef.current?.measureInWindow((x) => {
            trackLeft.current = x;
          });
          // measureInWindow is async, so the first pick uses locationX (children ignore touches).
          pick(e.nativeEvent.locationX);
        },
        onPanResponderMove: (e) => pick(e.nativeEvent.pageX - trackLeft.current),
      }),
    [pick],
  );

  const label = minutes === 0 ? 'Radar now' : `Radar −${minutes} min`;
  const time = clock(latest - minutes * 60000);

  return (
    <View style={styles.bar} accessibilityLabel="Radar timeline">
      <Pressable
        onPress={() => setPlaying((p) => !p)}
        style={styles.play}
        accessibilityRole="button"
        accessibilityLabel={playing ? 'Pause radar loop' : 'Play radar loop'}
        hitSlop={6}
      >
        {playing ? (
          <View style={styles.pauseIcon}>
            <View style={styles.pauseBar} />
            <View style={styles.pauseBar} />
          </View>
        ) : (
          <View style={styles.playIcon} />
        )}
      </Pressable>

      <View
        ref={trackRef}
        style={styles.track}
        onLayout={(e) => {
          setWidth(e.nativeEvent.layout.width);
          trackRef.current?.measureInWindow((x) => {
            trackLeft.current = x;
          });
        }}
        accessibilityRole="adjustable"
        accessibilityLabel="Radar frame"
        accessibilityValue={{ text: minutes === 0 ? 'Latest radar' : `${minutes} minutes before the latest radar` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => {
          const next = e.nativeEvent.actionName === 'increment' ? index + 1 : index - 1;
          onChange(FRAMES[Math.max(0, Math.min(FRAMES.length - 1, next))]);
        }}
        {...trackPan.panHandlers}
      >
        <View style={styles.rail} pointerEvents="none" />
        <View style={styles.ticks} pointerEvents="none">
          {FRAMES.map((m, i) => (
            <View key={m} style={styles.tickSlot}>
              <View style={[styles.tick, i <= index && styles.tickPast, i === index && styles.tickOn, m === 0 && styles.tickNow]} />
            </View>
          ))}
        </View>
      </View>

      <View style={styles.text}>
        <Text style={styles.label} numberOfLines={1}>
          {label}
        </Text>
        <Text style={styles.time} numberOfLines={1}>
          {time}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 8,
    backgroundColor: '#fff',
    borderRadius: 22,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  play: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#1565c0', alignItems: 'center', justifyContent: 'center' },
  playIcon: {
    marginLeft: 3,
    width: 0,
    height: 0,
    borderTopWidth: 6,
    borderBottomWidth: 6,
    borderLeftWidth: 10,
    borderTopColor: 'transparent',
    borderBottomColor: 'transparent',
    borderLeftColor: '#fff',
  },
  pauseIcon: { flexDirection: 'row', gap: 3 },
  pauseBar: { width: 4, height: 12, backgroundColor: '#fff', borderRadius: 1 },
  track: { flex: 1, height: 44, justifyContent: 'center' },
  rail: { position: 'absolute', left: 0, right: 0, height: 3, borderRadius: 2, backgroundColor: '#d6dbe1' },
  ticks: { flexDirection: 'row', alignItems: 'center' },
  tickSlot: { flex: 1, alignItems: 'center' },
  tick: { width: 6, height: 14, borderRadius: 3, backgroundColor: '#cbd5e1' },
  tickPast: { backgroundColor: '#90b4e6' },
  tickOn: { width: 10, height: 24, borderRadius: 5, backgroundColor: '#1565c0' },
  tickNow: { borderWidth: 0 },
  text: { width: 92, alignItems: 'flex-end' },
  label: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  time: { fontSize: 12, color: '#64748b' },
});
