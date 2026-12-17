import { HashRouter, Route, Routes } from 'react-router-dom';
import { AppDataProvider } from '../store/AppData';
import { Layout } from './Layout';
import { NAV } from './nav';
import { Overview } from '../sections/overview/Overview';
import { Inventory } from '../sections/inventory/Inventory';
import { SettingsPage } from '../sections/settings/SettingsPage';
import { Placeholder } from '../sections/Placeholder';

export function App() {
  return (
    <AppDataProvider>
      <HashRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Overview />} />
            <Route path="inventory" element={<Inventory />} />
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
