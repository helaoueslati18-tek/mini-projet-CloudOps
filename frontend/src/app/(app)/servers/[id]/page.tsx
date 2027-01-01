'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Icon } from '@/components/Icon';
import { errMsg, useToast } from '@/components/feedback';
import { Badge, EmptyState, Gauge, Kpi, PageHeader, Segmented, State } from '@/components/ui';
import { api } from '@/lib/api';
import { useUser } from '@/lib/auth';
import { average, fmtDayTime, fmtTime, relativeTime, round1 } from '@/lib/format';
import { useChartColors } from '@/lib/theme';
import type { Alert, Metric, Paginated, Server } from '@/lib/types';
import { useFetch } from '@/lib/useFetch';

const PERIODS = { '1': { hours: 1, limit: 60 }, '3': { hours: 3, limit: 180 }, '24': { hours: 24, limit: 400 }, '168': { hours: 168, limit: 600 } } as const;
type Period = keyof typeof PERIODS;
const NEXT_STATUS = ['ONLINE', 'OFFLINE', 'MAINTENANCE'];

export default function ServerDetailPage() {
  const { id } = useParams<{ id: string }>();
  const c = useChartColors();
  const toast = useToast();
  const { canWrite } = useUser();
  const [period, setPeriod] = useState<Period>('3');
  const { hours, limit } = PERIODS[period];

  const server = useFetch<Server>(`/servers/${id}`);
  const metrics = useFetch<Metric[]>(`/monitoring/servers/${id}/metrics?hours=${hours}&limit=${limit}`, 15_000);
  const up24 = useFetch<{ uptimePercent: number | null; samples: number }>(`/monitoring/servers/${id}/uptime?hours=24`, 60_000);
  const up7 = useFetch<{ uptimePercent: number | null; samples: number }>(`/monitoring/servers/${id}/uptime?hours=168`, 120_000);
  const alerts = useFetch<Paginated<Alert>>(`/alerts?serverId=${id}&limit=5`, 30_000);

  const list = metrics.data ?? [];
  const last = list[list.length - 1];
  const rows = useMemo(
    () => list.map((m) => ({
      time: hours >= 24 ? fmtDayTime(m.recordedAt) : fmtTime(m.recordedAt),
      CPU: round1(m.cpuUsage), RAM: round1(m.ramUsage), Disque: round1(m.diskUsage),
    })),
    [list, hours],
  );
  const avgCpu = average(list.map((m) => m.cpuUsage));
  const maxCpu = list.length ? Math.max(...list.map((m) => m.cpuUsage)) : null;
  const tooltip = { background: c.tooltipBg, border: `1px solid ${c.tooltipBorder}`, borderRadius: 10, color: c.text };

  async function setStatus(status: string) {
    try {
      await api(`/servers/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      toast.success(`Statut : ${status}`);
      server.reload();
    } catch (e) {
      toast.error(errMsg(e));
    }
  }

  const s = server.data;
  return (
    <>
      <Link href="/servers" className="back-link"><Icon name="arrowLeft" /> Serveurs</Link>
      <State loading={server.loading} error={server.error}>
        {s && (
          <>
            <PageHeader title={<>{s.name} <Badge value={s.status} /></>} subtitle={`${s.provider} · ${s.region} · ${s.ipAddress}`}>
              {canWrite && (
                <Segmented value={s.status} onChange={setStatus} options={NEXT_STATUS.map((v) => ({ value: v as Server['status'], label: v }))} />
              )}
            </PageHeader>

            <div className="grid cols-4">
              <Kpi icon="cpu" tone="blue" label="CPU moyen" value={avgCpu == null ? '—' : `${avgCpu.toFixed(1)} %`} sub={maxCpu == null ? undefined : `pic ${maxCpu.toFixed(1)} %`} />
              <Kpi icon="activity" tone="green" label="Disponibilité 24 h" value={up24.data?.uptimePercent != null ? `${up24.data.uptimePercent} %` : '—'} sub={`${up24.data?.samples ?? 0} mesures`} />
              <Kpi icon="clock" tone="violet" label="Disponibilité 7 j" value={up7.data?.uptimePercent != null ? `${up7.data.uptimePercent} %` : '—'} sub={`${up7.data?.samples ?? 0} mesures`} />
              <Kpi icon="refresh" tone="amber" label="Dernière mesure" value={last ? relativeTime(last.recordedAt) : '—'} sub="rafraîchi toutes les 15 s" />
            </div>

            <div className="grid cols-2-1">
              <div className="card">
                <div className="card-header">
                  <span className="card-title">Charge CPU et RAM</span>
                  <span className="spacer" />
                  <Segmented value={period} onChange={setPeriod} options={[{ value: '1', label: '1 h' }, { value: '3', label: '3 h' }, { value: '24', label: '24 h' }, { value: '168', label: '7 j' }]} />
                </div>
                {metrics.loading ? <State loading error={null}>{null}</State> : rows.length === 0 ? (
                  <EmptyState icon="activity" title="Pas encore de mesures" text="La première collecte a lieu dans la minute." />
                ) : (
                  <ResponsiveContainer width="100%" height={290}>
                    <LineChart data={rows}>
                      <CartesianGrid strokeDasharray="3 3" stroke={c.grid} />
                      <XAxis dataKey="time" stroke={c.axis} fontSize={12} minTickGap={40} />
                      <YAxis domain={[0, 100]} unit="%" stroke={c.axis} fontSize={12} />
                      <Tooltip contentStyle={tooltip} />
                      <Legend />
                      <ReferenceLine y={85} stroke={c.crit} strokeDasharray="4 4" label={{ value: 'seuil 85 %', fill: c.crit, fontSize: 11, position: 'insideTopRight' }} />
                      <Line type="monotone" dataKey="CPU" stroke={c.cpu} dot={false} strokeWidth={2} />
                      <Line type="monotone" dataKey="RAM" stroke={c.ram} dot={false} strokeWidth={2} />
                    </LineChart>
                  </ResponsiveContainer>
                )}
              </div>
              <div className="card">
                <div className="card-title" style={{ marginBottom: 12 }}>Utilisation actuelle</div>
                <div className="row" style={{ justifyContent: 'space-around' }}>
                  <Gauge label="CPU" value={last?.cpuUsage} size={96} />
                  <Gauge label="RAM" value={last?.ramUsage} size={96} />
                  <Gauge label="Disque" value={last?.diskUsage} size={96} />
                </div>
              </div>
            </div>

            <div className="grid cols-2-1">
              <div className="card">
                <div className="card-title" style={{ marginBottom: 12 }}>Occupation du disque</div>
                {rows.length === 0 ? <EmptyState icon="database" title="Aucune donnée" /> : (
                  <ResponsiveContainer width="100%" height={200}>
                    <AreaChart data={rows}>
                      <CartesianGrid strokeDasharray="3 3" stroke={c.grid} />
                      <XAxis dataKey="time" stroke={c.axis} fontSize={12} minTickGap={40} />
                      <YAxis domain={[0, 100]} unit="%" stroke={c.axis} fontSize={12} />
                      <Tooltip contentStyle={tooltip} />
                      <Area type="monotone" dataKey="Disque" stroke={c.disk} fill={c.disk} fillOpacity={0.18} strokeWidth={2} />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
              <div className="card">
                <div className="card-title" style={{ marginBottom: 12 }}>Caractéristiques</div>
                <dl className="kv">
                  <dt>Fournisseur</dt><dd>{s.provider}</dd>
                  <dt>Région</dt><dd>{s.region}</dd>
                  <dt>Adresse IP</dt><dd className="mono">{s.ipAddress}</dd>
                  <dt>vCPU</dt><dd>{s.cpuCores}</dd>
                  <dt>Mémoire</dt><dd>{s.ramGb} Go</dd>
                  <dt>Stockage</dt><dd>{s.storageGb} Go</dd>
                  <dt>Projet</dt><dd>{s.project ? <Link href={`/projects/${s.project.id}`}>{s.project.name}</Link> : '—'}</dd>
                </dl>
              </div>
            </div>

            <div className="grid cols-2">
              <div className="card flush">
                <div className="card-header" style={{ padding: '16px 18px 0' }}><span className="card-title">Applications hébergées</span></div>
                {!s.applications?.length ? <EmptyState icon="box" title="Aucune application" /> : (
                  <div className="table-wrap">
                    <table className="tbl">
                      <thead><tr><th>Nom</th><th>Version</th><th>Environnement</th><th>Statut</th></tr></thead>
                      <tbody>
                        {s.applications.map((a) => (
                          <tr key={a.id}>
                            <td className="cell-main">{a.name}</td>
                            <td className="mono">{a.version}</td>
                            <td>{a.environment ? <><span className="cell-main">{a.environment.name}</span> <Badge value={a.environment.type} plain /></> : '—'}</td>
                            <td><Badge value={a.status} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
              <div className="card">
                <div className="card-header"><span className="card-title">Historique des alertes</span><span className="spacer" /><Link href="/alerts">Toutes les alertes</Link></div>
                {!alerts.data?.data.length ? <EmptyState icon="checkCircle" title="Aucune alerte" text="Ce serveur n'a déclenché aucune alerte." /> : (
                  <ul className="timeline">
                    {alerts.data.data.map((a) => (
                      <li key={a.id}>
                        <span className={`tl-icon ${a.severity}`}><Icon name="alert" /></span>
                        <div className="tl-body">
                          <div className="tl-title">{a.message} <Badge value={a.status} /></div>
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
