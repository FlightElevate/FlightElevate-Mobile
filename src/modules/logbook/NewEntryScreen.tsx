import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';

import { aircraftLabel, listMyAircraft, listSchoolAircraft } from '@/modules/aircraft/api';
import { CATEGORIES, CATEGORY_OPTIONS, CLASSES, classFor, classOptions, type PilotAircraft, type SchoolAircraft } from '@/modules/aircraft/types';
import { useAuth } from '@/modules/auth/AuthContext';
import { ApiError, errorText } from '@/modules/core/api';
import { Banner, Body, Button, Chip, ErrorText, Field, Heading, Row, Screen, SelectField } from '@/modules/ui';

import { cachedEntries, createEntry, hours, updateEntry } from './api';
import { isImportDraft, sourceLabel } from './drafts';
import { enqueue, enqueueUpdate, getQueue, replaceQueuedEntry } from './offlineQueue';
import { APPROACH_TYPES, CLASS_HOURS_FIELD, COUNT_FIELDS, HOUR_KEYS, HOUR_SECTIONS, type LogbookEntry, type NewEntry } from './types';

type Pick = { kind: 'personal'; a: PilotAircraft } | { kind: 'school'; a: SchoolAircraft } | null;
const pickKey = (p: Pick) => (p ? `${p.kind}:${p.a.id}` : 'none');

const today = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const dec = (v: string) => {
  const n = parseFloat(v.replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 10) / 10 : 0;
};
const int = (v: string) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : 0;
};
const str = (v: number | string | null | undefined) => {
  const n = hours(v);
  return n ? String(n) : '';
};

/**
 * Log a flight, or edit one, in the pilot's own logbook. Times are typed in (no meters).
 *  - /log-flight                 new flight
 *  - /log-flight?id=123          edit a saved entry (offline: saved on the phone, sent later)
 *  - /log-flight?localId=...     edit a new flight that is still waiting to be sent
 * The aircraft comes from "My aircraft" or the school fleet, clearly labelled.
 */
export default function NewEntryScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const { id, localId } = useLocalSearchParams<{ id?: string; localId?: string }>();
  const editId = id ? Number(id) : null;
  const { user, refreshUser } = useAuth();

  const [mine, setMine] = useState<PilotAircraft[]>([]);
  const [school, setSchool] = useState<SchoolAircraft[]>([]);
  const [pick, setPick] = useState<Pick>(null);
  const [originalPick, setOriginalPick] = useState('none');
  /** Aircraft of the entry being edited when it is not in either list (e.g. a school you left). */
  const [keptAircraft, setKeptAircraft] = useState<string | null>(null);

  const [date, setDate] = useState(today());
  const [category, setCategory] = useState('Airplane');
  const [klass, setKlass] = useState('ASEL');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [via, setVia] = useState('');
  const [simType, setSimType] = useState('');
  const [total, setTotal] = useState('');
  /** Hour fields by key (HOUR_KEYS), as typed. */
  const [times, setTimes] = useState<Record<string, string>>({});
  /** Takeoffs and landings by key (COUNT_FIELDS). */
  const [counts, setCounts] = useState<Record<string, string>>({ landings_day: '1', takeoffs_day: '1' });
  const [approaches, setApproaches] = useState<string[]>([]);
  const [approachCount, setApproachCount] = useState('');
  const [notes, setNotes] = useState('');
  const setTime = (k: string, v: string) => setTimes((t) => ({ ...t, [k]: v }));
  const setCount = (k: string, v: string) => setCounts((t) => ({ ...t, [k]: v }));
  const toggleApproach = (t: string) =>
    setApproaches((list) => (list.includes(t) ? list.filter((x) => x !== t) : [...list, t]));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Set when editing an imported draft: where it came from. */
  const [draftSource, setDraftSource] = useState<string | null>(null);

  useEffect(() => {
    navigation.setOptions({ title: editId || localId ? 'Edit flight' : 'Log a flight' });
    void (async () => {
      const [m, s] = await Promise.all([listMyAircraft(), listSchoolAircraft(!!user?.organization_id)]);
      setMine(m.items);
      setSchool(s);

      /** The entry to edit: a saved one from the phone's backup, or an unsent new flight. */
      type Source = Omit<Partial<LogbookEntry>, 'aircraft_category' | 'aircraft_class'> & {
        aircraft_category?: string | null;
        aircraft_class?: string | null;
      };
      let src: Source | null = null;
      if (editId) {
        const saved = (await cachedEntries()).find((e) => e.id === editId) ?? null;
        if (saved && isImportDraft(saved)) setDraftSource(sourceLabel(saved.import_source));
        src = saved;
      }
      if (localId) {
        const q = (await getQueue()).find((x) => x.localId === localId);
        if (q && q.kind !== 'update') src = q.entry;
      }
      if (!src) return;

      setDate(String(src.flight_date ?? today()).slice(0, 10));
      if (src.aircraft_category) setCategory(src.aircraft_category);
      if (src.aircraft_class) setKlass(src.aircraft_class);
      setFrom(src.route_from ?? '');
      setTo(src.route_to ?? '');
      const any = src as Record<string, unknown>;
      setTotal(str(src.total_hours));
      setVia(String(any.route_via ?? ''));
      setSimType(String(any.simulator_device_type ?? ''));
      setTimes(Object.fromEntries(HOUR_KEYS.map((k) => [k, str(any[k] as number | string | null)])));
      setCounts(Object.fromEntries(COUNT_FIELDS.map(([k]) => [k, any[k] != null && Number(any[k]) > 0 ? String(any[k]) : ''])));
      const types = Array.isArray(any.approach_type) ? (any.approach_type as string[]) : any.approach_type ? [String(any.approach_type)] : [];
      setApproaches(types);
      setApproachCount(any.approach_count ? String(any.approach_count) : '');
      setNotes(src.notes ?? '');

      const p: Pick = src.pilot_aircraft_id
        ? (() => {
            const a = m.items.find((x) => x.id === src!.pilot_aircraft_id);
            return a ? { kind: 'personal' as const, a } : null;
          })()
        : src.aircraft_id
          ? (() => {
              const a = s.find((x) => x.id === src!.aircraft_id);
              return a ? { kind: 'school' as const, a } : null;
            })()
          : null;
      setPick(p);
      setOriginalPick(pickKey(p));
      if (!p && (src.aircraft_registration || src.aircraft_model)) {
        setKeptAircraft([src.aircraft_registration, src.aircraft_make, src.aircraft_model].filter(Boolean).join(' · '));
      }
    })();
  }, [editId, localId, navigation, user?.organization_id]);

  const choose = (p: Pick) => {
    setPick(p);
    setKeptAircraft(null);
    if (p?.kind === 'personal') {
      setCategory(p.a.aircraft_category);
      setKlass(p.a.aircraft_class);
    } else if (p?.kind === 'school') {
      if (p.a.category && (CATEGORIES as readonly string[]).includes(p.a.category)) setCategory(p.a.category);
      if (p.a.aircraft_class && (CLASSES as readonly string[]).includes(p.a.aircraft_class)) setKlass(p.a.aircraft_class);
    }
  };

  const build = (): NewEntry | null => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setError('Enter the date as YYYY-MM-DD.');
      return null;
    }
    const t = dec(total);
    if (t <= 0) {
      setError('Enter the total flight time.');
      return null;
    }
    const hoursOut = Object.fromEntries(HOUR_KEYS.map((k) => [k, dec(times[k] ?? '')]));
    for (const [k, label] of HOUR_SECTIONS.flatMap((x) => x.fields)) {
      if (hoursOut[k] > t + 0.001) {
        setError(`${label} can't be more than the total time.`);
        return null;
      }
    }
    // Like a paper logbook: if no category hours were typed, the total goes in the class column
    // (and Tailwheel/Turbine for a personal aircraft flagged that way).
    const categoryKeys = HOUR_SECTIONS[0].fields.map(([k]) => k);
    if (categoryKeys.every((k) => !hoursOut[k])) {
      const classField = CLASS_HOURS_FIELD[klass];
      if (classField) hoursOut[classField] = t;
      if (pick?.kind === 'personal') {
        if (pick.a.is_tailwheel) hoursOut.tailwheel_hours = t;
        if (pick.a.is_turbine) hoursOut.turbine_hours = t;
      }
    }
    const count = approaches.length > 0 ? Math.max(int(approachCount), approaches.length) : int(approachCount);
    const entry: NewEntry = {
      flight_date: date,
      aircraft_category: category,
      aircraft_class: klass,
      simulator_device_type: category === 'Simulator' ? simType.trim() || null : null,
      route_from: from.trim().toUpperCase() || null,
      route_to: to.trim().toUpperCase() || null,
      route_via: via.trim().toUpperCase() || null,
      total_hours: t,
      ...hoursOut,
      ...Object.fromEntries(COUNT_FIELDS.map(([k]) => [k, int(counts[k] ?? '')])),
      approach_type: approaches,
      approach_count: count,
      notes: notes.trim() || null,
    };
    // The aircraft is sent only when it changed, so an entry from a school the pilot has left
    // keeps its aircraft.
    const aircraftChanged = !editId || pickKey(pick) !== originalPick;
    if (aircraftChanged) {
      entry.aircraft_id = pick?.kind === 'school' ? pick.a.id : null;
      entry.pilot_aircraft_id = pick?.kind === 'personal' ? pick.a.id : null;
      if (pick?.kind === 'personal') {
        entry.aircraft_registration = pick.a.registration;
        entry.aircraft_make = pick.a.make;
        entry.aircraft_model = pick.a.model;
      } else if (pick?.kind === 'school') {
        entry.aircraft_registration = pick.a.registration;
        entry.aircraft_model = pick.a.model;
      }
      if (!editId && !pick) {
        delete entry.aircraft_id;
        delete entry.pilot_aircraft_id;
      }
    }
    return entry;
  };

  const save = async () => {
    setError(null);
    const entry = build();
    if (!entry) return;
    setSaving(true);
    try {
      if (localId) {
        // Still waiting to be sent: just change it on the phone.
        await replaceQueuedEntry(localId, entry);
        router.back();
        return;
      }
      if (editId) await updateEntry(editId, entry);
      else await createEntry(entry);
      await refreshUser();
      router.back();
    } catch (e) {
      if (e instanceof ApiError && e.isOffline) {
        if (editId) await enqueueUpdate(editId, entry, `${entry.flight_date} · ${entry.aircraft_registration ?? keptAircraft ?? 'Aircraft'}`);
        else await enqueue(entry);
        Alert.alert('Saved on this phone', 'It will be sent to your logbook when you are back online.');
        router.back();
      } else if (e instanceof ApiError && e.code === 'logbook_limit_reached') {
        setError(e.message);
        await refreshUser();
      } else {
        setError(errorText(e));
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen edgeToEdge actions={<Button title={editId || localId ? 'Save changes' : 'Save entry'} onPress={save} loading={saving} />}>
      {draftSource ? (
        <Banner>
          Imported draft from {draftSource}. Check it against your logbook and save any fixes, then tap Confirm on the
          Logbook. It doesn't count until it's confirmed.
        </Banner>
      ) : null}
      <Field label="Date" value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" />

      {keptAircraft ? <Body muted>Aircraft: {keptAircraft} (kept unless you pick another)</Body> : null}
      <SelectField
        label="Aircraft"
        placeholder="Choose an aircraft"
        value={pick ? pickKey(pick) : null}
        noneLabel="No aircraft"
        emptyText="No aircraft yet. Add your own in the Aircraft tab."
        groups={[
          {
            title: 'My aircraft',
            options: mine.map((a) => ({
              value: `personal:${a.id}`,
              label: aircraftLabel(a),
              detail: `${a.aircraft_category} · ${a.aircraft_class}`,
            })),
          },
          {
            title: `${user?.organization?.name ?? 'School'} fleet`,
            options: school.map((a) => ({ value: `school:${a.id}`, label: aircraftLabel(a), detail: 'Managed by your school' })),
          },
        ]}
        onChange={(v) => {
          if (!v) return choose(null);
          const [kind, rawId] = v.split(':');
          const id = Number(rawId);
          if (kind === 'personal') {
            const a = mine.find((x) => x.id === id);
            if (a) choose({ kind: 'personal', a });
          } else {
            const a = school.find((x) => x.id === id);
            if (a) choose({ kind: 'school', a });
          }
        }}
      />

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

      <Row>
        <Field label="From" value={from} onChangeText={setFrom} autoCapitalize="characters" placeholder="KPAO" />
        <Field label="Via" value={via} onChangeText={setVia} autoCapitalize="characters" />
        <Field label="To" value={to} onChangeText={setTo} autoCapitalize="characters" placeholder="KSQL" />
      </Row>
      {category === 'Simulator' ? (
        <Field label="Simulator type" value={simType} onChangeText={setSimType} placeholder="e.g. Redbird FMX" />
      ) : null}

      <Field
        label="Total flight time (block hours)"
        value={total}
        onChangeText={setTotal}
        keyboardType="decimal-pad"
        placeholder="1.2"
        hint="Leave category hours empty and the total goes in your class column."
      />

      <Heading>Takeoffs & landings</Heading>
      <Row>
        {COUNT_FIELDS.map(([k, label]) => (
          <Field key={k} minWidth={140} label={label} value={counts[k] ?? ''} onChangeText={(v) => setCount(k, v)} keyboardType="number-pad" />
        ))}
      </Row>

      {HOUR_SECTIONS.map((sec) => (
        <View key={sec.title} style={{ gap: 10 }}>
          <Heading>{sec.title}</Heading>
          <Row>
            {sec.fields.map(([k, label]) => (
              <Field key={k} minWidth={140} label={label} value={times[k] ?? ''} onChangeText={(v) => setTime(k, v)} keyboardType="decimal-pad" />
            ))}
          </Row>
        </View>
      ))}

      <Heading>Approaches</Heading>
      <Row>
        {APPROACH_TYPES.map((t) => (
          <Chip key={t} label={t} selected={approaches.includes(t)} onPress={() => toggleApproach(t)} />
        ))}
      </Row>
      <View style={{ maxWidth: 220 }}>
        <Field
          label="Number of approaches"
          value={approachCount}
          onChangeText={setApproachCount}
          keyboardType="number-pad"
          placeholder={approaches.length ? String(approaches.length) : '0'}
        />
      </View>

      <Field label="Remarks" value={notes} onChangeText={setNotes} multiline style={{ minHeight: 80, paddingTop: 10 }} />

      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
