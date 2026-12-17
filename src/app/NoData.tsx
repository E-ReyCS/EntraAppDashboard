import { Link } from 'react-router-dom';
import { useAppData } from '../store/AppData';

export function NoData() {
  const { loadDemo, settings, account, signIn, collectLive, collecting } = useAppData();
  const configured = !!(settings.clientId && settings.tenantId);
  return (
    <div className="mx-auto mt-16 max-w-lg card text-center">
      <h1 className="text-lg font-semibold">No data loaded</h1>
      {collecting ? (
        <p className="mt-2 text-sm muted">Reading your tenant… this can take a few minutes for large tenants.</p>
      ) : account ? (
        <>
          <p className="mt-2 text-sm muted">Signed in as {account.username}. Data is read with your permissions and stays in this browser.</p>
          <button className="btn-primary mt-4" onClick={collectLive}>Load tenant data</button>
        </>
      ) : configured ? (
        <>
          <p className="mt-2 text-sm muted">Sign in to read your tenant. The app only reads data, using your own permissions.</p>
          <button className="btn-primary mt-4" onClick={signIn}>Sign in with Microsoft</button>
        </>
      ) : (
        <p className="mt-2 text-sm muted">
          To use your own tenant, add your Client ID and Tenant ID in <Link className="text-blue-600 underline" to="/settings">Settings</Link>.
        </p>
      )}
      <div className="mt-4"><button className="btn" onClick={loadDemo}>Or explore demo data</button></div>
    </div>
  );
}
