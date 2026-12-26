import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, DialogHead } from './components';
import { errorText, fleetApi, zonesApi, type ApiVehicle, type ApiZone, type AreaRef, type DriverOption, type VehicleStatus } from './http';
import { GoogleMap, type LngLat, type MapShape } from './googleMap';
import { outerRings } from './geo';

type Status = 'AVAILABLE' | 'MAINTENANCE' | 'OUT_OF_SERVICE';
const STATUS_LABEL: Record<Status, string> = { AVAILABLE: 'Available', MAINTENANCE: 'In maintenance', OUT_OF_SERVICE: 'Out of service' };

/**
 * Add or edit a truck. The driver list shows every active collector of the ward: one who drives another
 * truck moves to this one (the backend frees the other truck), and one out on a route now cannot be picked.
 * The depot is set by clicking the map of the ward's zones, so nobody has to type coordinates.
 */
export function VehicleDialog({ vehicle, areas, close, saved, notify }: {
  vehicle: ApiVehicle | null; areas: AreaRef[]; close: () => void; saved: (v: ApiVehicle) => void; notify: (t: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef(document.activeElement as HTMLElement | null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal(); dialog?.querySelector<HTMLElement>("#v-reg")?.focus();
    return () => { dialog?.close(); queueMicrotask(() => returnFocus.current?.focus()); };
  }, []);

  const [registration, setRegistration] = useState(vehicle?.registrationNumber ?? '');
  const [label, setLabel] = useState(vehicle?.label ?? '');
  const [areaId, setAreaId] = useState(vehicle?.serviceArea.id ?? areas[0]?.id ?? '');
  const [capacity, setCapacity] = useState(String(vehicle?.capacityKg ?? 1000));
  const [driverId, setDriverId] = useState(vehicle?.driver?.id ?? '');
  const [status, setStatus] = useState<Status>(vehicle?.status ?? 'AVAILABLE');
  const [depot, setDepot] = useState<LngLat | null>(vehicle?.depot ? [vehicle.depot.longitude, vehicle.depot.latitude] : null);
  const [drivers, setDrivers] = useState<DriverOption[] | null>(null);
  const [zones, setZones] = useState<ApiZone[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const locked = !!vehicle?.onRoute;

  useEffect(() => { zonesApi.list().then(setZones).catch(() => setZones([])); }, []);
  useEffect(() => {
    if (!areaId) return;
    let cancelled = false;
    setDrivers(null);
    fleetApi.drivers(areaId).then(d => { if (!cancelled) setDrivers(d); }).catch(e => { if (!cancelled) { setDrivers([]); setError(errorText(e)); } });
    return () => { cancelled = true; };
  }, [areaId]);
  // A driver of another ward cannot drive here: clear the choice when the ward changes and they are not listed.
  useEffect(() => { if (drivers && driverId && !drivers.some(d => d.id === driverId)) setDriverId(''); }, [drivers, driverId]);

  const wardZones = useMemo(() => zones.filter(z => z.active && z.serviceArea.id === areaId), [zones, areaId]);
  const shapes = useMemo<MapShape[]>(() => [
    ...wardZones.map((z): MapShape => ({ kind: 'polygon', id: `zone-${z.id}`, rings: outerRings(z.boundary), color: '#176b47', fillOpacity: 0.08, weight: 1.5, title: `${z.code} · ${z.name}` })),
    ...(depot ? [{ kind: 'dot', id: 'depot', at: depot, icon: 'truck', color: '#176b47', label: 'Depot', title: 'Depot: where the truck starts and unloads' } as MapShape] : []),
  ], [wardZones, depot]);
  // Fit the ward's zones (and the pin) once they load; a click does not refit while the pin stays in view.
  const fit = useMemo<LngLat[]>(() => [...wardZones.flatMap(z => outerRings(z.boundary).flat()), ...(depot ? [depot] : [])], [wardZones, depot]);

  const driverText = (d: DriverOption) => {
    const busyElsewhere = d.onRoute && d.vehicle?.id !== vehicle?.id;
    if (busyElsewhere) return `${d.displayName} (out on ${d.onRoute!.reference} now)`;
    if (d.vehicle && d.vehicle.id !== vehicle?.id) return `${d.displayName} (moves here from ${d.vehicle.registrationNumber})`;
    return d.displayName + (d.phone ? ` · ${d.phone}` : '');
  };
  const chosen = drivers?.find(d => d.id === driverId);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    const body = {
      registrationNumber: registration.trim(), label: label.trim(), capacityKg: Number(capacity), driverId: driverId || null,
      depot: depot ? { latitude: depot[1], longitude: depot[0] } : null, status: status as VehicleStatus,
    };
    setSaving(true);
    try {
      const result = vehicle
        ? await fleetApi.update(vehicle.id, { ...body, expectedVersion: vehicle.version })
        : await fleetApi.create({ ...body, serviceAreaId: areaId });
      notify(`${result.registrationNumber} ${vehicle ? 'saved' : 'added'}.${chosen?.vehicle && chosen.vehicle.id !== vehicle?.id ? ` ${chosen.displayName} now drives it; ${chosen.vehicle.registrationNumber} has no driver.` : ''}`);
      saved(result);
    } catch (e) { setError(errorText(e)); } finally { setSaving(false); }
  }

  return <dialog ref={ref} className="vehicle-dialog" aria-labelledby="vehicle-title"
    onKeyDown={e => { if (e.key === 'Escape') e.stopPropagation(); }}
    onCancel={e => { e.stopPropagation(); if (saving) e.preventDefault(); else close(); }}>
    <form onSubmit={submit}>
      <DialogHead id="vehicle-title" close={close} disabled={saving}>{vehicle ? `Edit ${vehicle.registrationNumber}` : 'Add a vehicle'}</DialogHead>
      {locked && <p className="muted">This truck is on {vehicle!.onRoute!.reference}, so its driver and status cannot change until that route ends.</p>}
      <div className="vehicle-form-grid">
        <div className="form-field"><label htmlFor="v-reg">Registration number</label>
          <input id="v-reg" value={registration} onChange={e => setRegistration(e.target.value)} required maxLength={40} placeholder="e.g. BA 1 KHA 1234" /></div>
        <div className="form-field"><label htmlFor="v-label">Name</label>
          <input id="v-label" value={label} onChange={e => setLabel(e.target.value)} required maxLength={80} placeholder="e.g. Tipper 1" /></div>
        {!vehicle && <div className="form-field"><label htmlFor="v-ward">Ward</label>
          <select id="v-ward" value={areaId} onChange={e => setAreaId(e.target.value)}>{areas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div>}
        <div className="form-field"><label htmlFor="v-cap">Capacity (kg)</label>
          <input id="v-cap" type="number" min={1} max={100000} value={capacity} onChange={e => setCapacity(e.target.value)} required /></div>
        <div className="form-field"><label htmlFor="v-driver">Driver</label>
          <select id="v-driver" value={driverId} onChange={e => setDriverId(e.target.value)} disabled={locked || drivers === null}>
            <option value="">{drivers === null ? 'Loading collectors…' : 'No driver'}</option>
            {drivers?.map(d => <option key={d.id} value={d.id} disabled={!!d.onRoute && d.vehicle?.id !== vehicle?.id}>{driverText(d)}</option>)}
          </select>
          {drivers && !drivers.length && <p className="field-hint">No collectors work in this ward yet. <Link to="/users">Add one on the People page</Link>.</p>}
          {chosen?.vehicle && chosen.vehicle.id !== vehicle?.id && <p className="field-hint">{chosen.displayName} drives one truck at a time, so {chosen.vehicle.registrationNumber} will have no driver.</p>}
        </div>
        <div className="form-field"><label htmlFor="v-status">Status</label>
          <select id="v-status" value={status} onChange={e => setStatus(e.target.value as Status)} disabled={locked}>
            {(Object.keys(STATUS_LABEL) as Status[]).map(s => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select></div>
      </div>
      <div className="form-field">
        <span className="field-label" id="v-depot-label">Depot</span>
        <p className="field-hint" id="v-depot-hint">{depot ? 'The truck starts and unloads here. Click the map to move it.' : 'Click the map where the truck parks and unloads. Routes start here when the driver is not sharing their location.'}</p>
        <GoogleMap className="depot-map" label="Map to choose the depot: click to place it" fit={fit} shapes={shapes} height={280} onPick={setDepot} simple />
        {depot && <div className="actions depot-actions"><Button subtle onClick={() => setDepot(null)}>Remove depot</Button></div>}
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="actions"><Button type="submit" primary disabled={saving}>{saving ? 'Saving…' : vehicle ? 'Save changes' : 'Add vehicle'}</Button></div>
    </form>
  </dialog>;
}
