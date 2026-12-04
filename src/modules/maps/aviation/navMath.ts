// Planning maths for routes and the ruler. Great-circle, spherical earth,
// nautical miles. Courses are TRUE (no magnetic variation yet).
// For planning reference only. Not for navigation.

const RAD = Math.PI / 180;
const EARTH_NM = 3440.065;

// Great-circle distance in nautical miles.
export function distanceNm(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const a = Math.sin(((lat2 - lat1) * RAD) / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(((lon2 - lon1) * RAD) / 2) ** 2;
  return EARTH_NM * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
}

// Initial true course from point 1 to point 2, 0-359 degrees.
export function trueCourse(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const p1 = lat1 * RAD, p2 = lat2 * RAD, dl = (lon2 - lon1) * RAD;
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}

// "045°" style course, 360 for north as on charts.
export function courseText(deg: number): string {
  const n = Math.round(deg) % 360 || 360;
  return `${String(n).padStart(3, '0')}°`;
}

// Minutes as "45 min" or "2 h 05".
export function timeText(minutes: number): string {
  if (!Number.isFinite(minutes)) return '–';
  const m = Math.round(minutes);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}

export const nmText = (nm: number): string => `${nm < 10 ? nm.toFixed(1) : Math.round(nm).toLocaleString()} nm`;
