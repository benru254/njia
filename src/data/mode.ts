/**
 * Njia records all the time (Always on). The only switch is Pause, in Setup.
 * Stored on the phone.
 */
import { getMeta, setMeta } from './db';

export async function isPaused(): Promise<boolean> {
  return (await getMeta('record_paused')) === '1';
}

export async function setPaused(paused: boolean): Promise<void> {
  await setMeta('record_paused', paused ? '1' : null);
}

/** Version 1.0.5 and older had a Manual mode. Returns true once, the first time 1.0.6 runs after it. */
export async function needsAlwaysMigration(): Promise<boolean> {
  return (await getMeta('record_mode')) !== 'always';
}

export async function markAlwaysMigrated(): Promise<void> {
  await setMeta('record_mode', 'always');
}
