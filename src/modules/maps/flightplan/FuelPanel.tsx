// Fuel & Weights panel (port of the website's flightplan/FuelWeightsSection): fuel on board, taxi,
// reserve rule and (Part 91) weights in; fuel log, fuel summary and weight ladder out.
// Maths in fuel.ts; inputs are saved in the flight plan (plan.fuel).
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { nmText, timeText } from '../aviation/navMath';
import { FUEL_TYPES, fuelInputsOf, fuelLog, fuelSummary, fuelWarnings, OPERATIONS, RESERVE_RULES, weightLadder, type FuelInputsRaw, type FuelTypeId, type OperationId, type ReserveRuleId } from './fuel';
import { COLORS, Empty, Note, NumInput, Row, SectionTitle, Segmented, TRow } from './PlannerBits';
import type { PanelProps } from './ProfilePanels';
import { lastFlightFuel } from './aircraft';
import type { SavedFlight } from './flightPlan';
import { WbLoadView, WbResultView } from './PlannerWeightBalance';
import { loadSavedFlights } from './store';
import { usePlannerWb } from './usePlannerAircraft';

export default function FuelPanel({ plan, waypoints, perf, profile, onChange }: PanelProps) {
  const raw = useMemo<FuelInputsRaw>(() => plan.fuel || {}, [plan.fuel]);
  const inputs = useMemo(() => fuelInputsOf(raw), [raw]);
  const set = (patch: FuelInputsRaw) => onChange({ fuel: { ...raw, ...patch } });
  const cruiseGph = perf.cruiseGph;
  const summary = useMemo(() => fuelSummary(profile, inputs, cruiseGph), [profile, inputs, cruiseGph]);
  const log = useMemo(() => fuelLog(profile, { names: waypoints.map((w) => w.ident), fobGal: inputs.fobGal, taxiGal: summary.taxi }), [profile, waypoints, inputs.fobGal, summary.taxi]);
  // A school aircraft picked in the plan brings its weight and balance profile.
  const ref = plan.aircraft.ref ?? null;
  const fuelGal = useMemo(() => ({ fob: inputs.fobGal, taxi: summary.taxi, trip: summary.trip }), [inputs.fobGal, summary.taxi, summary.trip]);
  const wb = usePlannerWb(ref, raw.wb, fuelGal);
  const wbReady = wb.status === 'ready';
  const weights = inputs.operation === 'part91' && !wbReady ? weightLadder(inputs, summary) : null;
  // The pilot enters FOB every flight; the last plan's landing fuel for this aircraft is only offered.
  const [saved, setSaved] = useState<SavedFlight[]>([]);
  useEffect(() => {
    let live = true;
    loadSavedFlights().then((l) => live && setSaved(l));
    return () => {
      live = false;
    };
  }, []);
  const lastFuel = useMemo(() => (inputs.fobGal == null ? lastFlightFuel(saved, plan) : null), [saved, plan, inputs.fobGal]);
  const warnings = fuelWarnings(log, summary, weights);

  // Fuel is typed and shown in the aircraft's unit (gal for avgas, lb for Jet A) and kept in gallons.
  const lbPerGal = inputs.lbPerGal;
  const inLb = inputs.unit === 'lb';
  const toUnit = (g: number | null | undefined) => (g == null || g === 0 ? null : inLb ? Math.round(g * lbPerGal) : Math.round(g * 10) / 10);
  const fromUnit = (v: number | null) => (v == null ? null : inLb ? v / lbPerGal : v);
  const fuelText = (g: number | null | undefined) => (g == null ? '–' : inLb ? `${Math.round(g * lbPerGal).toLocaleString('en-US')} lb` : `${g.toFixed(1)} gal`);
  const otherText = (g: number) => (inLb ? `${g.toFixed(1)} gal` : `${Math.round(g * lbPerGal).toLocaleString('en-US')} lb`);
  const fuelInput = (label: string, value: number | null | undefined, onSet: (g: number | null) => void) => (
    <NumInput label={label} value={toUnit(value)} onChange={(v) => onSet(fromUnit(v))} unit={inputs.unit} width={72} />
  );
  const rule = RESERVE_RULES[inputs.reserveRule];

  return (
    <View>
      <Row label="Operation">
        <Segmented<OperationId> value={inputs.operation} options={(Object.entries(OPERATIONS) as [OperationId, { label: string }][]).map(([k, v]) => [k, v.label])} onChange={(v) => set({ operation: v })} />
      </Row>
      <Row label="Fuel type">
        <Segmented<FuelTypeId> value={inputs.fuelType} options={(Object.entries(FUEL_TYPES) as [FuelTypeId, { label: string }][]).map(([k, v]) => [k, v.label])} onChange={(v) => set({ fuelType: v })} />
      </Row>
      <Row label="FOB">
        {fuelInput('Fuel on board at engine start', inputs.fobGal, (g) => set({ fobGal: g }))}
        <Text style={styles.hint}>usable max</Text>
        {fuelInput('Usable fuel capacity', inputs.capacityGal, (g) => set({ capacityGal: g }))}
      </Row>
      {lastFuel ? (
        <Pressable onPress={() => set({ fobGal: lastFuel.gal })} style={({ pressed }) => [styles.suggest, pressed && { opacity: 0.7 }]} accessibilityRole="button" accessibilityHint="Check the tanks: this is what the last plan expected, not a reading">
          <Text style={styles.suggestText}>
            Last plan in {lastFuel.registration}
            {lastFuel.name ? ` (${lastFuel.name})` : ''} planned to land with {fuelText(lastFuel.gal)}. <Text style={styles.suggestUse}>Use as FOB</Text>
          </Text>
        </Pressable>
      ) : null}
      <Row label="Taxi">
        <Segmented<'minutes' | 'amount'>
          value={inputs.taxiMode}
          options={[
            ['minutes', 'Minutes'],
            ['amount', 'Amount'],
          ]}
          onChange={(v) => set({ taxiMode: v })}
        />
        {inputs.taxiMode === 'minutes' ? (
          <>
            <NumInput label="Taxi and run-up minutes" value={raw.taxiMinutes ?? null} fallback={10} onChange={(v) => set({ taxiMinutes: v })} unit="min" width={52} />
            <NumInput label="Taxi fuel flow" value={raw.taxiGph ?? null} fallback={cruiseGph ? Math.round(cruiseGph * 5) / 10 : null} onChange={(v) => set({ taxiGph: v })} unit="gph" width={52} />
          </>
        ) : (
          fuelInput('Taxi and run-up fuel', inputs.taxiGal, (g) => set({ taxiGal: g }))
        )}
      </Row>
      <Row label="Reserve">
        <Segmented<ReserveRuleId> value={inputs.reserveRule} options={(Object.entries(RESERVE_RULES) as [ReserveRuleId, { label: string }][]).map(([k, v]) => [k, v.label])} onChange={(v) => set({ reserveRule: v })} />
        {inputs.reserveRule === 'company' ? <NumInput label="Company reserve minutes" value={inputs.companyMinutes} onChange={(v) => set({ companyMinutes: v })} unit="min" width={52} /> : null}
        {rule.alternate ? (
          <>
            <Text style={styles.hint}>alternate</Text>
            {fuelInput('Fuel to the alternate', inputs.alternateGal, (g) => set({ alternateGal: g }))}
          </>
        ) : null}
      </Row>
      <Note>{rule.note}. Fuel flows come from Profile.</Note>

      {ref?.kind === 'school' && !wbReady && wb.status !== 'none' ? (
        <Note tone={wb.status === 'error' ? 'bad' : undefined}>
          {wb.status === 'loading'
            ? `Loading ${ref.registration || 'the aircraft'}'s weight and balance…`
            : wb.status === 'noProfile'
              ? `${ref.registration || 'This aircraft'} has no weight and balance profile yet. An admin sets it up on the aircraft page.`
              : wb.error}
        </Note>
      ) : null}
      {wbReady ? (
        <WbLoadView wb={wb} load={raw.wb} onLoad={(next) => set({ wb: next })} />
      ) : inputs.operation === 'part91' ? (
        <>
          <SectionTitle>Weights (lb)</SectionTitle>
          <Row label="Aircraft">
            <NumInput label="Empty weight" value={inputs.emptyLb} onChange={(v) => set({ emptyLb: v })} unit="empty" width={64} />
            <NumInput label="Max takeoff weight" value={inputs.mtowLb} onChange={(v) => set({ mtowLb: v })} unit="MTOW" width={64} />
            <NumInput label="Max landing weight" value={inputs.mlwLb} onChange={(v) => set({ mlwLb: v })} unit="MLW" width={64} />
            <NumInput label="Max zero fuel weight" value={inputs.mzfwLb} onChange={(v) => set({ mzfwLb: v })} unit="MZFW" width={64} />
            <NumInput label="Max ramp weight" value={inputs.maxRampLb} onChange={(v) => set({ maxRampLb: v })} unit="ramp" width={64} />
          </Row>
          <Row label="This flight">
            <NumInput label="People on board" value={raw.peopleLb ?? null} onChange={(v) => set({ peopleLb: v })} unit="people" width={64} />
            <NumInput label="Baggage" value={raw.bagsLb ?? null} onChange={(v) => set({ bagsLb: v })} unit="bags" width={64} />
          </Row>
          <Note>Empty limits blank = not checked. CG stays in weight and balance.</Note>
        </>
      ) : ref?.kind === 'school' ? null : (
        <Note>{inputs.operation === 'school' ? 'Pick a school aircraft under Plan to work out weight and balance from its profile. Load sheets are still saved on the reservation.' : 'Part 135 weights (PTOW, GTOW, load manifest) will come from dispatch.'}</Note>
      )}

      {!profile ? (
        <Empty>{waypoints.length < 2 ? 'Add a departure and a destination first.' : 'Set a cruise altitude (Profile or Altitudes) to work out the fuel log.'}</Empty>
      ) : !(cruiseGph && cruiseGph > 0) ? (
        <Empty>Set the cruise fuel flow under Profile to work out fuel.</Empty>
      ) : (
        <>
          {warnings.map((w, i) => (
            <Text key={i} style={[styles.warn, w.level === 'red' ? styles.warnRed : styles.warnAmber]}>
              {w.text}
            </Text>
          ))}
          <TRow header flex={[1.3, 1, 1, 1, 1.6]} cells={['Fuel log', 'Dist', 'Time', 'Used', 'Remaining']} />
          {log.map((r, i) => (
            <TRow
              key={i}
              flex={[1.3, 1, 1, 1, 1.6]}
              bold={r.kind === 'toc' || r.kind === 'tod' || r.kind === 'landing'}
              color={r.kind === 'toc' || r.kind === 'tod' ? COLORS.sky : undefined}
              cells={[
                r.kind === 'start' ? `${r.label} (start)` : r.label,
                r.kind === 'start' ? '' : nmText(r.dist),
                r.kind === 'start' ? '' : timeText(r.minutes ?? NaN),
                fuelText(r.used),
                <View key="rem">
                  <Text style={[styles.val, r.remaining != null && r.remaining < 0 && { color: COLORS.red }]}>{fuelText(r.remaining)}</Text>
                  {r.remaining != null ? <Text style={styles.sub}>{otherText(r.remaining)}</Text> : null}
                </View>,
              ]}
            />
          ))}
          {inputs.fobGal == null ? <Note>Enter FOB to see fuel remaining at each point.</Note> : null}

          <SectionTitle>Summary</SectionTitle>
          <SumRow label="Taxi" value={fuelText(summary.taxi)} />
          <SumRow label="Trip" value={fuelText(summary.trip)} />
          {rule.alternate ? <SumRow label="Alternate" value={fuelText(summary.alternate)} /> : null}
          <SumRow label={`Reserve (${summary.reserveMinutes} min)`} value={fuelText(summary.reserve)} />
          <SumRow label="Required" value={fuelText(summary.required)} bold />
          <SumRow label="FOB" value={fuelText(summary.fob)} />
          <SumRow label="Extra" value={fuelText(summary.extra)} bold color={summary.extra != null && summary.extra < 0 ? COLORS.red : undefined} />
          {summary.enduranceMinutes != null ? <SumRow label="Left at landing" value={`${fuelText(summary.landing)} · ${summary.enduranceMinutes < 0 ? '–' : timeText(summary.enduranceMinutes)}`} /> : null}

          {weights ? (
            <>
              <TRow header flex={[2, 1, 1.6]} cells={['Weight', 'lb', 'Limit']} />
              {weights.map((w) => (
                <TRow
                  key={w.id}
                  flex={[2, 1, 1.6]}
                  cells={[
                    w.label,
                    <Text key="lb" style={[styles.val, { fontWeight: '700', color: w.status === 'red' ? COLORS.red : w.status === 'amber' ? COLORS.amber : COLORS.ink }]}>
                      {w.lb == null ? '–' : Math.round(w.lb).toLocaleString('en-US')}
                    </Text>,
                    <Text key="lim" style={styles.sub}>
                      {w.limit ? `${w.limitLabel} ${w.limit.toLocaleString('en-US')}` : '–'}
                    </Text>,
                  ]}
                />
              ))}
            </>
          ) : null}
          <Note>Compare the gauges with the fuel log at TOC. Planning reference only, not a dispatch release; climb, cruise and descent figures are approximate.</Note>
        </>
      )}
      {wbReady ? <WbResultView wb={wb} /> : null}
    </View>
  );
}

function SumRow({ label, value, bold, color }: { label: string; value: string; bold?: boolean; color?: string }) {
  return <TRow flex={[1.6, 1.4]} bold={bold} color={color} cells={[label, value]} />;
}

const styles = StyleSheet.create({
  hint: { fontSize: 12, color: COLORS.faint },
  val: { fontSize: 14, color: COLORS.ink, textAlign: 'right' },
  sub: { fontSize: 11, color: COLORS.faint, textAlign: 'right' },
  warn: { marginHorizontal: 12, marginTop: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, fontSize: 13, fontWeight: '600', overflow: 'hidden' },
  warnRed: { backgroundColor: '#fdecea', color: '#9f2a1d' },
  warnAmber: { backgroundColor: '#fff4e0', color: COLORS.amber },
  suggest: { marginHorizontal: 12, marginTop: 4, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, backgroundColor: '#eaf3fd', borderWidth: StyleSheet.hairlineWidth, borderColor: '#a9cdf3' },
  suggestText: { fontSize: 13, color: COLORS.sky },
  suggestUse: { fontWeight: '700', textDecorationLine: 'underline' },
});
