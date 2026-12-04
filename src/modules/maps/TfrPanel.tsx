import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';

import { loadTfrDetail, type TfrDetail, type TfrProperties } from './aviation';

/** What the map's TFR layer knows about a TFR (shown at once). */
export type TfrListItem = TfrProperties;

const RED = '#d62020';
const when = (iso: string | null | undefined) => (iso ? `${new Date(iso).toUTCString().slice(5, 22)}Z` : null);

/**
 * The TFR screen, opened by tapping a TFR, like the website's: type, place and NOTAM number at
 * once, then altitudes, times, reason and the full NOTAM from our backend. If that can't be
 * had (no signal), the basics stay and tfr.faa.gov is linked.
 */
export default function TfrPanel({
  list,
  index,
  onSelect,
  onClose,
}: {
  list: TfrListItem[];
  index: number;
  onSelect: (index: number) => void;
  onClose: () => void;
}) {
  const t = list[index] ?? list[0];
  const notam = t?.notam ?? null;
  const [detail, setDetail] = useState<{ notam: string | null; data: TfrDetail | null | undefined }>({ notam: null, data: undefined });

  useEffect(() => {
    if (!notam) return undefined;
    let live = true;
    setDetail({ notam, data: undefined });
    loadTfrDetail(notam).then(
      (data) => live && setDetail({ notam, data: data ?? null }),
      () => live && setDetail({ notam, data: null }),
    );
    return () => {
      live = false;
    };
  }, [notam]);

  if (!t) return null;
  const d = detail.notam === notam ? detail.data : undefined;
  const found = d && d.found ? d : null;

  return (
    <View style={styles.panel}>
      <View style={styles.header}>
        <View style={styles.headerTop}>
          <Text style={styles.title}>TFR {t.type || ''}</Text>
          <View style={styles.flex} />
          <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close TFR">
            <Text style={styles.close}>Done</Text>
          </Pressable>
        </View>
        {t.title ? <Text style={styles.sub}>{t.title}</Text> : null}
        <Text style={styles.sub2}>{[`NOTAM ${t.notam}`, t.facility, t.state].filter(Boolean).join(' · ')}</Text>
      </View>

      {list.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.switcher}>
          {list.map((x, i) => (
            <Pressable
              key={x.notam}
              onPress={() => onSelect(i)}
              style={[styles.pill, i === index && styles.pillOn]}
              accessibilityRole="tab"
              accessibilityState={{ selected: i === index }}
            >
              <Text style={[styles.pillText, i === index && styles.pillTextOn]}>{x.notam}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}

      <ScrollView style={styles.flex} contentContainerStyle={styles.body}>
        {d === undefined && (
          <View style={styles.loading}>
            <ActivityIndicator />
          </View>
        )}
        {d !== undefined && !found && (
          <Text style={styles.muted}>The full TFR details could not be loaded. Check your connection, or open it on tfr.faa.gov.</Text>
        )}
        {found && (
          <>
            {found.altitudes?.length ? (
              <Row label="Altitudes">
                {found.altitudes
                  .map((a) => [a.name, [a.floor, a.ceiling].filter(Boolean).join(' to ')].filter(Boolean).join(': '))
                  .join('\n')}
              </Row>
            ) : null}
            {found.starts_at || found.ends_at || found.permanent ? (
              <Row label="In effect">
                {[when(found.starts_at) && `From ${when(found.starts_at)}`, found.permanent ? 'Permanent' : when(found.ends_at) && `until ${when(found.ends_at)}${found.estimated_end ? ' (est.)' : ''}`]
                  .filter(Boolean)
                  .join(' ')}
              </Row>
            ) : null}
            {found.active_hours || found.schedule ? <Row label="Hours">{String(found.active_hours || found.schedule)}</Row> : null}
            {found.radius_nm?.length ? <Row label="Radius">{found.radius_nm.map((r) => `${r} nm`).join(', ')}</Row> : null}
            {found.purpose ? <Row label="Reason">{found.purpose}</Row> : null}
            {found.rule || found.rule_name ? <Row label="Regulation">{[found.rule, found.rule_name].filter(Boolean).join(' · ')}</Row> : null}
            {found.uas_only ? <Row label="Applies to">Drones (UAS) only</Row> : null}
            {found.text ? <Text style={styles.notam}>{found.text}</Text> : null}
          </>
        )}
        <Pressable
          onPress={() => void WebBrowser.openBrowserAsync('https://tfr.faa.gov/tfr3/')}
          style={styles.linkRow}
          accessibilityRole="link"
        >
          <Text style={styles.link}>Open tfr.faa.gov</Text>
        </Pressable>
        <Text style={styles.disclaimer}>For planning reference. Check official TFRs and NOTAMs before flight.</Text>
      </ScrollView>
    </View>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  panel: {
    width: 420,
    maxWidth: '100%',
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  header: { backgroundColor: RED, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 14, gap: 4 },
  headerTop: { flexDirection: 'row', alignItems: 'center' },
  title: { fontSize: 24, fontWeight: '800', color: '#fff' },
  close: { color: '#fff', fontSize: 16, fontWeight: '600' },
  sub: { color: '#fff', fontSize: 15 },
  sub2: { color: 'rgba(255,255,255,0.85)', fontSize: 13 },
  switcher: { paddingHorizontal: 12, paddingVertical: 8, gap: 6 },
  pill: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, backgroundColor: '#f1f5f9' },
  pillOn: { backgroundColor: RED },
  pillText: { fontSize: 14, fontWeight: '600', color: '#334155' },
  pillTextOn: { color: '#fff' },
  body: { paddingBottom: 24 },
  loading: { padding: 24, alignItems: 'center' },
  muted: { fontSize: 14, color: '#64748b', padding: 16 },
  row: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#eef1f4' },
  rowLabel: { width: 100, fontSize: 14, color: '#64748b' },
  rowValue: { flex: 1, fontSize: 15, color: '#0f172a' },
  notam: { fontFamily: 'Menlo', fontSize: 13, color: '#0f172a', lineHeight: 19, padding: 16 },
  linkRow: { paddingHorizontal: 16, paddingVertical: 12 },
  link: { fontSize: 15, fontWeight: '600', color: '#1976d2' },
  disclaimer: { fontSize: 11, color: '#94a3b8', paddingHorizontal: 16 },
});
