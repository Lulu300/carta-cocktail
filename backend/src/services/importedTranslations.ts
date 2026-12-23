import { BadRequestError } from '../errors';
import { SUPPORTED_LANGUAGES } from '../validation/common';
import type { ValidationIssue } from '../validation/validate';
import { translationsToStore } from '../utils/storedNames';
import { serializeTranslations, type StoredTranslations } from '../utils/translations';

const FORM_LANGUAGES: readonly string[] = SUPPORTED_LANGUAGES;

type FileTranslations = StoredTranslations | null | undefined;

/**
 * The `nameTranslations` column of an entity the admin asked an import to create. A language the
 * forms do not offer is accepted only with the text the file gives for that entity, surrounding
 * spaces aside (C-84): the import keeps older names but adds none. Otherwise the request is refused,
 * even when an existing row turns out to be used.
 *
 * `inFile` is what the request says the file holds, once for each time it lists the entity. Nothing
 * is kept between the preview and the confirmation: a choice is checked against the rest of the
 * same request, never against the file itself. `list` and `key` are where the request sent the choice.
 */
export function importedTranslations(
  sent: FileTranslations,
  inFile: readonly FileTranslations[],
  list: 'units' | 'categories' | 'ingredients',
  key: string,
) {
  const isInFile = (language: string, text: string) =>
    inFile.some((translations) => translations?.[language] === text);
  const refused = Object.entries(sent ?? {})
    .filter(([language, text]) => !FORM_LANGUAGES.includes(language) && !isInFile(language, text))
    .map(([language]) => `"${language}"`);
  if (refused.length > 0) {
    const issue: ValidationIssue = {
      path: `body.resolutions.${list}.${key}.data.nameTranslations`,
      code: 'unrecognized_keys',
      message: `Languages neither supported nor given by the file: ${refused.join(', ')}`,
    };
    throw new BadRequestError('errors.validationError', [issue]);
  }
  return serializeTranslations(translationsToStore(sent));
}
