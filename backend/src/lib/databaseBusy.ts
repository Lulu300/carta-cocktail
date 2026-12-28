import { Prisma } from '../generated/prisma/client';

// Only SQLITE_BUSY and its variants map to SocketTimeout in the SQLite adapter.
// Prisma wraps raw SQL failures in P2010. A failed COMMIT can expose the driver directly.
export function isSqliteBusy(error: unknown): boolean {
  let driver = error;
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code !== 'P2010') return false;
    driver = error.meta?.driverAdapterError;
  }
  if (!(driver instanceof Error) || driver.name !== 'DriverAdapterError' || !('cause' in driver))
    return false;
  const cause = driver.cause;
  return (
    typeof cause === 'object' && cause !== null && 'kind' in cause && cause.kind === 'SocketTimeout'
  );
}
