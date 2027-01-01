'use client';
import Link from 'next/link';
import { FormEvent, useState } from 'react';
import { Icon } from '@/components/Icon';
import { errMsg, useConfirm, useToast } from '@/components/feedback';
import { Badge, EmptyState, ErrorBox, Kpi, Modal, PageHeader, Pager, State, Switch, Tabs } from '@/components/ui';
import { api } from '@/lib/api';
import { useUser } from '@/lib/auth';
import { fmtDateTime, relativeTime } from '@/lib/format';
import type { Alert, AlertRule, Paginated, Server } from '@/lib/types';
import { useFetch } from '@/lib/useFetch';

const OPS: Record<string, string> = { GT: '>', GTE: '≥', LT: '<', LTE: '≤' };

function Incidents() {
  const { canWrite } = useUser();
  const toast = useToast();
  const [status, setStatus] = useState('');
  const [severity, setSeverity] = useState('');
  const [page, setPage] = useState(1);
  const qs = new URLSearchParams({ page: String(page), limit: '10' });
  if (status) qs.set('status', status);
  if (severity) qs.set('severity', severity);
  const { data, loading, error, reload } = useFetch<Paginated<Alert>>(`/alerts?${qs}`, 20_000);
  const open = useFetch<Paginated<Alert>>('/alerts?status=OPEN&limit=1', 20_000);
  const ack = useFetch<Paginated<Alert>>('/alerts?status=ACKNOWLEDGED&limit=1', 20_000);
  const crit = useFetch<Paginated<Alert>>('/alerts?status=OPEN&severity=CRITICAL&limit=1', 20_000);

  async function act(a: Alert, action: 'acknowledge' | 'resolve') {
    try {
      await api(`/alerts/${a.id}/${action}`, { method: 'PATCH' });
      toast.success(action === 'resolve' ? 'Alerte résolue' : 'Alerte prise en compte');
      reload(); open.reload(); ack.reload(); crit.reload();
    } catch (e) {
      toast.error(errMsg(e));
    }
  }
  return (
    <>
      <div className="grid cols-3">
        <Kpi icon="bell" tone="red" label="Ouvertes" value={open.data?.meta.total ?? 0} />
        <Kpi icon="alert" tone="red" label="Critiques ouvertes" value={crit.data?.meta.total ?? 0} />
        <Kpi icon="eye" tone="amber" label="Prises en compte" value={ack.data?.meta.total ?? 0} />
      </div>
      <div className="toolbar">
        <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">Tous les statuts</option><option>OPEN</option><option>ACKNOWLEDGED</option><option>RESOLVED</option>
        </select>
        <select value={severity} onChange={(e) => { setSeverity(e.target.value); setPage(1); }}>
          <option value="">Toutes les sévérités</option><option>CRITICAL</option><option>WARNING</option><option>INFO</option>
        </select>
      </div>
      <State loading={loading} error={error}>
        <div className="card">
          {!data?.data.length ? <EmptyState icon="checkCircle" title="Aucune alerte" text="Tout est calme." /> : (
            <ul className="timeline">
              {data.data.map((a) => (
                <li key={a.id}>
                  <span className={`tl-icon ${a.severity}`}><Icon name="alert" /></span>
                  <div className="tl-body">
                    <div className="tl-title">{a.message} <Badge value={a.severity} /> <Badge value={a.status} /></div>
                    <div className="tl-meta">
                      <Link href={`/servers/${a.server.id}`}>{a.server.name}</Link> · valeur {a.value.toFixed(1)} % · {relativeTime(a.triggeredAt)} ({fmtDateTime(a.triggeredAt)})
                      {a.resolvedAt && <> · résolue {fmtDateTime(a.resolvedAt)}</>}
                    </div>
                  </div>
                  {canWrite && a.status !== 'RESOLVED' && (
                    <div className="row">
                      {a.status === 'OPEN' && <button className="btn sm" onClick={() => act(a, 'acknowledge')}><Icon name="eye" /> Prendre en compte</button>}
                      <button className="btn sm primary" onClick={() => act(a, 'resolve')}><Icon name="check" /> Résoudre</button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          <Pager meta={data?.meta} onPage={setPage} />
        </div>
      </State>
    </>
  );
}

function RuleForm({ servers, onDone, onCancel }: { servers: Server[]; onDone: () => void; onCancel: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const body: Record<string, string | number | boolean> = { name: f.name, metric: f.metric, operator: f.operator, threshold: Number(f.threshold), severity: f.severity, enabled: true };
    if (f.serverId) body.serverId = f.serverId;
    setBusy(true);
    try {
      await api('/alert-rules', { method: 'POST', body: JSON.stringify(body) });
      toast.success('Règle créée');
      onDone();
    } catch (x) {
      setError(errMsg(x));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit}>
      <ErrorBox message={error} />
      <div className="form-grid">
        <label className="field full">Nom<input name="name" required placeholder="CPU critique" /></label>
        <label className="field">Métrique<select name="metric" defaultValue="CPU"><option>CPU</option><option>RAM</option><option>DISK</option></select></label>
        <label className="field">Opérateur<select name="operator" defaultValue="GT">{Object.entries(OPS).map(([k, v]) => <option key={k} value={k}>{v} ({k})</option>)}</select></label>
        <label className="field">Seuil (%)<input name="threshold" type="number" min={0} max={100} step="any" required defaultValue={85} /></label>
        <label className="field">Sévérité<select name="severity" defaultValue="WARNING"><option>INFO</option><option>WARNING</option><option>CRITICAL</option></select></label>
        <label className="field full">Serveur
          <select name="serverId" defaultValue=""><option value="">Tous les serveurs</option>{servers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        </label>
      </div>
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 20 }}>
        <button type="button" className="btn" onClick={onCancel}>Annuler</button>
        <button className="btn primary" disabled={busy}>{busy ? 'Création…' : 'Créer la règle'}</button>
      </div>
    </form>
  );
}

function Rules() {
  const { canWrite } = useUser();
  const toast = useToast();
  const confirm = useConfirm();
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const { data, loading, error, reload } = useFetch<Paginated<AlertRule>>(`/alert-rules?page=${page}&limit=10`);
  const servers = useFetch<Paginated<Server>>('/servers?limit=100');

  async function toggle(r: AlertRule) {
    try {
      await api(`/alert-rules/${r.id}`, { method: 'PATCH', body: JSON.stringify({ enabled: !r.enabled }) });
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    }
  }
  async function remove(r: AlertRule) {
    if (!(await confirm({ title: 'Supprimer la règle', message: `Supprimer « ${r.name} » ?`, confirmLabel: 'Supprimer', danger: true }))) return;
    try {
      await api(`/alert-rules/${r.id}`, { method: 'DELETE' });
      toast.success('Règle supprimée');
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    }
  }
  return (
    <>
      {canWrite && <div className="toolbar"><span className="spacer" /><button className="btn primary" onClick={() => setOpen(true)}><Icon name="plus" /> Nouvelle règle</button></div>}
      <State loading={loading} error={error}>
        <div className="card flush">
          {!data?.data.length ? <EmptyState icon="shield" title="Aucune règle" text="Créez une règle pour être alerté automatiquement." /> : (
            <div className="table-wrap"><table className="tbl">
              <thead><tr><th>Règle</th><th>Condition</th><th>Portée</th><th>Sévérité</th><th>Active</th>{canWrite && <th />}</tr></thead>
              <tbody>{data.data.map((r) => (
                <tr key={r.id}>
                  <td className="cell-main">{r.name}</td>
                  <td className="mono">{r.metric} {OPS[r.operator]} {r.threshold} %</td>
                  <td>{r.server?.name ?? 'Tous les serveurs'}</td>
                  <td><Badge value={r.severity} /></td>
                  <td><Switch checked={r.enabled} disabled={!canWrite} onChange={() => toggle(r)} label={`Activer ${r.name}`} /></td>
                  {canWrite && <td style={{ textAlign: 'right' }}><button className="btn sm danger" aria-label="Supprimer" onClick={() => remove(r)}><Icon name="trash" /></button></td>}
                </tr>
              ))}</tbody>
            </table></div>
          )}
          <Pager meta={data?.meta} onPage={setPage} />
        </div>
      </State>
      <Modal open={open} title="Nouvelle règle d'alerte" onClose={() => setOpen(false)}>
        {open && <RuleForm servers={servers.data?.data ?? []} onCancel={() => setOpen(false)} onDone={() => { setOpen(false); reload(); }} />}
      </Modal>
    </>
  );
}

export default function AlertsPage() {
  const [tab, setTab] = useState<'incidents' | 'rules'>('incidents');
  return (
    <>
      <PageHeader title="Alertes" subtitle="Incidents en cours et règles de détection (vérifiées chaque minute)." />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'incidents', label: 'Incidents', icon: 'bell' }, { value: 'rules', label: 'Règles', icon: 'shield' }]} />
      {tab === 'incidents' ? <Incidents /> : <Rules />}
    </>
  );
}
