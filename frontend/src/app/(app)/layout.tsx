'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ReactNode, useEffect, useState } from 'react';
import { Icon, IconName } from '@/components/Icon';
import { NotificationBell } from '@/components/Notifications';
import { ThemeToggle } from '@/components/ThemeToggle';
import { Avatar } from '@/components/ui';
import { session, useUser } from '@/lib/auth';
import type { Alert, Paginated } from '@/lib/types';
import { useFetch } from '@/lib/useFetch';

interface NavItem { href: string; label: string; icon: IconName; adminOnly?: boolean }
const GROUPS: { title: string; items: NavItem[] }[] = [
  { title: 'Supervision', items: [
    { href: '/dashboard', label: 'Dashboard', icon: 'dashboard' },
    { href: '/servers', label: 'Serveurs', icon: 'server' },
    { href: '/applications', label: 'Applications', icon: 'box' },
    { href: '/alerts', label: 'Alertes', icon: 'bell' },
  ] },
  { title: 'Gestion', items: [
    { href: '/projects', label: 'Projets', icon: 'folder' },
    { href: '/users', label: 'Utilisateurs', icon: 'users', adminOnly: true },
  ] },
  { title: 'Compte', items: [{ href: '/profile', label: 'Mon profil', icon: 'user' }] },
];
const TITLES: Record<string, string> = {
  dashboard: 'Tableau de bord', servers: 'Serveurs', applications: 'Applications', alerts: 'Alertes',
  projects: 'Projets', users: 'Utilisateurs', profile: 'Mon profil',
};

export default function AppLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, ready, isAdmin } = useUser();
  const [open, setOpen] = useState(false);
  const alerts = useFetch<Paginated<Alert>>(user ? '/alerts?status=OPEN&limit=5' : null, 20_000);

  useEffect(() => {
    if (ready && !user) router.replace('/login');
  }, [ready, user, router]);
  useEffect(() => setOpen(false), [pathname]);

  if (!ready || !user) return <p className="muted" style={{ padding: 24 }}>Chargement…</p>;
  const openCount = alerts.data?.meta.total ?? 0;
  const title = TITLES[pathname.split('/')[1]] ?? 'CloudOps';

  return (
    <div className="app">
      <div className={`sidebar-backdrop${open ? ' open' : ''}`} onClick={() => setOpen(false)} />
      <aside className={`sidebar${open ? ' open' : ''}`}>
        <div className="sidebar-brand">
          <span className="brand-logo"><Icon name="cloud" /></span>
          CloudOps
        </div>
        <nav>
          {GROUPS.map((g) => (
            <div key={g.title}>
              <div className="nav-group-title">{g.title}</div>
              {g.items.filter((i) => !i.adminOnly || isAdmin).map((i) => (
                <Link key={i.href} href={i.href} className={`nav-link${pathname.startsWith(i.href) ? ' active' : ''}`}>
                  <Icon name={i.icon} />
                  {i.label}
                  {i.href === '/alerts' && openCount > 0 && <span className="nav-badge">{openCount}</span>}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="sidebar-user">
            <Avatar first={user.firstName} last={user.lastName} />
            <div style={{ minWidth: 0 }}>
              <div className="name">{user.firstName} {user.lastName}</div>
              <div className="role">{user.role}</div>
            </div>
            <span className="spacer" />
            <button className="icon-btn" style={{ background: 'transparent', border: 0, color: '#aab6cc' }} aria-label="Déconnexion" title="Déconnexion"
              onClick={() => { session.clear(); router.replace('/login'); }}>
              <Icon name="logout" />
            </button>
          </div>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <button className="icon-btn menu-btn" onClick={() => setOpen(true)} aria-label="Menu"><Icon name="menu" /></button>
          <span className="topbar-title">{title}</span>
          <span className="spacer" />
          <ThemeToggle />
          <NotificationBell alerts={alerts.data?.data ?? []} total={openCount} />
        </header>
        <main className="content">{children}</main>
      </div>
    </div>
  );
}
