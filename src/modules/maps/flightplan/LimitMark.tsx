// A SID / STAR / approach limit drawn the way the chart draws it:
//   bar above the number  = at or below (stay under it)
//   bar below the number  = at or above (stay over it)
//   bars above and below  = at
//   "between" = the ceiling with a bar above, over the floor with a bar below.
// Speeds as most charts print them, without bars: MAX 250K (at or below), MIN 210K (at or above),
// 250K (at). A speed from an older procedure file, which does not say which, shows as 250K.
import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { speedText, type ProcLimit } from './procedures';

const ftText = (ft: number) => (ft >= 18000 ? `FL${Math.round(ft / 100)}` : String(Math.round(ft)));

function Barred({ text, above, below, color, size }: { text: string; above: boolean; below: boolean; color: string; size: number }) {
  return (
    <View style={[s.barred, above && { borderTopWidth: 1.5, borderTopColor: color }, below && { borderBottomWidth: 1.5, borderBottomColor: color }]}>
      <Text style={[s.text, { color, fontSize: size }]}>{text}</Text>
    </View>
  );
}

/** Words for screen readers: "at or above 5000 feet, at or below 250 knots". */
export function limitWords(l: ProcLimit | null | undefined): string {
  if (!l) return '';
  const part = (lo: number | null | undefined, hi: number | null | undefined, unit: string, fmt: (n: number) => string) => {
    if (lo != null && hi != null) return lo === hi ? `at ${fmt(lo)} ${unit}` : `between ${fmt(lo)} and ${fmt(hi)} ${unit}`;
    if (lo != null) return `at or above ${fmt(lo)} ${unit}`;
    if (hi != null) return `at or below ${fmt(hi)} ${unit}`;
    return '';
  };
  const alt = part(l.altLo, l.altHi, 'feet', ftText);
  const spd = l.spd && !l.spdType ? `${l.spd} knots` : part(l.spdLo, l.spdHi, 'knots', String);
  return [alt, spd].filter(Boolean).join(', ');
}

export default memo(function LimitMark({ lim, color = '#1a1f26', size = 12, row = false }: { lim: ProcLimit | null | undefined; color?: string; size?: number; row?: boolean }) {
  if (!lim) return null;
  const items: React.ReactNode[] = [];
  const { altLo: lo, altHi: hi } = lim;
  if (lo != null && hi != null && lo !== hi) {
    items.push(
      <View key="alt" style={s.stack}>
        <Barred text={ftText(hi)} above below={false} color={color} size={size} />
        <Barred text={ftText(lo)} above={false} below color={color} size={size} />
      </View>,
    );
  } else if (lo != null || hi != null) {
    items.push(<Barred key="alt" text={ftText((lo ?? hi) as number)} above={hi != null} below={lo != null} color={color} size={size} />);
  }
  if (lim.spd) {
    items.push(
      <Text key="spd" style={[s.text, { color, fontSize: size - 1 }]}>
        {speedText(lim)}
      </Text>,
    );
  }
  if (!items.length) return null;
  return (
    <View style={row ? s.row : s.col} accessible accessibilityLabel={limitWords(lim)}>
      {items}
    </View>
  );
});

const s = StyleSheet.create({
  col: { alignItems: 'flex-start', gap: 3 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stack: { alignItems: 'flex-start', gap: 2 },
  barred: { paddingHorizontal: 1, paddingVertical: 0.5 },
  text: { fontWeight: '700', fontVariant: ['tabular-nums'] },
});
