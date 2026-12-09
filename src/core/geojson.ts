/**
 * GeoJSON features for a recording: every trip as a line, every stop as a point.
 *
 * Added to the "Send to PC" file (see exportTrip.ts) so that the SAME file opens in:
 *   - the Njia PC viewer (it reads the full recording stored alongside), and
 *   - Google Earth / Google My Maps / QGIS (they read these features).
 */
import { formatDistance, formatDuration, formatDurationShort, formatSpeed, formatTime } from './format';
import { Segmentation, findForLeg, resolveMode } from './segment';
import { simplifyIndexes } from './simplify';
import { Analysis, HiddenLeg, LegName, MODE_LABEL, ModeOverride, TravelMode } from './types';

export interface GeoFeature {
  type: 'Feature';
  properties: Record<string, string | number>;
  geometry: { type: 'LineString'; coordinates: number[][] } | { type: 'Point'; coordinates: number[] };
}

const r6 = (n: number) => Number(n.toFixed(6));

export function buildGeoFeatures(
  a: Analysis,
  seg: Segmentation,
  o: { modes?: ModeOverride[]; vehicle?: TravelMode; toleranceM?: number; names?: LegName[]; hidden?: HiddenLeg[] } = {}
): GeoFeature[] {
  const pts = a.points;
  const out: GeoFeature[] = [];
  const tol = o.toleranceM ?? 6;

  const line = (from: number, to: number): number[][] => {
    const path: Array<{ lat: number; lon: number }> = [];
    for (let k = from; k <= to; k++) {
      const p = pts[k];
      const s = p.stop >= 0 ? a.stops[p.stop] : null; // a stop is drawn at its centre
      path.push(s ? { lat: s.lat, lon: s.lon } : { lat: p.lat, lon: p.lon });
    }
    return simplifyIndexes(path, tol).map((i) => [r6(path[i].lon), r6(path[i].lat)]);
  };

  if (!seg.legs.length && pts.length > 1) {
    out.push({
      type: 'Feature',
      properties: { name: 'Recording' },
      geometry: { type: 'LineString', coordinates: line(0, pts.length - 1) },
    });
  }

  seg.legs.forEach((l, i) => {
    if (findForLeg(o.hidden, l)) return;
    const mode = resolveMode(l, o.modes ?? [], o.vehicle ?? 'motorbike');
    const given = findForLeg(o.names, l)?.name;
    out.push({
      type: 'Feature',
      properties: {
        name: `Trip ${i + 1}: ${given ? given + ' · ' : ''}${l.from.letter} ${l.from.label} → ${l.to.letter} ${l.to.label}`,
        description:
          `${formatTime(l.departT)} – ${formatTime(l.arriveT)} (${formatDuration(l.durationS)}), ` +
          `${formatDistance(l.distanceM)}, ${MODE_LABEL[mode]}, average ${formatSpeed(l.avgMovingSpeed)}, ` +
          `top ${formatSpeed(l.maxSpeed)}`,
        start: new Date(l.departT).toISOString(),
        end: new Date(l.arriveT).toISOString(),
        distance_m: Math.round(l.distanceM),
        mode: MODE_LABEL[mode],
      },
      geometry: { type: 'LineString', coordinates: line(l.departIdx, l.arriveIdx) },
    });
  });

  for (const e of seg.endpoints) {
    let when: string;
    if (e.kind === 'start') when = `Left at ${formatTime(e.leaveT)}`;
    else if (e.kind === 'end') when = `Arrived at ${formatTime(e.arriveT)}`;
    else when = `Arrived ${formatTime(e.arriveT)}, left ${formatTime(e.leaveT)}`;
    if (e.dwell) when += `, stayed ${formatDurationShort(e.dwell.stayS)}`;
    out.push({
      type: 'Feature',
      properties: { name: `${e.letter} · ${e.label}`, description: when, arrived: new Date(e.arriveT).toISOString() },
      geometry: { type: 'Point', coordinates: [r6(e.lon), r6(e.lat)] },
    });
  }
  return out;
}
