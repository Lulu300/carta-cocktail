import type { Application, Request, RequestHandler, Router } from 'express';
import { ConflictError } from '../errors';
import { requireAccess, restoreInProgress } from '../services/maintenance';
import { isReadMethod } from './auth';

const requests = new WeakMap<Request, () => void>();

// These POSTs only inspect data. Token permissions still follow the method.
const readPosts = new Set([
  '/availability/evening',
  '/bottles/export',
  '/cocktails/export',
  '/cocktails/import/preview',
  '/bottles/import/preview',
]);

function isRead(req: Request): boolean {
  // MCP tools re-enter the API with the actual method and route.
  if (isReadMethod(req.method) || /^\/mcp\/?$/i.test(req.path)) return true;
  return req.method === 'POST' && readPosts.has(req.path.toLowerCase().replace(/\/$/, ''));
}

export function finishRequest(req: Request): void {
  requests.get(req)?.();
  requests.delete(req);
}

/** Mounted at /api before authentication, which itself reads SQLite. */
export const maintenance: RequestHandler = (req, res, next) => {
  // Express answers OPTIONS without a route handler. Only auth touches data
  // for these requests, and it tracks that work until authentication settles.
  if (req.method === 'OPTIONS') return next();
  const backup = /^\/backup\/(import|export)\/?$/i.test(req.path);
  if (backup && restoreInProgress()) throw new ConflictError('errors.restoreInProgress');
  const read = isRead(req);
  requests.set(req, requireAccess(read ? 'read' : 'write'));
  // A busy response covers only the requested change. Authentication may already
  // have recorded token use. Login has an optional password rehash, and backup
  // has its own recovery and error contract.
  res.locals.apiWrite = !read && !backup && !/^\/auth\/login\/?$/i.test(req.path);
  next();
};

// A disconnect during authentication can precede Multer's abort listeners.
// Check immediately before parsing. Once started, let Multer finish cleanup.
export const beforeUpload: RequestHandler = (req, res, next) => {
  if (res.closed || req.socket.destroyed) return finishRequest(req);
  next();
};

export const photoAccess: RequestHandler = (_req, res, next) => {
  const finish = requireAccess('read');
  // express.static streams directly to the response and stops on close.
  if (res.closed) return finish();
  res.once('close', finish);
  next();
};

/**
 * The socket can close while authentication, multer or a handler still runs.
 * Track the terminal handler's promise, even if it already sent a response.
 * Like OpenAPI, walk the directly mounted routers once at app construction.
 * Keep earlier middleware intact (notably auth, validation and route docs).
 */
export function trackHandlers(app: Application): void {
  for (const mount of app.router.stack) {
    const router = mount.handle as Partial<Router>;
    for (const layer of router.stack ?? []) {
      const stack = layer.route?.stack;
      const terminal = stack?.[stack.length - 1];
      if (!terminal) continue;
      const handle: RequestHandler = terminal.handle;
      terminal.handle = async (req, res, next) => {
        try {
          await handle(req, res, next);
        } finally {
          finishRequest(req);
        }
      };
    }
  }
}
