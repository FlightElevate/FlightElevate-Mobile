import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Switch, View } from 'react-native';

import { errorText } from '@/modules/core/api';
import { readJson } from '@/modules/core/storage';
import { Body, Button, ErrorText, Field, Heading, Row, Screen, SelectField } from '@/modules/ui';

import { createAircraft, deleteAircraft, updateAircraft } from './api';
import { CATEGORY_OPTIONS, classFor, classOptions, type PilotAircraft, type PilotPerformance } from './types';

const num = (v: string): number | null => {
  const n = parseFloat(v.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

/** Add or edit one of the pilot's own aircraft. No meters: flight time goes in the logbook. */
const PERF: [keyof PilotPerformance & string, string][] = [
  ['climb_tas', 'Climb TAS (kts)'],
  ['climb_fpm', 'Climb (fpm)'],
  ['climb_gph', 'Climb burn (gph)'],
  ['descent_tas', 'Descent TAS (kts)'],
  ['descent_fpm', 'Descent (fpm)'],
  ['descent_gph', 'Descent burn (gph)'],
];

export default function AircraftFormScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const editingId = id ? Number(id) : null;

  const [registration, setRegistration] = useState('');
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [category, setCategory] = useState<string>('Airplane');
  const [klass, setKlass] = useState<string>('ASEL');
  const [complex, setComplex] = useState(false);
  const [highPerf, setHighPerf] = useState(false);
  const [tailwheel, setTailwheel] = useState(false);
  const [turbine, setTurbine] = useState(false);
  const [cruise, setCruise] = useState('');
  const [burn, setBurn] = useState('');
  const [fuel, setFuel] = useState('');
  // Climb / descent and the POH cruise table, as typed (strings).
  const [perf, setPerf] = useState<Record<string, string>>({});
  const [table, setTable] = useState<{ alt: string; tas: string; gph: string }[]>([]);
  const [hasWb, setHasWb] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    navigation.setOptions({ title: editingId ? 'Edit aircraft' : 'Add aircraft' });
    if (!editingId) return;
    void (async () => {
      const list = await readJson<PilotAircraft[]>('fe_aircraft_cache', []);
      const a = list.find((x) => x.id === editingId);
      if (!a) return;
      setRegistration(a.registration);
      setMake(a.make ?? '');
      setModel(a.model ?? '');
      setCategory(a.aircraft_category);
      setKlass(a.aircraft_class);
      setComplex(a.is_complex);
      setHighPerf(a.is_high_performance);
      setTailwheel(a.is_tailwheel);
      setTurbine(a.is_turbine);
      setCruise(a.cruise_speed_kts != null ? String(a.cruise_speed_kts) : '');
      setBurn(a.fuel_burn_gph != null ? String(a.fuel_burn_gph) : '');
      setFuel(a.fuel_capacity_gal != null ? String(a.fuel_capacity_gal) : '');
      const p: PilotPerformance = a.performance || {};
      setPerf(Object.fromEntries(PERF.map(([k]) => [k, p[k] != null ? String(p[k]) : ''])));
      setTable((p.cruise_table || []).map((r) => ({ alt: String(r.alt_ft), tas: String(r.tas), gph: r.gph != null ? String(r.gph) : '' })));
      setHasWb(Boolean(a.has_weight_balance));
    })();
  }, [editingId, navigation]);

  const save = async () => {
    if (!registration.trim()) {
      setError('Enter the tail number.');
      return;
    }
    setSaving(true);
    setError(null);
    const body = {
      registration: registration.trim().toUpperCase(),
      make: make.trim() || null,
      model: model.trim() || null,
      aircraft_category: category,
      aircraft_class: klass,
      is_complex: complex,
      is_high_performance: highPerf,
      is_tailwheel: tailwheel,
      is_turbine: turbine,
      cruise_speed_kts: cruise ? Math.round(num(cruise) ?? 0) || null : null,
      fuel_burn_gph: burn ? num(burn) : null,
      fuel_capacity_gal: fuel ? num(fuel) : null,
      performance: {
        ...Object.fromEntries(PERF.map(([k]) => [k, perf[k] ? num(perf[k]) : null])),
        cruise_table: table
          .filter((r) => num(r.alt) != null && num(r.tas) != null)
          .map((r) => ({ alt_ft: num(r.alt) as number, tas: num(r.tas) as number, gph: r.gph ? num(r.gph) : null })),
      } as PilotPerformance,
    };
    try {
      if (editingId) await updateAircraft(editingId, body);
      else await createAircraft(body);
      router.back();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  const remove = () => {
    if (!editingId) return;
    Alert.alert('Remove aircraft?', 'Your past logbook entries keep their aircraft details.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteAircraft(editingId);
            router.back();
          } catch (e) {
            setError(errorText(e));
          }
        },
      },
    ]);
  };

  const toggle = (label: string, value: boolean, set: (v: boolean) => void) => (
    <Row style={{ justifyContent: 'space-between' }}>
      <Body>{label}</Body>
      <Switch value={value} onValueChange={set} />
    </Row>
  );

  return (
    <Screen
      edgeToEdge
      actions={
        <>
          {editingId ? <Button title="Remove" variant="danger" onPress={remove} /> : null}
          <Button title={editingId ? 'Save' : 'Add aircraft'} onPress={save} loading={saving} />
        </>
      }>
      <Field label="Tail number" value={registration} onChangeText={setRegistration} autoCapitalize="characters" placeholder="N23456" />
      <Row>
        <Field label="Make" value={make} onChangeText={setMake} placeholder="Cessna" />
        <Field label="Model" value={model} onChangeText={setModel} placeholder="172S" />
      </Row>

      <Row>
        <View style={{ flex: 1, minWidth: 150 }}>
          <SelectField
            label="Category"
            value={category}
            groups={CATEGORY_OPTIONS}
            onChange={(v) => {
              if (!v) return;
              setCategory(v);
              setKlass((k) => classFor(v, k));
            }}
          />
        </View>
        <View style={{ flex: 1, minWidth: 150 }}>
          <SelectField label="Class" value={klass} groups={classOptions(category)} onChange={(v) => v && setKlass(v)} />
        </View>
      </Row>

      <Heading>Logbook flags</Heading>
      {toggle('Complex', complex, setComplex)}
      {toggle('High performance', highPerf, setHighPerf)}
      {toggle('Tailwheel', tailwheel, setTailwheel)}
      {toggle('Turbine', turbine, setTurbine)}

      <Heading>Planning (optional)</Heading>
      <Row>
        <Field label="Cruise (kts)" value={cruise} onChangeText={setCruise} keyboardType="number-pad" />
        <Field label="Burn (gph)" value={burn} onChangeText={setBurn} keyboardType="decimal-pad" />
        <Field label="Fuel (gal)" value={fuel} onChangeText={setFuel} keyboardType="decimal-pad" />
      </Row>

      <Heading>Climb and descent (optional)</Heading>
      <Row>
        {PERF.slice(0, 3).map(([k, label]) => (
          <Field key={k} label={label} value={perf[k] ?? ''} onChangeText={(v) => setPerf((p) => ({ ...p, [k]: v }))} keyboardType="decimal-pad" />
        ))}
      </Row>
      <Row>
        {PERF.slice(3).map(([k, label]) => (
          <Field key={k} label={label} value={perf[k] ?? ''} onChangeText={(v) => setPerf((p) => ({ ...p, [k]: v }))} keyboardType="decimal-pad" />
        ))}
      </Row>

      <Heading>Cruise by altitude (POH, optional)</Heading>
      {table.map((r, i) => (
        <Row key={i}>
          <Field label="Altitude (ft)" value={r.alt} onChangeText={(v) => setTable((t) => t.map((x, k) => (k === i ? { ...x, alt: v } : x)))} keyboardType="number-pad" />
          <Field label="TAS (kts)" value={r.tas} onChangeText={(v) => setTable((t) => t.map((x, k) => (k === i ? { ...x, tas: v } : x)))} keyboardType="decimal-pad" />
          <Field label="Burn (gph)" value={r.gph} onChangeText={(v) => setTable((t) => t.map((x, k) => (k === i ? { ...x, gph: v } : x)))} keyboardType="decimal-pad" />
          <Button title="Remove" variant="secondary" onPress={() => setTable((t) => t.filter((_, k) => k !== i))} />
        </Row>
      ))}
      <Button title="Add a cruise row" variant="secondary" onPress={() => setTable((t) => [...t, { alt: '', tas: '', gph: '' }])} />
      <Body>The flight planner loads these when you pick this aircraft. Empty boxes use its defaults.</Body>

      <Heading>Weight and balance</Heading>
      <Body>
        {editingId
          ? hasWb
            ? 'Published. The flight planner works out weight and CG from it when you pick this aircraft.'
            : 'Not set up yet. Add the stations, envelope and W&B report under My aircraft on the FlightElevate website.'
          : 'Add the aircraft first. Its weight and balance is set up under My aircraft on the website.'}
      </Body>

      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
