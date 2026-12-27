import { memo, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';

import { loadAirportIndex } from '../aviation/airportSearch';
import { nmText, timeText } from '../aviation/navMath';
import { insertWaypoint, moveWaypoint, newFlight, removeWaypoint, routeWordsOf, withFrom, withParsedRoute, withTo, type FlightPlanState, type Waypoint } from './flightPlan';
import { badLegsFrom, setBadLegs, setPreview } from './hints';
import { nearestLeg } from './mapEdit';
import { loadNavData } from './navData';
import type { PlanModel } from './planModel';
import { parseRouteSafe } from './routeParser';
import { useSuggestions, type Suggestion } from './useSuggestions';

export type DrawerTab = 'profile' | 'navlog' | null;

type Props = {
  plan: FlightPlanState;
  model: PlanModel;
  onChange: (next: FlightPlanState) => void;
  /** Waypoint picked in the strip: map taps insert after it. */
  selected: number | null;
  onSelect: (index: number | null) => void;
  drawer: DrawerTab;
  onDrawer: (tab: DrawerTab) => void;
  /** Open the full planner panel (aircraft, fuel, export, saved flights). */
  onEdit: () => void;
  onZoom: () => void;
  onClose: () => void;
  near?: [number, number];
};

const MAGENTA = '#a0169f';
const clock = (msFromNow: number) => {
  const d = new Date(Date.now() + msFromNow);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

/** Where a navaid or fix is added: before the destination, when the route ends at an airport. */
const beforeDestination = (wps: readonly Waypoint[]) => (wps.length > 1 && wps[wps.length - 1].type === 'airport' ? wps.length - 1 : wps.length);

/**
 * The route along the top of the map, like the website's top bar: From -> To (type a code from two
 * letters or the airport's name and pick it from the list), the points in between as chips, a box
 * to add more (the same list for airports, navaids and fixes; idents, airways and DCT can still be
 * typed), and distance / time / arrival / fuel / wind for the whole flight.
 * Tap a chip to pick it (map taps then insert after it) and move or remove it.
 */
export default memo(function RouteStrip({ plan, model, onChange, selected, onSelect, drawer, onDrawer, onEdit, onZoom, onClose, near }: Props) {
  const wps = plan.waypoints;
  // Phones: the buttons get their own row so the numbers aren't squeezed.
  const narrow = useWindowDimensions().width < 600;
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  // Which box is being typed in, and what is typed in From / To.
  const [field, setField] = useState<'from' | 'to' | 'add' | null>(null);
  const [endText, setEndText] = useState('');
  const first = wps[0] ?? null;
  const last = wps.length > 1 ? wps[wps.length - 1] : null;
  const anchor = field === 'to' ? first : field === 'add' ? (selected != null ? wps[selected] : (last ?? first)) : null;
  const suggestNear: [number, number] | null = anchor ? [anchor.lon, anchor.lat] : (near ?? null);
  const hits = useSuggestions(field === 'add' ? text : field ? endText : '', { airportsOnly: field === 'from' || field === 'to', near: suggestNear });
  const { result, profile } = model;
  const minutes = profile?.totals.minutes ?? result.totals.minutes;
  const fuel = profile?.totals.fuel ?? result.totals.fuel;
  // Average wind along the route: ground speed minus TAS, weighted by leg length.
  const tas = plan.aircraft.tas;
  const windLegs = result.legs.filter((l) => l.gs != null && l.wind);
  const windDist = windLegs.reduce((s, l) => s + l.dist, 0);
  const windComp = windDist > 0 && tas > 0 ? windLegs.reduce((s, l) => s + ((l.gs as number) - tas) * l.dist, 0) / windDist : null;

  // Where a single typed point goes: after the picked waypoint, into a leg it lies near
  // (within 30 nm), or at the end; but never past a destination airport unless it is an airport
  // itself. The preview on the map uses the same rule.
  const insertAt = (p: Waypoint | null): number => {
    if (selected != null) return selected + 1;
    if (p && wps.length > 1) {
      const leg = nearestLeg(plan, p.lon, p.lat);
      if (leg && leg.nm <= 30) return leg.index + 1;
    }
    return p?.type === 'airport' ? wps.length : beforeDestination(wps);
  };

  // Live preview while typing one waypoint.
  useEffect(() => {
    const word = text.trim();
    if (!word || /\s/.test(word)) {
      setPreview(null);
      return undefined;
    }
    let live = true;
    const timer = setTimeout(async () => {
      const [nav, airports] = await Promise.all([loadNavData().catch(() => null), loadAirportIndex().catch(() => null)]);
      if (!live) return;
      const anchor = selected != null ? wps[selected] : wps[wps.length - 1];
      const parsed = parseRouteSafe(word, { nav, airports, near: anchor ? [anchor.lon, anchor.lat] : near, user: wps.filter((w) => w.type === 'user') });
      const point = parsed.waypoints.length === 1 ? parsed.waypoints[0] : null;
      if (!point) {
        setPreview(null);
        return;
      }
      const at = insertAt(point);
      setPreview({ point, from: wps[at - 1] ?? null, to: wps[at] ?? null });
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, selected, wps]);
  useEffect(() => () => setPreview(null), []);

  const add = async () => {
    const extra = text.trim().toUpperCase();
    if (!extra) return;
    setBusy(true);
    setNote('');
    try {
      const [nav, airports] = await Promise.all([loadNavData().catch(() => null), loadAirportIndex().catch(() => null)]);
      const idents = routeWordsOf(wps);
      // One point: where the preview showed it. Several (an airway, a string): after the pick or at the end.
      const end = selected != null ? wps[selected] : wps[wps.length - 1];
      const single = !/\s/.test(extra) ? parseRouteSafe(extra, { nav, airports, near: end ? [end.lon, end.lat] : near, user: wps.filter((w) => w.type === 'user') }).waypoints : [];
      const at = single.length === 1 ? insertAt(single[0]) : selected != null ? selected + 1 : idents.length;
      const routeText = [...idents.slice(0, at), extra, ...idents.slice(at)].filter(Boolean).join(' ');
      const parsed = parseRouteSafe(routeText, { nav, airports, near, user: wps.filter((w) => w.type === 'user') });
      const bad = parsed.tokens.filter((t) => t.status === 'notfound' || t.status === 'airway-error');
      if (bad.length) setNote(bad.map((t) => `${t.text}: ${t.note || 'not found'}`).join(' · '));
      setBadLegs(routeText, badLegsFrom(parsed.tokens));
      onChange(withParsedRoute(plan, routeText, parsed.waypoints));
      setText('');
      setPreview(null);
      if (selected != null) onSelect(selected + 1);
    } finally {
      setBusy(false);
    }
  };

  // A point picked from the list.
  const pick = (h: Suggestion) => {
    if (field === 'from') onChange(withFrom(plan, h.wp));
    else if (field === 'to') onChange(withTo(plan, h.wp));
    else if (field === 'add') {
      const at = insertAt(h.wp);
      onChange(insertWaypoint(plan, at, h.wp));
      setText('');
      setPreview(null);
      if (selected != null) onSelect(selected + 1);
    }
    setEndText('');
    setField(null);
  };

  const endBox = (which: 'from' | 'to', wp: Waypoint | null) => {
    const typing = field === which;
    const disabled = which === 'to' && !first;
    if (!typing && wp) {
      return (
        <Pressable onPress={() => (setField(which), setEndText(''))} style={styles.end} accessibilityRole="button" accessibilityLabel={`${which === 'from' ? 'From' : 'To'} ${wp.ident}. Tap to change`}>
          <Text style={styles.endIdent}>{wp.ident}</Text>
          <Text style={styles.endName} numberOfLines={1}>
            {wp.name}
          </Text>
        </Pressable>
      );
    }
    return (
      <View style={[styles.end, styles.endEdit, disabled && { opacity: 0.45 }]}>
        <TextInput
          value={typing ? endText : ''}
          onChangeText={(t) => (setField(which), setEndText(t))}
          onFocus={() => setField(which)}
          onBlur={() => setTimeout(() => setField((f) => (f === which ? null : f)), 200)}
          autoFocus={typing}
          editable={!disabled}
          placeholder={which === 'from' ? 'From' : 'To'}
          placeholderTextColor="#8a94a3"
          autoCapitalize="characters"
          autoCorrect={false}
          spellCheck={false}
          autoComplete="off"
          textContentType="none"
          contextMenuHidden
          style={styles.endInput}
          accessibilityLabel={which === 'from' ? 'From airport: code or name' : 'To airport: code or name'}
        />
      </View>
    );
  };

  const stat = (label: string, value: string, color?: string) => (
    <View style={styles.stat} key={label}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, color ? { color } : null]}>{value}</Text>
    </View>
  );

  // New flight right on the strip, asking first when there is something to lose.
  const hasRoute = wps.length > 0 || Boolean(plan.route);
  const startNew = () => {
    const reset = () => {
      setText('');
      setEndText('');
      setField(null);
      setNote('');
      onSelect(null);
      onChange(newFlight(plan));
    };
    if (!hasRoute) return reset();
    Alert.alert('Start a new flight?', 'Clears the route, FOB and load. The aircraft and its numbers stay. Save this flight first to keep it.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'New flight', style: 'destructive', onPress: reset },
    ]);
  };

  const buttons = (
    <>
      <Pressable onPress={startNew} disabled={!hasRoute} style={[styles.seg, styles.newSeg, !hasRoute && styles.dim]} accessibilityRole="button" accessibilityLabel="New flight">
        <Text style={[styles.segText, styles.newSegText]}>New flight</Text>
      </Pressable>
      <Seg label="Zoom" onPress={onZoom} />
      <Seg label="Edit" onPress={onEdit} />
      <Seg label="Nav log" on={drawer === 'navlog'} onPress={() => onDrawer(drawer === 'navlog' ? null : 'navlog')} />
      <Seg label="Profile" on={drawer === 'profile'} onPress={() => onDrawer(drawer === 'profile' ? null : 'profile')} />
    </>
  );

  return (
    <View style={styles.bar}>
      <View style={styles.routeRow}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="handled">
          {endBox('from', first)}
          <Text style={styles.arrow}>→</Text>
          {endBox('to', last)}
          {wps.map((w, i) => {
            // From and To are the boxes above; the chips are the points in between.
            if (i === 0 || (last && i === wps.length - 1)) return null;
            const on = selected === i;
            return (
              <Pressable
                key={`${w.ident}-${i}`}
                onPress={() => onSelect(on ? null : i)}
                style={[styles.chip, on && styles.chipOn]}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`Waypoint ${i} ${w.ident}`}
              >
                <Text style={[styles.chipText, on && styles.chipTextOn]}>{w.ident}</Text>
              </Pressable>
            );
          })}
          <View style={styles.addBox}>
            <TextInput
              value={text}
              onChangeText={(t) => setText(t.toUpperCase())}
              onFocus={() => setField('add')}
              onBlur={() => setTimeout(() => setField((f) => (f === 'add' ? null : f)), 200)}
              onSubmitEditing={() => void add()}
              editable={Boolean(first && last)}
              placeholder={selected != null ? `Add after ${wps[selected]?.ident ?? ''}` : first && last ? 'Add waypoint or airway' : 'Set From and To first'}
              placeholderTextColor="#8a94a3"
              autoCapitalize="characters"
              autoCorrect={false}
              spellCheck={false}
              autoComplete="off"
              textContentType="none"
              returnKeyType="done"
              style={styles.addInput}
              accessibilityLabel="Add to route"
            />
            {busy ? <ActivityIndicator size="small" /> : null}
          </View>
        </ScrollView>
        <Pressable onPress={onClose} hitSlop={8} style={styles.close} accessibilityRole="button" accessibilityLabel="Close flight plan">
          <Text style={styles.closeText}>✕</Text>
        </Pressable>
      </View>

      {field && hits.length > 0 ? (
        <View style={styles.hits}>
          {hits.map((h) => (
            <Pressable key={h.key} onPress={() => pick(h)} style={({ pressed }) => [styles.hit, pressed && { backgroundColor: '#eef1f4' }]} accessibilityRole="button" accessibilityLabel={`${h.wp.ident} ${h.wp.name}`}>
              <Text style={styles.hitCode}>{h.wp.ident}</Text>
              <Text style={styles.hitName} numberOfLines={1}>
                {[h.wp.type === 'airport' ? 'Airport' : h.wp.type === 'navaid' ? h.wp.kind || 'Navaid' : 'Fix', h.wp.name].filter(Boolean).join(' · ')}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {selected != null && wps[selected] ? (
        <View style={styles.pickRow}>
          <Text style={styles.pickText} numberOfLines={1}>
            {wps[selected].ident}
            {wps[selected].name ? ` · ${wps[selected].name}` : ''} — tap the map to insert after it
          </Text>
          <Pressable onPress={() => (onChange(moveWaypoint(plan, selected, -1)), onSelect(Math.max(0, selected - 1)))} disabled={selected === 0} style={styles.pickBtn}>
            <Text style={[styles.pickBtnText, selected === 0 && styles.dim]}>◀ Move</Text>
          </Pressable>
          <Pressable onPress={() => (onChange(moveWaypoint(plan, selected, 1)), onSelect(Math.min(wps.length - 1, selected + 1)))} disabled={selected === wps.length - 1} style={styles.pickBtn}>
            <Text style={[styles.pickBtnText, selected === wps.length - 1 && styles.dim]}>Move ▶</Text>
          </Pressable>
          <Pressable onPress={() => (onChange(removeWaypoint(plan, selected)), onSelect(null))} style={styles.pickBtn}>
            <Text style={[styles.pickBtnText, { color: '#c0392b' }]}>Remove</Text>
          </Pressable>
          <Pressable onPress={() => onSelect(null)} style={styles.pickBtn}>
            <Text style={styles.pickBtnText}>Done</Text>
          </Pressable>
        </View>
      ) : null}
      {note ? <Text style={styles.note}>{note}</Text> : null}

      <View style={styles.statsRow}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.flex} contentContainerStyle={styles.statsScroll}>
        {stat('Dist', wps.length > 1 ? nmText(result.totals.dist) : '–')}
        {stat('ETE', minutes != null && wps.length > 1 ? timeText(minutes) : '–')}
        {stat('ETA', minutes != null && wps.length > 1 ? clock(minutes * 60000) : '–')}
        {stat('Fuel', fuel != null ? `${fuel.toFixed(1)} gal` : '–')}
        {stat('Wind', windComp == null ? (plan.cruiseAltFt ? '…' : 'Set alt') : Math.abs(windComp) < 0.5 ? 'Calm' : `${Math.round(Math.abs(windComp))} kt ${windComp < 0 ? 'head' : 'tail'}`, windComp == null ? undefined : windComp < -0.5 ? '#c0392b' : windComp > 0.5 ? '#1e8449' : undefined)}
        {stat('Alt', plan.cruiseAltFt ? `${plan.cruiseAltFt.toLocaleString('en-US')} ft` : '–')}
        </ScrollView>
        {narrow ? null : buttons}
      </View>
      {narrow ? <View style={styles.buttonsRow}>{buttons}</View> : null}
    </View>
  );
});

function Seg({ label, on, onPress }: { label: string; on?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.seg, on && styles.segOn]} accessibilityRole="button" accessibilityState={{ selected: !!on }}>
      <Text style={[styles.segText, on && styles.segTextOn]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bar: {
    backgroundColor: 'rgba(255,255,255,0.97)',
    borderRadius: 14,
    paddingVertical: 8,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  routeRow: { flexDirection: 'row', alignItems: 'center', paddingRight: 8 },
  chips: { paddingHorizontal: 10, gap: 6, alignItems: 'center' },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 9, backgroundColor: '#eef1f6', borderWidth: 1, borderColor: '#d9dee7' },
  chipEnd: { backgroundColor: '#f6e9f6', borderColor: '#e2bde2' },
  chipOn: { backgroundColor: MAGENTA, borderColor: MAGENTA },
  chipText: { fontSize: 15, fontWeight: '700', color: '#1a1f26', letterSpacing: 0.3 },
  chipTextOn: { color: '#fff' },
  end: { minWidth: 92, maxWidth: 190, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 9, backgroundColor: '#fbe9fb', borderWidth: 1, borderColor: '#efc6ef' },
  endEdit: { backgroundColor: '#fff', borderColor: '#d9dee7', justifyContent: 'center' },
  endIdent: { fontSize: 16, fontWeight: '800', color: '#1a1f26' },
  endName: { fontSize: 11, color: '#6b7480' },
  endInput: { minWidth: 110, fontSize: 16, fontWeight: '700', color: '#1a1f26', paddingVertical: 6 },
  arrow: { fontSize: 18, color: '#8a94a3', alignSelf: 'center' },
  hits: { marginTop: 6, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, borderColor: '#d9dee7', backgroundColor: '#fff', overflow: 'hidden' },
  hit: { flexDirection: 'row', alignItems: 'baseline', gap: 10, paddingHorizontal: 12, paddingVertical: 9, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#eef1f4' },
  hitCode: { fontSize: 15, fontWeight: '800', color: '#1a1f26', minWidth: 56 },
  hitName: { flex: 1, fontSize: 13, color: '#5b6573' },
  addBox: { flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 220, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 9, borderWidth: 1, borderColor: '#d9dee7', borderStyle: 'dashed' },
  addInput: { flex: 1, fontSize: 15, color: '#1a1f26', paddingVertical: 4 },
  close: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 18, backgroundColor: '#eef1f6' },
  closeText: { fontSize: 16, color: '#3a4250' },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingTop: 6 },
  pickText: { flex: 1, fontSize: 13, color: '#4a5260' },
  pickBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: '#f1f4f8' },
  pickBtnText: { fontSize: 14, fontWeight: '600', color: '#1976d2' },
  dim: { opacity: 0.35 },
  note: { fontSize: 12, color: '#b42318', paddingHorizontal: 12, paddingTop: 4 },
  statsScroll: { gap: 16, alignItems: 'center', paddingRight: 8 },
  statsRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingTop: 8, marginTop: 8, gap: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#e3e7ee' },
  stat: { minWidth: 56 },
  statLabel: { fontSize: 11, fontWeight: '600', color: '#7a8392', textTransform: 'uppercase', letterSpacing: 0.4 },
  statValue: { fontSize: 15, fontWeight: '700', color: '#1a1f26', fontVariant: ['tabular-nums'] },
  buttonsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, paddingHorizontal: 12, paddingTop: 8 },
  seg: { paddingHorizontal: 9, paddingVertical: 7, borderRadius: 8, backgroundColor: '#eef1f6' },
  segOn: { backgroundColor: '#1a1f26' },
  segText: { fontSize: 13, fontWeight: '600', color: '#1a1f26' },
  segTextOn: { color: '#fff' },
  newSeg: { backgroundColor: '#fdecec' },
  newSegText: { color: '#c0392b' },
});
