// Departure and arrival procedures on the Plan tab, as on the website: runway, then SID / STAR
// and its transition, then the approach. SID / STAR go into the route text the usual way
// (RW05R.MAREO1.KLYNE after the departure, HAGAL.GIIBS4.RW23R before the destination); the
// approach is kept with the plan and ends the route at the runway, missed approach dashed.
import { memo, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { loadAirportIndex } from '../aviation/airportSearch';
import { withApproachPoints, withParsedRoute, type FlightPlanState, type PlanApproach } from './flightPlan';
import { usDataOffNote } from '../countries';
import { loadNavData } from './navData';
import { COLORS, cardStyle, SectionTitle } from './PlannerBits';
import { approachOptions, approachPoints, procedureOptions, runwaysOf, type AirportProcedures } from './procedures';
import { useAirportProcedures } from './procSync';
import { parseRouteSafe } from './routeParser';

type Kind = 'sid' | 'star';
type Props = { plan: FlightPlanState; onChange: (next: FlightPlanState) => void };

const words = (route: string) => route.split(/\s+/).filter(Boolean);

/** Index of the route word holding this airport's SID / STAR, or -1. */
function procIndex(route: string, kind: Kind, procs: AirportProcedures | null | undefined): number {
  const list = kind === 'sid' ? procs?.sids : procs?.stars;
  const w = words(route);
  return w.findIndex((x, i) => i > 0 && i < w.length - 1 && x.split('.').some((p) => list?.[p]));
}

function current(route: string, kind: Kind, procs: AirportProcedures | null | undefined): { id: string; transition: string | null } | null {
  const i = procIndex(route, kind, procs);
  if (i < 0) return null;
  const list = kind === 'sid' ? procs?.sids : procs?.stars;
  const parts = words(route)[i].split('.');
  const id = parts.find((p) => list?.[p]) as string;
  return { id, transition: parts.find((p) => p !== id && !/^RW\d/.test(p)) || null };
}

export type Item<T> = { key: T; text: string; sub?: string };

/** A dropdown: the field shows the choice; tapping opens the list (with "None" to clear). */
export function Select<T extends string>({ items, value, onPick, label, dim, placeholder = 'None' }: { items: Item<T>[]; value: T | null; onPick: (v: T | null) => void; label: string; dim?: (k: T) => boolean; placeholder?: string }) {
  const [open, setOpen] = useState(false);
  if (!items.length) return null;
  const cur = items.find((it) => it.key === value) ?? null;
  const pick = (v: T | null) => {
    setOpen(false);
    if (v !== value) onPick(v);
  };
  return (
    <View style={s.row}>
      <Text style={s.rowLabel}>{label}</Text>
      <Pressable
        onPress={() => setOpen(true)}
        style={({ pressed }) => [s.field, pressed && s.fieldPressed]}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${cur ? cur.text : placeholder}. Tap to choose`}
      >
        <Text style={[s.fieldText, !cur && s.fieldEmpty]} numberOfLines={1}>
          {cur ? cur.text : placeholder}
          {cur?.sub ? <Text style={s.fieldSub}>{`  ${cur.sub}`}</Text> : null}
        </Text>
        <Text style={s.caret}>▾</Text>
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)} supportedOrientations={['portrait', 'landscape']}>
        <Pressable style={s.backdrop} onPress={() => setOpen(false)} accessibilityLabel="Close list">
          <Pressable style={s.sheet} onPress={() => {}}>
            <Text style={s.sheetTitle}>{label}</Text>
            <ScrollView keyboardShouldPersistTaps="handled">
              <Option text={placeholder} on={value === null} onPress={() => pick(null)} muted />
              {items.map((it) => (
                <Option key={it.key} text={it.text} sub={it.sub} on={it.key === value} dim={dim?.(it.key)} onPress={() => pick(it.key)} />
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

function Option({ text, sub, on, dim, muted, onPress }: { text: string; sub?: string; on: boolean; dim?: boolean; muted?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.opt, on && s.optOn, pressed && s.fieldPressed]} accessibilityRole="button" accessibilityState={{ selected: on }}>
      <Text style={[s.optText, muted && s.fieldEmpty, dim && s.optDim, on && s.optTextOn]}>{text}</Text>
      {sub ? <Text style={[s.optSub, dim && s.optDim]}>{sub}</Text> : null}
      {on ? <Text style={s.check}>✓</Text> : null}
    </Pressable>
  );
}

export default memo(function ProcedurePicker({ plan, onChange }: Props) {
  const wps = plan.waypoints;
  const first = wps[0];
  const last = wps.length > 1 ? wps[wps.length - 1] : null;
  const dep = useAirportProcedures(first?.type === 'airport' ? first.ident : null);
  const arr = useAirportProcedures(last?.type === 'airport' ? last.ident : null);
  const [busy, setBusy] = useState(false);

  const depRwy = plan.departureRunway ?? null;
  const arrRwy = plan.arrivalRunway ?? null;
  const sid = current(plan.route, 'sid', dep);
  const star = current(plan.route, 'star', arr);
  const sids = useMemo(() => procedureOptions(dep ?? null, 'sid', depRwy), [dep, depRwy]);
  const stars = useMemo(() => procedureOptions(arr ?? null, 'star', arrRwy), [arr, arrRwy]);
  const apps = useMemo(() => approachOptions(arr ?? null, arrRwy), [arr, arrRwy]);
  const app = plan.approach && plan.approach.airport === last?.ident ? plan.approach : null;

  // New route text -> parsed with the procedures -> plan (keeps the approach when it still fits).
  const apply = async (route: string, patch: Partial<FlightPlanState>) => {
    setBusy(true);
    try {
      const [nav, airports] = await Promise.all([loadNavData().catch(() => null), loadAirportIndex().catch(() => null)]);
      const base = { ...plan, ...patch };
      const parsed = parseRouteSafe(route, {
        nav,
        airports,
        user: plan.waypoints.filter((w) => w.type === 'user'),
        procs: { dep: dep ?? null, arr: arr ?? null, depRunway: base.departureRunway ?? null, arrRunway: base.arrivalRunway ?? null },
      });
      onChange(withParsedRoute(base, route, parsed.waypoints));
    } finally {
      setBusy(false);
    }
  };

  const tokenFor = (kind: Kind, id: string, transition: string | null, rwy: string | null) =>
    kind === 'sid' ? [rwy ? `RW${rwy}` : null, id, transition].filter(Boolean).join('.') : [transition, id, rwy ? `RW${rwy}` : null].filter(Boolean).join('.');

  const setProc = (kind: Kind, id: string | null, transition: string | null, patch: Partial<FlightPlanState> = {}) => {
    const procs = kind === 'sid' ? dep : arr;
    const w = words(plan.route);
    const i = procIndex(plan.route, kind, procs);
    if (i >= 0) w.splice(i, 1);
    if (id) {
      const rwy = kind === 'sid' ? (patch.departureRunway !== undefined ? patch.departureRunway : depRwy) : patch.arrivalRunway !== undefined ? patch.arrivalRunway : arrRwy;
      const token = tokenFor(kind, id, transition, rwy ?? null);
      if (kind === 'sid') w.splice(Math.min(1, w.length), 0, token);
      else w.splice(Math.max(1, w.length - 1), 0, token);
    }
    apply(w.join(' '), patch);
  };

  const setRunway = (kind: Kind, rwy: string | null) => {
    const patch: Partial<FlightPlanState> = kind === 'sid' ? { departureRunway: rwy } : { arrivalRunway: rwy };
    // An approach to another runway no longer fits.
    if (kind === 'star' && app?.runway && rwy && app.runway !== rwy) patch.approach = null;
    const cur = kind === 'sid' ? sid : star;
    if (cur) setProc(kind, cur.id, cur.transition, patch);
    else onChange(patch.approach === null ? { ...plan, ...patch, waypoints: withApproachPoints(plan.waypoints, null) } : { ...plan, ...patch });
  };

  const setApproach = (id: string | null, transition: string | null = null) => {
    if (!id || !arr || !last) {
      onChange({ ...plan, approach: null, waypoints: withApproachPoints(plan.waypoints, null) });
      return;
    }
    const a = approachPoints(arr, id, transition);
    if (!a) return;
    const approach: PlanApproach = { airport: last.ident, id, name: a.name, transition, runway: a.runway, points: a.points, missed: a.missed };
    const runway = a.runway && !arrRwy ? { arrivalRunway: a.runway } : {};
    onChange({ ...plan, ...runway, approach, waypoints: withApproachPoints(plan.waypoints, approach) });
  };

  if (!first || first.type !== 'airport') return null;
  const loading = dep === undefined || (last?.type === 'airport' && arr === undefined);
  const none = !loading && !dep && !arr;

  const depRunways = runwaysOf(dep ?? null);
  const arrRunways = runwaysOf(arr ?? null);
  const sidOpt = sid ? sids.find((o) => o.id === sid.id) : null;
  const starOpt = star ? stars.find((o) => o.id === star.id) : null;
  const appOpt = app ? apps.find((o) => o.id === app.id) : null;
  const tok = plan.route && sid ? words(plan.route)[procIndex(plan.route, 'sid', dep)] : null;

  return (
    <View>
      <SectionTitle>Procedures</SectionTitle>
      <View style={cardStyle}>
        {loading ? (
          <View style={s.loading}>
            <ActivityIndicator size="small" />
            <Text style={s.note}>Loading SIDs, STARs and approaches…</Text>
          </View>
        ) : null}
        {none ? <Text style={s.note}>{usDataOffNote() || 'No published procedures for these airports (FAA data covers US airports).'}</Text> : null}

        {dep ? (
          <View style={s.block}>
            <Text style={s.head}>
              Departure {dep.ident}
              {busy ? '  …' : ''}
            </Text>
            <Select label="Runway" items={depRunways.map((r) => ({ key: r, text: r }))} value={depRwy} onPick={(r) => setRunway('sid', r)} />
            {sids.length ? (
              <Select
                label="SID"
                items={sids.map((o) => ({ key: o.id, text: o.id, sub: [o.rnav ? 'RNAV' : null, depRwy && !o.fitsRunway ? 'other runways' : null].filter(Boolean).join(' · ') || undefined }))}
                value={sid?.id ?? null}
                dim={(k) => !sids.find((o) => o.id === k)?.fitsRunway}
                onPick={(id) => setProc('sid', id, null)}
              />
            ) : (
              <Text style={s.note}>No SIDs published for {dep.ident}.</Text>
            )}
            {sidOpt?.transitions.length ? (
              <Select label="Transition" items={sidOpt.transitions.map((t) => ({ key: t, text: t }))} value={sid?.transition ?? null} onPick={(t) => setProc('sid', sidOpt.id, t)} />
            ) : null}
            {sidOpt && !depRwy && sidOpt.runways.length ? <Text style={s.warn}>Pick a runway to join {sidOpt.id} to the runway.</Text> : null}
            {tok ? <Text style={s.token}>{tok}</Text> : null}
          </View>
        ) : null}

        {arr ? (
          <View style={[s.block, dep ? s.blockRule : null]}>
            <Text style={s.head}>Arrival {arr.ident}</Text>
            <Select label="Runway" items={arrRunways.map((r) => ({ key: r, text: r }))} value={arrRwy} onPick={(r) => setRunway('star', r)} />
            {stars.length ? (
              <Select
                label="STAR"
                items={stars.map((o) => ({ key: o.id, text: o.id, sub: [o.rnav ? 'RNAV' : null, arrRwy && !o.fitsRunway ? 'other runways' : null].filter(Boolean).join(' · ') || undefined }))}
                value={star?.id ?? null}
                dim={(k) => !stars.find((o) => o.id === k)?.fitsRunway}
                onPick={(id) => setProc('star', id, null)}
              />
            ) : (
              <Text style={s.note}>No STARs published for {arr.ident}.</Text>
            )}
            {starOpt?.transitions.length ? (
              <Select label="Transition" items={starOpt.transitions.map((t) => ({ key: t, text: t }))} value={star?.transition ?? null} onPick={(t) => setProc('star', starOpt.id, t)} />
            ) : null}
            {starOpt && !arrRwy && starOpt.runways.length ? <Text style={s.warn}>Pick a runway to join {starOpt.id} to the runway.</Text> : null}
            {apps.length ? (
              <Select label="Approach" items={apps.map((o) => ({ key: o.id, text: o.name.replace(/^(RNAV \(GPS\)|RNAV \(RNP\))/, 'RNAV') }))} value={app?.id ?? null} onPick={(id) => setApproach(id)} />
            ) : null}
            {appOpt?.transitions.length ? (
              <Select label="Via" placeholder="Vectors" items={appOpt.transitions.map((t) => ({ key: t, text: t }))} value={app?.transition ?? null} onPick={(t) => setApproach(appOpt.id, t || null)} />
            ) : null}
            {app ? <Text style={s.note}>{app.name}: the route ends at the runway. Missed approach drawn dashed. Arcs are drawn approximately.</Text> : null}
          </View>
        ) : null}
        <Text style={s.foot}>FAA procedure data, planning reference only. Fly the current published chart.</Text>
      </View>
    </View>
  );
});

const s = StyleSheet.create({
  block: { paddingVertical: 6 },
  blockRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: COLORS.line },
  head: { fontSize: 13, fontWeight: '700', color: COLORS.ink, paddingHorizontal: 12, paddingTop: 4, paddingBottom: 2 },
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: 12, paddingVertical: 4 },
  rowLabel: { width: 74, fontSize: 11, fontWeight: '700', color: COLORS.muted, textTransform: 'uppercase' },
  field: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 12,
    paddingHorizontal: 12,
    minHeight: 40,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.line,
    backgroundColor: COLORS.box,
  },
  fieldPressed: { opacity: 0.6 },
  fieldText: { flex: 1, fontSize: 15, fontWeight: '600', color: COLORS.ink },
  fieldEmpty: { color: COLORS.muted, fontWeight: '400' },
  fieldSub: { fontSize: 11, fontWeight: '700', color: COLORS.muted },
  caret: { fontSize: 14, color: COLORS.muted, marginLeft: 6 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center', padding: 20 },
  sheet: { width: '100%', maxWidth: 380, maxHeight: '80%', backgroundColor: '#fff', borderRadius: 14, paddingVertical: 8, overflow: 'hidden' },
  sheetTitle: { fontSize: 13, fontWeight: '700', color: COLORS.muted, textTransform: 'uppercase', paddingHorizontal: 16, paddingVertical: 8 },
  opt: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 46, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: COLORS.line, gap: 8 },
  optOn: { backgroundColor: '#fbf0fb' },
  optText: { fontSize: 16, fontWeight: '600', color: COLORS.ink },
  optTextOn: { color: COLORS.route },
  optSub: { flex: 1, fontSize: 12, color: COLORS.muted },
  optDim: { opacity: 0.5 },
  check: { marginLeft: 'auto', fontSize: 16, fontWeight: '700', color: COLORS.route },
  note: { fontSize: 12, color: COLORS.muted, paddingHorizontal: 12, paddingVertical: 4, lineHeight: 17 },
  warn: { fontSize: 12, color: COLORS.amber, paddingHorizontal: 12, paddingVertical: 2 },
  token: { fontSize: 12, fontWeight: '700', color: COLORS.route, paddingHorizontal: 12, paddingTop: 2 },
  loading: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingTop: 8 },
  foot: { fontSize: 11, color: COLORS.faint, paddingHorizontal: 12, paddingBottom: 8, paddingTop: 2 },
});
