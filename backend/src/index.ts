import { assertNoPendingRestore } from './bootstrap/restoreGuard';
import { appVersion, config } from './config';
import { i18nReady } from './i18n';
import { resolveDatabasePath } from './lib/databasePath';
import { configureServerTimeouts } from './serverTimeouts';

// In-flight requests get this long to finish before the process is killed
const SHUTDOWN_TIMEOUT_MS = 10_000;

async function main(): Promise<void> {
  assertNoPendingRestore();
  await i18nReady;
  // Loading the application also constructs the shared Prisma client.
  const { default: app } = await import('./app');
  const { configureSqlite, prisma, serveWithoutLockWait } = await import('./lib/prisma');
  const { reportUploadsCheck } = await import('./services/uploadsCheck');
  const { applySessionFloor } = await import('./services/sessionFloor');
  const { reportStartupVersion } = await import('./services/upgradeNoticeService');
  const { backfillImageVariants } = await import('./services/cocktail/imageVariants');
  const journalMode = await configureSqlite();
  console.log(`SQLite journal mode: ${journalMode}`);
  // The entrypoint has run the migrations: the tokenVersion column exists by now
  await applySessionFloor(resolveDatabasePath());
  // Before listening, so the warnings sit next to the other startup lines. Never throws.
  await reportUploadsCheck(prisma, { uploadDir: config.uploadDir });
  // After the migrations (AppState exists by now) and before listening. Never throws.
  await reportStartupVersion(prisma, appVersion(), config.releasesDir);
  await serveWithoutLockWait();

  // Express 5 hands listen errors (EADDRINUSE, EACCES) to this callback
  const server = app.listen(config.port, (err?: Error) => {
    if (err) {
      console.error(`Cannot listen on port ${config.port}:`, err.message);
      process.exit(1);
    }
    console.log(`🍸 Carta Cocktail API running on port ${config.port}`);
    // In the background, so the healthcheck does not wait: until a photo has its smaller
    // copies, the pages show the photo itself. Never rejects.
    void backfillImageVariants(prisma);
  });
  configureServerTimeouts(server);

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`${signal} received, shutting down`);
    // Stops accepting connections and waits for in-flight requests
    server.close(() => {
      prisma.$disconnect().then(
        () => process.exit(0),
        (err) => {
          console.error('Cannot close the database:', err);
          process.exit(1);
        },
      );
    });
    // Keeps the process alive (no unref): with nothing else left to wait for, Node would
    // exit with code 0 while the database is still not closed. A synchronous SQLite call
    // blocks the event loop, and so delays this timer.
    setTimeout(() => {
      console.error(`Shutdown not finished after ${SHUTDOWN_TIMEOUT_MS} ms`);
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('unhandledRejection', (err) => console.error('unhandledRejection', err));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
