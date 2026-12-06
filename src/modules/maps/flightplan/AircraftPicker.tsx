// Which aircraft the plan is for: the school's aircraft and the pilot's own (cached on the phone).
// A school aircraft brings its weight and balance profile (Fuel & weights); the pilot's own fills
// cruise speed, fuel flow and usable fuel. Not in the list: the aircraft ID is typed.
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { aircraftPatch, pickKey } from './aircraft';
import type { FlightPlanState } from './flightPlan';
import { COLORS, Row } from './PlannerBits';
import { Select, type Item } from './ProcedurePicker';
import { useAircraftPicks } from './usePlannerAircraft';

export default function AircraftPicker({ plan, change }: { plan: FlightPlanState; change: (patch: Partial<FlightPlanState>) => void }) {
  const { school, personal, loading } = useAircraftPicks();
  const ref = plan.aircraft.ref ?? null;
  const all = [...school, ...personal];
  const current = pickKey(ref);
  const items: Item<string>[] = [
    ...school.map((a) => ({ key: pickKey(a), text: a.label, sub: 'School' })),
    ...personal.map((a) => ({ key: pickKey(a), text: a.label, sub: 'Mine' })),
  ];
  // A saved plan's aircraft may no longer be in the lists; still show it.
  if (ref && !items.some((it) => it.key === current)) items.unshift({ key: current, text: ref.label || ref.registration, sub: 'Saved' });

  const pick = (key: string | null) => {
    const found = all.find((a) => pickKey(a) === key) ?? null;
    change(aircraftPatch(plan, found));
  };
  const setTyped = (v: string) => change({ aircraft: { ...plan.aircraft, registration: v.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 10) } });

  return (
    <View>
      {items.length > 0 ? (
        <Select<string> label="Aircraft" items={items} value={current || null} onPick={pick} placeholder={loading ? 'Loading aircraft…' : 'Not in the list (type the ID)'} />
      ) : (
        <Text style={s.none}>{loading ? 'Loading aircraft…' : 'No saved aircraft. Add yours under Aircraft, or type the ID.'}</Text>
      )}
      {!ref ? (
        <Row label="Aircraft ID">
          <TextInput
            value={plan.aircraft.registration ?? ''}
            onChangeText={setTyped}
            placeholder="N12345"
            placeholderTextColor="#b3bac4"
            autoCapitalize="characters"
            autoCorrect={false}
            style={s.id}
            accessibilityLabel="Aircraft ID (registration)"
          />
        </Row>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  none: { marginHorizontal: 12, marginTop: 8, fontSize: 13, color: COLORS.faint },
  id: { minWidth: 110, borderWidth: StyleSheet.hairlineWidth, borderColor: COLORS.rule, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6, fontSize: 15, color: COLORS.ink, fontVariant: ['tabular-nums'] },
});
