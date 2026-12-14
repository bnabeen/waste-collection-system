import { useEffect, useRef, type ReactNode } from 'react';
import { toCSV } from './data';

export function Button({ children, onClick, primary = false, disabled = false, type = 'button' }: { children: ReactNode; onClick?: () => void; primary?: boolean; disabled?: boolean; type?: 'submit' | 'button' }) {
  return <button className={`button${primary ? ' primary' : ''}`} type={type} onClick={onClick} disabled={disabled}>{children}</button>;
}
export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`card ${className}`}>{children}</section>;
}
export function Stats({ items }: { items: [string, string, string][] }) {
  return <div className="stats">{items.map(([label, value, note]) => <Card key={label} className="stat"><h2>{label}</h2><strong>{value}</strong><small>{note}</small></Card>)}</div>;
}
export type Column<T> = { label: string; key: keyof T; width: number };
export function DataTable<T extends { id: string }>({ label, columns, rows, onSelect, selected, rowLabel = row => row.id }: { label: string; columns: Column<T>[]; rows: T[]; onSelect?: (row: T) => void; selected?: string; rowLabel?: (row: T) => string }) {
  return <div className="table-scroll" tabIndex={0} role="region" aria-label={`${label} table`}><table><caption className="sr-only">{label}</caption><colgroup>{columns.map((col, i) => <col key={String(col.key)} style={i === columns.length - 1 ? undefined : { width: `${(col.width + (i === 0 ? 12 : 0)) / 1010 * 100}%` }} />)}</colgroup><thead><tr>{columns.map(col => <th scope="col" key={String(col.key)}>{col.label}</th>)}</tr></thead><tbody>{rows.map(row => <tr key={row.id}>{columns.map((col, i) => <td key={String(col.key)}>{i === 0 && onSelect ? <button className="row-select" aria-label={`Select ${rowLabel(row)}`} aria-pressed={row.id === selected} onClick={() => onSelect(row)}>{String(row[col.key])}</button> : String(row[col.key])}</td>)}</tr>)}{!rows.length && <tr><td colSpan={columns.length} className="empty">No matching records. Try changing your filters.</td></tr>}</tbody></table></div>;
}
export function exportCSV(name: string, headers: string[], rows: (string | number)[][]) {
  const url = URL.createObjectURL(new Blob(['\uFEFF' + toCSV(headers, rows)], { type: 'text/csv;charset=utf-8;' }));
  const link = document.createElement('a'); link.href = url; link.download = `${name}-demo.csv`; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function Chart() {
  const values = [62, 78, 67, 90, 84, 95, 88];
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  return <Card className="chart-card"><h2>Collection completion · last 7 days</h2><div className="chart" role="img" aria-label={days.map((d, i) => `${d}: ${values[i]}%`).join(', ')}>{values.map((value, i) => <div className="chart-column" key={days[i]}><div className={`bar ${i === 5 ? 'highlight' : ''}`} style={{ height: value * 1.6 }} title={`${days[i]}: ${value}%`} /><span>{days[i][0]}</span></div>)}</div></Card>;
}
export function RouteMap() {
  return <div className="map-viewport"><div className="route-map" role="img" aria-label="Illustrative route schematic connecting Ward A and Ward B; not a live geographic map."><img src="/assets/imgIllustrativeMap.svg" width="350" height="196" alt="" /><img className="map-area" src="/assets/imgGroup.svg" width="334" height="176" alt="" /><img className="map-roads" src="/assets/imgGroup1.svg" width="372.001" height="222.002" alt="" /><img className="map-path" src="/assets/imgVector.svg" width="255.001" height="53" alt="" /><img className="map-stops" src="/assets/imgGroup2.svg" width="273" height="71" alt="" /><span className="ward-a">Ward A</span><span className="ward-b">Ward B</span></div></div>;
}
export type Field = { name: string; label: string; value: string; options?: string[]; type?: string };
export type ModalSpec = { title: string; fields: Field[]; submit: (values: Record<string, string>) => Promise<void>; note?: string; submitLabel?: string };
export function FormDialog({ spec, close, saving }: { spec: ModalSpec; close: () => void; saving: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef(document.activeElement as HTMLElement | null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => { dialog?.close(); queueMicrotask(() => returnFocus.current?.focus()); };
  }, []);
  return <dialog ref={ref} aria-labelledby="dialog-title" onKeyDown={event => {
    if (event.key !== 'Tab') return;
    const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input, select, textarea'));
    const first = focusable[0], last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }} onCancel={event => { if (saving) event.preventDefault(); else close(); }}><form onSubmit={async event => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    if (Object.values(values).some(v => !v.trim())) return;
    await spec.submit(Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()])));
  }}><h2 id="dialog-title">{spec.title}</h2>{spec.fields.map(field => <div className="form-field" key={field.name}><label htmlFor={`field-${field.name}`}>{field.label}</label>{field.options ? <select id={`field-${field.name}`} name={field.name} defaultValue={field.value} required>{field.options.map(option => <option key={option}>{option}</option>)}</select> : field.type === 'textarea' ? <textarea id={`field-${field.name}`} name={field.name} defaultValue={field.value} required rows={6} maxLength={20000} spellCheck={false} /> : <input id={`field-${field.name}`} name={field.name} type={field.type ?? 'text'} defaultValue={field.value} required maxLength={160} onInput={e => e.currentTarget.setCustomValidity(e.currentTarget.value.trim() ? '' : 'Enter a value.')} />}</div>)}<p className="muted">{spec.note ?? 'Demo only · changes are saved in this browser.'}</p><div className="actions"><Button onClick={close} disabled={saving}>Cancel</Button><Button type="submit" primary disabled={saving}>{saving ? 'Saving…' : spec.submitLabel ?? 'Save changes'}</Button></div></form></dialog>;
}

/** Read-only dialog, e.g. to hand over a staff invitation link. */
export function InfoDialog({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef(document.activeElement as HTMLElement | null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => { dialog?.close(); queueMicrotask(() => returnFocus.current?.focus()); };
  }, []);
  return <dialog ref={ref} aria-labelledby="info-title" onCancel={close}><h2 id="info-title">{title}</h2>{children}<div className="actions"><Button primary onClick={close}>Done</Button></div></dialog>;
}
