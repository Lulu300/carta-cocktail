// Run by npm run db:seed in development and node dist/scripts/seed.js in the image.
import { prisma } from '../lib/prisma';
import { seedDefaults } from '../bootstrap/seedDefaults';
import { assertNoPendingRestore } from '../bootstrap/restoreGuard';

assertNoPendingRestore();
seedDefaults(prisma)
  .then(() => console.log('Seed completed successfully'))
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
