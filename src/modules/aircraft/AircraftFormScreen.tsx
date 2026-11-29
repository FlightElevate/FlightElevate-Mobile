import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Switch, View } from 'react-native';

import { errorText } from '@/modules/core/api';
import { readJson } from '@/modules/core/storage';
import { Body, Button, ErrorText, Field, Heading, Row, Screen, SelectField } from '@/modules/ui';

import { createAircraft, deleteAircraft, updateAircraft } from './api';
import { CATEGORY_OPTIONS, classFor, classOptions, type PilotAircraft } from './types';

const num = (v: string): number | null => {
  const n = parseFloat(v.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

/** Add or edit one of the pilot's own aircraft. No meters: flight time goes in the logbook. */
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

      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
