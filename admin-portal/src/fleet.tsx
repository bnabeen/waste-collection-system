import { useCallback, useEffect, useState } from 'react';
import { Button, Card, DataTable, DetailDialog, DetailFacts, type Column } from './components';
import { errorText, fleetApi, usersApi, type ApiVehicle, type AreaRef, type VehicleStatus } from './http';
import { ROUTE_STATUS } from './routes';
import { VehicleDialog } from './vehicleForm';

export const VEHICLE_STATUS: Record<VehicleStatus, string> = { AVAILABLE: 'Available', MAINTENANCE: 'In maintenance', OUT_OF_SERVICE: 'Out of service' };

type Row = { id: string; registration: string; label: string; ward: string; capacity: string; driver: string; status: string; rawStatus: VehicleStatus; route: string };
const columns: Column<Row>[] = [
  { label: 'Registration', key: 'registration' }, { label: 'Name', key: 'label' }, { label: 'Ward', key: 'ward' },
  { label: 'Capacity', key: 'capacity' }, { label: 'Driver', key: 'driver' },
  { label: 'Status', key: 'status', render: r => <span className={`pill ${r.rawStatus === 'AVAILABLE' ? 'pill-go' : r.rawStatus === 'MAINTENANCE' ? 'pill-attention' : 'pill-danger'}`}>{r.status}</span> },
  { label: 'Route', key: 'route' },
];

/** Vehicles (proposal §5.2: vehicle capacity is an input to the optimizer; the depot is where a route starts without GPS). */
export function VehiclesPanel({ notify, onChanged }: { notify: (t: string) => void; onChanged: () => void }) {
  const [vehicles, setVehicles] = useState<ApiVehicle[] | null>(null);
  const [areas, setAreas] = useState<AreaRef[]>([]);
  const [selected, setSelected] = useState('');
  const [editing, setEditing] = useState<{ vehicle: ApiVehicle | null } | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try { setVehicles(await fleetApi.list()); setError(''); } catch (e) { setError(errorText(e)); }
  }, []);
  useEffect(() => { load(); usersApi.serviceAreas().then(setAreas).catch(() => setAreas([])); }, [load]);
  useEffect(() => { const t = setInterval(load, 15_000); return () => clearInterval(t); }, [load]);

  function open(vehicle: ApiVehicle | null) {
    if (!vehicle && !areas.length) { notify('There is no active ward to put a vehicle in.'); return; }
    setEditing({ vehicle });
  }

  if (error && !vehicles) return <Card><p role="alert">{error}</p><Button onClick={load}>Retry</Button></Card>;
  if (!vehicles) return <p role="status">Loading vehicles…</p>;
  const current = selected ? vehicles.find(v => v.id === selected) : undefined;
  const vehiclePill = (s: VehicleStatus) => s === 'AVAILABLE' ? 'pill-go' : s === 'MAINTENANCE' ? 'pill-attention' : 'pill-danger';
  const rows: Row[] = vehicles.map(v => ({
    id: v.id, registration: v.registrationNumber, label: v.label, ward: v.serviceArea.name, capacity: `${v.capacityKg} kg`,
    driver: v.driver?.displayName ?? '—', status: VEHICLE_STATUS[v.status], rawStatus: v.status, route: v.onRoute ? `${v.onRoute.reference} · ${ROUTE_STATUS[v.onRoute.status]}` : '—',
  }));
  return <Card className="routes-panel">
    <div className="panel-head"><h2>Your trucks</h2><div className="actions"><Button onClick={load}>Refresh</Button><Button primary onClick={() => open(null)}>Add vehicle</Button></div></div>
    <DataTable label="Vehicles" columns={columns} rows={rows} selected={current?.id} onSelect={r => setSelected(r.id)} rowLabel={r => `vehicle ${r.registration}`} />
    {current && <DetailDialog
      size="medium"
      title={current.registrationNumber}
      meta={<>
        <span className={`pill ${vehiclePill(current.status)}`}>{VEHICLE_STATUS[current.status]}</span>
        <span>{current.label}</span>
      </>}
      actions={<Button primary onClick={() => open(current)}>Edit vehicle</Button>}
      close={() => setSelected('')}
    >
      <DetailFacts items={[
        { label: 'Name', value: current.label },
        { label: 'Ward', value: current.serviceArea.name },
        { label: 'Capacity', value: `${current.capacityKg} kg` },
        { label: 'Driver', value: current.driver ? `${current.driver.displayName}${current.driver.phone ? ` · ${current.driver.phone}` : ''}` : 'No driver assigned' },
        { label: 'Depot', value: current.depot ? <a href={`https://www.openstreetmap.org/?mlat=${current.depot.latitude}&mlon=${current.depot.longitude}#map=18/${current.depot.latitude}/${current.depot.longitude}`} target="_blank" rel="noreferrer">{current.depot.latitude.toFixed(5)}, {current.depot.longitude.toFixed(5)}</a> : 'Not set' },
        { label: 'Active route', value: current.onRoute ? <a href={`/routes?route=${current.onRoute.id}`}>{current.onRoute.reference} · {ROUTE_STATUS[current.onRoute.status]}</a> : 'None' },
      ]} />
    </DetailDialog>}
    {editing && <VehicleDialog vehicle={editing.vehicle} areas={areas} notify={notify} close={() => setEditing(null)}
      saved={async () => { setEditing(null); await load(); onChanged(); }} />}
  </Card>;
}
