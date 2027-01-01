import Link from 'next/link';

export default function NotFound() {
  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, textAlign: 'center' }}>
      <div>
        <div style={{ fontSize: '4rem', fontWeight: 800 }}>404</div>
        <h1 style={{ margin: '4px 0 8px' }}>Page introuvable</h1>
        <p className="muted">La page demandée n&apos;existe pas ou a été déplacée.</p>
        <Link href="/dashboard" className="btn primary">Retour au tableau de bord</Link>
      </div>
    </div>
  );
}
