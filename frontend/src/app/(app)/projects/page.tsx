'use client';
import Link from 'next/link';
import { FormEvent, useState } from 'react';
import { Icon } from '@/components/Icon';
import { errMsg, useConfirm, useToast } from '@/components/feedback';
import { Badge, EmptyState, ErrorBox, Modal, PageHeader, Pager, Segmented, State } from '@/components/ui';
import { api } from '@/lib/api';
import { useUser } from '@/lib/auth';
import { exportCsv } from '@/lib/format';
import type { Paginated, Project } from '@/lib/types';
import { useFetch } from '@/lib/useFetch';

export default function ProjectsPage() {
  const { canWrite, isAdmin } = useUser();
  const toast = useToast();
  const confirm = useConfirm();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'' | 'ACTIVE' | 'ARCHIVED'>('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const qs = new URLSearchParams({ page: String(page), limit: '12' });
  if (search) qs.set('search', search);
  const { data, loading, error: err, reload } = useFetch<Paginated<Project>>(`/projects?${qs}`);
  const items = (data?.data ?? []).filter((p) => !status || p.status === status);

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const body: Record<string, string> = { name: f.name };
    if (f.description) body.description = f.description;
    setBusy(true);
    try {
      await api('/projects', { method: 'POST', body: JSON.stringify(body) });
      toast.success('Projet créé');
      setOpen(false);
      setError(null);
      reload();
    } catch (x) {
      setError(errMsg(x));
    } finally {
      setBusy(false);
    }
  }

  async function remove(p: Project) {
    if (!(await confirm({ title: 'Supprimer le projet', message: `Supprimer « ${p.name} » avec ses environnements ?`, confirmLabel: 'Supprimer', danger: true }))) return;
    try {
      await api(`/projects/${p.id}`, { method: 'DELETE' });
      toast.success('Projet supprimé');
      reload();
    } catch (x) {
      toast.error(errMsg(x));
    }
  }

  return (
    <>
      <PageHeader title="Projets" subtitle="Regroupez serveurs, applications et équipes par projet.">
        <button className="btn" onClick={() => exportCsv('projets.csv', items.map((p) => ({ nom: p.name, description: p.description ?? '', statut: p.status, serveurs: p._count?.servers ?? 0, applications: p._count?.applications ?? 0, membres: p._count?.members ?? 0 })))}><Icon name="download" /> CSV</button>
        {canWrite && <button className="btn primary" onClick={() => setOpen(true)}><Icon name="plus" /> Nouveau projet</button>}
      </PageHeader>
      <div className="toolbar">
        <div className="search"><Icon name="search" /><input placeholder="Rechercher un projet…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} /></div>
        <Segmented value={status} onChange={setStatus} options={[{ value: '', label: 'Tous' }, { value: 'ACTIVE', label: 'Actifs' }, { value: 'ARCHIVED', label: 'Archivés' }]} />
      </div>
      <State loading={loading} error={err}>
        {items.length === 0 ? (
          <div className="card"><EmptyState icon="folder" title="Aucun projet" text="Créez votre premier projet pour commencer." /></div>
        ) : (
          <div className="card-grid">
            {items.map((p) => (
              <div key={p.id} className="item-card">
                <div className="row">
                  <span className="item-icon"><Icon name="folder" /></span>
                  <div style={{ minWidth: 0 }}>
                    <Link href={`/projects/${p.id}`} className="item-title">{p.name}</Link>
                  </div>
                  <span className="spacer" />
                  <Badge value={p.status} />
                </div>
                <p className="muted item-desc">{p.description || 'Aucune description.'}</p>
                <div className="row item-stats">
                  <span title="Serveurs"><Icon name="server" /> {p._count?.servers ?? 0}</span>
                  <span title="Applications"><Icon name="box" /> {p._count?.applications ?? 0}</span>
                  <span title="Membres"><Icon name="users" /> {p._count?.members ?? 0}</span>
                  <span className="spacer" />
                  <Link className="btn sm" href={`/projects/${p.id}`}>Ouvrir</Link>
                  {isAdmin && <button className="btn sm danger" onClick={() => remove(p)} aria-label="Supprimer"><Icon name="trash" /></button>}
                </div>
              </div>
            ))}
          </div>
        )}
        <Pager meta={data?.meta} onPage={setPage} />
      </State>
      <Modal open={open} title="Nouveau projet" onClose={() => setOpen(false)}>
        <form onSubmit={create}>
          <ErrorBox message={error} />
          <div className="form-grid">
            <label className="field full">Nom<input name="name" required minLength={2} placeholder="Plateforme e-commerce" /></label>
            <label className="field full">Description<textarea name="description" rows={3} placeholder="Objectif du projet…" /></label>
          </div>
          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 20 }}>
            <button type="button" className="btn" onClick={() => setOpen(false)}>Annuler</button>
            <button className="btn primary" disabled={busy}>{busy ? 'Création…' : 'Créer'}</button>
          </div>
        </form>
      </Modal>
    </>
  );
}
