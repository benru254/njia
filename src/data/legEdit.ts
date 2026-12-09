/**
 * Editing one trip straight from the trip list (long-press): rename, join with
 * the next trip, delete (hide) and restore. Each change is stored the same way
 * the map viewer stores it, then the trip list is worked out again.
 */
import { findForLeg, withHidden, withJoin, withLegName } from '../core/segment';
import { saveEdits, saveHidden, saveNames } from './edits';
import { loadInputs, rebuildLegs, segmentInputs } from './legs';

/** Find the trip in a recording that left at `departT`. */
async function findLeg(tripId: number, departT: number) {
  const x = await loadInputs(tripId);
  const seg = segmentInputs(x);
  const leg = seg.legs.find((l) => Math.abs(l.departT - departT) <= 2000) ?? null;
  return { x, seg, leg };
}

export async function renameLeg(tripId: number, departT: number, name: string): Promise<void> {
  const { x } = await findLeg(tripId, departT);
  await saveNames(tripId, withLegName(x.names, departT, name));
  await rebuildLegs(tripId);
}

/** Join this trip with the one after it (the stop between them becomes a pause). */
export async function joinWithNext(tripId: number, departT: number): Promise<void> {
  const { x, leg } = await findLeg(tripId, departT);
  if (!leg) throw new Error('This trip could not be found. Pull down to refresh the list and try again.');
  if (leg.to.kind !== 'dest') {
    throw new Error('There is no next trip in this recording to join with.');
  }
  await saveEdits(tripId, withJoin(x.edits, { start: leg.to.arriveT, end: leg.to.leaveT }));
  await rebuildLegs(tripId);
}

/** Delete = hide: the trip leaves the lists and totals, its GPS points stay. */
export async function hideLeg(tripId: number, departT: number): Promise<void> {
  const { x } = await findLeg(tripId, departT);
  await saveHidden(tripId, withHidden(x.hidden, departT, true));
  await rebuildLegs(tripId);
}

export async function restoreLeg(tripId: number, departT: number): Promise<void> {
  const { x } = await findLeg(tripId, departT);
  await saveHidden(tripId, withHidden(x.hidden, departT, false));
  await rebuildLegs(tripId);
}

export { findForLeg };
