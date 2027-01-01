'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { Badge } from './ui';
import { relativeTime } from '@/lib/format';
import type { Alert } from '@/lib/types';

/** Cloche : alertes ouvertes les plus récentes. */
export function NotificationBell({ alerts, total }: { alerts: Alert[]; total: number }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  return (
    <div className="dropdown-wrap" ref={ref}>
      <button className="icon-btn" onClick={() => setOpen(!open)} aria-label={`Alertes ouvertes : ${total}`} aria-expanded={open}>
        <Icon name="bell" />
        {total > 0 && <span className="dot">{total > 99 ? '99+' : total}</span>}
      </button>
      {open && (
        <div className="dropdown">
          <div className="dropdown-head">
            <span>Alertes ouvertes</span>
            <Link href="/alerts" onClick={() => setOpen(false)}>Tout voir</Link>
          </div>
          {alerts.length === 0 ? (
            <div className="dropdown-empty">Aucune alerte ouverte</div>
          ) : (
            alerts.map((a) => (
              <Link key={a.id} href="/alerts" className="dropdown-item" onClick={() => setOpen(false)}>
                <Badge value={a.severity} plain />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{a.server.name}</div>
                  <div className="muted" style={{ fontSize: '0.82rem' }}>{a.message} · {relativeTime(a.triggeredAt)}</div>
                </div>
              </Link>
            ))
          )}
        </div>
      )}
    </div>
  );
}
