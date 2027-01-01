'use client';
import { useEffect, useState } from 'react';
import { api } from './api';
import type { Metric } from './types';

/** Dernières mesures de plusieurs serveurs (une requête par serveur), rafraîchies périodiquement. */
export function useFleetMetrics(serverIds: string[], hours = 1, limit = 60, intervalMs = 30_000) {
  const [series, setSeries] = useState<Record<string, Metric[]>>({});
  const [loading, setLoading] = useState(true);
  const key = serverIds.join(',');

  useEffect(() => {
    if (!serverIds.length) {
      setSeries({});
      setLoading(false);
      return;
    }
    let cancelled = false;
    async function load() {
      const entries = await Promise.all(
        serverIds.map(async (id) => {
          try {
            return [id, await api<Metric[]>(`/monitoring/servers/${id}/metrics?hours=${hours}&limit=${limit}`)] as const;
          } catch {
            return [id, [] as Metric[]] as const;
          }
        }),
      );
      if (!cancelled) {
        setSeries(Object.fromEntries(entries));
        setLoading(false);
      }
    }
    load();
    const t = setInterval(load, intervalMs);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, hours, limit, intervalMs]);

  return { series, loading };
}
