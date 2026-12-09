/**
 * Where one day's recording ends and the next one begins.
 *
 * Njia keeps one recording per day, but a trip that crosses midnight is never
 * cut in the middle. After midnight, points keep going into the old day's
 * recording until one of these happens, and then the new day's recording starts:
 *
 *   - you stay within 50 m of one spot for 5 minutes or more (you arrived somewhere)
 *   - there is no point at all for 60 minutes (the phone was off or the recorder stopped)
 *   - it is 12:00 noon the day after (a safety limit, so a day never grows forever)
 *
 * Pure: no database, so it is tested in tests/daycut.test.ts.
 */
import { distanceM } from './geo';

export const CUT_STILL_MS = 5 * 60_000;
export const CUT_GAP_MS = 60 * 60_000;
export const CUT_HARD_MS = 12 * 3600_000;
export const STILL_RADIUS_M = 50;
export const STILL_MAX_ACC_M = 50;

export interface CutPoint {
  t: number;
  lat: number;
  lon: number;
  acc: number | null;
}

export interface CutState {
  /** Day of the recording points go into now ("2026-12-09"), or null if there is none yet. */
  day: string | null;
  /** Where you have been standing still since `t`, or null. */
  anchor: { lat: number; lon: number; t: number } | null;
  /** Time of the last point seen. */
  lastT: number | null;
}

export const EMPTY_CUT: CutState = { day: null, anchor: null, lastT: null };

const pad = (n: number) => (n < 10 ? '0' + n : '' + n);

/** Local calendar day of a time, e.g. "2026-11-25". */
export function dayKey(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local midnight at the end of a day ("2026-11-25" -> 2026-11-26 00:00). */
export function nextMidnight(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d + 1).getTime();
}

const goodFix = (p: CutPoint) => p.acc == null || p.acc <= STILL_MAX_ACC_M;

/** Should a new day's recording start with this point? */
export function shouldCut(s: CutState, p: CutPoint): boolean {
  if (s.day == null) return true;
  const midnight = nextMidnight(s.day);
  if (p.t < midnight) return false;
  if (p.t >= midnight + CUT_HARD_MS) return true;
  if (s.lastT != null && p.t - s.lastT >= CUT_GAP_MS) return true;
  if (s.anchor && goodFix(p) && distanceM(s.anchor.lat, s.anchor.lon, p.lat, p.lon) <= STILL_RADIUS_M) {
    return p.t - s.anchor.t >= CUT_STILL_MS;
  }
  return false;
}

/** The state after a point (`cut` = it started a new day's recording). */
export function advance(s: CutState, p: CutPoint, cut: boolean): CutState {
  let anchor = cut ? null : s.anchor;
  if (goodFix(p)) {
    if (!anchor || distanceM(anchor.lat, anchor.lon, p.lat, p.lon) > STILL_RADIUS_M) {
      anchor = { lat: p.lat, lon: p.lon, t: p.t };
    }
  }
  return { day: cut ? dayKey(p.t) : s.day, anchor, lastT: p.t };
}

export interface DayGroup<P extends CutPoint> {
  /** True: these points start a new day's recording. False: they go on the current one. */
  newDay: boolean;
  day: string;
  points: P[];
}

/** Split points (oldest first) into the current recording and new day recordings. */
export function planDays<P extends CutPoint>(start: CutState, pts: P[]): { groups: DayGroup<P>[]; state: CutState } {
  const groups: DayGroup<P>[] = [];
  let s = start;
  for (const p of pts) {
    const cut = shouldCut(s, p);
    s = advance(s, p, cut);
    const g = groups[groups.length - 1];
    if (cut || !g) groups.push({ newDay: cut, day: s.day!, points: [p] });
    else g.points.push(p);
  }
  return { groups, state: s };
}
