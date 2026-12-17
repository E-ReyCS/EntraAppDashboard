import { HashRouter, Route, Routes } from 'react-router-dom';
import { AppDataProvider } from '../store/AppData';
import { Layout } from './Layout';
import { NAV } from './nav';
import { Overview } from '../sections/overview/Overview';
import { Inventory } from '../sections/inventory/Inventory';
import { SettingsPage } from '../sections/settings/SettingsPage';
import { Placeholder } from '../sections/Placeholder';
import { Credentials } from '../sections/credentials/Credentials';
import { Permissions } from '../sections/permissions/Permissions';
import { Stale } from '../sections/stale/Stale';
import { Ownership } from '../sections/ownership/Ownership';
import { SsoHealth } from '../sections/sso/SsoHealth';
import { Provisioning } from '../sections/provisioning/Provisioning';
import { Vendors } from '../sections/vendors/Vendors';
import { Modernization } from '../sections/modernization/Modernization';

export function App() {
  return (
    <AppDataProvider>
      <HashRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Overview />} />
            <Route path="inventory" element={<Inventory />} />
            <Route path="permissions" element={<Permissions />} />
            <Route path="credentials" element={<Credentials />} />
            <Route path="stale" element={<Stale />} />
            <Route path="ownership" element={<Ownership />} />
            <Route path="sso" element={<SsoHealth />} />
            <Route path="provisioning" element={<Provisioning />} />
            <Route path="vendors" element={<Vendors />} />
            <Route path="modernization" element={<Modernization />} />
            <Route path="settings" element={<SettingsPage />} />
            {NAV.filter((n) => n.phase).map((n) => (
              <Route key={n.id} path={n.path.slice(1)} element={<Placeholder item={n} />} />
            ))}
            <Route path="*" element={<Overview />} />
          </Route>
        </Routes>
      </HashRouter>
    </AppDataProvider>
  );
}
