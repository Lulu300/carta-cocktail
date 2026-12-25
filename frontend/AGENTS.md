# Frontend

Follow the [root workflow](../AGENTS.md). Run package commands in `frontend/` with Node 26.

## Interface

- Reuse shared controls and [Comptoir tokens](../docs/agents/frontend.md#styling-conventions) in `src/index.css`. Check public pages in light and dark themes. Admin stays dark.
- Preserve [accessibility](../docs/agents/frontend.md#accessibility), labels, keyboard focus, reduced motion and 44×44 px icon buttons. Check 375 px layouts for overflow.
- Use `useTranslation`, [public and lazy admin bundles](../docs/agents/frontend.md#locale-bundles), `useLocalizedName`, `DateInput` and `formatDate`.
- Keep [browser targets](../docs/agents/frontend.md#supported-browsers), including Safari 16.0. Guard newer APIs. Keep public initial load within 140 kB gzip.
- [Progressive web app](../docs/agents/frontend.md#progressive-web-app) precaches only the public shell. Never cache authenticated requests or reload admin forms automatically.

## Data and tests

- Use `src/queries/` hooks with `queries/keys.ts` and typed `services/api.ts`. Invalidate affected queries after writes. Follow [session handling](../docs/agents/frontend.md#auth-flow).
- Import API types from `src/types`. Never edit `generated.ts` by hand. Regenerate from [backend contracts](../docs/agents/api.md#response-contracts).
- Add adjacent [Vitest tests](../docs/agents/frontend.md#test-conventions) using real i18n, typed factories, providers, MSW and accessible names. Check pages with axe and contrast in a browser.
- Run `npx tsc -b` (plain `tsc --noEmit` checks nothing) and `npm test -- <file>` for focused checks.
- Update [Playwright journeys](../docs/agents/frontend.md#playwright) when labels or browser flows change. See [dependency rules](../docs/agents/frontend.md#install-scripts) when adding packages.
