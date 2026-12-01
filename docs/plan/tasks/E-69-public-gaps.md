---
id: E-69
title: "Côté public : cocktail indisponible lisible, unités pour un client, export réservé à l'admin"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: []
touches: [frontend/src/pages/public/CocktailPublicPage.tsx, frontend/src/pages/public/PublicCocktailItem.tsx, frontend/src/components/ui/UnitConverter.tsx, frontend/src/utils/unitConverter.ts, frontend/src/utils/localization.ts, frontend/src/pages/admin/UnitsPage.tsx, frontend/src/components/admin/TranslationFields.tsx, frontend/src/queries/, frontend/src/pages/public/MenuPublicPage.tsx, frontend/src/pages/admin/CocktailsPage.tsx, frontend/src/components/admin/cocktails/CocktailForm.tsx, frontend/src/i18n/, frontend/src/App.tsx, frontend/src/types/, frontend/src/test/factories.ts, backend/prisma/schema.prisma, backend/prisma/migrations/, backend/src/validation/units.ts, backend/src/routes/units.ts, backend/src/bootstrap/defaultUnits.ts, backend/src/utils/, backend/src/services/cocktail/cocktailImport.ts, backend/src/contracts/frontendTypes.ts, backend/src/mcp/, backend/src/test/, backend/AGENTS.md, docs/plan/README.md]
sources: []
branch: fix/E-69-public-gaps
pr: 333
---

## Contexte

L'audit d'ergonomie du 2026-12-01 (section F, côté public) relève ce qui gêne un client du bar sur la page d'un cocktail. E-66 (disponibilité dans l'admin), E-67 (inventaire, dont `UnitsPage` pour U14) et E-68 (imports et connexion) tournent en parallèle. Le côté public est la zone de cette tâche ; dans `UnitsPage` et son formulaire, elle n'ajoute que les nouveaux champs des unités.

## Problème constaté

- **U34** : ouverte par un lien partagé ou par son adresse, la page d'un cocktail indisponible s'affiche comme les autres, sans mention. Sur la carte, sa vignette ne s'ouvre pas, et rien n'explique pourquoi le clic ne fait rien.
- **U35** : les quantités s'écrivent avec l'abréviation brute de l'unité : « 0,5 pce », « 8 feuille », « 6 pce », « 1 zeste ». Le client ne lit pas « pce », les pluriels manquent, et en anglais « zeste » et « pce » restent en français : l'abréviation n'a pas de traduction.
- **U38** : un bouton « Exporter », une icône seule à côté de « Imprimer », télécharge un fichier `.json` dont un client n'a pas l'usage.

## Décisions de l'humain (2026-12-01)

- **U34** : la page d'un cocktail indisponible reste accessible, avec une mention claire : « Indisponible pour le moment ».
- **U35** : les unités deviennent lisibles pour un client. Pour les unités non convertibles (pièce, feuille, zeste, branche…), le nom traduit, accordé au pluriel : « 8 feuilles », « 1 zeste », « ½ citron vert » ; l'abréviation reste pour cl, ml et oz. Les unités reçoivent un pluriel et les traductions qui manquent, saisis comme les noms (`TranslationFields`), par une migration additive qui préremplit les unités existantes, avec la copie `pre-migrate`. Le formulaire des unités, le seed et les unités par défaut suivent ; la sauvegarde et la restauration, d'une ancienne sauvegarde comprise, sont vérifiées.
- **U38** : le bouton « Exporter » (JSON) de la page cocktail n'est visible que pour l'admin connecté. Cette décision révise celle d'E-11 (« Exporter / Imprimer conservés pour tous ») dans `docs/plan/README.md`.
- **U37** (localisation des bouteilles sur la carte publique) : rien ne change. **U36** (recettes dans une seule langue) : traité ailleurs.

## Ce qu'il faut faire

1. **U34** : la page cocktail lit `available` et affiche la pastille « Indisponible pour le moment » (« Currently unavailable ») sous le titre ; la recette reste lisible. La vignette indisponible de la carte s'ouvre comme les autres (plus d'`aria-disabled` ni de `tabIndex={-1}`) ; sa photo reste désaturée, sa pastille reste. Le texte français de `public.unavailable` devient « Indisponible pour le moment », sur la vignette comme sur la page.
2. **U35** :
   - quatre colonnes sur `Unit`, migration `20261201120000_unit_plural_menu_display` : `menuDisplay` (`ABBREVIATION`, `NAME` ou `NONE`, `NAME` par défaut), `pluralName`, `pluralNameTranslations` et `abbreviationTranslations` (JSON, comme `nameTranslations`) ;
   - la migration garde l'abréviation des unités converties en ml, puis donne aux unités par défaut encore reconnaissables (abréviation à la casse ASCII près et nom inchangés) leurs pluriels, leur abréviation anglaise et leur affichage ; un pluriel n'est écrit que dans une langue dont le nom est encore celui par défaut ;
   - le seed crée les unités manquantes avec les mêmes valeurs (`defaultUnitRows()`), une unité créée sans `menuDisplay` (API, import de cocktail) reçoit `defaultMenuDisplay()` ;
   - la page publique écrit chaque quantité selon `menuDisplay` (`formatUnitQuantity`) : l'abréviation traduite (« 2 cl », « 1.5 tbsp »), le nom traduit au pluriel si besoin, en minuscule après le nombre (« 8 feuilles », « 8 leaves »), ou la quantité seule devant l'ingrédient (« ½ » Citron vert). Un nom qui demande un pluriel absent dans la langue du lecteur cède la place à l'abréviation (« 6 bt » plutôt que « 6 botte ») ; une unité sans `menuDisplay` (réponse d'avant la mise à jour dans le cache hors ligne) s'écrit avec son abréviation. Les fractions courantes (¼, ⅓, ½, ⅔, ¾) s'écrivent en glyphe pour un nom ou une quantité seule. Le convertisseur suit la même règle dans sa liste ; il ne charge plus les unités pour une unité non convertible ;
   - le formulaire des unités saisit le pluriel, ses traductions, les traductions de l'abréviation et « Sur la carte » ; `TranslationFields` prend un `label` pour distinguer ses trois blocs. Pour une nouvelle unité, « Sur la carte » propose « Automatique » tant que l'admin n'a rien choisi : le formulaire n'envoie alors pas `menuDisplay`, et l'API applique `defaultMenuDisplay()`, sans copie de la règle dans le frontend ;
   - contrats zod, `types/generated.ts`, document OpenAPI, outil MCP `list_units` (description et instantané).
3. **U38** : le bouton « Exporter » n'est rendu que pour l'admin connecté, dans un chunk chargé à la demande avec les messages de l'admin (`lazyWithAdminMessages`, sorti d'`App.tsx` dans `i18n/`). La clé `cocktails.export` passe dans le paquet admin.

## Critères d'acceptation

- [x] La page d'un cocktail indisponible affiche « Indisponible pour le moment » (« Currently unavailable » en anglais) sous le titre, avec sa recette.
- [x] La vignette d'un cocktail indisponible s'ouvre et reste dans l'ordre de tabulation.
- [x] Les quantités s'écrivent « 8 feuilles », « 1 zeste », « ½ » devant « Citron vert », « 2 cl » ; en anglais « 8 leaves », « 1 zest ».
- [x] La migration est additive, garde les lignes et les recettes, préremplit les unités par défaut comme une nouvelle instance, et ne touche pas une unité renommée.
- [x] Le formulaire des unités saisit le pluriel, ses traductions, celles de l'abréviation et l'affichage sur la carte, en et fr.
- [x] Une sauvegarde rend les nouveaux champs ; une sauvegarde d'avant la migration se restaure, et la migration la complète au redémarrage.
- [x] Le bouton « Exporter » n'apparaît que pour l'admin connecté ; « Imprimer » reste pour tous.
- [x] Le premier chargement public reste sous le budget de 140 kB gzip.

## Tests à ajouter ou adapter

- Backend : `unitMenuDisplayMigration.test.ts` (unités par défaut identiques à une nouvelle instance, lignes et recettes gardées, casse de l'abréviation, unité renommée, traduction modifiée, traductions illisibles), `units.test.ts` (nouveaux champs, valeur par défaut de `menuDisplay`, refus d'une valeur inconnue), `defaultUnits.test.ts`, `backup.test.ts` (aller-retour, sauvegarde d'avant la migration), `translations.test.ts`, `storedNames.test.ts`, `unitMenuDisplay.test.ts`, instantané MCP.
- Frontend : `unitConverter.test.ts` (`formatUnitQuantity` : pluriels fr et en, fractions, abréviation traduite, replis), `localization.test.ts` (`translationIn`), `UnitConverter.test.tsx`, `CocktailPublicPage.test.tsx` (mention indisponible en et fr, unités, export pour l'admin seul), `PublicCocktailItem.test.tsx` (vignette indisponible qui s'ouvre), `UnitsPage.test.tsx`, `TranslationFields.test.tsx`, `App.test.tsx`, `bundles.test.ts`.

## Points d'attention

- **« ½ citron vert »** : l'exemple de l'humain suppose que « pièce » ne s'écrit pas. Le nom de l'unité ne pouvait pas le dire : `menuDisplay` le dit, avec une troisième valeur `NONE` (« Quantité seule, devant l'ingrédient »), que la migration donne à « Pièce ». C'est aussi ce réglage qui garde l'abréviation de cl, ml et oz sans écrire leur liste dans le code. Le nom de l'ingrédient, lui, ne s'accorde pas : « 6 » devant « Framboise » si l'ingrédient est au singulier.
- **Unités convertibles autres que cl, ml et oz** : la migration fait écrire leur nom à « Trait », « Cuillère à café », « Cuillère à soupe » et « Tasse » (« 2 traits », « 2 cuillères à soupe »), comme les unités non convertibles, et garde l'abréviation d'une unité convertible créée par l'admin (« bsp ») pour ne rien changer à son affichage. « Gramme » (non convertible) s'écrit « 8 grammes ».
- Une unité créée par l'import d'un cocktail n'a pas de pluriel : le fichier d'export ne le porte pas (format inchangé). Au-delà de 1, elle s'écrit avec son abréviation jusqu'à ce que l'admin saisisse le pluriel.
- Le seed ne réécrit pas le pluriel d'une unité existante : un pluriel effacé par l'admin le reste. Seule la migration préremplit, une fois.
- Pour le singulier ou le pluriel : `Intl.PluralRules` de la langue, et le singulier sous 1 (« ½ leaf » en anglais).
- Budget : le bouton « Exporter » sort du premier chargement des invités. Après la fusion d'E-66 et E-67, il restait 0,01 kB (139,99 kB) : `useCocktailsAvailability`, seul hook de `queries/cocktails.ts` que lit la carte publique, passe dans `queries/availability.ts`. La carte ne charge plus les mutations de `queries/cocktails.ts` (`useMutation` de TanStack Query, `queries/crud.ts`, `queries/deletionImpact.ts`, le chunk `deletionImpact` de 2,17 kB) ; leurs messages (`cocktails.created`, `updated`, `deleted`, `deletion.*`) passent dans le paquet admin. Premier chargement : 137,84 kB gzip, soit 2,15 kB de gagnés, sans relever le budget.

## Journal

- 2026-12-01 : tâche créée à partir de l'audit d'ergonomie (section F : U34, U35, U38) et des décisions de l'humain du même jour.
- 2026-12-01 : faite. Mention « Indisponible pour le moment » et vignette qui s'ouvre ; unités avec pluriel, traductions et `menuDisplay` (migration `20261201120000_unit_plural_menu_display`), formulaire, seed, contrats, OpenAPI et MCP ; export réservé à l'admin, hors du premier chargement.
- 2026-12-01 : relecture. `origin/develop` mergée après E-66 (#330) et E-67 (#331) : `UnitListItem` d'E-67 porte les nouveaux champs, `list_units` décrit les deux ajouts. Un nom sans le pluriel demandé et une unité sans `menuDisplay` reviennent à l'abréviation ; « Automatique » dans le formulaire laisse la règle à l'API ; `useCocktailsAvailability` dans `queries/availability.ts` retire 2,15 kB gzip du premier chargement public.
- Notes de version : correction visible, `breaking: false`, aucune action requise. Au premier démarrage, le backend copie la base dans `backups/pre-migrate-<date>.db` et applique la migration `20261201120000_unit_plural_menu_display`, qui ajoute aux unités un pluriel, ses traductions, les traductions de l'abréviation et la façon dont la carte écrit une quantité ; aucune valeur existante ne change. Les unités par défaut restées telles quelles reçoivent leurs pluriels ; à vérifier dans Admin > Unités après la mise à jour : les unités renommées ou créées à la main (pluriel vide, « Sur la carte » sur l'abréviation si elles sont converties en ml, sur le nom sinon), « Pièce » (quantité seule), et « Trait », « Cuillère à café », « Cuillère à soupe », « Tasse », qui s'écrivent désormais en toutes lettres. Sur la carte publique, un cocktail indisponible s'ouvre et le dit, et le bouton « Exporter » n'apparaît plus qu'à l'admin connecté.
