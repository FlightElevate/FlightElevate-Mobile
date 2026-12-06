// Weight and balance in the flight plan for a school aircraft with a published profile (port of the
// website's PlannerWeightBalance): the aircraft's own seats and baggage in, the server's calculation
// out. Fuel comes from the plan's FOB, taxi and trip fuel. Nothing is saved as a load sheet: that
// stays with the reservation.
import { StyleSheet, Text, View } from 'react-native';

import type { WbLoad } from './aircraft';
import { COLORS, Note, NumInput, Row, SectionTitle, Segmented, TRow } from './PlannerBits';
import type { PlannerWb, WbResult } from './usePlannerAircraft';

const n = (v: number | null | undefined, d = 1) => (v == null || !Number.isFinite(Number(v)) ? '–' : Number(v).toLocaleString('en-US', { maximumFractionDigits: d }));

export function WbLoadView({ wb, load = {}, onLoad }: { wb: PlannerWb; load?: WbLoad; onLoad: (next: WbLoad) => void }) {
  const revision = wb.revision!;
  const wu = revision.weight_unit;
  const envelopes = revision.envelopes || [];
  const envelopeKey = wb.body?.envelope_key ?? envelopes[0]?.key ?? '';
  const envelope = envelopes.find((e) => e.key === envelopeKey);
  const mustBeEmpty = new Set(envelope?.stations_must_be_empty || []);
  const stations = revision.stations.filter((st) => st.type !== 'fuel');
  const tanks = revision.stations.filter((st) => st.type === 'fuel');
  const limits = [
    ['Empty', revision.empty_weight],
    ['MTOW', revision.limits?.max_takeoff],
    ['MLW', revision.limits?.max_landing],
    ['MZFW', revision.limits?.max_zero_fuel],
    ['Ramp', revision.limits?.max_ramp],
  ] as const;
  const num = (v: unknown) => (v == null || String(v).trim() === '' || !Number.isFinite(Number(v)) ? null : Number(v));

  return (
    <View>
      <SectionTitle>{`Weight and balance (${wu})`}</SectionTitle>
      <Note>
        {limits
          .filter(([, v]) => v != null)
          .map(([k, v]) => `${k} ${n(v)}`)
          .join(' · ')}{' '}
        {wu} · from profile rev {revision.revision_no}
        {wb.cached ? ' (saved copy)' : ''}
      </Note>
      {revision.status !== 'verified' ? <Note tone="warn">Unverified profile: not checked against the aircraft's documents yet.</Note> : null}
      {envelopes.length > 1 ? (
        <Row label="Envelope">
          <Segmented<string> value={envelopeKey} options={envelopes.map((e) => [e.key, e.name] as [string, string])} onChange={(v) => onLoad({ ...load, envelopeKey: v })} />
        </Row>
      ) : null}
      {stations.map((st) => (
        <Row key={st.key} label={st.name}>
          <NumInput label={`${st.name} weight`} value={num(load.stations?.[st.key])} onChange={(v) => onLoad({ ...load, stations: { ...(load.stations || {}), [st.key]: v } })} unit={wu} width={64} />
          {mustBeEmpty.has(st.key) ? <Text style={s.warn}>must be empty</Text> : null}
          {st.max_weight != null ? <Text style={s.hint}>max {n(st.max_weight)}</Text> : null}
        </Row>
      ))}
      {tanks.map((t) => {
        const f = wb.body?.load.fuel[t.key];
        return (
          <Row key={t.key} label={t.name}>
            <Text style={s.val}>{f ? `${n(f.quantity)} ${revision.fuel?.unit || ''}` : '–'}</Text>
            <Text style={s.hint}>from FOB</Text>
          </Row>
        );
      })}
      <Note>Fuel is the FOB, taxi and trip fuel above. Planning aid: verify against the aircraft's approved documents.</Note>
    </View>
  );
}

const CONDITIONS: [string, string][] = [
  ['ramp', 'Ramp'],
  ['takeoff', 'Takeoff'],
  ['landing', 'Landing'],
  ['zero_fuel', 'Zero fuel'],
];
const WEIGHT_CODES = ['ramp_weight', 'takeoff_weight', 'landing_weight', 'zero_fuel_weight'];

export function WbResultView({ wb }: { wb: PlannerWb }) {
  if (wb.error) return <Note tone="bad">{wb.error}</Note>;
  const r: WbResult | null = wb.result;
  if (!r) return wb.calculating ? <Note>Calculating weight and balance…</Note> : null;
  const wu = r.units?.weight ?? '';
  const au = r.units?.arm ?? '';
  const checks = r.checks || [];
  const failed = checks.filter((c) => !c.passed);
  return (
    <View style={wb.calculating && { opacity: 0.6 }}>
      <SectionTitle>Weight and balance</SectionTitle>
      <View style={[s.banner, r.within_limits ? s.ok : s.bad]}>
        <Text style={[s.bannerText, { color: r.within_limits ? COLORS.green : COLORS.red }]}>
          {r.within_limits ? `Within limits: all ${checks.length} checks passed` : `NOT within limits: ${failed.length} ${failed.length === 1 ? 'check' : 'checks'} failed`}
        </Text>
        {failed.map((c, i) => (
          <Text key={i} style={s.fail}>
            {`${c.label}: ${n(c.actual, 2)} ${c.unit ?? ''}${c.limit != null ? ` (limit ${n(c.limit, 2)})` : ''}${c.code === 'cg_envelope' && c.forward_limit != null ? ` (limits ${n(c.forward_limit, 2)} to ${n(c.aft_limit, 2)})` : ''}`}
          </Text>
        ))}
      </View>
      <TRow header flex={[1.3, 1.2, 1.6]} cells={['', `Weight ${wu}`, `CG ${au}`]} />
      {CONDITIONS.map(([key, label]) => {
        const cond = r.conditions?.[key];
        const cg = checks.find((c) => c.code === 'cg_envelope' && c.condition === key);
        const wc = checks.find((c) => c.condition === key && WEIGHT_CODES.includes(c.code));
        return (
          <TRow
            key={key}
            flex={[1.3, 1.2, 1.6]}
            cells={[
              label,
              <View key="w">
                <Text style={[s.val, wc && !wc.passed && { color: COLORS.red }]}>{n(cond?.weight)}</Text>
                <Text style={s.sub}>{wc?.limit != null ? `max ${n(wc.limit)}` : 'no limit'}</Text>
              </View>,
              <View key="cg">
                <Text style={[s.val, cg && !cg.passed && { color: COLORS.red }]}>{n(cond?.cg, 2)}</Text>
                {cg ? <Text style={s.sub}>{cg.forward_limit != null ? `${n(cg.forward_limit, 2)} to ${n(cg.aft_limit, 2)}` : 'outside envelope'}</Text> : null}
              </View>,
            ]}
          />
        );
      })}
      <Note>Load sheets are saved on the reservation.</Note>
    </View>
  );
}

const s = StyleSheet.create({
  hint: { fontSize: 12, color: COLORS.faint },
  warn: { fontSize: 12, color: COLORS.amber },
  val: { fontSize: 14, color: COLORS.ink, textAlign: 'right', fontVariant: ['tabular-nums'] },
  sub: { fontSize: 11, color: COLORS.faint, textAlign: 'right' },
  banner: { marginHorizontal: 12, marginTop: 6, padding: 10, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth },
  ok: { backgroundColor: '#eaf6ee', borderColor: '#9fd3b0' },
  bad: { backgroundColor: '#fdecea', borderColor: '#f0a99f' },
  bannerText: { fontSize: 14, fontWeight: '700' },
  fail: { marginTop: 4, fontSize: 13, color: '#9f2a1d' },
});
