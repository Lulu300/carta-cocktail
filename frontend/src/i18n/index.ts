import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import en from './locales/public/en.json';
import fr from './locales/public/fr.json';
import { FALLBACK_LANGUAGE, getBaseLanguage } from '../utils/localization';
import {
  LANGUAGE_STORAGE_KEY,
  LEGACY_LANGUAGE_STORAGE_KEY,
  migrateLegacyLanguage,
} from '../utils/languageChoice';

// Languages with their own message files. A regional variant without files ("en-GB") is only
// added to SUPPORTED_LANGUAGES: i18next serves it the messages of its base language.
export const TRANSLATED_LANGUAGES = ['fr', 'en'] as const;
export type TranslatedLanguage = (typeof TRANSLATED_LANGUAGES)[number];

/** The languages of the app: English (UK) only changes the date format. */
export const SUPPORTED_LANGUAGES: readonly string[] = [...TRANSLATED_LANGUAGES, 'en-GB'];

/**
 * A detected code as a supported one: kept when the app supports it exactly ("en-GB"), reduced to
 * its base language otherwise ("fr-FR" -> "fr", "en-AU" -> "en"). Browsers do not all agree on the
 * case of the region ("en-gb"), so the match ignores it.
 */
function toSupportedLanguage(code: string): string {
  const supported = SUPPORTED_LANGUAGES.find(
    (language) => language.toLowerCase() === code.toLowerCase(),
  );
  return supported ?? getBaseLanguage(code);
}

// Only the messages of the first load (public pages and the components they share with the
// admin) ship with the app entry: guests opening a menu from a QR code never need the rest.
// The admin and login messages are registered by ./admin, loaded with their chunks.
// A language added to TRANSLATED_LANGUAGES goes in this map and in the one of ./admin:
// `satisfies` fails until both list it.
const PUBLIC_RESOURCES = {
  en: { translation: en },
  fr: { translation: fr },
} satisfies Record<TranslatedLanguage, { translation: typeof en }>;

// Before the detector reads the stored choice.
migrateLegacyLanguage();

// The built-in detectors probe writes, but getItem can fail independently before React mounts.
function storedLanguage(storage: 'localStorage' | 'sessionStorage', key: string) {
  try {
    return window[storage].getItem(key) || undefined;
  } catch {
    return undefined;
  }
}

const detector = new LanguageDetector()
  .addDetector({
    name: 'localChoice',
    lookup: () => storedLanguage('localStorage', LANGUAGE_STORAGE_KEY),
  })
  .addDetector({
    name: 'sessionChoice',
    lookup: () => storedLanguage('sessionStorage', LEGACY_LANGUAGE_STORAGE_KEY),
  });

// Registered before init so the language picked by the detector is applied too.
i18n.on('languageChanged', (language) => {
  document.documentElement.lang = language || FALLBACK_LANGUAGE;
});

void i18n
  .use(detector)
  .use(initReactI18next)
  .init({
    resources: PUBLIC_RESOURCES,
    detection: {
      // Default order without 'htmlTag' and 'cookie'. <html lang> is written by the listener above,
      // so reading it back would make an unsupported browser language ("de") inherit the previous
      // choice. No cookie is ever written.
      order: ['querystring', 'localChoice', 'sessionChoice', 'navigator'],
      // The detector caches nothing: only the language picked in the selector is stored
      // (utils/languageChoice.ts), so a language nobody picked is detected again at each start.
      caches: [],
      // Detected codes must match supportedLngs exactly: i18next would refuse "fr-FR".
      convertDetectedLanguage: toSupportedLanguage,
    },
    // Unsupported languages ("de") fall through to fallbackLng: i18n.language is always one of
    // SUPPORTED_LANGUAGES. "en-GB" has no messages of its own: i18next serves it those of "en".
    // Neither nonExplicitSupportedLngs nor load: 'languageOnly' may be set: both make i18next
    // accept "fr-FR" as supported and keep the regional code.
    supportedLngs: [...SUPPORTED_LANGUAGES],
    fallbackLng: FALLBACK_LANGUAGE,
    interpolation: {
      escapeValue: false,
    },
  });

export default i18n;
