export const fmtDateTime = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
export const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
export const fmtDayTime = (iso: string) => new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export function relativeTime(iso?: string | null): string {
  if (!iso) return '—';
  const s = Math.floor(Math.max(0, Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 45) return "à l'instant";
  const m = Math.floor(s / 60);
  if (m < 60) return `il y a ${m} min`;
  const h = Math.floor(m / 60);
  return h < 24 ? `il y a ${h} h` : `il y a ${Math.floor(h / 24)} j`;
}

export const initials = (first?: string, last?: string) => `${first?.[0] ?? ''}${last?.[0] ?? ''}`.toUpperCase() || '?';
export type Level = 'ok' | 'warn' | 'crit';
export const usageLevel = (v: number): Level => (v >= 85 ? 'crit' : v >= 70 ? 'warn' : 'ok');
export const round1 = (n: number) => Math.round(n * 10) / 10;
export const average = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);

type Csv = string | number | boolean | null | undefined;
/** Télécharge un CSV (séparateur « ; », BOM UTF-8 pour Excel). */
export function exportCsv(filename: string, rows: Record<string, Csv>[]): void {
  if (!rows.length) return;
  const esc = (v: Csv) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const heads = Object.keys(rows[0]);
  const body = [heads.map(esc).join(';'), ...rows.map((r) => heads.map((h) => esc(r[h])).join(';'))].join('\n');
  const url = URL.createObjectURL(new Blob(['﻿' + body], { type: 'text/csv;charset=utf-8;' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
