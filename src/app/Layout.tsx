import { LogIn, LogOut, Menu, Moon, RefreshCw, Sun, X } from 'lucide-react';
import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import clsx from 'clsx';
import { AppDrawer } from '../components/AppDrawer';
import { useAppData } from '../store/AppData';
import { APP_ICON, NAV } from './nav';
import { NoData } from './NoData';
import { StatusBanners } from './StatusBanners';

export function Layout() {
  const { dataset, refresh, settings, updateSettings, account, signIn, signOut, collecting } = useAppData();
  const configured = !!(settings.clientId && settings.tenantId);
  const [navOpen, setNavOpen] = useState(false);
  const Icon = APP_ICON;
  const dark = document.documentElement.classList.contains('dark');

  return (
    <div className="flex min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:p-2">
        Skip to content
      </a>
      <aside
        className={clsx(
          'fixed inset-y-0 left-0 z-40 w-64 shrink-0 border-r border-slate-200 bg-white transition-transform dark:border-slate-800 dark:bg-slate-900 lg:static lg:translate-x-0',
          navOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex h-14 items-center gap-2 border-b border-slate-200 px-4 dark:border-slate-800">
          <Icon className="size-5 text-blue-600" aria-hidden />
          <span className="text-sm font-semibold">Entra App Governance</span>
          <button className="ml-auto lg:hidden" onClick={() => setNavOpen(false)} aria-label="Close navigation">
            <X className="size-5" />
          </button>
        </div>
        <nav aria-label="Sections" className="p-2">
          <ul className="space-y-0.5">
            {NAV.map((n) => (
              <li key={n.id}>
                <NavLink
                  to={n.path}
                  end={n.path === '/'}
                  onClick={() => setNavOpen(false)}
                  className={({ isActive }) =>
                    clsx(
                      'flex items-center gap-2.5 rounded-md px-3 py-2 text-sm',
                      isActive
                        ? 'bg-blue-50 font-medium text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
                    )
                  }
                >
                  <n.icon className="size-4" aria-hidden />
                  <span className="flex-1">{n.label}</span>
                  {n.phase && <span className="text-[10px] uppercase text-slate-400">soon</span>}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {dataset?.source === 'demo' && (
          <div role="status" className="bg-amber-100 px-4 py-1.5 text-center text-sm text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">
            Demo mode: synthetic data for ~150 made-up apps. No tenant is connected.
          </div>
        )}
        <StatusBanners />
        <header className="flex h-14 items-center gap-3 border-b border-slate-200 bg-white px-4 dark:border-slate-800 dark:bg-slate-900">
          <button className="lg:hidden" onClick={() => setNavOpen(true)} aria-label="Open navigation">
            <Menu className="size-5" />
          </button>
          <div className="text-sm muted">
            {dataset ? <>Data as of {new Date(dataset.asOf).toLocaleString()}</> : 'No data loaded'}
          </div>
          <div className="ml-auto flex items-center gap-2">
            <label className="hidden items-center gap-2 text-sm sm:flex">
              <input
                type="checkbox"
                checked={settings.hideMicrosoft}
                onChange={(e) => updateSettings({ hideMicrosoft: e.target.checked })}
              />
              Hide Microsoft first-party
            </label>
            {account ? (
              <span className="hidden items-center gap-2 text-sm md:flex">
                <span className="max-w-48 truncate" title={account.username}>{account.name}</span>
                <button className="btn" onClick={signOut}><LogOut className="size-4" aria-hidden /> Sign out</button>
              </span>
            ) : configured ? (
              <button className="btn-primary" onClick={signIn}><LogIn className="size-4" aria-hidden /> Sign in</button>
            ) : null}
            <button className="btn" onClick={refresh} disabled={!dataset || !!collecting}>
              <RefreshCw className="size-4" aria-hidden /> Refresh
            </button>
            <button
              className="btn"
              aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              onClick={() => updateSettings({ theme: dark ? 'light' : 'dark' })}
            >
              {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </button>
          </div>
        </header>
        <main id="main" className="flex-1 p-4 lg:p-6">
          {dataset ? <Outlet /> : <NoDataOrSettings />}
        </main>
      </div>
      <AppDrawer />
    </div>
  );
}

function NoDataOrSettings() {
  // Settings stays reachable without data.
  const { pathname } = useLocation();
  return pathname.startsWith('/settings') ? <Outlet /> : <NoData />;
}
