/**
 * Texts of the journeys that also run in French. Written out rather than read from the app's
 * locale files: a missing or wrong translation must fail a journey, not follow it.
 */
const en = {
  email: 'Email',
  password: 'Password',
  signIn: 'Sign In',
  signInTitle: 'Login',
  logout: 'Logout',
  wrongPassword: 'Invalid email or password',
  addMenu: 'Add Menu',
  name: 'Name',
  menuAddress: 'Menu address',
  isPublic: 'Public',
  save: 'Save',
  addSection: 'Add a section',
  sectionName: 'Section name',
  create: 'Create',
  addCocktail: 'Add Cocktail',
  sectionOf: (name: string) => `Section of ${name}`,
  search: 'Search recipes...',
  clearSearch: 'Clear search',
  results: (count: number) => (count === 1 ? '1 result' : `${count} results`),
  noResults: (query: string) => `No results for “${query}”`,
  availableOnly: 'Available',
  showWholeMenu: 'Show the whole menu',
  unavailable: 'Currently unavailable',
  backToMenu: (menu: string) => `Back to menu, ${menu}`,
  skipToContent: 'Skip to content',
  lightTheme: 'Light theme',
  viewMode: 'Display',
  gridView: 'Grid view',
};

export type Labels = typeof en;

const fr: Labels = {
  email: 'Email',
  password: 'Mot de passe',
  signIn: 'Se connecter',
  signInTitle: 'Connexion',
  logout: 'Déconnexion',
  wrongPassword: 'Email ou mot de passe invalide',
  addMenu: 'Ajouter une carte',
  name: 'Nom',
  menuAddress: 'Adresse de la carte',
  isPublic: 'Publique',
  save: 'Enregistrer',
  addSection: 'Ajouter une section',
  sectionName: 'Nom de la section',
  create: 'Créer',
  addCocktail: 'Ajouter un cocktail',
  sectionOf: (name) => `Section de ${name}`,
  search: 'Rechercher dans les recettes...',
  clearSearch: 'Effacer la recherche',
  results: (count) => (count < 2 ? `${count} résultat` : `${count} résultats`),
  noResults: (query) => `Aucun résultat pour « ${query} »`,
  availableOnly: 'Disponibles',
  showWholeMenu: 'Afficher toute la carte',
  unavailable: 'Indisponible pour le moment',
  backToMenu: (menu) => `Retour à la carte, ${menu}`,
  skipToContent: 'Aller au contenu',
  lightTheme: 'Thème clair',
  viewMode: 'Affichage',
  gridView: 'Vue grille',
};

/** The texts the app shows a browser set to `locale`. */
export function labelsFor(locale: string | undefined): Labels {
  return locale?.startsWith('fr') ? fr : en;
}
