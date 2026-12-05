// Export: share the nav log and route files as text (RN Share sheet), open in ForeFlight, and the
// ICAO flight plan (items 7-19) with its checks. Nothing here files a plan: filing is not part of
// the app. For planning reference only.
import { useMemo, useState } from 'react';
import { Linking, Share, StyleSheet, Text, TextInput, View } from 'react-native';

import { foreflightLink, foreflightRoute, toGarminFpl, toGpx, toKml } from './formats';
import type { FlightPlanState, PlanResult } from './flightPlan';
import { buildIcaoFpl, fplFromPlan, validateIcaoPlan, type IcaoFields } from './icao';
import { navlogText } from './navlog';
import { useSpeedNotes } from './SpeedBriefing';
import { Button, COLORS, Empty, Note, NumInput, Row, SectionTitle, Segmented, cardStyle } from './PlannerBits';
import type { Perf, Profile } from './profile';
import { fuelInputsOf } from './fuel';

type Props = { plan: FlightPlanState; result: PlanResult; profile: Profile | null; perf: Perf };

const nextHourUtc = (): string => {
  const d = new Date(Math.ceil((Date.now() + 1) / 3600000) * 3600000);
  return `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)}`;
};
const parseUtc = (s: string): Date | null => {
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(s.trim())) return null;
  const d = new Date(`${s.trim().replace(' ', 'T')}:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
};

export default function ExportPanel({ plan, result, profile, perf }: Props) {
  const wps = plan.waypoints;
  const speedNotes = useSpeedNotes(wps, profile, perf);
  const name = [wps[0]?.ident, wps.at(-1)?.ident].filter(Boolean).join(' ') || 'Flight';
  const ffRoute = foreflightRoute(plan);
  const ffLink = useMemo(() => foreflightLink({ waypoints: wps, route: ffRoute, speedKt: plan.aircraft.tas, fuelGph: plan.aircraft.fuelBurnGph, altFt: plan.cruiseAltFt }), [wps, ffRoute, plan.aircraft.tas, plan.aircraft.fuelBurnGph, plan.cruiseAltFt]);
  const share = (title: string, message: string) => Share.share({ title, message }).catch(() => {});

  // ICAO details (kept while the panel is open).
  const [d, setD] = useState({ aircraftId: '', aircraftType: '', rules: 'V', wake: 'L', equipment: 'S', surveillance: 'C', eobt: nextHourUtc(), pob: null as number | null, enduranceMin: null as number | null, pic: '' });
  const fob = fuelInputsOf(plan.fuel).fobGal;
  const autoEndurance = fob && perf.cruiseGph ? Math.round((fob / perf.cruiseGph) * 60) : null;
  const eetMin = profile ? profile.totals.minutes : result.totals.minutes;
  const fields: IcaoFields = fplFromPlan(
    plan,
    { aircraftId: d.aircraftId, aircraftType: d.aircraftType, flightRules: d.rules, wake: d.wake, equipment: d.equipment, surveillance: d.surveillance, eobt: parseUtc(d.eobt), pob: d.pob, enduranceMin: d.enduranceMin ?? autoEndurance, pic: d.pic },
    { totals: { minutes: eetMin } },
  );
  const check = validateIcaoPlan(fields);
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => setD((x) => ({ ...x, [k]: v }));

  if (wps.length < 2) return <Empty>Add a departure and a destination to export the route.</Empty>;
  return (
    <View>
      <SectionTitle>Share</SectionTitle>
      <View style={styles.buttons}>
        <Button label="Nav log" onPress={() => share(`${name} nav log`, navlogText(result, { title: name, tas: plan.aircraft.tas, waypoints: wps, profile, speedNotes }))} />
        <Button label="Garmin .fpl" onPress={() => share(`${name}.fpl`, toGarminFpl(wps, { name }))} />
        <Button label="GPX" onPress={() => share(`${name}.gpx`, toGpx(wps, { name }))} />
        <Button label="KML" onPress={() => share(`${name}.kml`, toKml(wps, { name }))} />
        {ffLink ? <Button label="Open in ForeFlight" onPress={() => Linking.openURL(ffLink).catch(() => {})} /> : null}
      </View>
      <Note>{ffLink ? 'ForeFlight opens on iPhone and iPad when it is installed.' : 'ForeFlight finds points by name; use the .fpl file for routes with your own points.'} Files are shared as text: pick Files, Mail or Messages in the share sheet.</Note>

      <SectionTitle>ICAO flight plan</SectionTitle>
      <View style={cardStyle}>
        <Row label="Aircraft">
          <TextInput value={d.aircraftId} onChangeText={(t) => set('aircraftId', t.toUpperCase())} placeholder="N12345" placeholderTextColor="#b3bac4" autoCapitalize="characters" autoCorrect={false} style={[styles.input, { width: 92 }]} accessibilityLabel="Aircraft ID" />
          <TextInput value={d.aircraftType} onChangeText={(t) => set('aircraftType', t.toUpperCase())} placeholder="C172" placeholderTextColor="#b3bac4" autoCapitalize="characters" autoCorrect={false} style={[styles.input, { width: 72 }]} accessibilityLabel="Aircraft type" />
        </Row>
        <Row label="Rules">
          <Segmented value={d.rules} options={[['V', 'VFR'], ['I', 'IFR']]} onChange={(v) => set('rules', v)} />
          <Segmented value={d.wake} options={[['L', 'L'], ['M', 'M'], ['H', 'H']]} onChange={(v) => set('wake', v)} />
        </Row>
        <Row label="Equipment">
          <TextInput value={d.equipment} onChangeText={(t) => set('equipment', t.toUpperCase())} autoCapitalize="characters" autoCorrect={false} style={[styles.input, { width: 84 }]} accessibilityLabel="Equipment (10a)" />
          <TextInput value={d.surveillance} onChangeText={(t) => set('surveillance', t.toUpperCase())} autoCapitalize="characters" autoCorrect={false} style={[styles.input, { width: 56 }]} accessibilityLabel="Surveillance (10b)" />
        </Row>
        <Row label="EOBT (UTC)">
          <TextInput value={d.eobt} onChangeText={(t) => set('eobt', t)} placeholder="2026-12-04 15:30" placeholderTextColor="#b3bac4" autoCorrect={false} style={[styles.input, { width: 150 }]} accessibilityLabel="Off-blocks time in UTC" />
        </Row>
        <Row label="Endurance">
          <NumInput label="Endurance in minutes" value={d.enduranceMin} fallback={autoEndurance} onChange={(v) => set('enduranceMin', v)} unit="min" decimals={false} />
          <NumInput label="People on board" value={d.pob} onChange={(v) => set('pob', v)} unit="POB" decimals={false} width={52} />
        </Row>
        <Row label="Pilot">
          <TextInput value={d.pic} onChangeText={(t) => set('pic', t)} placeholder="Name" placeholderTextColor="#b3bac4" style={[styles.input, { width: 180 }]} accessibilityLabel="Pilot in command" />
        </Row>
        {check.errors.map((e) => (
          <Text key={e.field + e.message} style={styles.err}>
            {e.message}
          </Text>
        ))}
        {check.warnings.map((e) => (
          <Text key={e.field + e.message} style={styles.warn}>
            {e.message}
          </Text>
        ))}
        {check.errors.length === 0 ? (
          <>
            <Text style={styles.fpl}>{buildIcaoFpl(fields)}</Text>
            <View style={styles.buttons}>
              <Button label="Share ICAO FPL" tone="primary" onPress={() => share(`${name} ICAO FPL`, buildIcaoFpl(fields))} />
            </View>
          </>
        ) : null}
      </View>
      <Note>This writes the message text; it does not file it and does not decide if a flight is legal. Planning reference only.</Note>
    </View>
  );
}

const styles = StyleSheet.create({
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 12, paddingVertical: 6 },
  input: { backgroundColor: COLORS.box, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 7, fontSize: 15, color: COLORS.ink },
  err: { fontSize: 12, color: COLORS.red, paddingHorizontal: 12, paddingTop: 4 },
  warn: { fontSize: 12, color: COLORS.amber, paddingHorizontal: 12, paddingTop: 4 },
  fpl: { fontFamily: 'Menlo', fontSize: 12, color: COLORS.ink, padding: 12, lineHeight: 17 },
});
