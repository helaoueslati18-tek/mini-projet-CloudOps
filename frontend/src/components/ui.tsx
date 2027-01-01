'use client';
import { ReactNode, useEffect, useMemo, useState } from 'react';
import { Icon, IconName } from './Icon';
import { initials, Level, usageLevel } from '@/lib/format';

export function Badge({ value, plain = false }: { value: string; plain?: boolean }) {
  return <span className={`badge ${value}${plain ? ' plain' : ''}`}>{value}</span>;
}
export function StatusDot({ value }: { value: string }) {
  return <span className={`status-dot ${value}`} title={value} />;
}
export function ErrorBox({ message }: { message: string | null }) {
  return message ? (
    <div className="alert-box error" role="alert">
      <Icon name="alert" />
      <span>{message}</span>
    </div>
  ) : null;
}
export function Skeleton({ height = 16, width = '100%' }: { height?: number; width?: number | string }) {
  return <div className="skeleton" style={{ height, width }} />;
}
export function SkeletonBlock({ rows = 4 }: { rows?: number }) {
  return (
    <div style={{ display: 'grid', gap: 12, padding: 4 }}>
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} height={18} width={`${90 - i * 8}%`} />
      ))}
    </div>
  );
}
/** Squelette pendant le chargement, erreur si besoin, sinon le contenu. */
export function State({ loading, error, children }: { loading: boolean; error: string | null; children: ReactNode }) {
  if (loading) return <SkeletonBlock />;
  if (error) return <ErrorBox message={error} />;
  return <>{children}</>;
}
export function EmptyState({ icon = 'info', title, text }: { icon?: IconName; title: string; text?: string }) {
  return (
    <div className="empty">
      <Icon name={icon} />
      <h3>{title}</h3>
      {text && <div>{text}</div>}
    </div>
  );
}
export function PageHeader({ title, subtitle, children }: { title: ReactNode; subtitle?: ReactNode; children?: ReactNode }) {
  return (
    <div className="page-header">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {children && <div className="actions">{children}</div>}
    </div>
  );
}
export function Kpi({ icon, tone = 'blue', label, value, sub }: { icon: IconName; tone?: 'blue' | 'green' | 'violet' | 'red' | 'amber'; label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="card kpi">
      <div className={`kpi-icon ${tone}`}>
        <Icon name={icon} />
      </div>
      <div>
        <div className="kpi-value">{value}</div>
        <div className="kpi-label">{label}</div>
        {sub && <div className="kpi-sub">{sub}</div>}
      </div>
    </div>
  );
}
export function Avatar({ first, last, large = false }: { first?: string; last?: string; large?: boolean }) {
  return <span className={`avatar${large ? ' lg' : ''}`}>{initials(first, last)}</span>;
}
export function Switch({ checked, onChange, disabled, label }: { checked: boolean; onChange: () => void; disabled?: boolean; label: string }) {
  return (
    <label className="switch" title={label}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={onChange} aria-label={label} />
      <span />
    </label>
  );
}
export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="segmented">
      {options.map((o) => (
        <button key={o.value} type="button" className={o.value === value ? 'active' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
export function Tabs<T extends string>({ value, tabs, onChange }: { value: T; tabs: { value: T; label: string; icon?: IconName; count?: number }[]; onChange: (v: T) => void }) {
  return (
    <div className="tabs">
      {tabs.map((t) => (
        <button key={t.value} type="button" className={`tab${t.value === value ? ' active' : ''}`} onClick={() => onChange(t.value)}>
          {t.icon && <Icon name={t.icon} />}
          {t.label}
          {t.count !== undefined && <span className="count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}
export function Modal({ open, title, onClose, children, footer, small = false }: { open: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; small?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${small ? ' sm' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <span className="spacer" />
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer">
            <Icon name="x" />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}
export function Pager({ meta, onPage }: { meta?: { total: number; page: number; totalPages: number }; onPage: (p: number) => void }) {
  if (!meta) return null;
  return (
    <div className="pager">
      <span>{meta.total} résultat(s)</span>
      <div className="pages">
        <button className="btn sm" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)} aria-label="Page précédente">
          <Icon name="chevronLeft" />
        </button>
        <span>Page {meta.page} / {Math.max(meta.totalPages, 1)}</span>
        <button className="btn sm" disabled={meta.page >= meta.totalPages} onClick={() => onPage(meta.page + 1)} aria-label="Page suivante">
          <Icon name="chevronRight" />
        </button>
      </div>
    </div>
  );
}
/** Tri côté client sur la page affichée. */
export function useSort<T>(rows: T[] | undefined, getters: Record<string, (r: T) => string | number>) {
  const [key, setKey] = useState<string | null>(null);
  const [dir, setDir] = useState<'asc' | 'desc'>('asc');
  const sorted = useMemo(() => {
    const list = rows ?? [];
    const get = key ? getters[key] : undefined;
    if (!get) return list;
    return [...list].sort((a, b) => {
      const x = get(a);
      const y = get(b);
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'fr', { numeric: true });
      return dir === 'asc' ? c : -c;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, key, dir]);
  function toggle(k: string) {
    if (key === k) setDir(dir === 'asc' ? 'desc' : 'asc');
    else {
      setKey(k);
      setDir('asc');
    }
  }
  return { sorted, sortKey: key, dir, toggle };
}
export function SortTh({ label, k, sortKey, dir, onSort }: { label: string; k: string; sortKey: string | null; dir: 'asc' | 'desc'; onSort: (k: string) => void }) {
  return (
    <th className="sortable" onClick={() => onSort(k)}>
      {label} {sortKey === k ? (dir === 'asc' ? '▲' : '▼') : ''}
    </th>
  );
}
export function Meter({ label, value }: { label: string; value: number | null | undefined }) {
  const v = value ?? 0;
  const level: Level = usageLevel(v);
  return (
    <div className="meter-row">
      <span className="label">{label}</span>
      <div className="progress" style={{ flex: 1 }}>
        <i className={level} style={{ width: `${Math.min(100, v)}%` }} />
      </div>
      <span className="val">{value == null ? '—' : `${v.toFixed(0)} %`}</span>
    </div>
  );
}
const LEVEL_COLOR: Record<Level, string> = { ok: 'var(--ok)', warn: 'var(--warn)', crit: 'var(--crit)' };
export function Gauge({ label, value, size = 120 }: { label: string; value: number | null | undefined; size?: number }) {
  const v = Math.max(0, Math.min(100, value ?? 0));
  const c = 2 * Math.PI * 48;
  return (
    <div className="gauge">
      <svg width={size} height={size} viewBox="0 0 120 120" role="img" aria-label={`${label} ${value == null ? 'indisponible' : v.toFixed(0) + ' %'}`}>
        <circle cx="60" cy="60" r="48" fill="none" strokeWidth="10" style={{ stroke: 'var(--border)' }} />
        <circle cx="60" cy="60" r="48" fill="none" strokeWidth="10" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - v / 100)} transform="rotate(-90 60 60)" style={{ stroke: LEVEL_COLOR[usageLevel(v)], transition: 'stroke-dashoffset 0.5s' }} />
        <text x="60" y="66" textAnchor="middle" fontSize="24" fontWeight="700" style={{ fill: 'var(--text)' }}>
          {value == null ? '—' : `${v.toFixed(0)}%`}
        </text>
      </svg>
      <div className="g-label">{label}</div>
    </div>
  );
}
