import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useColors } from './colors';

export type SelectOption = { value: string; label: string; detail?: string };
export type SelectGroup = { title: string; options: SelectOption[] };

/**
 * A dropdown field: shows the chosen option; tapping opens a list in a sheet, with options in
 * labelled groups (e.g. "My aircraft" / "School fleet"). Large rows for use in the cockpit.
 */
export function SelectField({
  label,
  value,
  groups,
  onChange,
  placeholder = 'Choose…',
  noneLabel,
  emptyText,
  searchPlaceholder,
}: {
  label: string;
  value: string | null;
  groups: SelectGroup[];
  onChange: (value: string | null) => void;
  placeholder?: string;
  /** Adds a first row that clears the choice. */
  noneLabel?: string;
  /** Shown in the sheet when there are no options at all. */
  emptyText?: string;
  /** Set for long lists: shows a search box above the options. */
  searchPlaceholder?: string;
}) {
  const c = useColors();
  const { bottom } = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const all = groups.flatMap((g) => g.options.map((o) => ({ ...o, group: g.title })));
  const chosen = all.find((o) => o.value === value) ?? null;

  const q = query.trim().toLowerCase();
  const shown = q
    ? groups.map((g) => ({ ...g, options: g.options.filter((o) => `${g.title} ${o.label} ${o.detail ?? ''}`.toLowerCase().includes(q)) }))
    : groups;

  const pick = (v: string | null) => {
    onChange(v);
    setOpen(false);
    setQuery('');
  };

  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: c.muted }]}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${chosen ? chosen.label : placeholder}`}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.box, { backgroundColor: c.card, borderColor: c.border, opacity: pressed ? 0.7 : 1 }]}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.value, { color: chosen ? c.text : c.muted }]} numberOfLines={1}>
            {chosen ? chosen.label : placeholder}
          </Text>
          {chosen && (groups.length > 1 || chosen.detail) ? (
            <Text style={[styles.detail, { color: c.muted }]} numberOfLines={1}>
              {[groups.length > 1 ? chosen.group : null, chosen.detail].filter(Boolean).join(' · ')}
            </Text>
          ) : null}
        </View>
        <Text style={[styles.chevron, { color: c.muted }]}>▾</Text>
      </Pressable>

      <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setOpen(false)}>
        <View style={{ flex: 1, backgroundColor: c.background }}>
          <View style={[styles.sheetHeader, { borderBottomColor: c.border }]}>
            <Text style={[styles.sheetTitle, { color: c.text }]}>{label}</Text>
            <Pressable accessibilityRole="button" hitSlop={12} onPress={() => setOpen(false)}>
              <Text style={[styles.done, { color: c.accent }]}>Done</Text>
            </Pressable>
          </View>
          {searchPlaceholder ? (
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={searchPlaceholder}
              accessibilityLabel={searchPlaceholder}
              placeholderTextColor={c.muted}
              autoCorrect={false}
              clearButtonMode="while-editing"
              style={[styles.search, { color: c.text, backgroundColor: c.card, borderColor: c.border }]}
            />
          ) : null}
          <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{ paddingBottom: 24 + bottom }}>
            {noneLabel ? <Row label={noneLabel} selected={value === null} onPress={() => pick(null)} /> : null}
            {all.length === 0 && emptyText ? <Text style={[styles.empty, { color: c.muted }]}>{emptyText}</Text> : null}
            {q && shown.every((g) => g.options.length === 0) ? <Text style={[styles.empty, { color: c.muted }]}>No matches.</Text> : null}
            {shown
              .filter((g) => g.options.length > 0)
              .map((g) => (
                <View key={g.title}>
                  <Text style={[styles.groupTitle, { color: c.muted }]}>{g.title}</Text>
                  {g.options.map((o) => (
                    <Row key={o.value} label={o.label} detail={o.detail} selected={o.value === value} onPress={() => pick(o.value)} />
                  ))}
                </View>
              ))}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

function Row({ label, detail, selected, onPress }: { label: string; detail?: string; selected: boolean; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? c.chip : c.card, borderBottomColor: c.border }]}>
      <View style={{ flex: 1 }}>
        <Text style={[styles.rowLabel, { color: c.text }]}>{label}</Text>
        {detail ? <Text style={[styles.detail, { color: c.muted }]}>{detail}</Text> : null}
      </View>
      {selected ? <Text style={[styles.check, { color: c.accent }]}>✓</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  field: { gap: 6 },
  label: { fontSize: 13, fontWeight: '600' },
  box: { minHeight: 56, borderRadius: 10, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 8 },
  value: { fontSize: 17, fontWeight: '600' },
  detail: { fontSize: 13, marginTop: 2 },
  chevron: { fontSize: 18 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  sheetTitle: { fontSize: 18, fontWeight: '700' },
  search: { minHeight: 48, borderRadius: 10, borderWidth: 1, paddingHorizontal: 12, fontSize: 17, margin: 12, marginBottom: 0 },
  done: { fontSize: 17, fontWeight: '600' },
  groupTitle: { fontSize: 12, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase', paddingHorizontal: 16, paddingTop: 18, paddingBottom: 6 },
  row: { minHeight: 56, paddingHorizontal: 16, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  rowLabel: { fontSize: 17, fontWeight: '600' },
  check: { fontSize: 20, fontWeight: '700' },
  empty: { padding: 16, fontSize: 15 },
});
