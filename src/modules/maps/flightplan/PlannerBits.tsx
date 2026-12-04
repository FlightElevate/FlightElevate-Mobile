// Small building blocks shared by the flight planner's panels: number box, segmented switch,
// table rows, notes. Plain RN StyleSheet, matching the airport and TFR panels.
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

export const COLORS = {
  blue: '#208AEF',
  route: '#d81bd8',
  ink: '#1a1f26',
  muted: '#5b6573',
  faint: '#8a93a0',
  line: '#eef1f4',
  rule: '#d6dbe1',
  box: '#eef1f4',
  red: '#c0392b',
  amber: '#b45309',
  green: '#1f7a45',
  sky: '#1f5fa8',
};

export const fmtFt = (ft: number): string => `${Math.round(ft).toLocaleString('en-US')} ft`;
export const gal = (v: number | null | undefined): string => (v == null ? '–' : `${v.toFixed(1)} gal`);
export const windText = (comp: number | null | undefined): string => (comp == null ? '–' : Math.abs(comp) < 0.5 ? 'Calm' : `${Math.round(Math.abs(comp))} kt ${comp < 0 ? 'head' : 'tail'}`);
export const windColor = (comp: number | null | undefined): string => (comp == null ? COLORS.ink : comp < -0.5 ? COLORS.red : comp > 0.5 ? COLORS.green : COLORS.ink);
export const zulu = (ms: number): string => `${new Date(ms).toISOString().slice(11, 13)}Z`;

/** One number the pilot types. Empty means "use the default" (shown as the placeholder). */
export function NumInput({
  label,
  value,
  fallback,
  onChange,
  unit,
  decimals = true,
  width = 72,
}: {
  label: string;
  value: number | null | undefined;
  fallback?: number | null;
  onChange: (v: number | null) => void;
  unit?: string;
  decimals?: boolean;
  width?: number;
}) {
  const [text, setText] = useState(value == null ? '' : String(value));
  const [focused, setFocused] = useState(false);
  // Follow changes made elsewhere (a different flight opened), but never fight the typing.
  useEffect(() => {
    if (!focused) setText(value == null ? '' : String(value));
  }, [value, focused]);
  return (
    <View style={styles.numWrap}>
      <TextInput
        value={text}
        onChangeText={(t) => {
          const clean = decimals ? t.replace(/[^0-9.]/g, '') : t.replace(/[^0-9]/g, '');
          setText(clean);
          if (clean === '') onChange(null);
          else {
            const n = Number(clean);
            if (Number.isFinite(n)) onChange(n);
          }
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholder={fallback != null ? String(fallback) : '–'}
        placeholderTextColor="#b3bac4"
        keyboardType={decimals ? 'decimal-pad' : 'number-pad'}
        selectTextOnFocus
        style={[styles.num, { width }]}
        accessibilityLabel={label}
      />
      {unit ? <Text style={styles.unit}>{unit}</Text> : null}
    </View>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <View style={styles.seg}>
      {options.map(([k, label]) => (
        <Pressable key={k} onPress={() => onChange(k)} style={[styles.segItem, value === k && styles.segOn]} accessibilityRole="button" accessibilityState={{ selected: value === k }}>
          <Text style={[styles.segText, value === k && styles.segTextOn]}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={styles.formRow}>
      <Text style={styles.formLabel}>{label}</Text>
      <View style={styles.formControls}>{children}</View>
    </View>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <Text style={styles.sectionTitle}>{children}</Text>;
}

export function Note({ children, tone }: { children: ReactNode; tone?: 'warn' | 'bad' }) {
  return <Text style={[styles.note, tone === 'warn' && { color: COLORS.amber }, tone === 'bad' && { color: COLORS.red }]}>{children}</Text>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <Text style={styles.empty}>{children}</Text>;
}

export function Button({ label, onPress, disabled, tone = 'plain' }: { label: string; onPress: () => void; disabled?: boolean; tone?: 'plain' | 'primary' | 'danger' }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={[styles.btn, tone === 'primary' && styles.btnPrimary, disabled && { opacity: 0.4 }]} accessibilityRole="button">
      <Text style={[styles.btnText, tone === 'primary' && { color: '#fff' }, tone === 'danger' && { color: COLORS.red }]}>{label}</Text>
    </Pressable>
  );
}

/** One table row: cells laid out by flex weights. */
export function TRow({
  cells,
  flex,
  header,
  bold,
  color,
  onPress,
  highlight,
  align,
}: {
  cells: ReactNode[];
  flex: number[];
  header?: boolean;
  bold?: boolean;
  color?: string;
  onPress?: () => void;
  highlight?: boolean;
  align?: ('left' | 'right')[];
}) {
  const body = (
    <View style={[styles.trow, header && styles.thead, highlight && styles.trowOn]}>
      {cells.map((c, i) => {
        const textAlign = align?.[i] ?? (i === 0 ? 'left' : 'right');
        const style: StyleProp<TextStyle> = [header ? styles.th : styles.td, { textAlign }, bold && { fontWeight: '700' }, color ? { color } : null];
        return (
          <View key={i} style={{ flex: flex[i] ?? 1 }}>
            {typeof c === 'string' || typeof c === 'number' ? <Text style={style}>{c}</Text> : c}
          </View>
        );
      })}
    </View>
  );
  return onPress ? (
    <Pressable onPress={onPress} accessibilityRole="button">
      {body}
    </Pressable>
  ) : (
    body
  );
}

export const cardStyle: StyleProp<ViewStyle> = { marginHorizontal: 12, marginTop: 12, backgroundColor: '#fff', borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: COLORS.rule, overflow: 'hidden' };

export const styles = StyleSheet.create({
  numWrap: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  num: { backgroundColor: COLORS.box, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 7, fontSize: 15, color: COLORS.ink, textAlign: 'right' },
  unit: { fontSize: 12, color: COLORS.muted },
  seg: { flexDirection: 'row', backgroundColor: COLORS.box, borderRadius: 8, padding: 2 },
  segItem: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6 },
  segOn: { backgroundColor: '#fff', shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segText: { fontSize: 13, fontWeight: '600', color: COLORS.muted },
  segTextOn: { color: COLORS.ink },
  formRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 6 },
  formLabel: { width: 74, fontSize: 12, fontWeight: '700', color: COLORS.muted, textTransform: 'uppercase' },
  formControls: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  sectionTitle: { fontSize: 12, fontWeight: '700', color: COLORS.muted, textTransform: 'uppercase', paddingHorizontal: 12, paddingTop: 10, paddingBottom: 4 },
  note: { fontSize: 12, color: COLORS.muted, paddingHorizontal: 12, paddingVertical: 8, lineHeight: 17 },
  empty: { fontSize: 14, color: COLORS.muted, textAlign: 'center', padding: 20 },
  btn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: COLORS.rule, backgroundColor: '#fff' },
  btnPrimary: { backgroundColor: COLORS.blue, borderColor: COLORS.blue },
  btnText: { fontSize: 14, fontWeight: '600', color: COLORS.ink },
  trow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: COLORS.line },
  thead: { backgroundColor: '#f6f8fa', borderTopWidth: 0, paddingVertical: 6 },
  trowOn: { backgroundColor: '#fbeafb' },
  th: { fontSize: 11, fontWeight: '700', color: COLORS.muted, textTransform: 'uppercase' },
  td: { fontSize: 14, color: COLORS.ink },
});
