import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Button, Card, DialogHead, DataTable, FormDialog, zoneLabel, type Column, type ModalSpec } from './components';
import { errorText, schedulesApi, zonesApi, type ApiSchedule, type ApiZone, type PickupOccurrence, type WasteType } from './http';

export const WASTE: Record<WasteType, string> = { MIXED: 'Mixed waste', ORGANIC: 'Organic (kitchen) waste', RECYCLABLE: 'Dry waste and recyclables' };
const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [7, 'Sun']] as const;
const POLL_MS = 30_000;
/** Today's date in Kathmandu as YYYY-MM-DD. */
export const kathmanduToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kathmandu' });
export const dayLabel = (iso: string) => {
  const today = kathmanduToday();
  const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const label = new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
  return iso === today ? `Today, ${label}` : iso === tomorrow ? `Tomorrow, ${label}` : label;
};

type Row = { id: string; zone: string; waste: string; when: string; period: string; next: string; status: string };
const columns: Column<Row>[] = [
  { label: 'Zone', key: 'zone', width: 170 }, { label: 'Waste', key: 'waste', width: 160 }, { label: 'When', key: 'when', width: 190 },
  { label: 'Dates', key: 'period', width: 150 }, { label: 'Next pickup', key: 'next', width: 130 },
  { label: 'Status', key: 'status', width: 90, render: r => <span className={`pill ${r.status === 'Active' ? 'pill-go' : ''}`}>{r.status}</span> },
];
const short = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });

/**
 * Pickup schedule (task T17): which days the truck comes to each zone. Residents see their zone's days in
 * the app and get a notification when days are added, changed, stopped or a day is cancelled.
 */
export function SchedulesPanel({ notify }: { notify: (t: string) => void }) {
  const [schedules, setSchedules] = useState<ApiSchedule[] | null>(null);
  const [week, setWeek] = useState<PickupOccurrence[]>([]);
  const [zones, setZones] = useState<ApiZone[]>([]);
  const [editing, setEditing] = useState<ApiSchedule | 'new' | null>(null);
  const [modal, setModal] = useState<ModalSpec | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [list, cal] = await Promise.all([schedulesApi.list(), schedulesApi.calendar(7)]);
      setSchedules(list); setWeek(cal); setError('');
    } catch (e) { setError(errorText(e)); }
  }, []);
  useEffect(() => { load(); zonesApi.list().then(z => setZones(z.filter(x => x.active))).catch(() => setZones([])); }, [load]);
  useEffect(() => { const t = setInterval(load, POLL_MS); return () => clearInterval(t); }, [load]);

  function cancelDay(o: PickupOccurrence) {
    setModal({
      title: `No pickup on ${dayLabel(o.date)}?`,
      submitLabel: 'Cancel this pickup',
      note: `Residents of zone ${o.zone.code} will get a notification with your reason and their next pickup day.`,
      fields: [{ name: 'reason', label: 'Reason residents will see', value: '' }],
      submit: async v => {
        setSaving(true);
        try { await schedulesApi.cancel(o.scheduleId, o.date, v.reason); notify(`Pickup on ${dayLabel(o.date)} cancelled. Residents were told.`); setModal(null); await load(); }
        catch (e) { notify(errorText(e)); } finally { setSaving(false); }
      },
    });
  }
  async function restoreDay(o: PickupOccurrence) {
    try { await schedulesApi.restore(o.scheduleId, o.date); notify(`Pickup on ${dayLabel(o.date)} is back on. Residents were told.`); await load(); }
    catch (e) { notify(errorText(e)); }
  }

  if (error && !schedules) return <Card><p role="alert">{error}</p><Button onClick={load}>Retry</Button></Card>;
  if (!schedules) return <p role="status">Loading pickup schedule…</p>;
  const rows: Row[] = schedules.map(s => ({
    id: s.id, zone: zoneLabel(s.zone.code, s.zone.name), waste: s.wasteLabel, when: s.summary,
    period: s.kind === 'ONE_OFF' ? 'Once' : `From ${short(s.startsOn)}${s.endsOn ? ` to ${short(s.endsOn)}` : ''}`,
    next: s.nextPickup ? dayLabel(s.nextPickup) : '—', status: s.active ? 'Active' : 'Stopped',
  }));
  const byDay = week.reduce<Record<string, PickupOccurrence[]>>((acc, o) => ((acc[o.date] ??= []).push(o), acc), {});

  return <>
    <Card className="routes-panel">
      <div className="panel-head"><h2>Next 7 days</h2></div>
      {!week.length ? <p className="muted">No pickups in the next 7 days. Add pickup days below.</p>
        : <div className="agenda">{Object.entries(byDay).map(([date, items]) => <section key={date} aria-label={dayLabel(date)}>
          <h3>{dayLabel(date)}</h3>
          <ul>{items.map(o => <li key={o.scheduleId + o.date} className={o.cancelled ? 'is-cancelled' : ''}>
            <span className="row-main"><strong>{o.windowLabel} · Zone {o.zone.code}</strong><span className="muted">{o.wasteLabel}{o.cancelled ? ` · Cancelled: ${o.cancelReason}` : ''}</span></span>
            {o.cancelled ? <Button onClick={() => restoreDay(o)}>Put back</Button> : <Button subtle onClick={() => cancelDay(o)}>Cancel this day</Button>}
          </li>)}</ul>
        </section>)}</div>}
    </Card>
    <Card className="routes-panel">
      <div className="panel-head"><h2>Pickup days by zone</h2><div className="actions"><Button onClick={load}>Refresh</Button><Button primary onClick={() => zones.length ? setEditing('new') : notify('Add a zone first, under Wards & zones.')}>Add pickup days</Button></div></div>
      <DataTable label="Pickup schedules" columns={columns} rows={rows} onSelect={r => setEditing(schedules.find(s => s.id === r.id)!)} rowLabel={r => `schedule ${r.zone} ${r.when} to edit it`} />
      <details className="how"><summary>How pickup days work</summary><p>Each zone can have weekly pickup days (for example every Monday and Thursday, 7–9 AM) and one-off extra pickups. Two pickups in the same zone cannot overlap in time. Residents see their zone’s next pickups in the app. When you add or change days, stop a schedule, or cancel or put back one day, every resident with a home in that zone gets a notification.</p></details>
    </Card>
    {editing && <ScheduleDialog schedule={editing === 'new' ? null : editing} zones={zones} close={() => setEditing(null)} saved={async text => { notify(text); setEditing(null); await load(); }} />}
    {modal && <FormDialog spec={modal} close={() => setModal(null)} saving={saving} />}
  </>;
}

function ScheduleDialog({ schedule, zones, close, saved }: { schedule: ApiSchedule | null; zones: ApiZone[]; close: () => void; saved: (text: string) => Promise<void> }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState(schedule?.kind ?? 'WEEKLY');
  const [days, setDays] = useState<number[]>(schedule?.weekdays ?? [1, 4]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { const d = ref.current; const back = document.activeElement as HTMLElement | null; d?.showModal(); d?.querySelector<HTMLElement>("input, select, textarea")?.focus(); return () => { d?.close(); queueMicrotask(() => back?.focus()); }; }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    if (kind === 'WEEKLY' && !days.length) { setError('Choose at least one day of the week.'); return; }
    setSaving(true); setError('');
    const common = { wasteType: f.wasteType as WasteType, weekdays: kind === 'WEEKLY' ? days : [], startsOn: f.startsOn, windowStart: f.windowStart, windowEnd: f.windowEnd, note: f.note.trim() || null };
    try {
      if (schedule) {
        const s = await schedulesApi.update(schedule.id, { ...common, ...(kind === 'WEEKLY' ? (f.endsOn ? { endsOn: f.endsOn } : { clearEndsOn: true }) : {}), active: f.status === 'active', expectedVersion: schedule.version });
        await saved(`Zone ${s.zone.code}: ${s.active ? s.summary : 'schedule stopped'}. Residents were told.`);
      } else {
        const s = await schedulesApi.create({ ...common, zoneId: f.zoneId, kind, endsOn: kind === 'WEEKLY' ? f.endsOn || null : null });
        await saved(`Zone ${s.zone.code}: ${s.summary} added. Residents were told.`);
      }
    } catch (e) { setError(errorText(e)); } finally { setSaving(false); }
  }

  return <dialog ref={ref} aria-labelledby="schedule-title" onCancel={e => { if (saving) e.preventDefault(); else close(); }}>
    <form onSubmit={submit}>
      <DialogHead id="schedule-title" close={close} disabled={saving}>{schedule ? `Pickup days in zone ${schedule.zone.code}` : 'Add pickup days'}</DialogHead>
      {!schedule && <div className="form-field"><label htmlFor="sch-zone">Zone</label><select id="sch-zone" name="zoneId" required autoFocus>{zones.map(z => <option key={z.id} value={z.id}>{z.code} · {z.name}</option>)}</select></div>}
      {!schedule && <fieldset className="form-field"><legend>How often</legend>
        <label className="inline"><input type="radio" name="kind" checked={kind === 'WEEKLY'} onChange={() => setKind('WEEKLY')} /> Every week</label>
        <label className="inline"><input type="radio" name="kind" checked={kind === 'ONE_OFF'} onChange={() => setKind('ONE_OFF')} /> Once (extra pickup)</label>
      </fieldset>}
      {kind === 'WEEKLY' && <fieldset className="form-field"><legend>Days</legend><div className="day-picks">
        {DAYS.map(([n, name]) => <label key={n} className="inline"><input type="checkbox" checked={days.includes(n)} onChange={e => setDays(e.target.checked ? [...days, n].sort() : days.filter(d => d !== n))} /> {name}</label>)}
      </div></fieldset>}
      <div className="form-field"><label htmlFor="sch-waste">Waste</label><select id="sch-waste" name="wasteType" defaultValue={schedule?.wasteType ?? 'MIXED'}>{Object.entries(WASTE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
      <div className="form-row">
        <div className="form-field"><label htmlFor="sch-start">{kind === 'WEEKLY' ? 'First day' : 'Date'}</label><input id="sch-start" name="startsOn" type="date" required defaultValue={schedule?.startsOn ?? kathmanduToday()} min={schedule ? undefined : kathmanduToday()} /></div>
        {kind === 'WEEKLY' && <div className="form-field"><label htmlFor="sch-end">Last day (optional)</label><input id="sch-end" name="endsOn" type="date" defaultValue={schedule?.endsOn ?? ''} /></div>}
      </div>
      <div className="form-row">
        <div className="form-field"><label htmlFor="sch-from">From</label><input id="sch-from" name="windowStart" type="time" required defaultValue={schedule?.windowStart ?? '07:00'} /></div>
        <div className="form-field"><label htmlFor="sch-to">To</label><input id="sch-to" name="windowEnd" type="time" required defaultValue={schedule?.windowEnd ?? '09:00'} /></div>
      </div>
      <div className="form-field"><label htmlFor="sch-note">Note for residents (optional)</label><input id="sch-note" name="note" maxLength={200} defaultValue={schedule?.note ?? ''} placeholder="e.g. Bring your waste to the lane corner." /></div>
      {schedule && <div className="form-field"><label htmlFor="sch-status">Status</label><select id="sch-status" name="status" defaultValue={schedule.active ? 'active' : 'stopped'}><option value="active">Active</option><option value="stopped">Stopped (residents no longer see it)</option></select></div>}
      {error && <p role="alert" className="form-error">{error}</p>}
      <p className="muted">Times are Nepal time. Residents of the zone get a notification about this change.</p>
      <div className="actions"><Button type="submit" primary disabled={saving}>{saving ? 'Saving…' : schedule ? 'Save changes' : 'Add pickup days'}</Button></div>
    </form>
  </dialog>;
}
