import type { QueryClient } from '@tanstack/react-query';
import { publicGuestQueryForPath, type PublicGuestTarget } from '../queries/keys';

// Message types posted by the Workbox `public-api` plugin in vite.config.ts.
export const PUBLIC_FALLBACK_MESSAGE = 'carta:public-fallback';
export const PUBLIC_UPDATED_MESSAGE = 'carta:public-updated';

export type PublicRefreshMessage =
  | { type: typeof PUBLIC_FALLBACK_MESSAGE; path: string }
  | { type: typeof PUBLIC_UPDATED_MESSAGE; path: string; status: 200; data: unknown }
  | { type: typeof PUBLIC_UPDATED_MESSAGE; path: string; status: 404; data: null };

export interface PublicRefreshTarget {
  serviceWorker?: Pick<ServiceWorkerContainer, 'addEventListener' | 'removeEventListener'> & {
    readonly controller?: ServiceWorker | null;
  };
  window?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  origin?: string;
}

interface FallbackTracker {
  active: Set<string>;
  versions: Map<string, number>;
}

interface BridgeState {
  subscribers: number;
  detach: () => void;
}

const trackersByClient = new WeakMap<QueryClient, FallbackTracker>();
const bridgesByClient = new WeakMap<QueryClient, BridgeState>();

function trackerFor(queryClient: QueryClient): FallbackTracker {
  let tracker = trackersByClient.get(queryClient);
  if (!tracker) {
    tracker = { active: new Set<string>(), versions: new Map<string, number>() };
    trackersByClient.set(queryClient, tracker);
  }
  return tracker;
}

function defaultTarget(): PublicRefreshTarget {
  const win = typeof window !== 'undefined' ? window : undefined;
  const sw =
    typeof navigator !== 'undefined' && 'serviceWorker' in navigator
      ? navigator.serviceWorker
      : undefined;
  return { serviceWorker: sw, window: win, origin: win?.location.origin };
}

function parseUpdatedMessage(
  path: string,
  record: Record<string, unknown>,
): PublicRefreshMessage | null {
  if (record.status === 404) {
    return { type: PUBLIC_UPDATED_MESSAGE, path, status: 404, data: null };
  }
  if (record.status === 200 && record.data !== undefined && record.data !== null) {
    return { type: PUBLIC_UPDATED_MESSAGE, path, status: 200, data: record.data };
  }
  return null;
}

/** Validates messages coming from the service worker before touching query state. */
export function parsePublicRefreshMessage(raw: unknown): PublicRefreshMessage | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const record = raw as Record<string, unknown>;
  if (typeof record.path !== 'string' || !record.path.startsWith('/api/public/')) return null;

  if (record.type === PUBLIC_FALLBACK_MESSAGE) {
    return { type: PUBLIC_FALLBACK_MESSAGE, path: record.path };
  }
  if (record.type === PUBLIC_UPDATED_MESSAGE) {
    return parseUpdatedMessage(record.path, record);
  }
  return null;
}

function matchesTargetPayload(target: PublicGuestTarget, data: unknown): boolean {
  if (target.kind === 'menus' || target.kind === 'units') return Array.isArray(data);
  if (typeof data !== 'object' || data === null) return false;
  const record = data as Record<string, unknown>;
  return target.kind === 'menu' ? record.slug === target.slug : record.id === target.id;
}

function isTrustedMessageEvent(event: MessageEvent, target: PublicRefreshTarget): boolean {
  if (event.origin && target.origin && event.origin !== target.origin) return false;
  const controller = target.serviceWorker?.controller;
  return !event.source || !controller || event.source === controller;
}

/** Records a guest path served from the SW cache so reconnect or reopen refreshes it. */
export function markPublicFallbackPath(queryClient: QueryClient, path: string): void {
  if (!publicGuestQueryForPath(path)) return;
  const tracker = trackerFor(queryClient);
  tracker.active.add(path);
  tracker.versions.set(path, (tracker.versions.get(path) ?? 0) + 1);
}

/** Whether a guest path is currently holding a fallback response awaiting a fresh read. */
export function hasPublicFallbackPath(queryClient: QueryClient, path: string): boolean {
  return trackersByClient.get(queryClient)?.active.has(path) ?? false;
}

/** Monotonic fallback counter for a path, used to detect whether a fetch hit the SW fallback. */
export function publicFallbackVersion(queryClient: QueryClient, path: string): number {
  return trackersByClient.get(queryClient)?.versions.get(path) ?? 0;
}

/** Clears the pending fallback marker once a fresh online response has settled. */
export function clearPublicFallbackPath(queryClient: QueryClient, path: string): void {
  trackersByClient.get(queryClient)?.active.delete(path);
}

/**
 * Applies a service worker notification to the matching guest query only.
 * Late responses replace cached fallback data in place without sending another request.
 */
export function applyPublicRefreshMessage(
  queryClient: QueryClient,
  message: PublicRefreshMessage,
): void {
  const target = publicGuestQueryForPath(message.path);
  if (!target) return;

  if (message.type === PUBLIC_FALLBACK_MESSAGE) {
    markPublicFallbackPath(queryClient, message.path);
    return;
  }

  clearPublicFallbackPath(queryClient, message.path);
  if (message.status === 404 && !target.allowNotFound) return;
  if (message.status === 200 && !matchesTargetPayload(target, message.data)) return;
  if (!queryClient.getQueryCache().find({ queryKey: target.queryKey, exact: true })) return;
  queryClient.setQueryData(target.queryKey, message.status === 404 ? null : message.data);
}

/**
 * Invalidates only the guest queries that were served from a fallback cache entry.
 * Active views refetch right away; inactive entries wait until the guest revisits them.
 */
export function invalidateFallbackQueries(queryClient: QueryClient): void {
  const active = trackersByClient.get(queryClient)?.active;
  if (!active || active.size === 0) return;

  const paths = [...active];
  active.clear();
  for (const path of paths) {
    const target = publicGuestQueryForPath(path);
    if (!target) continue;
    void queryClient.invalidateQueries({
      queryKey: target.queryKey,
      exact: true,
      refetchType: 'active',
    });
  }
}

/**
 * Attaches one shared service-worker message listener and one reconnect listener per QueryClient
 * while at least one guest public query is mounted.
 */
export function subscribePublicRefresh(
  queryClient: QueryClient,
  target: PublicRefreshTarget = defaultTarget(),
): () => void {
  let bridge = bridgesByClient.get(queryClient);
  if (!bridge) {
    const onMessage = (event: MessageEvent) => {
      if (!isTrustedMessageEvent(event, target)) return;
      const message = parsePublicRefreshMessage(event.data);
      if (message) applyPublicRefreshMessage(queryClient, message);
    };
    const onOnline = () => invalidateFallbackQueries(queryClient);

    target.serviceWorker?.addEventListener('message', onMessage);
    target.window?.addEventListener('online', onOnline);
    bridge = {
      subscribers: 0,
      detach: () => {
        target.serviceWorker?.removeEventListener('message', onMessage);
        target.window?.removeEventListener('online', onOnline);
      },
    };
    bridgesByClient.set(queryClient, bridge);
  }

  bridge.subscribers += 1;
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    bridge.subscribers -= 1;
    if (bridge.subscribers <= 0) {
      bridge.detach();
      bridgesByClient.delete(queryClient);
    }
  };
}
