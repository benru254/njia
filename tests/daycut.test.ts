import { describe, expect, it } from 'vitest';
import { EMPTY_CUT, dayKey, nextMidnight, planDays } from '../src/core/daycut';

const at = (y: number, mo: number, d: number, h: number, mi = 0, s = 0) => new Date(y, mo - 1, d, h, mi, s).getTime();
/** Points every `stepS` seconds moving north by `mPerStep` metres. */
function run(t0: number, n: number, stepS: number, mPerStep: number, lat0 = -1.28) {
  return Array.from({ length: n }, (_, i) => ({ t: t0 + i * stepS * 1000, lat: lat0 + (i * mPerStep) / 111_320, lon: 36.82, acc: 5 }));
}

describe('day cutting', () => {
  it('works out days and midnights', () => {
    expect(dayKey(at(2026, 12, 9, 23, 59))).toBe('2026-12-09');
    expect(nextMidnight('2026-12-31')).toBe(at(2027, 1, 1, 0));
  });

  it('keeps a drive that crosses midnight in the old day until you stop 5 minutes', () => {
    const drive = run(at(2026, 12, 9, 22, 0), 4 * 360, 10, 100); // 4 hours driving, 36 km/h
    const last = drive[drive.length - 1];
    const stay = run(last.t + 10_000, 60, 10, 0, last.lat); // then 10 minutes still
    const { groups, state } = planDays(EMPTY_CUT, [...drive, ...stay]);
    expect(groups.length).toBe(2);
    expect(groups[0].day).toBe('2026-12-09');
    expect(groups[0].points.length).toBe(drive.length + 29); // the drive and the first 5 minutes of the stay
    expect(groups[1].newDay).toBe(true);
    expect(groups[1].day).toBe('2026-12-10');
    expect(state.day).toBe('2026-12-10');
  });

  it('does not cut a stop before midnight', () => {
    const still = run(at(2026, 12, 9, 20, 0), 360, 10, 0); // one hour still, before midnight
    expect(planDays(EMPTY_CUT, still).groups.length).toBe(1);
  });

  it('cuts after a long gap (phone off) past midnight', () => {
    const a = run(at(2026, 12, 9, 23, 0), 10, 10, 100);
    const b = run(at(2026, 12, 10, 7, 0), 10, 10, 100, -1.5);
    const { groups } = planDays(EMPTY_CUT, [...a, ...b]);
    expect(groups.map((g) => g.day)).toEqual(['2026-12-09', '2026-12-10']);
  });

  it('cuts at noon the next day at the latest', () => {
    const s = { day: '2026-12-09', anchor: null, lastT: at(2026, 12, 10, 11, 59, 50) };
    const p = run(at(2026, 12, 10, 12, 0, 0), 3, 10, 100);
    const { groups } = planDays(s, p);
    expect(groups[0].newDay).toBe(true);
  });

  it('continues the saved state between imports', () => {
    const pts = run(at(2026, 12, 9, 23, 58), 60, 10, 0); // still across midnight, imported in two halves
    const one = planDays(EMPTY_CUT, pts.slice(0, 20));
    const two = planDays(one.state, pts.slice(20));
    const all = planDays(EMPTY_CUT, pts);
    expect(one.groups.length + two.groups.length - 1).toBe(all.groups.length);
  });
});
