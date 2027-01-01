'use client';
import Link from 'next/link';
import { FormEvent, useState } from 'react';
import { Icon } from '@/components/Icon';
import { errMsg, useConfirm, useToast } from '@/components/feedback';
import { Badge, EmptyState, ErrorBox, Meter, Modal, PageHeader, Pager, Segmented, SortTh, State, useSort } from '@/components/ui';
import { api } from '@/lib/api';
import { useUser } from '@/lib/auth';
import { exportCsv } from '@/lib/format';
import type { Paginated, Project, Server } from '@/lib/types';
import { useFetch } from '@/lib/useFetch';
import { useFleetMetrics } from '@/lib/useFleet';

const STATUSES = ['ONLINE', 'OFFLINE', 'MAINTENANCE'];

function ServerForm({ initial, projects, onDone, onCancel }: { initial?: Server; projects: Project[]; onDone: () => void; onCancel: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const body: Record<string, string | number> = {
      name: f.name, provider: f.provider, region: f.region, ipAddress: f.ipAddress, status: f.status,
      cpuCores: Number(f.cpuCores), ramGb: Number(f.ramGb), storageGb: Number(f.storageGb),
    };
    if (f.projectId) body.projectId = f.projectId;
    setBusy(true);
    try {
      await api(initial ? `/servers/${initial.id}` : '/servers', { method: initial ? 'PATCH' : 'POST', body: JSON.stringify(body) });
      toast.success(initial ? 'Serveur mis à jour' : 'Serveur créé');
      onDone();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <ErrorBox message={error} />
      <div className="form-grid">
        <label className="field full">Nom<input name="name" required defaultValue={initial?.name} placeholder="web-prod-01" /></label>
        <label className="field">Fournisseur<input name="provider" required defaultValue={initial?.provider} placeholder="AWS, OVH, Hetzner…" /></label>
        <label className="field">Région<input name="region" required defaultValue={initial?.region} placeholder="eu-west-3" /></label>
        <label className="field">CPU (cœurs)<input name="cpuCores" type="number" min={1} required defaultValue={initial?.cpuCores} /></label>
        <label className="field">RAM (Go)<input name="ramGb" type="number" min={1} required defaultValue={initial?.ramGb} /></label>
        <label className="field">Stockage (Go)<input name="storageGb" type="number" min={1} required defaultValue={initial?.storageGb} /></label>
        <label className="field">Adresse IP<input name="ipAddress" required defaultValue={initial?.ipAddress} placeholder="10.0.12.14" /></label>
        <label className="field">Statut
          <select name="status" defaultValue={initial?.status ?? 'ONLINE'}>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
        </label>
        <label className="field">Projet
          <select name="projectId" defaultValue={initial?.projectId ?? ''}>
            <option value="">— Aucun —</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      </div>
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 20 }}>
        <button type="button" className="btn" onClick={onCancel}>Annuler</button>
        <button className="btn primary" disabled={busy}>{busy ? 'Enregistrement…' : initial ? 'Enregistrer' : 'Créer le serveur'}</button>
      </div>
    </form>
  );
}

export default function ServersPage() {
  const { canWrite, isAdmin } = useUser();
  const toast = useToast();
  const confirm = useConfirm();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [view, setView] = useState<'table' | 'cards'>('table');
  const [modal, setModal] = useState<{ server?: Server } | null>(null);

  const qs = new URLSearchParams({ page: String(page), limit: '12' });
  if (search) qs.set('search', search);
  if (status) qs.set('status', status);
  const { data, loading, error, reload } = useFetch<Paginated<Server>>(`/servers?${qs}`, 30_000);
  const projects = useFetch<Paginated<Project>>('/projects?limit=100');
  const { series } = useFleetMetrics((data?.data ?? []).map((s) => s.id), 1, 5);
  const lastOf = (id: string) => (series[id] ?? [])[(series[id] ?? []).length - 1];

  const { sorted, sortKey, dir, toggle } = useSort<Server>(data?.data, {
    name: (s) => s.name, provider: (s) => s.provider, region: (s) => s.region, cpu: (s) => s.cpuCores, ram: (s) => s.ramGb, status: (s) => s.status,
  });

  async function onDelete(s: Server) {
    if (!(await confirm({ title: 'Supprimer le serveur', message: `Supprimer « ${s.name} » et ses données de supervision ?`, confirmLabel: 'Supprimer', danger: true }))) return;
    try {
      await api(`/servers/${s.id}`, { method: 'DELETE' });
      toast.success('Serveur supprimé');
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    }
  }

  const rows = data?.data ?? [];
  return (
    <>
      <PageHeader title="Serveurs" subtitle="Inventaire et état de votre parc">
        <button className="btn" disabled={!rows.length} onClick={() => exportCsv('serveurs.csv', rows.map((s) => ({ Nom: s.name, Fournisseur: s.provider, Région: s.region, vCPU: s.cpuCores, 'RAM (Go)': s.ramGb, 'Stockage (Go)': s.storageGb, IP: s.ipAddress, Projet: s.project?.name ?? '', Statut: s.status })))}>
          <Icon name="download" /> Export CSV
        </button>
        {canWrite && <button className="btn primary" onClick={() => setModal({})}><Icon name="plus" /> Nouveau serveur</button>}
      </PageHeader>

      <div className="toolbar">
        <div className="search">
          <Icon name="search" />
          <input placeholder="Rechercher (nom, IP, fournisseur)…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        </div>
        <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Statut">
          <option value="">Tous les statuts</option>
          {STATUSES.map((s) => <option key={s}>{s}</option>)}
        </select>
        <span className="spacer" />
        <Segmented value={view} onChange={setView} options={[{ value: 'table', label: <><Icon name="list" /> Tableau</> }, { value: 'cards', label: <><Icon name="grid" /> Cartes</> }]} />
      </div>

      <State loading={loading} error={error}>
        {rows.length === 0 ? (
          <div className="card"><EmptyState icon="server" title="Aucun serveur trouvé" text="Modifiez vos filtres ou ajoutez un serveur." /></div>
        ) : view === 'cards' ? (
          <>
            <div className="card-grid">
              {sorted.map((s) => {
                const m = lastOf(s.id);
                return (
                  <Link key={s.id} href={`/servers/${s.id}`} className="item-card">
                    <div className="title"><Icon name="server" /> {s.name} <span className="spacer" /><Badge value={s.status} /></div>
                    <div className="meta"><span>{s.provider} · {s.region}</span><span className="mono">{s.ipAddress}</span></div>
                    <div className="meta"><span>{s.cpuCores} vCPU</span><span>{s.ramGb} Go RAM</span><span>{s.storageGb} Go</span></div>
                    <div style={{ display: 'grid', gap: 4 }}>
                      <Meter label="CPU" value={m?.cpuUsage} />
                      <Meter label="RAM" value={m?.ramUsage} />
                    </div>
                    <div className="foot muted">{s.project?.name ?? 'Sans projet'}</div>
                  </Link>
                );
              })}
            </div>
            <div className="card flush"><Pager meta={data?.meta} onPage={setPage} /></div>
          </>
        ) : (
          <div className="card flush">
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <SortTh label="Serveur" k="name" sortKey={sortKey} dir={dir} onSort={toggle} />
                    <SortTh label="Fournisseur" k="provider" sortKey={sortKey} dir={dir} onSort={toggle} />
                    <SortTh label="Région" k="region" sortKey={sortKey} dir={dir} onSort={toggle} />
                    <SortTh label="vCPU" k="cpu" sortKey={sortKey} dir={dir} onSort={toggle} />
                    <SortTh label="RAM" k="ram" sortKey={sortKey} dir={dir} onSort={toggle} />
                    <th>Charge</th>
                    <th>Projet</th>
                    <SortTh label="Statut" k="status" sortKey={sortKey} dir={dir} onSort={toggle} />
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((s) => {
                    const m = lastOf(s.id);
                    return (
                      <tr key={s.id}>
                        <td><Link href={`/servers/${s.id}`} className="cell-main">{s.name}</Link><div className="cell-sub mono">{s.ipAddress}</div></td>
                        <td>{s.provider}</td>
                        <td>{s.region}</td>
                        <td>{s.cpuCores}</td>
                        <td>{s.ramGb} Go</td>
                        <td style={{ minWidth: 170 }}><div style={{ display: 'grid', gap: 3 }}><Meter label="CPU" value={m?.cpuUsage} /><Meter label="RAM" value={m?.ramUsage} /></div></td>
                        <td>{s.project?.name ?? '—'}</td>
                        <td><Badge value={s.status} /></td>
                        <td>
                          <div className="tbl-actions">
                            {canWrite && <button className="btn sm" onClick={() => setModal({ server: s })} aria-label="Modifier"><Icon name="edit" /></button>}
                            {isAdmin && <button className="btn sm danger" onClick={() => onDelete(s)} aria-label="Supprimer"><Icon name="trash" /></button>}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pager meta={data?.meta} onPage={setPage} />
          </div>
        )}
      </State>

      <Modal open={!!modal} onClose={() => setModal(null)} title={modal?.server ? `Modifier ${modal.server.name}` : 'Nouveau serveur'}>
        {modal && <ServerForm initial={modal.server} projects={projects.data?.data ?? []} onCancel={() => setModal(null)} onDone={() => { setModal(null); reload(); }} />}
      </Modal>
    </>
  );
}
