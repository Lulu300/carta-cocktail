import { lazy, type ComponentType } from 'react';

/**
 * A lazy chunk of the admin (a page, or a control only the signed-in admin sees on a public
 * page) that waits for the admin messages: they are registered before its first render, and no
 * raw key ever shows. Guests never download either.
 */
export function lazyWithAdminMessages<Props extends object>(
  load: () => Promise<{ default: ComponentType<Props> }>,
) {
  return lazy(() => Promise.all([load(), import('./admin')]).then(([module]) => module));
}
