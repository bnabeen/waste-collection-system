import { useCallback, useEffect, useState } from 'react';
import { Button, Card, DataTable, DetailDialog, DetailFacts, FormDialog, type Column, type ModalSpec } from './components';
import { errorText, fleetApi, usersApi, type ApiVehicle, type AreaRef, type DriverOption, type VehicleStatus } from './http';
import { parseLatLng, ROUTE_STATUS } from './routes';

export const VEHICLE_STATUS: Record<VehicleStatus, string> = { AVAILABLE: 'Available', MAINTENANCE: 'In maintenance', OUT_OF_SERVICE: 'Out of service' };
const NO_DRIVER = 'No driver';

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
  const [modal, setModal] = useState<ModalSpec | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try { setVehicles(await fleetApi.list()); setError(''); } catch (e) { setError(errorText(e)); }
  }, []);
  useEffect(() => { load(); usersApi.serviceAreas().then(setAreas).catch(() => setAreas([])); }, [load]);
  useEffect(() => { const t = setInterval(load, 15_000); return () => clearInterval(t); }, [load]);

  async function open(vehicle: ApiVehicle | null) {
    const areaId = vehicle?.serviceArea.id ?? areas[0]?.id;
    if (!areaId) { notify('There is no active ward to put a vehicle in.'); return; }
    let drivers: DriverOption[] = [];
    try { drivers = await fleetApi.drivers(areaId); } catch (e) { notify(errorText(e)); return; }
    const driverLabel = (d: DriverOption) => `${d.displayName}${d.phone ? ` · ${d.phone}` : ''}${d.vehicle && d.vehicle.id !== vehicle?.id ? ` (drives ${d.vehicle.registrationNumber})` : ''}`;
    const free = drivers.filter(d => !d.vehicle || d.vehicle.id === vehicle?.id);
    const areaName = (id: string) => areas.find(a => a.id === id)?.name ?? '';
    const depot = vehicle?.depot ? `${vehicle.depot.latitude.toFixed(6)}, ${vehicle.depot.longitude.toFixed(6)}` : '';
    setModal({
      title: vehicle ? `Edit ${vehicle.registrationNumber}` : 'Add a vehicle',
      submitLabel: vehicle ? 'Save changes' : 'Add vehicle',
      note: `Drivers are active collectors of ${areaName(areaId)}; each drives one vehicle. Write the depot as "latitude, longitude" (where the vehicle starts and unloads), or "none".${vehicle?.onRoute ? ` This vehicle is on ${vehicle.onRoute.reference}, so its ward, driver and status cannot change until that route ends.` : ''}`,
      fields: [
        { name: 'registration', label: 'Registration number', value: vehicle?.registrationNumber ?? '' },
        { name: 'label', label: 'Name', value: vehicle?.label ?? '' },
        ...(vehicle ? [] : [{ name: 'ward', label: 'Ward', value: areaName(areaId), options: areas.map(a => a.name) }]),
        { name: 'capacity', label: 'Capacity (kg)', value: String(vehicle?.capacityKg ?? 1000), type: 'number' },
        { name: 'driver', label: 'Driver', value: vehicle?.driver ? driverLabel(drivers.find(d => d.id === vehicle.driver!.id) ?? { ...vehicle.driver, vehicle: null, onRoute: null }) : NO_DRIVER, options: [NO_DRIVER, ...free.map(driverLabel)] },
        { name: 'depot', label: 'Depot (latitude, longitude)', value: depot || 'none' },
        { name: 'status', label: 'Status', value: VEHICLE_STATUS[vehicle?.status ?? 'AVAILABLE'], options: Object.values(VEHICLE_STATUS) },
      ],
      submit: async v => {
        let depotPoint = null;
        if (v.depot.toLowerCase() !== 'none') { try { depotPoint = parseLatLng(v.depot); } catch (e) { notify((e as Error).message); return; } }
        const driver = free.find(d => driverLabel(d) === v.driver) ?? null;
        const status = (Object.keys(VEHICLE_STATUS) as VehicleStatus[]).find(k => VEHICLE_STATUS[k] === v.status)!;
        const body = { registrationNumber: v.registration, label: v.label, capacityKg: Number(v.capacity), driverId: driver?.id ?? null, depot: depotPoint, status };
        setSaving(true);
        try {
          const saved = vehicle
            ? await fleetApi.update(vehicle.id, { ...body, expectedVersion: vehicle.version })
            : await fleetApi.create({ ...body, serviceAreaId: areas.find(a => a.name === v.ward)?.id ?? areaId });
          notify(`${saved.registrationNumber} ${vehicle ? 'saved' : 'added'}.`);
          setModal(null); await load(); onChanged();
        } catch (e) { notify(errorText(e)); } finally { setSaving(false); }
      },
    });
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
    {modal && <FormDialog spec={modal} close={() => setModal(null)} saving={saving} />}
  </Card>;
}
