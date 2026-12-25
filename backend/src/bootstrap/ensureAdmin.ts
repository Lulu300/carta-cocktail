import { PrismaClient } from '../generated/prisma/client';
import bcrypt from 'bcryptjs';
import { hashPassword, MIN_PASSWORD_LENGTH } from './password';

const DEFAULT_ADMIN_EMAIL = 'admin@carta.local';
// The old default, published in this repository
const FORBIDDEN_ADMIN_PASSWORD = 'admin123';
const INVALID_PASSWORD_MESSAGE =
  `ADMIN_PASSWORD must be set to at least ${MIN_PASSWORD_LENGTH} characters, other than '${FORBIDDEN_ADMIN_PASSWORD}', ` +
  'to create or reset the admin user';

const RESET_FLAG_IGNORED_MESSAGE =
  "ADMIN_RESET_PASSWORD is ignored: only the exact value 'true' resets the admin credentials " +
  "(values such as 'TRUE' or '1' do not)";

export type EnsureAdminResult = 'created' | 'reset' | 'unchanged';

/**
 * Returns ADMIN_PASSWORD, or throws when it is missing or weak.
 * The strength rules are skipped for the test suite, which uses a short fixed password.
 */
function readAdminPassword(env: NodeJS.ProcessEnv): string {
  const password = env.ADMIN_PASSWORD;
  if (!password) {
    throw new Error(INVALID_PASSWORD_MESSAGE);
  }
  const isWeak = password.length < MIN_PASSWORD_LENGTH || password === FORBIDDEN_ADMIN_PASSWORD;
  if (env.NODE_ENV !== 'test' && isWeak) {
    throw new Error(INVALID_PASSWORD_MESSAGE);
  }
  return password;
}

async function credentialsFromEnv(
  env: NodeJS.ProcessEnv,
): Promise<{ email: string; passwordHash: string }> {
  const password = readAdminPassword(env);
  return {
    email: env.ADMIN_EMAIL || DEFAULT_ADMIN_EMAIL,
    passwordHash: await hashPassword(password),
  };
}

/**
 * Only the exact value 'true' triggers a reset. Any other non-empty value except
 * 'false' (the compose default) triggers a warning, so a typo such as '1' or 'TRUE'
 * does not fail silently while someone is recovering a lost password.
 * The warning never repeats the value: the variable's name invites operators to
 * put the new password there, and it would end up in the container logs.
 */
function isResetRequested(env: NodeJS.ProcessEnv): boolean {
  const flag = env.ADMIN_RESET_PASSWORD;
  if (flag === 'true') {
    return true;
  }
  if (flag && flag !== 'false') {
    console.warn(RESET_FLAG_IGNORED_MESSAGE);
  }
  return false;
}

// Instances that never set ADMIN_PASSWORD were seeded with the old default at
// every start. They are not overwritten, but the operator must know.
async function warnIfDefaultPassword(passwordHash: string): Promise<void> {
  if (await bcrypt.compare(FORBIDDEN_ADMIN_PASSWORD, passwordHash)) {
    console.warn(
      `WARNING: the admin password is still the old default '${FORBIDDEN_ADMIN_PASSWORD}'. ` +
        'Change it in Settings > Admin Profile, or set ADMIN_RESET_PASSWORD=true with a new ADMIN_PASSWORD ' +
        'for one restart, then remove the flag.',
    );
  }
}

/**
 * Creates the admin user on first start. An existing admin is left untouched,
 * so a password changed from the settings page survives restarts; the
 * environment overrides it only when ADMIN_RESET_PASSWORD=true.
 */
export async function ensureAdmin(
  prisma: Pick<PrismaClient, 'user'>,
  env: NodeJS.ProcessEnv = process.env,
): Promise<EnsureAdminResult> {
  const existingAdmin = await prisma.user.findFirst();

  if (!existingAdmin) {
    await prisma.user.create({ data: await credentialsFromEnv(env) });
    return 'created';
  }

  if (!isResetRequested(env)) {
    await warnIfDefaultPassword(existingAdmin.passwordHash);
    return 'unchanged';
  }

  const credentials = await credentialsFromEnv(env);
  await prisma.user.update({ where: { id: existingAdmin.id }, data: credentials });
  console.log(`Admin credentials reset from environment (login email: ${credentials.email})`);
  return 'reset';
}
