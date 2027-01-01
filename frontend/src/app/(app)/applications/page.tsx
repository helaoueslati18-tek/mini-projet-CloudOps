'use client';
import { FormEvent, useState } from 'react';
import { Icon } from '@/components/Icon';
import { errMsg, useConfirm, useToast } from '@/components/feedback';
import { Badge, EmptyState, ErrorBox, Kpi, Modal, PageHeader, Pager, State } from '@/components/ui';
import { api } from '@/lib/api';
import { useUser } from '@/lib/auth';
import { exportCsv } from '@/lib/format';
import type { Application, Environment, Paginated, Project, Server } from '@/lib/types';
import { useFetch } from '@/lib/useFetch';

const STATUSES: Application['status'][] = ['RUNNING', 'STOPPED', 'FAILED', 'DEPLOYING'];

function AppForm({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const toast = useToast();
  const [projectId, setProjectId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const projects = useFetch<Paginated<Project>>('/projects?limit=100');
  const servers = useFetch<Paginated<Server>>('/servers?limit=100');
  const envs = useFetch<Environment[]>(projectId ? `/projects/${projectId}/environments` : null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const body: Record<string, string> = { projectId: f.projectId, environmentId: f.environmentId, serverId: f.serverId, name: f.name, version: f.version };
    if (f.repoUrl) body.repoUrl = f.repoUrl;
    setBusy(true);
    try {
      await api('/applications', { method: 'POST', body: JSON.stringify(body) });
      toast.success('Application créée');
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
        <label className="field">Nom<input name="name" required placeholder="api-gateway" /></label>
        <label className="field">Version<input name="version" required placeholder="1.0.0" /></label>
        <label className="field">Projet
          <select name="projectId" required value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">— Choisir —</option>
            {projects.data?.data.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="field">Environnement
          <select name="environmentId" required disabled={!projectId}>
            <option value="">{projectId ? '— Choisir —' : 'Choisissez un projet'}</option>
            {envs.data?.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.type})</option>)}
          </select>
        </label>
        <label className="field full">Serveur
          <select name="serverId" required>
            <option value="">— Choisir —</option>
            {servers.data?.data.map((s) => <option key={s.id} value={s.id}>{s.name} — {s.ipAddress}</option>)}
          </select>
        </label>
        <label className="field full">Dépôt Git (optionnel)<input name="repoUrl" type="url" placeholder="https://github.com/org/repo" /></label>
      </div>
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 20 }}>
        <button type="button" className="btn" onClick={onCancel}>Annuler</button>
        <button className="btn primary" disabled={busy}>{busy ? 'Création…' : 'Créer'}</button>
      </div>
    </form>
  );
}

export default function ApplicationsPage() {
  const { canWrite } = useUser();
  const toast = useToast();
  const confirm = useConfirm();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [projectId, setProjectId] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);

  const qs = new URLSearchParams({ page: String(page), limit: '15' });
  if (search) qs.set('search', search);
  if (status) qs.set('status', status);
  if (projectId) qs.set('projectId', projectId);
  const { data, loading, error, reload } = useFetch<Paginated<Application>>(`/applications?${qs}`, 30_000);
  const projects = useFetch<Paginated<Project>>('/projects?limit=100');
  const rows = data?.data ?? [];
  const count = (s: string) => rows.filter((a) => a.status === s).length;

  async function setAppStatus(a: Application, s: string) {
    try {
      await api(`/applications/${a.id}`, { method: 'PATCH', body: JSON.stringify({ status: s }) });
      toast.success(`${a.name} : ${s}`);
      reload();
    } catch (x) {
      toast.error(errMsg(x));
    }
  }
  async function remove(a: Application) {
    if (!(await confirm({ title: 'Supprimer l\'application', message: `Supprimer « ${a.name} » ?`, confirmLabel: 'Supprimer', danger: true }))) return;
    try {
      await api(`/applications/${a.id}`, { method: 'DELETE' });
      toast.success('Application supprimée');
      reload();
    } catch (x) {
      toast.error(errMsg(x));
    }
  }

  return (
    <>
      <PageHeader title="Applications" subtitle="Déploiements par serveur et environnement.">
        <button className="btn" onClick={() => exportCsv('applications.csv', rows.map((a) => ({ nom: a.name, version: a.version, statut: a.status, serveur: a.server?.name ?? '', projet: a.project?.name ?? '', environnement: a.environment?.name ?? '' })))}><Icon name="download" /> CSV</button>
        {canWrite && <button className="btn primary" onClick={() => setOpen(true)}><Icon name="plus" /> Nouvelle application</button>}
      </PageHeader>
      <div className="grid cols-4">
        <Kpi icon="box" tone="blue" label="Total" value={data?.meta.total ?? 0} />
        <Kpi icon="checkCircle" tone="green" label="En cours (page)" value={count('RUNNING')} />
        <Kpi icon="zap" tone="amber" label="Déploiement (page)" value={count('DEPLOYING')} />
        <Kpi icon="alert" tone="red" label="En échec (page)" value={count('FAILED')} />
      </div>
      <div className="toolbar">
        <div className="search"><Icon name="search" /><input placeholder="Rechercher…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} /></div>
        <select value={projectId} onChange={(e) => { setProjectId(e.target.value); setPage(1); }}>
          <option value="">Tous les projets</option>
          {projects.data?.data.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">Tous les statuts</option>
          {STATUSES.map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>
      <State loading={loading} error={error}>
        <div className="card flush">
          {rows.length === 0 ? <EmptyState icon="box" title="Aucune application" text="Déployez une application sur un serveur." /> : (
            <div className="table-wrap"><table className="tbl">
              <thead><tr><th>Application</th><th>Version</th><th>Projet</th><th>Serveur</th><th>Environnement</th><th>Statut</th>{canWrite && <th />}</tr></thead>
              <tbody>{rows.map((a) => (
                <tr key={a.id}>
                  <td className="cell-main">{a.name}</td>
                  <td className="mono">{a.version}</td>
                  <td>{a.project?.name ?? '—'}</td>
                  <td>{a.server ? <>{a.server.name} <span className="muted mono">{a.server.ipAddress}</span></> : '—'}</td>
                  <td>{a.environment ? <>{a.environment.name} <Badge value={a.environment.type} plain /></> : '—'}</td>
                  <td>{canWrite ? (
                    <select value={a.status} onChange={(e) => setAppStatus(a, e.target.value)} aria-label="Statut">{STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
                  ) : <Badge value={a.status} />}</td>
                  {canWrite && <td style={{ textAlign: 'right' }}><button className="btn sm danger" aria-label="Supprimer" onClick={() => remove(a)}><Icon name="trash" /></button></td>}
                </tr>
              ))}</tbody>
            </table></div>
          )}
          <Pager meta={data?.meta} onPage={setPage} />
        </div>
      </State>
      <Modal open={open} title="Nouvelle application" onClose={() => setOpen(false)}>
        {open && <AppForm onCancel={() => setOpen(false)} onDone={() => { setOpen(false); reload(); }} />}
      </Modal>
    </>
  );
}
