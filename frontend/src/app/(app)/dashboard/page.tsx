'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Icon } from '@/components/Icon';
import { Badge, EmptyState, Gauge, Kpi, Meter, PageHeader, State } from '@/components/ui';
import { fmtTime, relativeTime } from '@/lib/format';
import { useChartColors } from '@/lib/theme';
import type { Alert, DashboardSummary, Metric, Paginated, Project, Server } from '@/lib/types';
import { useFetch } from '@/lib/useFetch';
import { useFleetMetrics } from '@/lib/useFleet';

const LINE_COLORS = ['#2563eb', '#16a34a', '#d97706', '#7c3aed', '#0891b2'];

export default function DashboardPage() {
  const c = useChartColors();
  const [projectId, setProjectId] = useState('');
  const projects = useFetch<Paginated<Project>>('/projects?limit=100');
  const q = projectId ? `?projectId=${projectId}` : '';
  const summary = useFetch<DashboardSummary>(`/dashboard/summary${q}`, 30_000);
  const servers = useFetch<Paginated<Server>>(`/servers?limit=100${projectId ? `&projectId=${projectId}` : ''}`, 60_000);

  const fleet = useMemo(
    () => [...(servers.data?.data ?? [])].sort((a, b) => (a.status === 'ONLINE' ? 0 : 1) - (b.status === 'ONLINE' ? 0 : 1)).slice(0, 5),
    [servers.data],
  );
  const { series } = useFleetMetrics(fleet.map((s) => s.id), 1, 60);

  const d = summary.data;
  const tooltip = { background: c.tooltipBg, border: `1px solid ${c.tooltipBorder}`, borderRadius: 10, color: c.text };
  const statusColor: Record<string, string> = { ONLINE: c.ok, OFFLINE: c.crit, MAINTENANCE: c.warn, RUNNING: c.ok, STOPPED: c.muted, FAILED: c.crit, DEPLOYING: c.warn };
  const serverPie = Object.entries(d?.serversByStatus ?? {}).map(([name, value]) => ({ name, value }));
  const appPie = Object.entries(d?.applicationsByStatus ?? {}).map(([name, value]) => ({ name, value }));
  const sevColor: Record<string, string> = { INFO: c.info, WARNING: c.warn, CRITICAL: c.crit };
  const sevBars = ['INFO', 'WARNING', 'CRITICAL'].map((s) => ({ name: s, alertes: d?.openAlertsBySeverity?.[s] ?? 0 }));

  // Fusionne les séries des serveurs par minute pour un graphique multi-lignes
  const cpuRows = useMemo(() => {
    const map = new Map<string, Record<string, string | number>>();
    for (const s of fleet) {
      for (const m of series[s.id] ?? ([] as Metric[])) {
        const t = fmtTime(m.recordedAt);
        const row = map.get(t) ?? { time: t };
        row[s.name] = Math.round(m.cpuUsage * 10) / 10;
        map.set(t, row);
      }
    }
    return Array.from(map.values());
  }, [fleet, series]);

  const online = d?.serversByStatus?.ONLINE ?? 0;
  const running = d?.applicationsByStatus?.RUNNING ?? 0;
  const critical = d?.openAlertsBySeverity?.CRITICAL ?? 0;

  return (
    <>
      <PageHeader title="Tableau de bord" subtitle="Vue d'ensemble de votre infrastructure">
        <span className="live-tag"><span className="pulse" /> Actualisé {summary.updatedAt ? relativeTime(summary.updatedAt.toISOString()) : '…'}</span>
        <select value={projectId} onChange={(e) => setProjectId(e.target.value)} aria-label="Filtrer par projet">
          <option value="">Tous les projets</option>
          {projects.data?.data.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <button className="btn" onClick={() => { summary.reload(); servers.reload(); }}><Icon name="refresh" /> Actualiser</button>
      </PageHeader>

      <State loading={summary.loading} error={summary.error}>
        {d && (
          <>
            <div className="grid cols-4">
              <Kpi icon="folder" tone="blue" label="Projets" value={d.totals.projects} />
              <Kpi icon="server" tone="green" label="Serveurs" value={d.totals.servers} sub={`${online} en ligne`} />
              <Kpi icon="box" tone="violet" label="Applications" value={d.totals.applications} sub={`${running} en cours d'exécution`} />
              <Kpi icon="bell" tone={d.totals.openAlerts ? 'red' : 'green'} label="Alertes ouvertes" value={d.totals.openAlerts} sub={critical ? `${critical} critique(s)` : 'Aucune critique'} />
            </div>

            <div className="grid cols-2-1">
              <div className="card">
                <div className="card-header"><span className="card-title">CPU par serveur</span><span className="card-sub">dernière heure, jusqu'à 5 serveurs</span></div>
                {cpuRows.length === 0 ? (
                  <EmptyState icon="activity" title="Pas encore de mesures" text="La première collecte a lieu dans la minute." />
                ) : (
                  <ResponsiveContainer width="100%" height={270}>
                    <LineChart data={cpuRows}>
                      <CartesianGrid strokeDasharray="3 3" stroke={c.grid} />
                      <XAxis dataKey="time" stroke={c.axis} fontSize={12} minTickGap={30} />
                      <YAxis domain={[0, 100]} unit="%" stroke={c.axis} fontSize={12} />
                      <Tooltip contentStyle={tooltip} />
                      <Legend />
                      {fleet.map((s, i) => <Line key={s.id} type="monotone" dataKey={s.name} stroke={LINE_COLORS[i % LINE_COLORS.length]} dot={false} strokeWidth={2} connectNulls />)}
                    </LineChart>
                  </ResponsiveContainer>
                )}
              </div>
              <div className="card">
                <div className="card-header"><span className="card-title">Utilisation moyenne</span><span className="card-sub">15 dernières minutes</span></div>
                <div className="row" style={{ justifyContent: 'space-around', alignItems: 'flex-start' }}>
                  <Gauge label="CPU" value={d.averageUsage.cpu} size={104} />
                  <Gauge label="RAM" value={d.averageUsage.ram} size={104} />
                  <Gauge label="Disque" value={d.averageUsage.disk} size={104} />
                </div>
              </div>
            </div>

            <div className="grid cols-3">
              <div className="card">
                <div className="card-title" style={{ marginBottom: 6 }}>Serveurs par statut</div>
                {serverPie.length === 0 ? <EmptyState icon="server" title="Aucun serveur" /> : (
                  <ResponsiveContainer width="100%" height={220}>
                    <PieChart>
                      <Pie data={serverPie} dataKey="value" nameKey="name" innerRadius={52} outerRadius={82} paddingAngle={3} stroke="none">
                        {serverPie.map((s) => <Cell key={s.name} fill={statusColor[s.name] ?? c.muted} />)}
                      </Pie>
                      <Tooltip contentStyle={tooltip} />
                      <Legend />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </div>
              <div className="card">
                <div className="card-title" style={{ marginBottom: 6 }}>Applications par statut</div>
                {appPie.length === 0 ? <EmptyState icon="box" title="Aucune application" /> : (
                  <ResponsiveContainer width="100%" height={220}>
                    <PieChart>
                      <Pie data={appPie} dataKey="value" nameKey="name" innerRadius={52} outerRadius={82} paddingAngle={3} stroke="none">
                        {appPie.map((s) => <Cell key={s.name} fill={statusColor[s.name] ?? c.muted} />)}
                      </Pie>
                      <Tooltip contentStyle={tooltip} />
                      <Legend />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </div>
              <div className="card">
                <div className="card-title" style={{ marginBottom: 6 }}>Alertes ouvertes par gravité</div>
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={sevBars}>
                    <CartesianGrid strokeDasharray="3 3" stroke={c.grid} />
                    <XAxis dataKey="name" stroke={c.axis} fontSize={12} />
                    <YAxis allowDecimals={false} stroke={c.axis} fontSize={12} />
                    <Tooltip contentStyle={tooltip} cursor={{ fill: 'transparent' }} />
                    <Bar dataKey="alertes" radius={[6, 6, 0, 0]}>
                      {sevBars.map((s) => <Cell key={s.name} fill={sevColor[s.name]} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="grid cols-2">
              <div className="card">
                <div className="card-header"><span className="card-title">Santé de la flotte</span><span className="spacer" /><Link href="/servers">Tous les serveurs</Link></div>
                {fleet.length === 0 ? <EmptyState icon="server" title="Aucun serveur" /> : (
                  <div style={{ display: 'grid', gap: 16 }}>
                    {fleet.map((s) => {
                      const last = (series[s.id] ?? [])[(series[s.id] ?? []).length - 1];
                      return (
                        <div key={s.id}>
                          <div className="row" style={{ marginBottom: 6 }}>
                            <Link href={`/servers/${s.id}`} className="cell-main">{s.name}</Link>
                            <span className="muted">{s.provider} · {s.region}</span>
                            <span className="spacer" />
                            <Badge value={s.status} />
                          </div>
                          <div style={{ display: 'grid', gap: 4 }}>
                            <Meter label="CPU" value={last?.cpuUsage} />
                            <Meter label="RAM" value={last?.ramUsage} />
                            <Meter label="Disk" value={last?.diskUsage} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              <div className="card">
                <div className="card-header"><span className="card-title">Dernières alertes</span><span className="spacer" /><Link href="/alerts">Voir tout</Link></div>
                {d.recentAlerts.length === 0 ? <EmptyState icon="checkCircle" title="Aucune alerte" text="Tout est calme." /> : (
                  <ul className="timeline">
                    {d.recentAlerts.map((a: Alert) => (
                      <li key={a.id}>
                        <span className={`tl-icon ${a.severity}`}><Icon name="alert" /></span>
                        <div className="tl-body">
                          <div className="tl-title">{a.server.name} <Badge value={a.status} /></div>
                          <div>{a.message}</div>
                          <div className="tl-meta">{a.severity} · {relativeTime(a.triggeredAt)}</div>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </>
        )}
      </State>
    </>
  );
}
