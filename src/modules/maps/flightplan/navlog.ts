// A plain-text navigation log from computePlan's result: one line per leg with true course,
// distance, ground speed, time and fuel. A missing value prints as "--", never a guess.
// Planning reference only.
import type { Leg, Totals } from './flightPlan';

const num = (v: number | null | undefined, w: number, d = 0): string => (v == null || !Number.isFinite(v) ? '--' : v.toFixed(d)).padStart(w);
const time = (min: number | null | undefined): string => {
  if (min == null || !Number.isFinite(min)) return '--:--';
  const m = Math.round(min); // 59.6 min is 1:00, not 0:60
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
};

type NavlogLeg = Pick<Leg, 'tc' | 'dist' | 'gs' | 'minutes' | 'fuel'> & { from?: string; to?: string };
type NavlogResult = { legs?: NavlogLeg[]; totals?: Partial<Totals> };

export function navlogText(result: NavlogResult | null | undefined, { title = '', tas = null }: { title?: string; tas?: number | null } = {}): string {
  const legs = result?.legs || [];
  const lines: string[] = [];
  if (title) lines.push(title);
  if (tas) lines.push(`TAS ${tas} kt`);
  lines.push('FROM    TO        TC   DIST   GS    TIME   FUEL');
  for (const l of legs) {
    lines.push(`${String(l.from || '').padEnd(7)} ${String(l.to || '').padEnd(7)} ${num(l.tc, 5)}° ${num(l.dist, 5, 1)} ${num(l.gs, 4)} ${time(l.minutes).padStart(7)} ${num(l.fuel, 6, 1)}`);
  }
  const t = result?.totals || {};
  lines.push(`TOTAL                  ${num(t.dist, 6, 1)}      ${time(t.minutes).padStart(7)} ${num(t.fuel, 6, 1)}`);
  lines.push('Planning reference only. Not for navigation.');
  return lines.join('\n') + '\n';
}
