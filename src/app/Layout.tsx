import { LogIn, LogOut, Menu, Moon, RefreshCw, Sun, X } from 'lucide-react';
import { useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import clsx from 'clsx';
import { AppDrawer } from '../components/AppDrawer';
import { useAppData } from '../store/AppData';
import { APP_ICON } from './nav';
import { SidebarNav } from './SidebarNav';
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
        <div className="overflow-y-auto" style={{ maxHeight: 'calc(100vh - 3.5rem)' }}>
          <SidebarNav onNavigate={() => setNavOpen(false)} />
        </div>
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
