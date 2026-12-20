import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Card, DataTable, DetailDialog, DetailFacts, FormDialog, type Column, type ModalSpec } from './components';
import { formatBoundary, outerRings, parseBoundary } from './geo';
import { GoogleMap, type MapShape } from './googleMap';
import { ApiError, errorText, isAdmin, usersApi, zonesApi, type ApiLocation, type ApiUser, type ApiZone, type AreaRef } from './http';

type Row = { id: string; code: string; name: string; ward: string; area: string; locations: number; status: string };
const columns: Column<Row>[] = [
  { label: 'Zone', key: 'code' }, { label: 'Name', key: 'name' }, { label: 'Ward', key: 'ward' }, { label: 'Area', key: 'area' }, { label: 'Locations', key: 'locations' },
  { label: 'Status', key: 'status', render: r => <span className={`pill ${r.status === 'Active' ? 'pill-go' : ''}`}>{r.status}</span> },
];
const WARD_COLOURS = ['#176b47', '#2f6fb0', '#c2691d', '#8a3fa0', '#a3271b', '#4f7d1c'];
const BOUNDARY_HELP = 'Boundary: one "latitude, longitude" corner per line (copy from Google Maps or OpenStreetMap), or paste GeoJSON from geojson.io.';

const hectares = (m2: number | null) => (m2 === null ? '—' : `${(m2 / 10_000).toFixed(1)} ha`);

/**
 * Collection zones from the API (proposal §5.1.3: "Manage & update collection wards and collection
 * zones"). The map is drawn from the real coordinates; street tiles come with the map work (T10).
 */
export function ZonesPanel({ me, notify }: { me: ApiUser; notify: (text: string) => void }) {
  const [zones, setZones] = useState<ApiZone[] | null>(null);
  const [locations, setLocations] = useState<ApiLocation[]>([]);
  const [areas, setAreas] = useState<AreaRef[]>([]);
  const [loadError, setLoadError] = useState('');
  const [selected, setSelected] = useState('');
  const [modal, setModal] = useState<ModalSpec | null>(null);
  const [saving, setSaving] = useState(false);
  const [showOff, setShowOff] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const canManage = isAdmin(me);

  const load = useCallback(async () => {
    try {
      const [z, l] = await Promise.all([zonesApi.list(), zonesApi.locations()]);
      setZones([...z].sort((a, b) => Number(b.active) - Number(a.active))); setLocations(l); setLoadError('');
    } catch (e) { setLoadError(errorText(e)); }
  }, []);
  useEffect(() => { load(); usersApi.serviceAreas().then(setAreas).catch(() => setAreas([])); }, [load]);

  const zone = selected ? (zones ?? []).find(z => z.id === selected) : undefined;
  const activeZone = zone ?? zones?.find(z => z.active) ?? zones?.[0];
  // The map shows the zones in use; switched-off ones (other wards) only on request or when selected.
  const drawn = useMemo(() => (zones ?? []).filter(z => z.active || showOff || z.id === selected), [zones, showOff, selected]);
  const rows = useMemo<Row[]>(() => (zones ?? []).map(z => ({ id: z.id, code: z.code, name: z.name, ward: z.serviceArea.name, area: hectares(z.areaSqM), locations: z.locationCount, status: z.active ? 'Active' : 'Inactive' })), [zones]);
  const wardColour = useMemo(() => {
    const ids = [...new Set((zones ?? []).map(z => z.serviceArea.id))];
    return (id: string) => WARD_COLOURS[ids.indexOf(id) % WARD_COLOURS.length];
  }, [zones]);

  async function run(action: () => Promise<ApiZone>, success: string) {
    setSaving(true);
    try { const saved = await action(); setModal(null); notify(success); setSelected(saved.id); await load(); }
    catch (e) {
      if (e instanceof Error && !(e instanceof ApiError)) { notify(e.message); return; } // boundary text could not be read
      notify(errorText(e));
      if (e instanceof ApiError && e.code === 'VERSION_CONFLICT') { setModal(null); await load(); }
    } finally { setSaving(false); }
  }

  function addZone() {
    setModal({
      title: 'Add collection zone',
      note: `${BOUNDARY_HELP} Zones must not overlap. Existing locations inside the new zone move into it.`,
      submitLabel: 'Create zone',
      fields: [
        { name: 'code', label: 'Zone code', value: '' },
        { name: 'name', label: 'Zone name', value: '' },
        { name: 'ward', label: 'Ward', value: areas[0]?.name ?? '', options: areas.map(a => a.name) },
        { name: 'boundary', label: 'Boundary corners', value: '', type: 'textarea' },
      ],
      submit: values => run(() => zonesApi.create({
        code: values.code,
        name: values.name,
        serviceAreaId: areas.find(a => a.name === values.ward)?.id ?? '',
        boundary: parseBoundary(values.boundary),
      }), `Zone ${values.code.toUpperCase()} created.`),
    });
  }

  function editZone(target: ApiZone) {
    const original = formatBoundary(target.boundary);
    setModal({
      title: `Edit zone · ${target.code}`,
      note: `${BOUNDARY_HELP} Locations are moved to the zone that now contains them.`,
      fields: [
        { name: 'name', label: 'Zone name', value: target.name },
        { name: 'status', label: 'Status', value: target.active ? 'Active' : 'Inactive', options: ['Active', 'Inactive'] },
        { name: 'boundary', label: 'Boundary corners', value: original, type: 'textarea' },
      ],
      submit: async values => {
        const active = values.status === 'Active';
        const body: Parameters<typeof zonesApi.update>[1] = { expectedVersion: target.version };
        if (values.name !== target.name) body.name = values.name;
        if (active !== target.active) body.active = active;
        if (values.boundary !== original) {
          try { body.boundary = parseBoundary(values.boundary); } catch (e) { notify((e as Error).message); return; }
        }
        if (Object.keys(body).length === 1) { setModal(null); return; }
        await run(() => zonesApi.update(target.id, body), `Zone ${target.code} updated.`);
      },
    });
  }

  const allPoints = useMemo(() => drawn.flatMap(z => outerRings(z.boundary).flat()), [drawn]);
  const wards = useMemo(() => [...new Map(drawn.map(z => [z.serviceArea.id, z.serviceArea])).values()], [drawn]);
  const switchedOff = (zones ?? []).filter(z => !z.active).length;
  const selectedId = activeZone?.id;
  const shapes = useMemo<MapShape[]>(() => [
    ...drawn.map((z): MapShape => ({
      kind: 'polygon', id: `zone-${z.id}`, rings: outerRings(z.boundary), color: wardColour(z.serviceArea.id),
      fillOpacity: !z.active ? 0.06 : z.id === selectedId ? 0.35 : 0.2, weight: z.id === selectedId ? 3 : 2,
      title: `${z.code} · ${z.name} · ${z.serviceArea.name}`, onClick: () => { setSelected(z.id); setDetailOpen(true); },
    })),
    // Zone code on the top edge of its outline, clear of the locations inside it.
    ...drawn.map((z): MapShape => {
      const ring = outerRings(z.boundary)[0].slice(0, -1);
      const at = ring.reduce((top, p) => (p[1] > top[1] ? p : top), ring[0]);
      return { kind: 'dot', id: `code-${z.id}`, at, color: wardColour(z.serviceArea.id), size: 8, label: z.code, title: `${z.code} · ${z.name}${z.active ? '' : ' (switched off)'}` };
    }),
    ...locations.map((l): MapShape => ({
      kind: 'dot', id: `loc-${l.id}`, at: [l.longitude, l.latitude], color: '#142d23', size: 10,
      title: `${l.label}${l.zone ? ` · ${l.zone.code}` : ' · outside every zone'}`,
    })),
  ], [drawn, locations, wardColour, selectedId]);

  return <Card className="zones-panel">
    <div className="panel-head">
      <h2>Collection zones</h2>
      <div className="actions">
        <Button onClick={load}>Refresh</Button>
        {canManage && <Button primary onClick={addZone} disabled={!areas.length}>Add zone</Button>}
      </div>
    </div>
    <p>Each ward is split into collection zones. When a resident signs up with their location, SafaiRoute places them in the zone around their home. Only active zones take new residents and reports.</p>
    {loadError ? <><p role="alert">{loadError}</p><Button onClick={load}>Retry</Button></>
      : !zones ? <p role="status">Loading zones…</p>
      : <>
        {zones.length > 0 && <>
          <GoogleMap className="zone-map" fit={allPoints} shapes={shapes} label={`Zone map: ${drawn.map(z => `${z.code} in ${z.serviceArea.name}`).join(', ')}; ${locations.length} collection locations.`} />
          {switchedOff > 0 && <label className="toggle"><input type="checkbox" checked={showOff} onChange={e => setShowOff(e.target.checked)} /> Show {switchedOff} switched-off zone{switchedOff === 1 ? '' : 's'} on the map</label>}
          <div className="zone-legend">{wards.map(w => <span key={w.id}><i style={{ background: wardColour(w.id) }} />{w.name}</span>)}<span><i style={{ background: '#142d23', borderRadius: '50%' }} />Collection location</span></div>
        </>}
        <DataTable label="Collection zones" columns={columns} rows={rows} selected={zone?.id} onSelect={r => { setSelected(r.id); setDetailOpen(true); }} rowLabel={r => `zone ${r.code}`} />
      </>}
    {detailOpen && zone && <DetailDialog
      size="medium"
      title={`${zone.code} · ${zone.name}`}
      meta={<><span className={`pill ${zone.active ? 'pill-go' : ''}`}>{zone.active ? 'Active' : 'Inactive'}</span><span>{zone.serviceArea.name}</span></>}
      actions={canManage ? <Button primary disabled={saving} onClick={() => editZone(zone)}>Edit zone</Button> : undefined}
      close={() => { setDetailOpen(false); setSelected(''); }}
    >
      <DetailFacts items={[
        { label: 'Zone code', value: zone.code },
        { label: 'Zone name', value: zone.name },
        { label: 'Ward', value: zone.serviceArea.name },
        { label: 'Area', value: hectares(zone.areaSqM) },
        { label: 'Locations', value: String(zone.locationCount) },
        { label: 'Status', value: zone.active ? 'Active' : 'Inactive' },
      ]} />
    </DetailDialog>}
    {modal && <FormDialog spec={modal} close={() => setModal(null)} saving={saving} />}
  </Card>;
}
