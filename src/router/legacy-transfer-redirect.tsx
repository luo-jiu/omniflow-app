import { Navigate, useLocation } from 'react-router-dom';
import { legacyTransferDestination } from '@/modules/transfer-center/navigation';

export function LegacyTransferRedirect() {
  const { search } = useLocation();
  return <Navigate replace to={legacyTransferDestination(search)} />;
}
