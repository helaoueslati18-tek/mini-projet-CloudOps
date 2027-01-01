'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { FormEvent, useState } from 'react';
import { Icon } from '@/components/Icon';
import { errMsg, useConfirm, useToast } from '@/components/feedback';
import { Avatar, Badge, EmptyState, ErrorBox, Kpi, PageHeader, State, Tabs } from '@/components/ui';
import { api } from '@/lib/api';
import { useUser } from '@/lib/auth';
import type { Application, Environment, Paginated, Project, Server } from '@/lib/types';
import { useFetch } from '@/lib/useFetch';

type Tab = 'env' | 'team' | 'servers' | 'apps';

export default function ProjectDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { canWrite } = useUser();
  const toast = useToast();
  const confirm = useConfirm();
  const [tab, setTab] = useState<Tab>('env');
  const [error, setError] = useState<string | null>(null);
  const project = useFetch<Project>(`/projects/${id}`);
  const envs = useFetch<Environment[]>(`/projects/${id}/environments`);
  const servers = useFetch<Paginated<Server>>(`/servers?projectId=${id}&limit=100`);
  const apps = useFetch<Paginated<Application>>(`/applications?projectId=${id}&limit=100`);

  async function act(fn: () => Promise<unknown>, ok: string, after: () => void) {
    try {
      await fn();
      toast.success(ok);
      setError(null);
      after();
    } catch (e) {
      setError(errMsg(e));
    }
  }
  const addEnv = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = Object.fromEntries(new FormData(form)) as Record<string, string>;
    const body: Record<string, string> = { name: f.name, type: f.type };
    if (f.url) body.url = f.url;
    return act(() => api(`/projects/${id}/environments`, { method: 'POST', body: JSON.stringify(body) }), 'Environnement ajouté', () => { form.reset(); envs.reload(); project.reload(); });
  };
  const addMember = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = Object.fromEntries(new FormData(form)) as Record<string, string>;
    return act(() => api(`/projects/${id}/members`, { method: 'POST', body: JSON.stringify({ email: f.email, role: f.role }) }), 'Membre ajouté', () => { form.reset(); project.reload(); });
  };
  async function del(path: string, title: string, ok: string, after: () => void) {
    if (!(await confirm({ title, message: 'Cette action est définitive.', confirmLabel: 'Supprimer', danger: true }))) return;
    act(() => api(path, { method: 'DELETE' }), ok, after);
  }

  const p = project.data;
  return (
    <>
      <Link href="/projects" className="back-link"><Icon name="arrowLeft" /> Projets</Link>
      <State loading={project.loading} error={project.error}>
        {p && (
          <>
            <PageHeader title={<>{p.name} <Badge value={p.status} /></>} subtitle={p.description || 'Aucune description.'} />
            <div className="grid cols-4">
              <Kpi icon="layers" tone="violet" label="Environnements" value={envs.data?.length ?? 0} />
              <Kpi icon="server" tone="blue" label="Serveurs" value={servers.data?.meta.total ?? 0} />
              <Kpi icon="box" tone="green" label="Applications" value={apps.data?.meta.total ?? 0} />
              <Kpi icon="users" tone="amber" label="Membres" value={p.members?.length ?? p._count?.members ?? 0} />
            </div>
            <Tabs value={tab} onChange={setTab} tabs={[
              { value: 'env', label: 'Environnements', icon: 'layers', count: envs.data?.length },
              { value: 'team', label: 'Équipe', icon: 'users', count: p.members?.length },
              { value: 'servers', label: 'Serveurs', icon: 'server', count: servers.data?.meta.total },
              { value: 'apps', label: 'Applications', icon: 'box', count: apps.data?.meta.total },
            ]} />
            <ErrorBox message={error} />

            {tab === 'env' && (
              <div className="card">
                {canWrite && (
                  <form className="row inline-form" onSubmit={addEnv}>
                    <input name="name" required placeholder="Nom (ex. production)" />
                    <select name="type" defaultValue="DEV"><option>DEV</option><option>STAGING</option><option>PROD</option></select>
                    <input name="url" type="url" placeholder="https://… (optionnel)" />
                    <button className="btn primary"><Icon name="plus" /> Ajouter</button>
                  </form>
                )}
                {!envs.data?.length ? <EmptyState icon="layers" title="Aucun environnement" /> : (
                  <div className="table-wrap"><table className="tbl">
                    <thead><tr><th>Nom</th><th>Type</th><th>URL</th><th /></tr></thead>
                    <tbody>{envs.data.map((e) => (
                      <tr key={e.id}>
                        <td className="cell-main">{e.name}</td>
                        <td><Badge value={e.type} /></td>
                        <td>{e.url ? <a href={e.url} target="_blank" rel="noreferrer">{e.url}</a> : '—'}</td>
                        <td style={{ textAlign: 'right' }}>{canWrite && <button className="btn sm danger" aria-label="Supprimer" onClick={() => del(`/projects/${id}/environments/${e.id}`, 'Supprimer l\'environnement', 'Environnement supprimé', () => envs.reload())}><Icon name="trash" /></button>}</td>
                      </tr>
                    ))}</tbody>
                  </table></div>
                )}
              </div>
            )}

            {tab === 'team' && (
              <div className="card">
                {canWrite && (
                  <form className="row inline-form" onSubmit={addMember}>
                    <input name="email" type="email" required placeholder="email@entreprise.fr" />
                    <select name="role" defaultValue="MEMBER"><option>MEMBER</option><option>OWNER</option></select>
                    <button className="btn primary"><Icon name="plus" /> Inviter</button>
                  </form>
                )}
                {!p.members?.length ? <EmptyState icon="users" title="Aucun membre" /> : (
                  <ul className="timeline">{p.members.map((m) => (
                    <li key={m.id}>
                      <Avatar first={m.user.firstName} last={m.user.lastName} />
                      <div className="tl-body">
                        <div className="tl-title">{m.user.firstName} {m.user.lastName} <Badge value={m.role} plain /></div>
                        <div className="tl-meta">{m.user.email} · {m.user.role}</div>
                      </div>
                      {canWrite && <button className="btn sm danger" aria-label="Retirer" onClick={() => del(`/projects/${id}/members/${m.user.id}`, 'Retirer le membre', 'Membre retiré', () => project.reload())}><Icon name="trash" /></button>}
                    </li>
                  ))}</ul>
                )}
              </div>
            )}

            {tab === 'servers' && (
              <div className="card flush">
                {!servers.data?.data.length ? <EmptyState icon="server" title="Aucun serveur" text="Rattachez des serveurs depuis la page Serveurs." /> : (
                  <div className="table-wrap"><table className="tbl">
                    <thead><tr><th>Serveur</th><th>Fournisseur</th><th>Région</th><th>IP</th><th>Statut</th></tr></thead>
                    <tbody>{servers.data.data.map((s) => (
                      <tr key={s.id}>
                        <td className="cell-main"><Link href={`/servers/${s.id}`}>{s.name}</Link></td>
                        <td>{s.provider}</td><td>{s.region}</td><td className="mono">{s.ipAddress}</td><td><Badge value={s.status} /></td>
                      </tr>
                    ))}</tbody>
                  </table></div>
                )}
              </div>
            )}

            {tab === 'apps' && (
              <div className="card flush">
                {!apps.data?.data.length ? <EmptyState icon="box" title="Aucune application" /> : (
                  <div className="table-wrap"><table className="tbl">
                    <thead><tr><th>Application</th><th>Version</th><th>Serveur</th><th>Environnement</th><th>Statut</th></tr></thead>
                    <tbody>{apps.data.data.map((a) => (
                      <tr key={a.id}>
                        <td className="cell-main">{a.name}</td><td className="mono">{a.version}</td>
                        <td>{a.server?.name ?? '—'}</td>
                        <td>{a.environment ? <>{a.environment.name} <Badge value={a.environment.type} plain /></> : '—'}</td>
                        <td><Badge value={a.status} /></td>
                      </tr>
                    ))}</tbody>
                  </table></div>
                )}
              </div>
            )}
          </>
        )}
      </State>
    </>
  );
}
