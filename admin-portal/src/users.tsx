import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Card, DataTable, FormDialog, InfoDialog, exportCSV, type Column, type ModalSpec } from './components';
import { ApiError, errorText, isAdmin, roleLabel, statusLabel, usersApi, type ApiUser, type AreaRef, type InviteResult, type RoleCode, type UserStatus } from './http';

type Row = { id: string; account: string; name: string; role: string; area: string; status: string };
const columns: Column<Row>[] = [{ label: 'Account', key: 'account', width: 225 }, { label: 'Name / team', key: 'name', width: 225 }, { label: 'Role', key: 'role', width: 150 }, { label: 'Area', key: 'area', width: 150 }, { label: 'Status', key: 'status', width: 220 }];
const ALL_WARDS = 'All wards';
const roleByLabel = Object.fromEntries(Object.entries(roleLabel).map(([code, label]) => [label, code])) as Record<string, RoleCode>;
const statusByLabel = Object.fromEntries(Object.entries(statusLabel).map(([code, label]) => [label, code])) as Record<string, UserStatus>;
const REFRESH_MS = 15_000;

const toRow = (u: ApiUser): Row => ({
  id: u.id,
  account: u.email ?? u.phone ?? '—',
  name: u.displayName,
  role: u.primaryRole ? roleLabel[u.primaryRole] : 'No role',
  area: u.serviceArea?.name ?? ALL_WARDS,
  status: statusLabel[u.status],
});

/**
 * Users page connected to the API: lists every account (residents who registered in the app,
 * invited staff, administrators), invites staff and changes role, area and status.
 */
export function UsersPage({ me, notify }: { me: ApiUser; notify: (text: string) => void }) {
  const [users, setUsers] = useState<ApiUser[] | null>(null);
  const [areas, setAreas] = useState<AreaRef[]>([]);
  const [loadError, setLoadError] = useState('');
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [areaId, setAreaId] = useState('');
  const [status, setStatus] = useState<UserStatus | ''>('');
  const [selected, setSelected] = useState('');
  const [modal, setModal] = useState<ModalSpec | null>(null);
  const [invite, setInvite] = useState<InviteResult | null>(null);
  const [saving, setSaving] = useState(false);
  const canManage = isAdmin(me);

  useEffect(() => { const t = setTimeout(() => setDebounced(query.trim()), 250); return () => clearTimeout(t); }, [query]);
  useEffect(() => { usersApi.serviceAreas().then(setAreas).catch(() => setAreas([])); }, []);

  const load = useCallback(async () => {
    try {
      setUsers(await usersApi.list({ q: debounced || undefined, status: status || undefined, serviceAreaId: areaId || undefined }));
      setLoadError('');
    } catch (e) { setLoadError(errorText(e)); }
  }, [debounced, status, areaId]);

  // Load on filter change and refresh in the background so new registrations appear.
  useEffect(() => {
    load();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') load(); }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const rows = useMemo(() => (users ?? []).map(toRow), [users]);
  const user = users?.find(u => u.id === selected) ?? users?.[0];
  const areaOptions = areas.map(a => a.name);
  const areaIdFor = (name: string) => (name === ALL_WARDS ? null : areas.find(a => a.name === name)?.id ?? null);

  async function run<T>(action: () => Promise<T>, success: string) {
    setSaving(true);
    try { const result = await action(); setModal(null); notify(success); await load(); return result; }
    catch (e) {
      notify(e instanceof ApiError && e.code === 'VERSION_CONFLICT' ? `${e.message}` : errorText(e));
      if (e instanceof ApiError && e.code === 'VERSION_CONFLICT') { setModal(null); await load(); }
      return undefined;
    } finally { setSaving(false); }
  }

  function addStaff() {
    setModal({
      title: 'Add staff account',
      note: 'An invitation link is created. Share it with the person so they can set a password.',
      submitLabel: 'Create invitation',
      fields: [
        { name: 'name', label: 'Name / team', value: '' },
        { name: 'email', label: 'Email', value: '', type: 'email' },
        { name: 'role', label: 'Role', value: 'Collector', options: ['Collector', 'Supervisor', 'Administrator'] },
        { name: 'area', label: 'Area', value: areaOptions[0] ?? ALL_WARDS, options: [...areaOptions, ALL_WARDS] },
      ],
      submit: async values => {
        const result = await run(() => usersApi.invite({
          displayName: values.name,
          email: values.email,
          role: roleByLabel[values.role] as Exclude<RoleCode, 'RESIDENT'>,
          serviceAreaId: values.role === 'Administrator' ? null : areaIdFor(values.area),
        }), `Invitation created for ${values.name}.`);
        if (result) { setInvite(result); setQuery(''); setAreaId(''); setStatus(''); setSelected(result.user.id); }
      },
    });
  }

  function editPermissions(target: ApiUser) {
    const fields: ModalSpec['fields'] = [
      { name: 'role', label: 'Role', value: target.primaryRole ? roleLabel[target.primaryRole] : 'Resident', options: Object.values(roleLabel) },
      { name: 'area', label: 'Area', value: target.serviceArea?.name ?? ALL_WARDS, options: [...areaOptions, ALL_WARDS] },
    ];
    if (target.status !== 'INVITED') fields.push({ name: 'status', label: 'Account status', value: statusLabel[target.status], options: ['Active', 'Suspended'] });
    setModal({
      title: `Edit permissions · ${target.displayName}`,
      note: 'Changing role or area signs the person out so the new access applies.',
      fields,
      submit: async values => {
        const role = roleByLabel[values.role];
        const serviceAreaId = role === 'ADMIN' ? null : areaIdFor(values.area);
        const nextStatus = values.status ? statusByLabel[values.status] : target.status;
        const accessChanged = role !== target.primaryRole || serviceAreaId !== (target.serviceArea?.id ?? null);
        if (!accessChanged && nextStatus === target.status) { setModal(null); return; }
        await run(async () => {
          let version = target.version;
          if (accessChanged) version = (await usersApi.updateAccess(target.id, { role, serviceAreaId, expectedVersion: version })).version;
          if (nextStatus !== target.status) await (nextStatus === 'SUSPENDED' ? usersApi.suspend(target.id, version) : usersApi.reactivate(target.id, version));
        }, `Permissions updated for ${target.displayName}.`);
      },
    });
  }

  async function reissue(target: ApiUser) {
    const result = await run(() => usersApi.reissueInvite(target.id), `New invitation link for ${target.displayName}.`);
    if (result) setInvite(result);
  }

  function download() {
    exportCSV('users', columns.map(c => c.label), rows.map(r => columns.map(c => r[c.key])));
    notify('Filtered users exported as CSV.');
  }

  const toolbar = <div className="toolbar">
    <input className="search" type="search" aria-label="Search users" placeholder="Search users" value={query} onChange={e => setQuery(e.target.value)} />
    <select aria-label="Filter by ward" value={areaId} onChange={e => setAreaId(e.target.value)}><option value="">All wards</option>{areas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
    <select aria-label="Filter by status" value={status} onChange={e => setStatus(e.target.value as UserStatus | '')}><option value="">All statuses</option>{(Object.keys(statusLabel) as UserStatus[]).map(s => <option key={s} value={s}>{statusLabel[s]}</option>)}</select>
    <Button onClick={download} disabled={!rows.length}>Export CSV</Button>
    <Button onClick={load}>Refresh</Button>
  </div>;

  return <div className="page-content">
    {toolbar}
    {loadError ? <Card><p role="alert">{loadError}</p><Button onClick={load}>Retry</Button></Card>
      : !users ? <p role="status">Loading users…</p>
      : <DataTable label="Users" columns={columns} rows={rows} selected={user?.id} onSelect={r => setSelected(r.id)} rowLabel={r => r.name} />}
    {user && <Card className="detail"><h2>Selected · {user.displayName}</h2><p>{[user.email, user.phone].filter(Boolean).join(' · ')} · {user.lastLoginAt ? `Last sign-in ${new Date(user.lastLoginAt).toLocaleString('en-GB', { timeZone: 'Asia/Kathmandu', dateStyle: 'medium', timeStyle: 'short' })}` : 'Never signed in'} · Joined {new Date(user.createdAt).toLocaleDateString('en-GB', { timeZone: 'Asia/Kathmandu', dateStyle: 'medium' })}</p></Card>}
    {canManage && <div className="actions">
      <Button primary onClick={addStaff} disabled={!areas.length}>+ Add staff account</Button>
      <Button disabled={!user || user.id === me.id} onClick={() => user && editPermissions(user)}>Edit permissions</Button>
      {user?.status === 'INVITED' && <Button disabled={saving} onClick={() => reissue(user)}>New invitation link</Button>}
    </div>}
    {modal && <FormDialog spec={modal} close={() => setModal(null)} saving={saving} />}
    {invite && <InfoDialog title="Invitation link" close={() => setInvite(null)}>
      <p>Share this single-use link with <strong>{invite.user.displayName}</strong> ({invite.user.email}). It expires {new Date(invite.expiresAt).toLocaleString('en-GB', { timeZone: 'Asia/Kathmandu', dateStyle: 'medium', timeStyle: 'short' })}.</p>
      <div className="invite-link"><input aria-label="Invitation link" readOnly value={invite.inviteUrl} onFocus={e => e.currentTarget.select()} /><Button onClick={() => navigator.clipboard?.writeText(invite.inviteUrl).then(() => notify('Link copied.'), () => notify('Copy failed. Select the link and copy it.'))}>Copy</Button></div>
      <p className="muted">Email delivery arrives with the notifications module. Until then, send this link yourself.</p>
    </InfoDialog>}
  </div>;
}
