import type { ReactNode } from 'react';
import { ConfirmProvider, useHasConfirmProvider } from '../../contexts/ConfirmContext';

/**
 * Mounts the confirmation dialog for admin interactions while keeping it out of the
 * guest initial load. Toaster stays mounted once at the root (main.tsx) so errors
 * survive route transitions and 401 redirects (E-26). When an ancestor already
 * provides ConfirmContext (AdminLayout, or renderWithFeedback in tests), renders
 * children as is so there is never a second dialog.
 */
export default function AdminFeedback({ children }: { children: ReactNode }) {
  const hasProvider = useHasConfirmProvider();
  if (hasProvider) return children;
  return <ConfirmProvider>{children}</ConfirmProvider>;
}
