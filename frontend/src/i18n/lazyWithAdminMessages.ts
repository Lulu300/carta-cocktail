import { lazy, type ComponentType } from 'react';

// Guests scanning a menu QR code only need the public pages: everything behind
// /login and /admin, and what a public page shows the signed-in admin only, is
// split into on-demand chunks to keep the first load small. Their messages too:
// each chunk waits for the admin messages, so they are registered before its
// first render and no raw key ever shows.
export function lazyWithAdminMessages<Props extends object>(
  load: () => Promise<{ default: ComponentType<Props> }>,
) {
  return lazy(() => Promise.all([load(), import('./admin')]).then(([module]) => module));
}
