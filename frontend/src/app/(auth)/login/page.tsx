'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useState } from 'react';
import { AuthShell } from '@/components/AuthShell';
import { Icon } from '@/components/Icon';
import { ErrorBox } from '@/components/ui';
import { api } from '@/lib/api';
import { session } from '@/lib/auth';
import type { User } from '@/lib/types';

const DEMO = [
  { label: 'Admin', email: 'admin@cloudops.io', password: 'Admin123!' },
  { label: 'DevOps', email: 'devops@cloudops.io', password: 'Devops123!' },
  { label: 'Viewer', email: 'viewer@cloudops.io', password: 'Viewer123!' },
];
export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await api<{ accessToken: string; user: User }>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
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
      <h1>Bon retour 👋</h1>
      <p className="muted" style={{ margin: 0 }}>Connectez-vous pour accéder à votre espace.</p>
      <form onSubmit={onSubmit}>
        <ErrorBox message={error} />
        <label className="field">Email
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="vous@entreprise.com" autoComplete="username" />
        </label>
        <label className="field">Mot de passe
          <span className="pw-wrap">
            <input type={show ? 'text' : 'password'} required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
            <button type="button" className="icon-btn" onClick={() => setShow(!show)} aria-label="Afficher le mot de passe"><Icon name={show ? 'eyeOff' : 'eye'} /></button>
          </span>
        </label>
        <button className="btn primary" disabled={loading}>{loading ? 'Connexion…' : 'Se connecter'}</button>
      </form>
      <div className="demo-box">
        <div className="muted" style={{ fontSize: '0.82rem', marginBottom: 8 }}>Comptes de démonstration (un clic pour remplir) :</div>
        <div className="row">
          {DEMO.map((d) => (
            <button key={d.label} type="button" className="btn sm" onClick={() => { setEmail(d.email); setPassword(d.password); }}>{d.label}</button>
          ))}
        </div>
      </div>
      <p className="muted" style={{ marginTop: 18 }}>Pas de compte ? <Link href="/register">Créer un compte</Link></p>
    </AuthShell>
  );
}
