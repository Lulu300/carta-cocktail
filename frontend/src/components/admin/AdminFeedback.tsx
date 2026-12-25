import type { ReactNode } from 'react';
import { ConfirmProvider, useHasConfirmProvider } from '../../contexts/ConfirmContext';
import Toaster from '../ui/Toaster';

/**
 * Mounts the confirmation dialog and toast regions for admin interactions.
 * When an ancestor already provides them (AdminLayout, or renderWithFeedback in tests),
 * renders children as is so there is never a second Toaster or dialog.
 */
export default function AdminFeedback({ children }: { children: ReactNode }) {
  const hasProvider = useHasConfirmProvider();
  if (hasProvider) return children;
  return (
    <ConfirmProvider>
      {children}
      <Toaster />
    </ConfirmProvider>
  );
}
