/**
 * Moves GPS points from the native recorder's own file into the app's database.
 *
 * The recorder (modules/njia-tracker) writes every point to its own small file
 * the moment it arrives, even when the app is closed. When the app opens (and
 * every few seconds while it is open) this moves them here, into one recording
 * per day. A trip that crosses midnight stays whole: the new day's recording
 * starts only when you stop somewhere after midnight (src/core/daycut.ts).
 *
 * Safe to interrupt: each batch is saved here first, and only then removed from
 * the recorder's file. If the phone dies in between, the batch is imported again
 * with the same saved state, lands in the same recordings, and duplicates are
 * ignored (unique index on trip + time).
 */
import { tracker, BufferRow, NjiaTracker } from '../../modules/njia-tracker';
import { CutState, EMPTY_CUT, dayKey, planDays } from '../core/daycut';
import { getMeta, setMeta } from './db';
import { rebuildLegs } from './legs';
import {
  SavePoint,
  dayTrip,
  finishTrip,
  getActiveTripId,
  getTrip,
  insertPoints,
  openOtherTrips,
  setActiveTrip,
} from './trips';

export { dayKey };

const BATCH = 2000;
/** Old key (1.0.5 and older): id of the last imported point. Still written, for safety. */
const LAST_KEY = 'buffer_last_id';
/** Everything the importer needs to carry on exactly where it stopped, saved in one go. */
const STATE_KEY = 'import_state';

interface ImportState {
  lastId: number;
  tripId: number | null;
  cut: CutState;
}

const toPoint = (r: BufferRow): SavePoint => ({
  t: Math.round(r[1]),
  lat: r[2],
  lon: r[3],
  acc: r[4],
  alt: r[5],
  spd: r[6] != null && r[6] >= 0 ? r[6] : null,
  hdg: r[7] != null && r[7] >= 0 ? r[7] : null,
  src: r[8],
});

async function loadState(): Promise<ImportState> {
  const raw = await getMeta(STATE_KEY);
  if (raw) {
    try {
      const s = JSON.parse(raw) as ImportState;
      if (typeof s.lastId === 'number' && s.cut) return s;
    } catch {
      // fall through and rebuild it
    }
  }
  // First run of 1.0.6: carry on with the recording that was open.
  const lastId = Number(await getMeta(LAST_KEY)) || 0;
  const tripId = await getActiveTripId();
  const trip = tripId != null ? await getTrip(tripId) : null;
  if (!trip || trip.ended_at != null) return { lastId, tripId: null, cut: EMPTY_CUT };
  return {
    lastId,
    tripId: trip.id,
    cut: { day: trip.auto_day ?? dayKey(trip.started_at), anchor: null, lastT: trip.last_time },
  };
}

async function saveState(s: ImportState): Promise<void> {
  await setMeta(STATE_KEY, JSON.stringify(s));
  await setMeta(LAST_KEY, String(s.lastId));
  if (s.tripId != null) await setActiveTrip(s.tripId);
}

/** Forget the current recording: the next point starts a new one. Used when 1.0.5 Manual recordings are closed. */
export async function resetImportTrip(): Promise<void> {
  const s = await loadState();
  await saveState({ ...s, tripId: null, cut: EMPTY_CUT });
}

let running: Promise<number> | null = null;

/** Import everything waiting. Returns how many points were imported. Only one import runs at a time. */
export function importBuffer(onProgress?: (done: number) => void): Promise<number> {
  if (!NjiaTracker) return Promise.resolve(0);
  if (!running) {
    running = doImport(onProgress).finally(() => {
      running = null;
    });
  }
  return running;
}

async function doImport(onProgress?: (done: number) => void): Promise<number> {
  const t = tracker();
  let state = await loadState();
  if (state.lastId > 0) await t.deletePointsUpTo(state.lastId); // finish a clean-up an earlier crash interrupted
  let total = 0;

  for (;;) {
    const rows = await t.readPoints(state.lastId, BATCH);
    if (!rows.length) break;
    const pts = rows.map(toPoint).filter((p) => Number.isFinite(p.t));
    const plan = planDays(state.cut, pts);
    let tripId = state.tripId;
    for (const g of plan.groups) {
      if (g.newDay || tripId == null) tripId = (await dayTrip(g.day, g.points[0].t)).id;
      await insertPoints(tripId, g.points);
    }
    state = { lastId: rows[rows.length - 1][0], tripId, cut: plan.state };
    await saveState(state);
    await t.deletePointsUpTo(state.lastId);
    total += rows.length;
    onProgress?.(total);
    if (rows.length < BATCH) break;
  }

  await closeOtherTrips();
  return total;
}

/**
 * Close every recording that is no longer being recorded into (final totals,
 * cut into trips). The one being recorded into stays open.
 */
export async function closeOtherTrips(): Promise<void> {
  const state = await loadState();
  for (const trip of await openOtherTrips(state.tripId)) {
    const done = await finishTrip(trip.id);
    if (done) {
      try {
        await rebuildLegs(trip.id);
      } catch (err) {
        console.warn('[njia] could not work out trips:', err);
      }
    }
  }
}
