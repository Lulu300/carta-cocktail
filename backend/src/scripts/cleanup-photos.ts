import i18next from '../i18n';
import { assertNoPendingRestore } from '../bootstrap/restoreGuard';
import { databaseFileExists } from '../lib/databasePath';
import type { previewCleanup } from '../services/orphanPhotos';

function language() {
  return i18next.getFixedT(process.env.LANG?.startsWith('fr') ? 'fr' : 'en');
}

function showPreview(preview: Awaited<ReturnType<typeof previewCleanup>>) {
  const t = language();
  const { candidates, missingPhotos, unknown } = preview;
  console.log(t('cleanup.preview'));
  console.log(t('cleanup.missing'), missingPhotos, t('cleanup.unknown'), unknown);
  console.log(
    t('cleanup.candidates'),
    candidates.length,
    t('cleanup.bytes'),
    candidates.reduce((sum, file) => sum + file.size, 0),
  );
  for (const file of candidates) {
    const label = file.name === file.original ? t('cleanup.original') : t('cleanup.copy');
    console.log(label, file.size, file.selection);
  }
}

async function checkSelection(selections: string[], removed: string[]) {
  const { prisma } = await import('../lib/prisma');
  try {
    const { previewCleanup, removeSelectedPhotos } = await import('../services/orphanPhotos');
    const preview = await previewCleanup();
    if (!selections.length) {
      showPreview(preview);
      return true;
    }
    return await removeSelectedPhotos(preview, selections, removed);
  } finally {
    await prisma.$disconnect();
  }
}

function confirmed(args: string[]) {
  return args.length > 2 && args[0] === '--delete' && args[args.length - 1] === '--confirm-offline';
}

export async function runCleanup(args: string[]): Promise<number> {
  const t = language();
  const removed: string[] = [];
  const selections = args.slice(1, -1);
  try {
    if (args.length && !confirmed(args)) {
      console.error(t('cleanup.usage'));
      return 2;
    }
    // Do not let SQLite create a database or guess a default upload folder.
    if (!databaseFileExists() || !process.env.UPLOAD_DIR) {
      console.error(t('cleanup.paths'));
      return 2;
    }
    assertNoPendingRestore();
    if (!(await checkSelection(selections, removed))) {
      console.error(t('cleanup.refused'));
      return 1;
    }
    return 0;
  } catch {
    console.error(t('cleanup.failed'));
    return 2;
  } finally {
    if (removed.length) {
      console.log(t('cleanup.removed'), removed.length, '/', selections.length, ...removed);
      if (removed.length < selections.length) console.error(t('cleanup.partial'));
    }
  }
}

if (require.main === module) {
  void runCleanup(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
