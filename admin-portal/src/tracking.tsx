import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Card, DataTable, type Column } from './components';
import { errorText, trackingApi, type LiveVehicle, type RejectReason, type TrackPoint } from './http';
import { GoogleMap, type MapShape } from './googleMap';

const POLL_MS = 5_000;
export const REASON_LABEL: Record<RejectReason, string> = {
  POOR_ACCURACY: 'Poor accuracy (> 30 m)', IMPOSSIBLE_JUMP: 'Impossible jump (> 90 km/h)', OUT_OF_ORDER: 'Out of order or repeated',
  STALE: 'Older than 1 hour', FUTURE_TIME: 'Time in the future',
};

const toLngLat = (p: TrackPoint) => [p.longitude, p.latitude];
/** Straight-line distance in metres (haversine). */
function metresBetween(a: TrackPoint, b: TrackPoint) {
  const rad = Math.PI / 180, dLat = (b.latitude - a.latitude) * rad, dLng = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

type Row = { id: string; collector: string; updated: string; accuracy: string; speed: string; position: string };
const columns: Column<Row>[] = [
  { label: 'Driver', key: 'collector', width: 200 }, { label: 'Last seen', key: 'updated', width: 130 }, { label: 'Accurate to', key: 'accuracy', width: 130 },
  { label: 'Speed', key: 'speed', width: 110 }, { label: 'Position', key: 'position', width: 200 },
];
const ago = (iso: string) => { const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000)); return s < 60 ? `${s} s ago` : `${Math.round(s / 60)} min ago`; };

/**
 * Live vehicle positions and the raw-vs-filtered GPS track of one collector (supervisor suggestion
 * S-2, task T12 / V5). Positions are drawn from real coordinates; street tiles come with the map work (T10).
 */
export function TrackingPanel() {
  const [live, setLive] = useState<LiveVehicle[] | null>(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState('');
  const [track, setTrack] = useState<TrackPoint[]>([]);
  const [road, setRoad] = useState<{ lines: [number, number][][]; note: string | null }>({ lines: [], note: null });
  const [onRoads, setOnRoads] = useState(true);
  const [showRaw, setShowRaw] = useState(true);
  const [hours, setHours] = useState(1);

  const load = useCallback(async () => {
    try { setLive(await trackingApi.live()); setError(''); } catch (e) { setError(errorText(e)); }
  }, []);
  useEffect(() => { load(); const t = setInterval(load, POLL_MS); return () => clearInterval(t); }, [load]);

  const current = live?.find(v => v.collector.id === selected) ?? live?.[0];
  const collectorId = current?.collector.id;
  const lastFix = current?.position.recordedAt;
  useEffect(() => {
    if (!collectorId) return;
    let cancelled = false;
    trackingApi.track(collectorId, hours).then(r => { if (!cancelled) setTrack(r.points); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [collectorId, lastFix, hours]);

  // Snapping to roads is heavier than reading the track, so it is asked for at most every 15 s while the truck moves.
  const roadTick = lastFix && Math.floor(new Date(lastFix).getTime() / 15_000);
  useEffect(() => {
    if (!collectorId || !onRoads) return;
    let cancelled = false;
    trackingApi.roadPath(collectorId, hours).then(r => { if (!cancelled) setRoad(r); })
      .catch(e => { if (!cancelled) setRoad({ lines: [], note: errorText(e) }); });
    return () => { cancelled = true; };
  }, [collectorId, roadTick, hours, onRoads]);
  useEffect(() => { setRoad({ lines: [], note: null }); }, [collectorId]);
  const snapped = onRoads && road.lines.length > 0;

  const rows = useMemo<Row[]>(() => (live ?? []).map(v => ({
    id: v.collector.id, collector: v.collector.displayName, updated: ago(v.position.recordedAt), accuracy: `±${Math.round(v.position.accuracyM)} m`,
    speed: v.position.speedMps == null ? '—' : `${Math.round(v.position.speedMps * 3.6)} km/h`, position: `${v.position.latitude.toFixed(5)}, ${v.position.longitude.toFixed(5)}`,
  })), [live]);

  const accepted = useMemo(() => track.filter(p => p.accepted), [track]);
  const dropped = useMemo(() => track.filter(p => !p.accepted), [track]);
  const byReason = dropped.reduce<Partial<Record<RejectReason, number>>>((acc, p) => ({ ...acc, [p.rejectReason!]: (acc[p.rejectReason!] ?? 0) + 1 }), {});
  // The map follows what is drawn: with raw readings hidden, a far-away dropped jump doesn't zoom it out.
  const fit = useMemo(() => (showRaw ? track : accepted).map(toLngLat), [showRaw, track, accepted]);
  const last = accepted.at(-1);
  const shapes = useMemo<MapShape[]>(() => {
    const out: MapShape[] = [];
    if (showRaw) out.push({ kind: 'line', id: 'raw', path: track.map(toLngLat), color: '#50675c', weight: 2, dashed: true });
    if (snapped) road.lines.forEach((line, i) => out.push({ kind: 'line', id: `road-${i}`, path: line.map(([lat, lng]) => [lng, lat]), color: '#176b47', weight: 5 }));
    else out.push({ kind: 'line', id: 'kept', path: accepted.map(toLngLat), color: '#176b47', weight: 5 });
    if (showRaw) {
      // Show dropped reason labels only when far enough from both other dropped labels and the live truck marker,
      // so text never collides on the map; every point still exposes its full reason on hover via `title`.
      const named: TrackPoint[] = [];
      dropped.forEach((p, i) => {
        const clearOfTruck = !last || metresBetween(last, p) > 120;
        const free = clearOfTruck && named.every(n => metresBetween(n, p) > 80);
        if (free) named.push(p);
        out.push({ kind: 'dot', id: `drop-${i}`, at: toLngLat(p), color: '#a3271b', size: 12, label: free ? REASON_LABEL[p.rejectReason!].split(' (')[0] : undefined, labelColor: '#a3271b', title: `${REASON_LABEL[p.rejectReason!]} · ±${Math.round(p.accuracyM)} m` });
      });
    }
    if (last) {
      out.push({ kind: 'circle', id: 'accuracy', center: toLngLat(last), radiusM: last.accuracyM, color: '#e6a23c', fillOpacity: 0.2 });
      out.push({ kind: 'dot', id: 'now', at: toLngLat(last), color: '#e6a23c', icon: 'truck', label: current?.collector.displayName, title: `Latest position · ±${Math.round(last.accuracyM)} m` });
    }
    return out;
  }, [track, accepted, dropped, showRaw, last, current?.collector.displayName, snapped, road]);

  return <Card className="tracking-panel">
    <div className="panel-head"><h2>Trucks sharing location now</h2><Button onClick={load}>Refresh</Button></div>
    <p>A driver shows up here while the Route screen is open in the SafaiRoute app. Pick a driver in the list to see where they have been. Inaccurate GPS readings are left out automatically on the phone and again on the server.</p>
    {error && <p role="alert">{error}</p>}
    {live && !live.length && <p className="muted">No driver has shared their location in the last 10 minutes. Ask the driver to open the Route screen in the app.</p>}
    {live && live.length > 0 && <DataTable label="Vehicles sharing location" columns={columns} rows={rows} selected={current?.collector.id} onSelect={r => setSelected(r.id)} rowLabel={r => r.collector} />}
    {current && track.length > 0 && <>
      <div className="panel-head"><h3>Where {current.collector.displayName} has been</h3>
        <span className="panel-head-controls"><select aria-label="Track period" value={hours} onChange={e => setHours(Number(e.target.value))}><option value={1}>Last hour</option><option value={3}>Last 3 hours</option><option value={12}>Last 12 hours</option></select>
        <label className="toggle"><input type="checkbox" checked={onRoads} onChange={e => setOnRoads(e.target.checked)} /> Follow the roads</label>
        <label className="toggle"><input type="checkbox" checked={showRaw} onChange={e => setShowRaw(e.target.checked)} /> Show rejected readings</label></span></div>
      <p>{track.length} readings · <strong>{accepted.length} kept</strong> · {dropped.length} dropped{dropped.length ? `: ${Object.entries(byReason).map(([r, n]) => `${REASON_LABEL[r as RejectReason]} ${n}`).join(', ')}` : ''}</p>
      <GoogleMap className="track-map" fit={fit} shapes={shapes} height={420} label={`GPS track of ${current.collector.displayName}: ${accepted.length} readings kept, ${dropped.length} dropped${showRaw ? '; raw readings shown' : '; filtered track only'}.`} />
      <p className="track-legend"><span className="kept" /> {snapped ? 'Path driven, matched to the roads' : 'Path from the kept readings'} {showRaw && <><span className="raw" /> Every reading as received <span className="dropped" /> Rejected reading</>}</p>
      {onRoads && road.note && <p className="muted">{road.note}</p>}
    </>}
  </Card>;
}
