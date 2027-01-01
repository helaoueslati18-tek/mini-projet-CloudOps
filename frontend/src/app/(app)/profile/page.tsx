'use client';
import { FormEvent, useState } from 'react';
import { Icon } from '@/components/Icon';
import { errMsg, useToast } from '@/components/feedback';
import { Avatar, Badge, ErrorBox, PageHeader } from '@/components/ui';
import { api } from '@/lib/api';
import { session, useUser } from '@/lib/auth';
import type { User } from '@/lib/types';

const PERMS: { label: string; admin: boolean; devops: boolean; viewer: boolean }[] = [
  { label: 'Consulter dashboard, serveurs, applications, alertes', admin: true, devops: true, viewer: true },
  { label: 'Créer / modifier serveurs, applications, projets', admin: true, devops: true, viewer: false },
  { label: 'Gérer les règles d\'alerte et traiter les incidents', admin: true, devops: true, viewer: false },
  { label: 'Supprimer projets', admin: true, devops: false, viewer: false },
  { label: 'Gérer utilisateurs et rôles', admin: true, devops: false, viewer: false },
];
const Mark = ({ ok }: { ok: boolean }) => <span className={ok ? 'perm-ok' : 'perm-no'}><Icon name={ok ? 'checkCircle' : 'x'} /></span>;

export default function ProfilePage() {
  const { user } = useUser();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    try {
      const updated = await api<User>('/users/me', { method: 'PATCH', body: JSON.stringify({ firstName: f.firstName, lastName: f.lastName }) });
      const token = localStorage.getItem('token');
      const cur = session.user();
      if (token && cur) session.set(token, { ...cur, firstName: updated.firstName ?? f.firstName, lastName: updated.lastName ?? f.lastName });
      toast.success('Profil mis à jour');
      setError(null);
    } catch (x) {
      setError(errMsg(x));
    } finally {
      setBusy(false);
    }
  }

  if (!user) return null;
  return (
    <>
      <PageHeader title="Mon profil" subtitle="Informations personnelles et droits d'accès." />
      <div className="grid cols-2">
        <div className="card">
          <div className="row" style={{ marginBottom: 18 }}>
            <Avatar first={user.firstName} last={user.lastName} large />
            <div><div className="card-title">{user.firstName} {user.lastName}</div><div className="muted">{user.email}</div></div>
            <span className="spacer" /><Badge value={user.role} />
          </div>
          <form onSubmit={submit} key={user.id + user.firstName + user.lastName}>
            <ErrorBox message={error} />
            <div className="form-grid">
              <label className="field">Prénom<input name="firstName" required defaultValue={user.firstName} /></label>
              <label className="field">Nom<input name="lastName" required defaultValue={user.lastName} /></label>
              <label className="field full">Email<input value={user.email} disabled readOnly /></label>
            </div>
            <div className="row" style={{ justifyContent: 'flex-end', marginTop: 20 }}>
              <button className="btn primary" disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
            </div>
          </form>
        </div>
        <div className="card flush">
          <div className="card-header" style={{ padding: '16px 18px 0' }}><span className="card-title">Matrice des droits</span></div>
          <div className="table-wrap"><table className="tbl">
            <thead><tr><th>Action</th><th>Admin</th><th>DevOps</th><th>Viewer</th></tr></thead>
            <tbody>{PERMS.map((p) => (
              <tr key={p.label}><td>{p.label}</td><td><Mark ok={p.admin} /></td><td><Mark ok={p.devops} /></td><td><Mark ok={p.viewer} /></td></tr>
            ))}</tbody>
          </table></div>
        </div>
      </div>
    </>
  );
}
