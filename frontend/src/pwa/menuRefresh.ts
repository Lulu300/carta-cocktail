import type { QueryClient } from '@tanstack/react-query';
import { publicGuestQueryForPath, type PublicGuestTarget } from '../queries/publicKeys';

// Message types and synthetic response headers emitted by src/pwa/publicApiPlugin.ts.
export const PUBLIC_FALLBACK_MESSAGE = 'carta:public-fallback';
export const PUBLIC_UPDATED_MESSAGE = 'carta:public-updated';
export const SW_SEQ_HEADER = 'X-Carta-Sw-Seq';
export const SW_FALLBACK_HEADER = 'X-Carta-Sw-Fallback';

const MAX_TRACKED_PATHS = 100;

export interface SwSequence {
  readonly epoch: string;
  readonly seq: number;
}

export interface GuestResponseMeta {
  readonly token?: SwSequence;
  readonly fromFallback: boolean;
}

export type PublicRefreshMessage =
  | { type: typeof PUBLIC_FALLBACK_MESSAGE; path: string; token?: SwSequence }
  | {
      type: typeof PUBLIC_UPDATED_MESSAGE;
      path: string;
      token?: SwSequence;
      status: 200;
      data: unknown;
    }
  | {
      type: typeof PUBLIC_UPDATED_MESSAGE;
      path: string;
      token?: SwSequence;
      status: 404;
      data: null;
    };

export interface PublicRefreshTarget {
  serviceWorker?: Pick<ServiceWorkerContainer, 'addEventListener' | 'removeEventListener'> & {
    readonly controller?: ServiceWorker | null;
  };
  window?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  origin?: string;
}

export interface GuestReadHandle {
  readonly updateVersion: number;
}

interface PendingAppliedUpdate {
  version: number;
  token?: SwSequence;
  value: unknown;
}

interface FallbackTracker {
  active: Map<string, SwSequence | null>;
  latestFresh: Map<string, SwSequence>;
  inFlight: Map<string, number>;
  pendingApplied: Map<string, PendingAppliedUpdate>;
  updateCounter: number;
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
    tracker = {
      active: new Map(),
      latestFresh: new Map(),
      inFlight: new Map(),
      pendingApplied: new Map(),
      updateCounter: 0,
    };
    trackersByClient.set(queryClient, tracker);
  }
  return tracker;
}

function setBounded<V>(map: Map<string, V>, key: string, value: V): void {
  map.delete(key);
  map.set(key, value);
  if (map.size > MAX_TRACKED_PATHS) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

function parseSwToken(raw: unknown): SwSequence | undefined {
  if (typeof raw !== 'string') return undefined;
  const sep = raw.lastIndexOf(':');
  if (sep <= 0) return undefined;
  const seq = Number(raw.slice(sep + 1));
  return Number.isInteger(seq) && seq > 0 ? { epoch: raw.slice(0, sep), seq } : undefined;
}

function sameEpochDiff(a?: SwSequence, b?: SwSequence): number | undefined {
  return a && b && a.epoch === b.epoch ? a.seq - b.seq : undefined;
}

function isStale(incoming?: SwSequence, current?: SwSequence): boolean {
  const diff = sameEpochDiff(incoming, current);
  return diff !== undefined && diff <= 0;
}

function isNewer(candidate?: SwSequence, reference?: SwSequence): boolean {
  const diff = sameEpochDiff(candidate, reference);
  return diff !== undefined && diff > 0;
}

/** Extracts the SW fallback flag and request sequence stamped on a guest HTTP response. */
export function readGuestResponseMeta(response: Response): GuestResponseMeta {
  return {
    token: parseSwToken(response.headers.get(SW_SEQ_HEADER)),
    fromFallback: response.headers.get(SW_FALLBACK_HEADER) === '1',
  };
}

function readServiceWorker(): PublicRefreshTarget['serviceWorker'] {
  try {
    return typeof navigator !== 'undefined' && 'serviceWorker' in navigator
      ? navigator.serviceWorker
      : undefined;
  } catch {
    return undefined;
  }
}

function defaultTarget(): PublicRefreshTarget {
  const win = typeof window !== 'undefined' ? window : undefined;
  return { serviceWorker: readServiceWorker(), window: win, origin: win?.location.origin };
}

function parseUpdatedMessage(
  path: string,
  record: Record<string, unknown>,
  token?: SwSequence,
): PublicRefreshMessage | null {
  if (record.status === 404) {
    return { type: PUBLIC_UPDATED_MESSAGE, path, token, status: 404, data: null };
  }
  if (record.status === 200 && record.data !== undefined && record.data !== null) {
    return { type: PUBLIC_UPDATED_MESSAGE, path, token, status: 200, data: record.data };
  }
  return null;
}

/** Validates messages coming from the service worker before touching query state. */
export function parsePublicRefreshMessage(raw: unknown): PublicRefreshMessage | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const record = raw as Record<string, unknown>;
  if (typeof record.path !== 'string' || !record.path.startsWith('/api/public/')) return null;

  const token = parseSwToken(record.seq);
  if (record.type === PUBLIC_FALLBACK_MESSAGE) {
    return { type: PUBLIC_FALLBACK_MESSAGE, path: record.path, token };
  }
  if (record.type === PUBLIC_UPDATED_MESSAGE) {
    return parseUpdatedMessage(record.path, record, token);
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
  let controller: ServiceWorker | null | undefined;
  try {
    controller = target.serviceWorker?.controller;
  } catch {
    return false;
  }
  return !event.source || !controller || event.source === controller;
}

function recordFresh(tracker: FallbackTracker, path: string, token?: SwSequence): void {
  if (token && !isStale(token, tracker.latestFresh.get(path))) {
    setBounded(tracker.latestFresh, path, token);
  }
  const pending = tracker.active.get(path);
  if (!isNewer(pending ?? undefined, token)) {
    tracker.active.delete(path);
  }
}

/** Records a guest path served from the SW cache so reconnect or reopen refreshes it. */
export function markPublicFallbackPath(
  queryClient: QueryClient,
  path: string,
  token?: SwSequence,
): void {
  if (!publicGuestQueryForPath(path)) return;
  const tracker = trackerFor(queryClient);
  const current = tracker.active.get(path);
  if (current && isStale(token, current)) return;
  setBounded(tracker.active, path, token ?? null);
}

/** Whether a guest path is currently holding a fallback response awaiting a fresh read. */
export function hasPublicFallbackPath(queryClient: QueryClient, path: string): boolean {
  return trackersByClient.get(queryClient)?.active.has(path) ?? false;
}

/** Marks the start of a guest read so concurrent SW updates can be reconciled without leaking JSON. */
export function beginGuestRead(queryClient: QueryClient, path: string): GuestReadHandle {
  const tracker = trackerFor(queryClient);
  tracker.inFlight.set(path, (tracker.inFlight.get(path) ?? 0) + 1);
  return { updateVersion: tracker.updateCounter };
}

/** Releases temporary per-read update payloads once no guest read is in flight for the path. */
export function endGuestRead(queryClient: QueryClient, path: string): void {
  const tracker = trackersByClient.get(queryClient);
  if (!tracker) return;
  const remaining = (tracker.inFlight.get(path) ?? 0) - 1;
  if (remaining > 0) {
    tracker.inFlight.set(path, remaining);
  } else {
    tracker.inFlight.delete(path);
    tracker.pendingApplied.delete(path);
  }
}

function resolveFallbackRead<T>(
  queryClient: QueryClient,
  path: string,
  result: T,
  token: SwSequence | undefined,
  applied: PendingAppliedUpdate | undefined,
): T {
  if (applied) {
    if (isNewer(token, applied.token)) markPublicFallbackPath(queryClient, path, token);
    return applied.value as T;
  }
  if (!isStale(token, trackersByClient.get(queryClient)?.latestFresh.get(path))) {
    markPublicFallbackPath(queryClient, path, token);
  }
  return result;
}

function pendingUpdateFor(
  queryClient: QueryClient,
  path: string,
  afterVersion: number,
): PendingAppliedUpdate | undefined {
  const candidate = trackersByClient.get(queryClient)?.pendingApplied.get(path);
  return candidate && candidate.version > afterVersion ? candidate : undefined;
}

/**
 * Reconciles a finished guest read against SW messages using its own response headers:
 * a fallback yields to a newer SW update, whereas a direct response keeps priority over
 * older updates and clears the fallback marker unless a strictly newer SW sequence landed.
 */
export function resolveGuestRead<T>(
  queryClient: QueryClient,
  path: string,
  read: GuestReadHandle,
  result: T,
  meta: GuestResponseMeta | undefined,
  isOnline: boolean,
): T {
  const applied = pendingUpdateFor(queryClient, path, read.updateVersion);
  const token = meta?.token;
  if (meta?.fromFallback || (!isOnline && !token)) {
    return resolveFallbackRead(queryClient, path, result, token, applied);
  }
  if (applied && isNewer(applied.token, token)) return applied.value as T;
  recordFresh(trackerFor(queryClient), path, token);
  return result;
}

function applyUpdatedMessage(
  queryClient: QueryClient,
  target: PublicGuestTarget,
  message: Extract<PublicRefreshMessage, { type: typeof PUBLIC_UPDATED_MESSAGE }>,
  existingFresh?: SwSequence,
): void {
  if (message.status === 404 && !target.allowNotFound) return;
  if (message.status === 200 && !matchesTargetPayload(target, message.data)) return;
  if (isStale(message.token, existingFresh)) return;

  const value = message.status === 404 ? null : message.data;
  const tracker = trackerFor(queryClient);
  recordFresh(tracker, message.path, message.token);
  tracker.updateCounter += 1;
  if ((tracker.inFlight.get(message.path) ?? 0) > 0) {
    tracker.pendingApplied.set(message.path, {
      version: tracker.updateCounter,
      token: message.token,
      value,
    });
  }
  if (queryClient.getQueryCache().find({ queryKey: target.queryKey, exact: true })) {
    queryClient.setQueryData(target.queryKey, value);
  }
}

/**
 * Applies a service worker notification to the matching guest query only.
 * Late responses replace cached fallback data in place without sending another request,
 * and messages older than an already-applied direct or late response are ignored.
 */
export function applyPublicRefreshMessage(
  queryClient: QueryClient,
  message: PublicRefreshMessage,
): void {
  const target = publicGuestQueryForPath(message.path);
  if (!target) return;

  const existingFresh = trackersByClient.get(queryClient)?.latestFresh.get(message.path);
  if (message.type === PUBLIC_FALLBACK_MESSAGE) {
    if (!isStale(message.token, existingFresh)) {
      markPublicFallbackPath(queryClient, message.path, message.token);
    }
    return;
  }
  applyUpdatedMessage(queryClient, target, message, existingFresh);
}

/**
 * Invalidates only the guest queries that were served from a fallback cache entry.
 * `cancelRefetch: false` shares any refetch already started by TanStack's online listener.
 */
export function invalidateFallbackQueries(queryClient: QueryClient): void {
  const active = trackersByClient.get(queryClient)?.active;
  if (!active || active.size === 0) return;

  const paths = [...active.keys()];
  active.clear();
  for (const path of paths) {
    const target = publicGuestQueryForPath(path);
    if (!target) continue;
    void queryClient.invalidateQueries(
      { queryKey: target.queryKey, exact: true, refetchType: 'active' },
      { cancelRefetch: false },
    );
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
    // Defer invalidation by a microtask and pass cancelRefetch: false so any refetch started
    // by TanStack's own online listener is shared instead of cancelled.
    const onOnline = () => queueMicrotask(() => invalidateFallbackQueries(queryClient));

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
