import { useEffect, useId, useRef, type ReactNode } from 'react';
import { toCSV } from './csv';

export function Button({ children, onClick, primary = false, danger = false, subtle = false, disabled = false, type = 'button' }: { children: ReactNode; onClick?: () => void; primary?: boolean; danger?: boolean; subtle?: boolean; disabled?: boolean; type?: 'submit' | 'button' }) {
  const cls = ['button', primary && 'primary', danger && 'danger', subtle && 'subtle'].filter(Boolean).join(' ');
  return <button className={cls} type={type} onClick={onClick} disabled={disabled}>{children}</button>;
}
/** SafaiRoute Admin wordmark: the Figma brand symbol beside the product name. */
export function Brand() {
  return <span className="brand"><span className="brand-symbol"><img src="/assets/imgIconBrandActive.svg" alt="" width="24" height="24" /></span><span><strong>SafaiRoute</strong><small>Admin</small></span></span>;
}
export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`card ${className}`}>{children}</section>;
}
export type Column<T> = { label: string; key: keyof T; width?: number; render?: (row: T) => ReactNode };
export function DataTable<T extends { id: string }>({ label, columns, rows, onSelect, selected, rowLabel = row => row.id }: { label: string; columns: Column<T>[]; rows: T[]; onSelect?: (row: T) => void; selected?: string; rowLabel?: (row: T) => string }) {
  return <div className="table-scroll" tabIndex={0} role="region" aria-label={`${label} table`}><table><caption className="sr-only">{label}</caption><thead><tr>{columns.map(col => <th scope="col" key={String(col.key)} style={col.width ? { minWidth: col.width } : undefined}>{col.label}</th>)}</tr></thead><tbody>{rows.map(row => <tr key={row.id} className={[row.id === selected && 'is-selected', onSelect && 'is-clickable'].filter(Boolean).join(' ') || undefined} onClick={onSelect ? () => onSelect(row) : undefined}>{columns.map((col, i) => <td key={String(col.key)}>{i === 0 && onSelect ? <button className="row-select" aria-label={`Select ${rowLabel(row)}`} aria-pressed={row.id === selected} onClick={e => { e.stopPropagation(); onSelect(row); }}>{col.render ? col.render(row) : String(row[col.key])}</button> : col.render ? col.render(row) : String(row[col.key])}</td>)}</tr>)}{!rows.length && <tr><td colSpan={columns.length} className="empty">No matching records. Try a different search or filter.</td></tr>}</tbody></table></div>;
}
export function exportCSV(name: string, headers: string[], rows: (string | number)[][]) {
  const url = URL.createObjectURL(new Blob(['\uFEFF' + toCSV(headers, rows)], { type: 'text/csv;charset=utf-8;' }));
  const link = document.createElement('a'); link.href = url; link.download = `${name}.csv`; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export type Field = { name: string; label: string; value: string; options?: string[]; type?: string; optional?: boolean; hint?: string };
export type ModalSpec = { title: string; fields: Field[]; submit: (values: Record<string, string>) => Promise<void>; note?: string; submitLabel?: string };
export function FormDialog({ spec, close, saving }: { spec: ModalSpec; close: () => void; saving: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef(document.activeElement as HTMLElement | null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal(); dialog?.querySelector<HTMLElement>("[autofocus], input, select, textarea")?.focus();
    return () => { dialog?.close(); queueMicrotask(() => returnFocus.current?.focus()); };
  }, []);
  return <dialog ref={ref} aria-labelledby="dialog-title" onKeyDown={event => {
    if (event.key === 'Escape') { event.stopPropagation(); return; }
    if (event.key !== 'Tab') return;
    const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input, select, textarea'));
    const first = focusable[0], last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }} onCancel={event => { event.stopPropagation(); if (saving) event.preventDefault(); else close(); }}><form onSubmit={async event => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    if (spec.fields.some(f => !f.optional && !(values[f.name] ?? '').trim())) return;
    await spec.submit(Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()])));
  }}><DialogHead id="dialog-title" close={close} disabled={saving}>{spec.title}</DialogHead>{spec.fields.map((field, index) => <div className="form-field" key={field.name}><label htmlFor={`field-${field.name}`}>{field.label}</label>{field.options ? <select id={`field-${field.name}`} name={field.name} defaultValue={field.value} required autoFocus={index === 0}>{field.options.map(option => <option key={option}>{option}</option>)}</select> : field.type === 'textarea' ? <textarea autoFocus={index === 0} id={`field-${field.name}`} name={field.name} defaultValue={field.value} required rows={6} maxLength={20000} spellCheck={false} /> : <input autoFocus={index === 0} id={`field-${field.name}`} name={field.name} type={field.type ?? 'text'} defaultValue={field.value} required={!field.optional} maxLength={160} aria-describedby={field.hint ? `hint-${field.name}` : undefined} onInput={e => e.currentTarget.setCustomValidity(field.optional || e.currentTarget.value.trim() ? '' : 'Enter a value.')} />}{field.hint && <p className="field-hint" id={`hint-${field.name}`}>{field.hint}</p>}</div>)}{spec.note && <p className="muted">{spec.note}</p>}<div className="actions"><Button type="submit" primary disabled={saving}>{saving ? 'Saving…' : spec.submitLabel ?? 'Save changes'}</Button></div></form></dialog>;
}

/** Round ✕ button that closes a pop-up. */
export function CloseButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return <button type="button" className="dialog-close" aria-label="Close window" title="Close" onClick={onClick} disabled={disabled}>
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
  </button>;
}

/** Form pop-up title with the ✕ close button beside it. */
export function DialogHead({ id, close, disabled, children }: { id: string; close: () => void; disabled?: boolean; children: ReactNode }) {
  return <div className="form-dialog-head"><h2 id={id}>{children}</h2><CloseButton onClick={close} disabled={disabled} /></div>;
}

/** Read-only dialog with a Done button. */
export function InfoDialog({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef(document.activeElement as HTMLElement | null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => { dialog?.close(); queueMicrotask(() => returnFocus.current?.focus()); };
  }, []);
  return <dialog ref={ref} aria-labelledby="info-title" onKeyDown={e => { if (e.key === 'Escape') e.stopPropagation(); }} onCancel={e => { e.stopPropagation(); close(); }}><h2 id="info-title">{title}</h2>{children}<div className="actions"><Button primary onClick={close}>Done</Button></div></dialog>;
}

/**
 * Reusable pop-up dialog for inspecting a record selected from a table (Reports, People, Vehicles).
 * Title, status and a close button across the top; details in the middle; actions in a footer, the main one last.
 * Keeps Escape handling, backdrop dismiss and focus return consistent.
 */
export function DetailDialog({ title, meta, actions, close, size = 'wide', className = '', children }: {
  title: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  close: () => void;
  size?: 'wide' | 'medium';
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const returnFocus = useRef(document.activeElement as HTMLElement | null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => { dialog?.close(); queueMicrotask(() => returnFocus.current?.focus()); };
  }, []);
  return <dialog
    ref={ref}
    className={`detail-dialog detail-dialog-${size} ${className}`.trim()}
    aria-labelledby={titleId}
    onClick={e => { if (e.target === ref.current) close(); }}
    onCancel={e => { e.preventDefault(); close(); }}
  >
    <div className="detail-dialog-head">
      <div className="detail-dialog-meta">
        <h2 id={titleId}>{title}</h2>
        {meta && <div className="detail-dialog-sub">{meta}</div>}
      </div>
      <CloseButton onClick={close} />
    </div>
    <div className="detail-dialog-body">{children}</div>
    {actions && <div className="detail-dialog-foot actions">{actions}</div>}
  </dialog>;
}

/** Formats a zone without repeating its code when the name already includes it (e.g. "Zone A1" not "A1 · Zone A1"). */
export function zoneLabel(code: string, name: string) {
  return name.toLowerCase().includes(code.toLowerCase()) ? name : `Zone ${code} · ${name}`;
}

/** Clean two-column label/value grid for use inside DetailDialog. */
export function DetailFacts({ items }: { items: { label: string; value: ReactNode }[] }) {
  return <dl className="detail-facts">{items.map(item => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}</dl>;
}
