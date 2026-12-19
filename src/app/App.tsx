import { HashRouter, Route, Routes } from 'react-router-dom';
import { AppDataProvider } from '../store/AppData';
import { Layout } from './Layout';
import { Overview } from '../sections/overview/Overview';
import { Inventory } from '../sections/inventory/Inventory';
import { SettingsPage } from '../sections/settings/SettingsPage';
import { Credentials } from '../sections/credentials/Credentials';
import { Permissions } from '../sections/permissions/Permissions';
import { Stale } from '../sections/stale/Stale';
import { Ownership } from '../sections/ownership/Ownership';
import { SsoHealth } from '../sections/sso/SsoHealth';
import { Provisioning } from '../sections/provisioning/Provisioning';
import { Vendors } from '../sections/vendors/Vendors';
import { Modernization } from '../sections/modernization/Modernization';
import { Reports } from '../sections/reports/Reports';
import { Drift } from '../sections/drift/Drift';
import { EscalationPaths } from '../sections/escalation/EscalationPaths';
import { IncidentResponse } from '../sections/incident/IncidentResponse';
import { WorkloadCaGaps } from '../sections/workloadCa/WorkloadCaGaps';
import { RightSizing } from '../sections/rightsizing/RightSizing';
import { AgentBlastRadius } from '../sections/agents/AgentBlastRadius';

export function App() {
  return (
    <AppDataProvider>
      <HashRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Overview />} />
            <Route path="drift" element={<Drift />} />
            <Route path="inventory" element={<Inventory />} />
            <Route path="permissions" element={<Permissions />} />
            <Route path="escalation" element={<EscalationPaths />} />
            <Route path="credentials" element={<Credentials />} />
            <Route path="stale" element={<Stale />} />
            <Route path="ownership" element={<Ownership />} />
            <Route path="sso" element={<SsoHealth />} />
            <Route path="provisioning" element={<Provisioning />} />
            <Route path="vendors" element={<Vendors />} />
            <Route path="modernization" element={<Modernization />} />
            <Route path="workload-ca" element={<WorkloadCaGaps />} />
            <Route path="right-sizing" element={<RightSizing />} />
            <Route path="agents" element={<AgentBlastRadius />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="incident" element={<IncidentResponse />} />
            <Route path="incident/:appId" element={<IncidentResponse />} />
            <Route path="reports" element={<Reports />} />
            <Route path="*" element={<Overview />} />
          </Route>
        </Routes>
      </HashRouter>
    </AppDataProvider>
  );
}
