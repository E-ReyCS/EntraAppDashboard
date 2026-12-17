import { Link } from 'react-router-dom';
import { useAppData } from '../store/AppData';

export function NoData() {
  const { loadDemo, settings } = useAppData();
  const configured = settings.clientId && settings.tenantId;
  return (
    <div className="mx-auto mt-16 max-w-lg card text-center">
      <h1 className="text-lg font-semibold">No data loaded</h1>
      <p className="mt-2 text-sm muted">
        Sign-in with your own tenant arrives in a later build. {configured ? 'Your Client ID and Tenant ID are saved.' : <>Add your Client ID and Tenant ID in <Link className="text-blue-600 underline" to="/settings">Settings</Link>.</>}
      </p>
      <button className="btn-primary mt-4" onClick={loadDemo}>Load demo data</button>
    </div>
  );
}
