'use client';
import type { ReactNode } from 'react';
import { Icon, IconName } from './Icon';
import { ThemeToggle } from './ThemeToggle';

const FEATURES: { icon: IconName; text: string }[] = [
  { icon: 'server', text: 'Inventaire des serveurs et des applications' },
  { icon: 'activity', text: 'Monitoring CPU / RAM / disque en continu' },
  { icon: 'bell', text: "Alertes à seuils et suivi des incidents" },
  { icon: 'shield', text: 'Accès par rôles : Admin, DevOps, Viewer' },
];

export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="auth">
      <section className="auth-hero">
        <div className="row" style={{ gap: 12 }}>
          <span className="brand-logo"><Icon name="cloud" /></span>
          <strong style={{ fontSize: '1.3rem' }}>CloudOps Manager</strong>
        </div>
        <h2>Pilotez vos projets, serveurs et applications cloud au même endroit.</h2>
        <p>Une plateforme de supervision pour les équipes DevOps : visibilité en temps réel, alertes et gestion des accès.</p>
        <ul className="feature-list">
          {FEATURES.map((f) => (
            <li key={f.text}>
              <span className="f-icon"><Icon name={f.icon} /></span>
              {f.text}
            </li>
          ))}
        </ul>
      </section>
      <section className="auth-panel">
        <div className="theme-corner"><ThemeToggle /></div>
        <div className="auth-card">{children}</div>
      </section>
    </div>
  );
}

