'use client';

export default function AppError({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div className="card" style={{ maxWidth: 560 }}>
      <h2 className="card-title">Une erreur est survenue</h2>
      <p className="muted">{error.message || 'Erreur inattendue.'}</p>
      <button className="btn primary" onClick={reset}>Réessayer</button>
    </div>
  );
}
