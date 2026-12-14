import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Card, DataTable, type Column } from './components';
import { errorText, trackingApi, type LiveVehicle, type RejectReason, type TrackPoint } from './http';
import { StreetMap } from './streetMap';

const POLL_MS = 5_000;
export const REASON_LABEL: Record<RejectReason, string> = {
  POOR_ACCURACY: 'Poor accuracy (> 30 m)', IMPOSSIBLE_JUMP: 'Impossible jump (> 90 km/h)', OUT_OF_ORDER: 'Out of order or repeated',
  STALE: 'Older than 1 hour', FUTURE_TIME: 'Time in the future',
};

type Row = { id: string; collector: string; updated: string; accuracy: string; speed: string; position: string };
const columns: Column<Row>[] = [
  { label: 'Collector', key: 'collector', width: 200 }, { label: 'Last fix', key: 'updated', width: 130 }, { label: 'GPS accuracy', key: 'accuracy', width: 130 },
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

  const rows = useMemo<Row[]>(() => (live ?? []).map(v => ({
    id: v.collector.id, collector: v.collector.displayName, updated: ago(v.position.recordedAt), accuracy: `±${Math.round(v.position.accuracyM)} m`,
    speed: v.position.speedMps == null ? '—' : `${Math.round(v.position.speedMps * 3.6)} km/h`, position: `${v.position.latitude.toFixed(5)}, ${v.position.longitude.toFixed(5)}`,
  })), [live]);

  const accepted = track.filter(p => p.accepted);
  const dropped = track.filter(p => !p.accepted);
  const byReason = dropped.reduce<Partial<Record<RejectReason, number>>>((acc, p) => ({ ...acc, [p.rejectReason!]: (acc[p.rejectReason!] ?? 0) + 1 }), {});
  const toLngLat = (p: TrackPoint) => [p.longitude, p.latitude];
  // The map follows what is drawn: with raw readings hidden, a far-away dropped jump doesn't zoom it out.
  const fit = (showRaw ? track : accepted).map(toLngLat);
  const last = accepted.at(-1);

  return <Card className="tracking-panel">
    <div className="panel-head"><h2>Live vehicle tracking</h2><Button onClick={load}>Refresh</Button></div>
    <p>Collectors share their location from the mobile app while the route screen is open. Readings are filtered on the phone and the server (S-2).</p>
    {error && <p role="alert">{error}</p>}
    {live && !live.length && <p className="muted">No vehicle has shared its location in the last 10 minutes.</p>}
    {live && live.length > 0 && <DataTable label="Vehicles sharing location" columns={columns} rows={rows} selected={current?.collector.id} onSelect={r => setSelected(r.id)} rowLabel={r => r.collector} />}
    {current && track.length > 0 && <>
      <div className="panel-head"><h3>GPS track · {current.collector.displayName}</h3>
        <span className="panel-head"><select aria-label="Track period" value={hours} onChange={e => setHours(Number(e.target.value))}><option value={1}>Last hour</option><option value={3}>Last 3 hours</option><option value={12}>Last 12 hours</option></select>
        <label className="toggle"><input type="checkbox" checked={showRaw} onChange={e => setShowRaw(e.target.checked)} /> Show raw readings</label></span></div>
      <p>{track.length} readings · <strong>{accepted.length} kept</strong> · {dropped.length} dropped{dropped.length ? `: ${Object.entries(byReason).map(([r, n]) => `${REASON_LABEL[r as RejectReason]} ${n}`).join(', ')}` : ''}</p>
      <StreetMap className="track-map" fit={fit} height={400} label={`GPS track of ${current.collector.displayName}: ${accepted.length} readings kept, ${dropped.length} dropped.`}>{(project, mpp) => {
        const line = (pts: TrackPoint[]) => pts.map(p => project(toLngLat(p)).map(n => n.toFixed(1)).join(',')).join(' ');
        return <>
          {showRaw && <polyline points={line(track)} className="track-raw" />}
          <polyline points={line(accepted)} className="track-kept" />
          {showRaw && (() => {
            // Label a dropped reading only if no other label is within 40 px, so labels never stack (hover shows every reason).
            const labelled: [number, number][] = [];
            return dropped.map((p, i) => {
              const [x, y] = project(toLngLat(p));
              const free = labelled.every(([lx, ly]) => Math.hypot(lx - x, ly - y) > 40);
              if (free) labelled.push([x, y]);
              return <g key={i} className="track-dropped"><title>{REASON_LABEL[p.rejectReason!]} · ±{Math.round(p.accuracyM)} m</title><circle cx={x} cy={y} r={6} />{free && <text x={x + 9} y={y + 4}>{REASON_LABEL[p.rejectReason!].split(' (')[0]}</text>}</g>;
            });
          })()}
          {last && (() => { const [x, y] = project(toLngLat(last)); return <><circle cx={x} cy={y} r={Math.max(8, last.accuracyM / mpp(last.latitude))} className="track-accuracy" /><circle cx={x} cy={y} r={8} className="track-now"><title>{`Latest position · ±${Math.round(last.accuracyM)} m`}</title></circle></>; })()}
        </>;
      }}</StreetMap>
      <p className="track-legend"><span className="kept" /> Filtered track (used for live position) {showRaw && <><span className="raw" /> Raw readings <span className="dropped" /> Dropped reading</>}</p>
    </>}
  </Card>;
}
