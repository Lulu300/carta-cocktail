import i18n, { type TranslatedLanguage } from './index';
import en from './locales/admin/en.json';
import fr from './locales/admin/fr.json';
import { setErrorDescriber } from '../components/ui/ToastStore';
import { refusalMessage } from '../utils/refusalDetails';

// Messages of the login page and the admin, kept out of the public first load.
// lazyWithAdminMessages loads this module with a lazy chunk and waits for both: App.tsx uses it
// for the login page and AdminLayout, then AdminLayout.tsx for each admin page. The messages are
// registered when evaluating this module, before any of those chunks first renders.
const ADMIN_MESSAGES = { en, fr } satisfies Record<TranslatedLanguage, typeof en>;

for (const [language, messages] of Object.entries(ADMIN_MESSAGES)) {
  // Deep merge: namespaces such as "common" are split between the public and admin bundles.
  i18n.addResourceBundle(language, 'translation', messages, true, false);
}

// The names of the fields and rules a refused request refers to are admin messages: error
// toasts can name the refused field, or the recipe row naming a deleted item, from now on.
setErrorDescriber(refusalMessage);
