/**
 * Keeps the recorder running.
 *
 * Njia records all the time. The recording itself is done by the native
 * recorder (modules/njia-tracker), which runs without the app screen, starts
 * again by itself after a restart, a dead battery or when you start moving, and
 * saves every point to its own file. This file starts it, pauses it (Setup),
 * and moves its points into one recording per day (src/data/importer.ts).
 */
import * as Location from 'expo-location';
import { tracker, NjiaTracker } from '../../modules/njia-tracker';
import { getMeta, setMeta } from '../data/db';
import { closeOtherTrips, importBuffer, resetImportTrip } from '../data/importer';
import { rebuildLegs } from '../data/legs';
import { isPaused, markAlwaysMigrated, needsAlwaysMigration, setPaused } from '../data/mode';
import { clearActiveTrip, finishTrip, getActiveTripId, getTrip } from '../data/trips';
import { LOCATION_TASK } from './task';

export const INTERVAL_CHOICES = [
  { seconds: 1, label: 'Every 1 second', hint: 'Most detail.' },
  { seconds: 3, label: 'Every 3 seconds', hint: 'Recommended. Smooth path.' },
  { seconds: 5, label: 'Every 5 seconds', hint: 'Good for driving.' },
  { seconds: 10, label: 'Every 10 seconds', hint: 'Less detail on corners.' },
];
const DEFAULT_INTERVAL_S = 3;
const INTERVAL_KEY = 'interval_s';

export async function getIntervalS(): Promise<number> {
  const v = Number(await getMeta(INTERVAL_KEY));
  return INTERVAL_CHOICES.some((c) => c.seconds === v) ? v : DEFAULT_INTERVAL_S;
}
export async function setIntervalS(seconds: number): Promise<void> {
  await setMeta(INTERVAL_KEY, String(seconds));
  await applySettings();
}

/** Send the current settings to the recorder. Applies at once if it is running. */
export async function applySettings(): Promise<void> {
  if (!NjiaTracker) return;
  NjiaTracker.configure({ intervalMs: (await getIntervalS()) * 1000 });
  if (NjiaTracker.getStatus().running) NjiaTracker.start('settings changed');
}

export async function hasBackgroundPermission(): Promise<boolean> {
  try {
    return (await Location.getBackgroundPermissionsAsync()).granted;
  } catch {
    return false;
  }
}

/**
 * Start the recorder. Only location permission is a must; everything else that
 * is missing (Allow all the time, battery limits, Physical activity) shows as a
 * red step in Setup but does not stop recording now.
 */
export async function startRecorder(why: string): Promise<void> {
  const perm = await Location.getForegroundPermissionsAsync();
  if (!perm.granted) {
    throw new Error('Njia needs the Location permission to record where you go. Tap "Start recording" or open Setup to allow it.');
  }
  await setPaused(false);
  await applySettings();
  try {
    tracker().start(why);
  } catch (err) {
    throw new Error('Recording could not start: ' + String((err as Error)?.message || err));
  }
}

/** Setup › Pause: the recorder stops until you resume. Everything recorded so far is kept. */
export async function pauseRecording(): Promise<void> {
  await setPaused(true);
  NjiaTracker?.stop();
  await importBuffer();
}

export async function resumeRecording(): Promise<void> {
  await startRecorder('recording resumed');
}

export { isPaused };

/** Restart the recorder so it picks up a permission that was just allowed (e.g. Physical activity). */
export async function refreshRecorder(why: string): Promise<void> {
  if (!NjiaTracker || (await isPaused())) return;
  try {
    await startRecorder(why);
  } catch {
    // not allowed yet; Setup shows what is missing
  }
}

// ---------------------------------------------------------------- app start

export type StartupState = 'recording' | 'resumed' | 'interrupted' | 'paused' | 'needsPermission' | 'missing';

/** Version 1.0.2 and older recorded with Expo's location task. Switch it off for good. */
async function stopOldRecorder(): Promise<void> {
  try {
    if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) {
      await Location.stopLocationUpdatesAsync(LOCATION_TASK);
    }
  } catch {
    // never started
  }
}

/**
 * First run after updating from 1.0.5 or older, which had a Manual mode: save
 * the Manual recording that was open (if any) and switch to recording all the time.
 */
async function migrateFromManual(): Promise<void> {
  if (!(await needsAlwaysMigration())) return;
  const activeId = await getActiveTripId();
  const trip = activeId != null ? await getTrip(activeId) : null;
  if (trip && trip.auto_day == null) {
    await importBuffer(); // its last points
    await resetImportTrip();
    await clearActiveTrip();
    if (trip.ended_at == null) {
      const done = await finishTrip(trip.id);
      if (done) await rebuildLegs(trip.id);
    }
  }
  await markAlwaysMigrated();
}

/**
 * Run when the app opens: import what the recorder saved while the app was closed,
 * and start the recorder again if it is not running (unless you paused it).
 */
export async function checkOnStartup(onProgress?: (done: number) => void): Promise<StartupState> {
  if (!NjiaTracker) return 'missing';
  await stopOldRecorder();
  await migrateFromManual();
  await importBuffer(onProgress);
  await closeOtherTrips();

  if (await isPaused()) {
    if (NjiaTracker.getStatus().running) NjiaTracker.stop();
    return 'paused';
  }
  if (NjiaTracker.getStatus().running) {
    await applySettings();
    return 'recording';
  }
  if (!(await Location.getForegroundPermissionsAsync()).granted) return 'needsPermission';
  try {
    await startRecorder('app opened, recorder was not running');
    return 'resumed';
  } catch {
    return 'interrupted';
  }
}
