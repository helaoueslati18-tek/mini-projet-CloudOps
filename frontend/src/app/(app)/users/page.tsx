'use client';
import { useState } from 'react';
import { Icon } from '@/components/Icon';
import { errMsg, useConfirm, useToast } from '@/components/feedback';
import { Avatar, Badge, EmptyState, Kpi, PageHeader, Pager, State, Switch } from '@/components/ui';
import { api } from '@/lib/api';
import { useUser } from '@/lib/auth';
import { exportCsv } from '@/lib/format';
import type { Paginated, Role, User } from '@/lib/types';
import { useFetch } from '@/lib/useFetch';

export default function UsersPage() {
  const { user, ready, isAdmin } = useUser();
  const toast = useToast();
  const confirm = useConfirm();
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [page, setPage] = useState(1);
  const qs = new URLSearchParams({ page: String(page), limit: '15' });
  if (search) qs.set('search', search);
  if (role) qs.set('role', role);
  const { data, loading, error, reload } = useFetch<Paginated<User>>(isAdmin ? `/users?${qs}` : null);
  const admins = useFetch<Paginated<User>>(isAdmin ? '/users?role=ADMIN&limit=1' : null);
  const devops = useFetch<Paginated<User>>(isAdmin ? '/users?role=DEVOPS&limit=1' : null);
  const viewers = useFetch<Paginated<User>>(isAdmin ? '/users?role=VIEWER&limit=1' : null);

  if (ready && !isAdmin) {
    return <div className="card"><EmptyState icon="lock" title="Accès réservé" text="Seuls les administrateurs peuvent gérer les utilisateurs." /></div>;
  }

  async function patch(path: string, body: object, ok: string) {
    try {
      await api(path, { method: 'PATCH', body: JSON.stringify(body) });
      toast.success(ok);
      reload(); admins.reload(); devops.reload(); viewers.reload();
    } catch (e) {
      toast.error(errMsg(e));
    }
  }
  async function remove(u: User) {
    if (!(await confirm({ title: 'Supprimer l\'utilisateur', message: `Supprimer ${u.email} ?`, confirmLabel: 'Supprimer', danger: true }))) return;
    try {
      await api(`/users/${u.id}`, { method: 'DELETE' });
      toast.success('Utilisateur supprimé');
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    }
  }

  return (
    <>
      <PageHeader title="Utilisateurs" subtitle="Gestion des comptes et des rôles (RBAC).">
        <button className="btn" onClick={() => exportCsv('utilisateurs.csv', (data?.data ?? []).map((u) => ({ prenom: u.firstName, nom: u.lastName, email: u.email, role: u.role, actif: u.isActive ? 'oui' : 'non' })))}><Icon name="download" /> CSV</button>
      </PageHeader>
      <div className="grid cols-3">
        <Kpi icon="shield" tone="red" label="Administrateurs" value={admins.data?.meta.total ?? 0} />
        <Kpi icon="zap" tone="blue" label="DevOps" value={devops.data?.meta.total ?? 0} />
        <Kpi icon="eye" tone="green" label="Lecteurs" value={viewers.data?.meta.total ?? 0} />
      </div>
      <div className="toolbar">
        <div className="search"><Icon name="search" /><input placeholder="Nom ou email…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} /></div>
        <select value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }}>
          <option value="">Tous les rôles</option><option>ADMIN</option><option>DEVOPS</option><option>VIEWER</option>
        </select>
      </div>
      <State loading={loading} error={error}>
        <div className="card flush">
          {!data?.data.length ? <EmptyState icon="users" title="Aucun utilisateur" /> : (
            <div className="table-wrap"><table className="tbl">
              <thead><tr><th>Utilisateur</th><th>Rôle</th><th>Actif</th><th /></tr></thead>
              <tbody>{data.data.map((u) => {
                const me = u.id === user?.id;
                return (
                  <tr key={u.id}>
                    <td>
                      <div className="row">
                        <Avatar first={u.firstName} last={u.lastName} />
                        <div><div className="cell-main">{u.firstName} {u.lastName} {me && <Badge value="VOUS" plain />}</div><div className="muted">{u.email}</div></div>
                      </div>
                    </td>
                    <td>
                      <select value={u.role} disabled={me} aria-label="Rôle" onChange={(e) => patch(`/users/${u.id}/role`, { role: e.target.value as Role }, 'Rôle mis à jour')}>
                        <option>ADMIN</option><option>DEVOPS</option><option>VIEWER</option>
                      </select>
                    </td>
                    <td><Switch checked={!!u.isActive} disabled={me} label={`Activer ${u.email}`} onChange={() => patch(`/users/${u.id}`, { isActive: !u.isActive }, u.isActive ? 'Compte désactivé' : 'Compte activé')} /></td>
                    <td style={{ textAlign: 'right' }}>{!me && <button className="btn sm danger" aria-label="Supprimer" onClick={() => remove(u)}><Icon name="trash" /></button>}</td>
                  </tr>
                );
              })}</tbody>
            </table></div>
          )}
          <Pager meta={data?.meta} onPage={setPage} />
        </div>
      </State>
    </>
  );
}
