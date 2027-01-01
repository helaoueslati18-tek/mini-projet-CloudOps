'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useState } from 'react';
import { AuthShell } from '@/components/AuthShell';
import { ErrorBox } from '@/components/ui';
import { api } from '@/lib/api';
import { session } from '@/lib/auth';
import type { User } from '@/lib/types';

export default function RegisterPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.currentTarget));
    setLoading(true);
    setError(null);
    try {
      const res = await api<{ accessToken: string; user: User }>('/auth/register', { method: 'POST', body: JSON.stringify(body) });
      session.set(res.accessToken, res.user);
      router.replace('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur');
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell>
      <h1>Créer un compte</h1>
      <p className="muted" style={{ margin: 0 }}>Les nouveaux comptes ont le rôle Viewer ; un Admin peut les promouvoir.</p>
      <form onSubmit={onSubmit}>
        <ErrorBox message={error} />
        <div className="form-grid">
          <label className="field">Prénom<input name="firstName" required /></label>
          <label className="field">Nom<input name="lastName" required /></label>
        </div>
        <label className="field">Email<input name="email" type="email" required /></label>
        <label className="field">Mot de passe<input name="password" type="password" required minLength={8} /><span className="hint">8 caractères minimum</span></label>
        <button className="btn primary" disabled={loading}>{loading ? 'Création…' : "S'inscrire"}</button>
      </form>
      <p className="muted" style={{ marginTop: 18 }}>Déjà un compte ? <Link href="/login">Se connecter</Link></p>
    </AuthShell>
  );
}
