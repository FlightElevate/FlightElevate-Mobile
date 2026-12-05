// A plain-text navigation log from computePlan's result: one line per leg with true course,
// distance, ground speed, time and fuel. A missing value prints as "--", never a guess.
// Planning reference only.
import type { Leg, Totals, Waypoint } from './flightPlan';
import { limitText } from './procedures';
import type { Profile } from './profile';
import type { SpeedNote } from './speedRules';

const num = (v: number | null | undefined, w: number, d = 0): string => (v == null || !Number.isFinite(v) ? '--' : v.toFixed(d)).padStart(w);
const time = (min: number | null | undefined): string => {
  if (min == null || !Number.isFinite(min)) return '--:--';
  const m = Math.round(min); // 59.6 min is 1:00, not 0:60
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
};

type NavlogLeg = Pick<Leg, 'tc' | 'dist' | 'gs' | 'minutes' | 'fuel'> & { from?: string; to?: string };
type NavlogResult = { legs?: NavlogLeg[]; totals?: Partial<Totals> };

export function navlogText(
  result: NavlogResult | null | undefined,
  { title = '', tas = null, waypoints = null, profile = null, speedNotes = [] }: { title?: string; tas?: number | null; waypoints?: readonly Waypoint[] | null; profile?: Profile | null; speedNotes?: readonly SpeedNote[] } = {},
): string {
  const legs = result?.legs || [];
  const lines: string[] = [];
  if (title) lines.push(title);
  if (tas) lines.push(`TAS ${tas} kt`);
  const withLimits = Boolean(waypoints?.some((w) => w.lim));
  lines.push(`FROM    TO        TC   DIST   GS    TIME   FUEL${profile ? '    ALT' : ''}${withLimits ? '  LIMIT' : ''}`);
  legs.forEach((l, i) => {
    const alt = profile ? num(profile.pointAlt[i + 1], 7) : '';
    const lim = withLimits ? `  ${limitText(waypoints?.[i + 1]?.lim)}` : '';
    lines.push(`${String(l.from || '').padEnd(7)} ${String(l.to || '').padEnd(7)} ${num(l.tc, 5)}° ${num(l.dist, 5, 1)} ${num(l.gs, 4)} ${time(l.minutes).padStart(7)} ${num(l.fuel, 6, 1)}${alt}${lim}`.trimEnd());
  });
  const t = result?.totals || {};
  lines.push(`TOTAL                  ${num(t.dist, 6, 1)}      ${time(t.minutes).padStart(7)} ${num(t.fuel, 6, 1)}`);
  if (withLimits) {
    lines.push('LIMIT: +5000 at or above, -5000 at or below, 5000 at, 7000-5000 between; MAX 250K at or below, MIN 210K at or above.');
    const bad = (profile?.limits ?? []).filter((c) => !c.ok);
    for (const c of bad) lines.push(`CHECK ${c.ident}: ${c.note}`);
  }
  if (profile) lines.push('ALT: planned altitude at the fix, from the climb / descent rates.');
  for (const n of speedNotes) if (n.level !== 'tip') lines.push(`${n.level === 'warn' ? 'SPEED' : 'SPEED OK'}: ${n.text}`);
  lines.push('Planning reference only. Not for navigation.');
  return lines.join('\n') + '\n';
}
