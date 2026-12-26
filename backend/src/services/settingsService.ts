import type { SiteSettings } from '../generated/prisma/client';
import { prisma } from '../lib/prisma';
import { parseEmbedOrigins } from './embedOrigins';
import { tryWrite } from './maintenance';

/**
 * The site settings row, created with the schema defaults on first read.
 * One upsert rather than a lookup then a create, which two first requests at the
 * same time could both run, the second one failing on the unique id.
 */
export async function getOrCreateSettings(): Promise<SiteSettings> {
  const settings = tryWrite(() =>
    prisma.siteSettings.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } }),
  );
  if (settings) return settings;
  // A read during preparation must not create even the singleton row.
  return (
    (await prisma.siteSettings.findUnique({ where: { id: 1 } })) ?? {
      id: 1,
      siteName: 'Carta Cocktail',
      siteIcon: '',
      embedOrigins: '',
      codeModeEnabled: false,
    }
  );
}

/** The settings as the admin API sends them: the embedding sites as a list. */
export function toSiteSettingsResponse(settings: SiteSettings) {
  return { ...settings, embedOrigins: parseEmbedOrigins(settings.embedOrigins) };
}
