'use client';
import { useCallback, useEffect, useState } from 'react';

export type Theme = 'light' | 'dark';
const current = (): Theme => (typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');

/** Thème clair / sombre : <html data-theme>, mémorisé dans le navigateur. */
export function useTheme() {
  const [theme, setTheme] = useState<Theme>('light');
  useEffect(() => {
    setTheme(current());
    const obs = new MutationObserver(() => setTheme(current()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, []);
  const toggle = useCallback(() => {
    const next: Theme = current() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch { /* stockage indisponible */ }
  }, []);
  return { theme, toggle };
}

/** Couleurs des graphiques Recharts (SVG) selon le thème. */
export function useChartColors() {
  const d = useTheme().theme === 'dark';
  return {
    grid: d ? '#243252' : '#e2e8f0', axis: d ? '#8a99b5' : '#64748b', tooltipBg: d ? '#121b2f' : '#ffffff',
    tooltipBorder: d ? '#33456b' : '#cbd5e1', text: d ? '#e6ecf8' : '#0f172a',
    cpu: d ? '#5b9bff' : '#2563eb', ram: d ? '#34d17b' : '#16a34a', disk: d ? '#f4a63a' : '#d97706',
    ok: d ? '#34d17b' : '#16a34a', warn: d ? '#f4a63a' : '#d97706', crit: d ? '#f26b6b' : '#dc2626',
    info: d ? '#3cc4de' : '#0891b2', violet: d ? '#a78bfa' : '#7c3aed', muted: d ? '#8a99b5' : '#94a3b8',
  };
}
