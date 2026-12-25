/**
 * Short reason for a failed check. Prisma messages span several lines (source
 * excerpt, file paths), so a Prisma error code wins, then the first line.
 */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }
  const code = (error as { code?: unknown }).code;
  if (typeof code === 'string') {
    return `${error.name} ${code}`;
  }
  const firstLine = error.message
    .split('\n')
    .map((line) => line.trim())
    .find(Boolean);
  return firstLine ?? error.name;
}
