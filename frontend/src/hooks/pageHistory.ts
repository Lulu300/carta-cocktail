// Window events can reach listeners in registration order even with capture
// (Chromium). Connect before BrowserRouter mounts, without loading the editor.
export const pageHistory: { dirty?: boolean; onPop?: (event: PopStateEvent) => void } = {};
window.addEventListener('popstate', (event) => pageHistory.onPop?.(event));
