import { Image } from 'expo-image';
import { File } from 'expo-file-system';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { useAuth } from '@/modules/auth/AuthContext';
import { errorText } from '@/modules/core/api';
import { Body, Button, Chip, ErrorText, Field, Heading, Row, Screen, SelectField, useColors } from '@/modules/ui';

import { fetchSchoolAircraft, listLocations, MAX_IMAGE_BYTES, updateSchoolAircraft, uploadSchoolAircraftImage } from './api';
import { canEditSchoolAircraft, isMultiEngine, statusLabel, type SchoolAircraft, type SchoolAircraftChanges, type SchoolLocation } from './types';

/** The website's choices (AirCraftProfile.jsx). */
const CATEGORY_CHOICES = ['Airplane', 'Rotorcraft', 'Glider', 'Lighter-than-air'];
const CLASS_CHOICES: Record<string, string[]> = {
  Airplane: ['Single Engine Land', 'Multi Engine Land', 'Single Engine Sea', 'Multi Engine Sea'],
  Rotorcraft: ['Helicopter', 'Gyroplane'],
};
const STATUSES = ['in_service', 'not_in_service', 'maintenance', 'retired'];

const TEXT = ['serial_number', 'name', 'model', 'category', 'aircraft_class', 'status'] as const;
const DECIMALS = ['current_hobbs', 'current_tach', 'current_tach_2', 'total_hours'] as const;
const COUNTS = ['total_cycles', 'engine_1_cycles', 'engine_2_cycles'] as const;
const NUMBERS = [...DECIMALS, ...COUNTS] as const;
type Key = (typeof TEXT)[number] | (typeof NUMBERS)[number];
type Form = Record<Key, string>;

const LABELS: Record<(typeof NUMBERS)[number], string> = {
  current_hobbs: 'Hobbs',
  current_tach: 'Tach',
  current_tach_2: 'Tach 2',
  total_hours: 'Airframe total hours',
  total_cycles: 'Cycles',
  engine_1_cycles: 'Engine 1 cycles',
  engine_2_cycles: 'Engine 2 cycles',
};

function toForm(a: SchoolAircraft): Form {
  const s = (v: unknown) => (v == null ? '' : String(v));
  return {
    serial_number: s(a.registration),
    name: s(a.name),
    model: s(a.model),
    category: s(a.category),
    aircraft_class: s(a.aircraft_class),
    status: s(a.status),
    current_hobbs: s(a.current_hobbs),
    current_tach: s(a.current_tach),
    current_tach_2: s(a.current_tach_2),
    total_hours: s(a.total_hours),
    total_cycles: s(a.total_cycles),
    engine_1_cycles: s(a.engine_1_cycles),
    engine_2_cycles: s(a.engine_2_cycles),
  };
}

type Attribute = { key: string; value: string };
/** The parts that aren't plain text boxes. */
type Extras = { twoEngines: boolean; attributes: Attribute[]; defaultLocation: number | null; scheduleLocations: number[]; image: string };

function toExtras(a: SchoolAircraft): Extras {
  const attrs = a.additional_attributes && !Array.isArray(a.additional_attributes) ? Object.entries(a.additional_attributes) : [];
  return {
    twoEngines: !!a.has_engine_2,
    attributes: attrs.map(([key, value]) => ({ key, value: value == null ? '' : String(value) })),
    defaultLocation: a.default_location_id ?? null,
    scheduleLocations: a.calendar_location_ids ?? [],
    image: a.image ?? '',
  };
}

function attributeObject(list: Attribute[]): Record<string, string> | null {
  const rows = list.filter((r) => r.key.trim()).map((r) => [r.key.trim(), r.value.trim()]);
  return rows.length ? Object.fromEntries(rows) : null;
}

/** Opens the photo library. Returns the picture as a JPEG file on the phone, or null when cancelled. */
async function pickPhoto(): Promise<string | null> {
  // Loaded here, not at the top: an app build from before this was added would crash on opening the screen.
  const picker = await import('expo-image-picker').catch(() => null);
  if (!picker?.launchImageLibraryAsync) throw new Error('Install the latest version of the app to choose a photo.');
  // 'compatible': iOS hands over HEIC photos as JPEG; the server only takes JPEG, PNG or GIF.
  // No cropping step: on iPhone it is always square, which cuts off the wings.
  const res = await picker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: 0.5, // keeps a full-size iPhone photo under the 5 MB limit
    preferredAssetRepresentationMode: picker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  });
  const uri = res.canceled ? null : (res.assets[0]?.uri ?? null);
  if (uri && !/\.(jpe?g|png|gif)$/i.test(uri)) throw new Error('This kind of picture is not supported. Choose a JPEG, PNG or GIF.');
  if (uri && new File(uri).size > MAX_IMAGE_BYTES) throw new Error('This photo is larger than 5 MB. Choose a smaller one.');
  return uri;
}

/** The list plus the aircraft's own value, so a custom one set on the website is kept. */
const choices = (title: string, list: string[], current: string) => [
  { title, options: [...list, ...(current && !list.includes(current) ? [current] : [])].map((v) => ({ value: v, label: v })) },
];

/**
 * Edit a school aircraft, with the website's fields and permission. It starts from the server's
 * latest values and sends only what was changed, so meters updated by a flight in the meantime
 * are not overwritten with old numbers.
 */
export default function SchoolAircraftFormScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const { user } = useAuth();
  const { id } = useLocalSearchParams<{ id: string }>();
  const aircraftId = Number(id);
  const allowed = canEditSchoolAircraft(user);

  const c = useColors();
  const [before, setBefore] = useState<{ form: Form; extras: Extras } | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [extras, setExtras] = useState<Extras | null>(null);
  const [locations, setLocations] = useState<SchoolLocation[]>([]);
  /** A newly chosen photo, not uploaded yet. */
  const [photo, setPhoto] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const setExtra = (e: Partial<Extras>) => setExtras((x) => (x ? { ...x, ...e } : x));
  const set = (k: Key) => (v: string) => setForm((f) => (f ? { ...f, [k]: v } : f));

  useEffect(() => {
    if (!allowed) return;
    void (async () => {
      try {
        const a = await fetchSchoolAircraft(aircraftId);
        setBefore({ form: toForm(a), extras: toExtras(a) });
        setForm(toForm(a));
        setExtras(toExtras(a));
        if (a.registration) navigation.setOptions({ title: `Edit ${a.registration}` });
      } catch (e) {
        setError(errorText(e));
      }
    })();
  }, [aircraftId, allowed, navigation]);

  useEffect(() => {
    if (allowed) void listLocations().then(setLocations, () => {}); // without it, locations just can't be changed
  }, [allowed]);

  const choosePhoto = async () => {
    setError(null);
    try {
      const uri = await pickPhoto();
      if (uri) setPhoto(uri);
    } catch (e) {
      Alert.alert('Photo not added', e instanceof Error ? e.message : 'Could not open your photos.');
    }
  };

  const send = async (changes: SchoolAircraftChanges) => {
    setSaving(true);
    try {
      if (Object.keys(changes).length > 0) {
        await updateSchoolAircraft(aircraftId, changes);
        // Saved: if the photo fails now, trying again only sends the photo.
        setBefore({ form: form!, extras: extras! });
      }
      if (photo) await uploadSchoolAircraftImage(aircraftId, photo);
      router.back();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  const save = () => {
    if (!form || !before || !extras) return;
    setError(null);
    if (!form.serial_number.trim() || !form.name.trim()) {
      setError('Registration and make are required.');
      return;
    }
    if (!form.category || !form.aircraft_class.trim()) {
      setError('Choose the category and class.');
      return;
    }
    const changes: Record<string, unknown> = {};
    for (const k of TEXT) {
      const v = k === 'serial_number' ? form[k].trim().toUpperCase() : form[k].trim();
      if (v !== before.form[k]) changes[k] = v;
    }
    for (const k of NUMBERS) {
      const typed = form[k].trim().replace(',', '.');
      if (typed === before.form[k].trim()) continue;
      const whole = (COUNTS as readonly string[]).includes(k);
      const valid = whole ? /^\d+$/ : /^(\d+\.?\d*|\.\d+)$/;
      if (!valid.test(typed)) {
        setError(`${LABELS[k]}: enter a ${whole ? 'whole ' : ''}number, 0 or more.`);
        return;
      }
      if (before.form[k] === '' || Number(typed) !== Number(before.form[k])) changes[k] = Number(typed);
    }
    if (extras.twoEngines !== before.extras.twoEngines) changes.has_engine_2 = extras.twoEngines;
    const attributes = attributeObject(extras.attributes);
    if (JSON.stringify(attributes) !== JSON.stringify(attributeObject(before.extras.attributes))) changes.additional_attributes = attributes;
    if (extras.defaultLocation !== before.extras.defaultLocation) changes.default_location_id = extras.defaultLocation;
    const sorted = (l: number[]) => [...l].sort((x, y) => x - y).join();
    if (sorted(extras.scheduleLocations) !== sorted(before.extras.scheduleLocations)) changes.calendar_location_ids = extras.scheduleLocations;
    if (!photo && extras.image.trim() !== before.extras.image) changes.image = extras.image.trim();
    if (Object.keys(changes).length === 0 && !photo) {
      router.back();
      return;
    }

    // Worth a second look: a meter going backwards is usually a typo, and retiring takes it off the fleet.
    const checks: string[] = [];
    for (const k of DECIMALS) {
      if (k in changes && before.form[k] && Number(changes[k]) < Number(before.form[k])) {
        checks.push(`${LABELS[k]} goes down from ${Number(before.form[k])} to ${changes[k]}.`);
      }
    }
    if (changes.status === 'retired') checks.push('A retired aircraft is not billed and its history is kept.');
    if (checks.length === 0) {
      void send(changes as SchoolAircraftChanges);
      return;
    }
    Alert.alert('Save these changes?', checks.join('\n'), [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Save', onPress: () => void send(changes as SchoolAircraftChanges) },
    ]);
  };

  if (!allowed) {
    return (
      <Screen edgeToEdge>
        <Body muted>Your school role can view aircraft but not edit them.</Body>
      </Screen>
    );
  }
  if (!form || !extras) {
    return <Screen edgeToEdge>{error ? <ErrorText>{error}</ErrorText> : <Body muted>Loading…</Body>}</Screen>;
  }

  const classes = CLASS_CHOICES[form.category];
  const showSecond = isMultiEngine({ has_engine_2: extras.twoEngines, aircraft_class: form.aircraft_class });
  const number = (k: (typeof NUMBERS)[number], label = LABELS[k]) => (
    <Field
      key={k}
      label={label}
      minWidth={140}
      value={form[k]}
      onChangeText={set(k)}
      keyboardType={(COUNTS as readonly string[]).includes(k) ? 'number-pad' : 'decimal-pad'}
    />
  );

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={60}>
      <Screen edgeToEdge actions={<Button title="Save" onPress={save} loading={saving} />}>
        {photo || extras.image ? (
          <View style={styles.photoBox}>
            <Image source={{ uri: photo ?? extras.image }} style={[styles.photo, { backgroundColor: c.chip }]} contentFit="cover" accessibilityLabel="Aircraft photo" />
          </View>
        ) : null}
        <Row>
          <Button size="small" variant="secondary" title={photo || extras.image ? 'Change photo' : 'Add photo'} onPress={() => void choosePhoto()} />
          {photo ? <Button size="small" variant="secondary" title="Undo" onPress={() => setPhoto(null)} /> : null}
        </Row>
        <SelectField
          label="Status"
          value={form.status || null}
          groups={[{ title: 'Status', options: STATUSES.map((v) => ({ value: v, label: statusLabel(v), detail: v === 'retired' ? 'Not billed, history kept' : undefined })) }]}
          onChange={(v) => v && set('status')(v)}
        />

        <Heading>Meters</Heading>
        <Row>
          {number('current_hobbs')}
          {number('current_tach', showSecond ? 'Tach 1' : 'Tach')}
          {showSecond ? number('current_tach_2') : null}
          {number('total_hours')}
        </Row>
        <Body muted>Changing tach or cycles also updates the hours or cycles remaining on this aircraft's maintenance items.</Body>
        <Row>
          {number('total_cycles')}
          {number('engine_1_cycles')}
          {showSecond ? number('engine_2_cycles') : null}
        </Row>

        <Heading>Aircraft</Heading>
        <Field label="Registration (tail number)" value={form.serial_number} onChangeText={set('serial_number')} autoCapitalize="characters" autoCorrect={false} />
        <Row>
          <Field label="Make" minWidth={140} value={form.name} onChangeText={set('name')} />
          <Field label="Model" minWidth={140} value={form.model} onChangeText={set('model')} autoCorrect={false} />
        </Row>
        <SelectField
          label="Category"
          value={form.category || null}
          groups={choices('Category', CATEGORY_CHOICES, form.category)}
          onChange={(v) => v && setForm({ ...form, category: v, aircraft_class: v === form.category ? form.aircraft_class : '' })}
        />
        {classes ? (
          <SelectField label="Class" value={form.aircraft_class || null} groups={choices('Class', classes, form.aircraft_class)} onChange={(v) => v && set('aircraft_class')(v)} />
        ) : (
          <Field label="Class" value={form.aircraft_class} onChangeText={set('aircraft_class')} />
        )}
        <Row style={{ justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Body>Second engine</Body>
          </View>
          <Switch value={extras.twoEngines} onValueChange={(v) => setExtra({ twoEngines: v })} accessibilityLabel="Second engine" />
        </Row>

        {locations.length > 0 ? (
          <>
            <Heading>Schedule locations</Heading>
            <SelectField
              label="Primary location"
              value={extras.defaultLocation == null ? null : String(extras.defaultLocation)}
              groups={[{ title: 'Locations', options: locations.map((l) => ({ value: String(l.id), label: l.name })) }]}
              noneLabel="None"
              placeholder={extras.defaultLocation == null ? 'None' : 'Another location'}
              onChange={(v) => setExtra({ defaultLocation: v ? Number(v) : null })}
            />
            <Body muted>Also show on the schedule at:</Body>
            <Row>
              {locations.map((l) => {
                const on = extras.scheduleLocations.includes(l.id);
                return (
                  <Chip
                    key={l.id}
                    label={l.name}
                    selected={on}
                    onPress={() => setExtra({ scheduleLocations: on ? extras.scheduleLocations.filter((x) => x !== l.id) : [...extras.scheduleLocations, l.id] })}
                  />
                );
              })}
            </Row>
          </>
        ) : null}

        <Heading>Additional attributes</Heading>
        {extras.attributes.map((r, i) => {
          const change = (p: Partial<Attribute>) => setExtra({ attributes: extras.attributes.map((x, k) => (k === i ? { ...x, ...p } : x)) });
          return (
            <Row key={i} style={{ flexWrap: 'nowrap', alignItems: 'flex-end' }}>
              <Field label="Name" value={r.key} onChangeText={(v) => change({ key: v })} />
              <Field label="Value" value={r.value} onChangeText={(v) => change({ value: v })} />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${r.key || 'attribute'}`}
                hitSlop={8}
                onPress={() => setExtra({ attributes: extras.attributes.filter((_, k) => k !== i) })}
                style={styles.remove}>
                <Text style={{ fontSize: 20, color: c.danger }}>✕</Text>
              </Pressable>
            </Row>
          );
        })}
        <Button size="small" variant="secondary" title="Add attribute" onPress={() => setExtra({ attributes: [...extras.attributes, { key: '', value: '' }] })} />

        <Field
          label="Photo by web address (instead of a photo from this phone)"
          value={extras.image}
          onChangeText={(v) => setExtra({ image: v })}
          keyboardType="url"
          autoCapitalize="none"
          autoCorrect={false}
          editable={!photo}
          placeholder="https://"
        />
        <ErrorText>{error}</ErrorText>
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  // The limit is on the box: on the photo itself it narrows the width but keeps the full-width height.
  photoBox: { width: '100%', maxWidth: 480 },
  photo: { width: '100%', aspectRatio: 16 / 10, borderRadius: 14 },
  remove: { minWidth: 36, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
});
