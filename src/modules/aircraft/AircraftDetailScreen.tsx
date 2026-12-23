import { Image } from 'expo-image';
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { useAuth } from '@/modules/auth/AuthContext';
import { errorText } from '@/modules/core/api';
import { Banner, Body, Button, Card, Heading, Screen, useColors } from '@/modules/ui';

import { cachedSchoolAircraft, fetchSchoolAircraft } from './api';
import { canEditSchoolAircraft, isMultiEngine, meter, statusLabel, type SchoolAircraftDetail } from './types';

/**
 * A school aircraft: photo, status, meters, squawks and details, like the website's
 * aircraft page. People the school lets edit aircraft get an Edit button. Opens at once from the phone's copy (also offline), then refreshes from the server.
 */
export default function AircraftDetailScreen() {
  const c = useColors();
  const navigation = useNavigation();
  const router = useRouter();
  const { user } = useAuth();
  const canEdit = canEditSchoolAircraft(user);
  const { width } = useWindowDimensions();
  const { id } = useLocalSearchParams<{ id: string }>();
  const aircraftId = Number(id);

  const [a, setA] = useState<SchoolAircraftDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [imageFailed, setImageFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setA(await fetchSchoolAircraft(aircraftId));
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  }, [aircraftId]);

  // On focus, so the page is up to date when coming back from Edit.
  useFocusEffect(
    useCallback(() => {
      void (async () => {
        const saved = await cachedSchoolAircraft(aircraftId);
        if (saved) setA((now) => now ?? saved);
        await load();
      })();
    }, [aircraftId, load]),
  );

  useEffect(() => {
    if (a?.registration) navigation.setOptions({ title: a.registration });
  }, [a?.registration, navigation]);

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const wide = width >= 700; // iPad / open Duo: photo beside the meters
  const twoEngines = isMultiEngine(a);
  const openSquawks = (a?.squawks ?? []).filter((s) => s.status !== 'resolved');
  const extras = Object.entries(a?.additional_attributes ?? {}).filter(([, v]) => v !== null && v !== '' && typeof v !== 'object');
  const statusColor = a?.status === 'in_service' ? c.success : a?.status === 'maintenance' ? c.warning : c.danger;

  return (
    <Screen
      edgeToEdge
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      actions={
        a && canEdit ? (
          <Button title="Edit aircraft" onPress={() => router.push({ pathname: '/school-aircraft-edit', params: { id: String(a.id) } })} />
        ) : undefined
      }>
      {error ? <Banner tone="info">{a ? `Showing the details saved on this phone. ${error}` : error}</Banner> : null}
      {a ? (
        <>
          <View style={wide ? styles.wide : styles.stack}>
            <View style={[styles.photo, { backgroundColor: c.chip }, wide ? { flex: 1 } : null]}>
              {a.image && !imageFailed ? (
                <Image
                  source={{ uri: a.image }}
                  style={StyleSheet.absoluteFill}
                  contentFit="cover"
                  accessibilityLabel={`Photo of ${a.registration ?? 'the aircraft'}`}
                  onError={() => setImageFailed(true)}
                />
              ) : (
                <Body muted>No photo</Body>
              )}
            </View>
            <View style={wide ? { flex: 1 } : null}>
              <Card>
                <Text style={[styles.name, { color: c.text }]}>{[a.name, a.model].filter(Boolean).join(' ')}</Text>
                {a.status ? <Text style={[styles.status, { color: statusColor }]}>● {statusLabel(a.status)}</Text> : null}
                <Line label="Hobbs" value={meter(a.current_hobbs)} mono />
                <Line label={twoEngines ? 'Tach 1' : 'Tach'} value={meter(a.current_tach)} mono />
                {twoEngines ? <Line label="Tach 2" value={meter(a.current_tach_2)} mono /> : null}
                <Line label="Airframe total" value={meter(a.total_hours)} mono />
                {a.total_cycles ? <Line label="Flight cycles" value={String(a.total_cycles)} mono /> : null}
              </Card>
            </View>
          </View>

          {/* Squawks come only from the server, so nothing is claimed while offline. */}
          {a.squawks ? (
            <>
              <Heading>Open squawks</Heading>
              <Card>
                {openSquawks.length === 0 ? <Body muted>None</Body> : null}
                {openSquawks.map((s) => (
                  <View key={s.id}>
                    <Body>{s.description ?? 'No description'}</Body>
                    <Body muted>{s.status === 'in_progress' ? 'In progress' : 'Awaiting review'}</Body>
                  </View>
                ))}
              </Card>
            </>
          ) : null}

          <Heading>Details</Heading>
          <Card>
            <Line label="Tail number" value={a.registration ?? '--'} />
            <Line label="Make" value={a.name || '--'} />
            <Line label="Model" value={a.model || '--'} />
            <Line label="Category" value={a.category || '--'} />
            <Line label="Class" value={a.aircraft_class || '--'} />
            {a.organization ? <Line label="Operator" value={a.organization.name} /> : null}
            {extras.map(([k, v]) => (
              <Line key={k} label={k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, ' ')} value={String(v)} />
            ))}
          </Card>
          {canEdit ? null : <Body muted>Managed by your school.</Body>}
        </>
      ) : !error ? (
        <Body muted>Loading…</Body>
      ) : null}
    </Screen>
  );
}

function Line({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  const c = useColors();
  return (
    <View style={[styles.line, { borderTopColor: c.border }]}>
      <Text style={[styles.label, { color: c.muted }]}>{label}</Text>
      <Text style={[styles.value, { color: c.text }, mono ? styles.mono : null]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  wide: { flexDirection: 'row', gap: 16, alignItems: 'flex-start' },
  photo: { aspectRatio: 16 / 10, borderRadius: 14, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 20, fontWeight: '700' },
  status: { fontSize: 15, fontWeight: '600', marginBottom: 4 },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 16, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth },
  label: { fontSize: 15 },
  value: { fontSize: 15, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  mono: { fontFamily: 'Menlo', fontVariant: ['tabular-nums'] },
});
