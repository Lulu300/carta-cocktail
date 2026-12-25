import type { Application, Request, RequestHandler, Router } from 'express';
import { ConflictError } from '../errors';
import { requireAccess, writesPaused } from '../services/maintenance';
import { isReadMethod } from './auth';

const requests = new WeakMap<Request, () => void>();

export function finishRequest(req: Request): void {
  requests.get(req)?.();
  requests.delete(req);
}

/** Mounted at /api before authentication, which itself reads SQLite. */
export const maintenance: RequestHandler = (req, _res, next) => {
  // Express answers OPTIONS without a route handler. Only auth touches data
  // for these requests, and it tracks that work until authentication settles.
  if (req.method === 'OPTIONS') return next();
  const backup = /^\/backup\/(import|export)\/?$/i.test(req.path);
  if (backup && writesPaused()) throw new ConflictError('errors.restoreInProgress');
  // MCP is a POST envelope. Each tool (including Code Mode) goes back through
  // this middleware as an independent HTTP request with its real method.
  const read = isReadMethod(req.method) || /^\/mcp\/?$/i.test(req.path);
  requests.set(req, requireAccess(read ? 'read' : 'write'));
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
