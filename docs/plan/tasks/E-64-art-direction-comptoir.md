---
id: E-64
title: "Direction artistique « Comptoir » sur tout le site (carte publique et admin)"
phase: E
lane: frontend
criticite: moyenne
effort: L
status: done
owner: agent
depends_on: [E-62, E-63]
touches: [frontend/src/index.css, frontend/src/main.tsx, frontend/src/theme.test.ts, frontend/package.json, frontend/package-lock.json, frontend/vite.config.ts, frontend/index.html, frontend/public/, frontend/pwa-icons/, frontend/src/utils/theme.ts, frontend/src/queries/public.ts, frontend/src/components/, frontend/src/pages/, frontend/src/i18n/, frontend/AGENTS.md, e2e/tests/public-layout.spec.ts, .github/scripts/bundle-budget.mjs, .github/scripts/bundle-budget.test.mjs]
sources: []
branch: feature/E-64-art-direction-comptoir
pr: 322
---

## Contexte

L'audit graphique du 2026-11-28 (`findings.md`) a relevé trois défauts majeurs (D1 à D3) et une vingtaine de défauts plus petits. E-62 (mise en page publique) et E-63 (badge de doses, défauts de l'admin) ont corrigé ceux qui ne dépendaient pas de la direction artistique. Trois directions ont ensuite été proposées (`directions.md`) : A « Comptoir », B « Speakeasy », C « Zinc », avec des maquettes HTML sur un canevas (carte sur grand écran et sur téléphone, page d'un cocktail, liste des cocktails de l'admin), en thème sombre et en thème clair.

## Décisions validées

- **2026-11-28** : l'humain choisit la direction A, « Comptoir » : noyer, laiton, crème, comptoir de bar feutré, simple et élégant. Il valide les maquettes du canevas telles quelles (« c'est nickel ») : elles servent de référence.

## Problème constaté

- **D3** : l'ambre est partout (titres, intertitres, quantités, tags, puces, liens, boutons), donc rien ne ressort ; l'ambre sur bleu nuit fait tableau de bord technique plus que bar.
- **I1** : les contours des champs et des cartes sont sous 3:1 ; les champs sont plus sombres que la carte qui les contient.
- **I9** : en thème clair, une photo claire se fond dans la carte blanche.
- **M1** : pas d'échelle typographique fluide ; faux italique sur la description d'un cocktail.
- **M2** : quatre rayons dans une même carte.
- **M3** : interrupteurs et puces « Scellée » en vert, couleurs brutes de Tailwind dans l'admin et les assistants d'import.
- **M5** : la page de connexion affiche « Carta Cocktail » et non le nom du bar.
- **M6, M7** : 404, états vides et accueil sans soin ; **M8** : nombre de résultats invisible ; **M10** : quantités de deux couleurs ; **M12** : trois effets au survol des cartes, dont un invisible.

## Ce qu'il faut faire

1. Jetons de la palette A dans `@theme` (`index.css`), sombre par défaut, thème clair sous `:root[data-theme='light']` ; nouveaux jetons `surface-2`, `line-strong` (3:1), `--radius-card` (14 px), `--radius-control` (10 px), `--shadow-card` et l'échelle typographique fluide `--text-*` ; champs sur `surface-2` avec une bordure `line-strong`.
2. Polices auto-hébergées : Cormorant Garamond (`@fontsource-variable/cormorant-garamond`, romain et italique) pour les titres à la place de Playfair Display, Inter pour le reste ; motif du precache pour l'italique.
3. L'accent rare (D3) : le laiton ne marque que l'action primaire, l'élément actif, le focus et les filets décoratifs.
4. Composants publics comme sur les maquettes : en-tête, titre de carte et sections entre deux filets laiton, navigation soulignée, cartes, page cocktail, accueil, 404, états vides, compteur de recherche, survol.
5. Admin comme sur la maquette : barre latérale, titres de page, boutons, interrupteurs, page de connexion à la marque, couleurs brutes remplacées par des jetons, rayons unifiés.
6. Couleur du thème (`THEME_COLOR`, `theme-color`, `theme-init.js`, `utils/theme.ts`) et icônes PWA.
7. Accessibilité : toutes les paires de texte en AA, les contours de champs à 3:1, vérifiés par un test.

## Critères d'acceptation

- [x] La palette A (sombre et claire), `surface-2`, `line-strong`, `rounded-card`, `rounded-control`, `shadow-card` et l'échelle `--text-*` sont des jetons de `index.css` ; le thème clair reste sous `:root[data-theme='light']`.
- [x] `src/theme.test.ts` vérifie, dans les deux thèmes, toutes les paires de texte en AA (4.5:1), les tons teintés des badges et `line-strong` à 3:1 sur `canvas` et `surface`.
- [x] Cormorant Garamond (500 et 600, italique comprise) est auto-hébergée ; la CSP ne change pas ; le precache contient les fichiers latins romain et italique, et `bundle-budget.mjs` échoue s'il manque une police latine de la feuille de style.
- [x] Le premier chargement public ne grossit pas : 139,69 kB gzip contre 139,70 kB sur `develop` (budget 140 kB inchangé) ; la CSS passe de 12,14 à 12,18 kB gzip.
- [x] Titres en `fg` et en Cormorant ; intertitres en capitales `fg-muted` espacées ; tags et ingrédients en texte séparé par « · » ; quantités en `fg` 600 et chiffres tabulaires.
- [x] Cartes publiques : `surface`, bordure `line`, ombre, photo 4:3 avec un cadre intérieur, nom en Cormorant 600, description sur deux lignes ; au survol, bordure `line-strong` et montée de 2 px sous `motion-safe`.
- [x] Sections entre deux filets laiton, navigation soulignée en laiton, compteur de recherche visible.
- [x] Page cocktail : description en Cormorant italique, quantités dans une grille `auto 1fr`, étapes numérotées en chiffres Cormorant laiton sans pastille.
- [x] Admin : barre latérale `surface` avec une barre laiton de 3 px sur l'élément actif, titres en Cormorant 600, bouton primaire seul en laiton, plus de vert pour les interrupteurs ni « Scellée », plus de couleur brute de Tailwind hors des couleurs de types de catégorie et des voiles des fenêtres.
- [x] La page de connexion affiche le nom et l'icône du bar.
- [x] `theme-color`, `theme-init.js`, `utils/theme.ts`, le manifeste et les icônes PWA prennent la nouvelle palette.
- [x] Les règles de style de `frontend/AGENTS.md` décrivent l'accent rare, les jetons et la pastille sur photo.

## Tests à ajouter ou adapter

- `src/theme.test.ts` (nouveau) : contrastes des jetons dans les deux thèmes ; la pastille sur photo garde les valeurs sombres.
- `.github/scripts/bundle-budget.test.mjs` : police latine manquante dans le precache, italique comprise ; feuille de style manquante.
- `Badge.test.tsx` (`on-media`, variante `bare`), `Button.test.tsx` (secondaire et fantôme sans laiton, `buttonClasses`), `ToggleSwitch.test.tsx` (laiton, pas de vert), `FormControls.test.tsx`, `Card.test.tsx`, `EmptyState.test.tsx`.
- Public : `PublicCocktailItem.test.tsx`, `MenuPublicPage.test.tsx`, `SectionNav.test.tsx`, `CocktailPublicPage.test.tsx`, `HomePage.test.tsx`, `NotFoundPage.test.tsx`, `PublicLayout.test.tsx`.
- Admin : `AdminLayout.test.tsx`, `PageTitle.test.tsx`, `LoginPage.test.tsx` et les tests des cartes de cocktail.

## Points d'attention

- La pastille posée sur une photo (`Badge onMedia`) garde les couleurs sombres dans le thème clair (`.on-media` dans `index.css`), comme sur les maquettes : elle se pose sur l'image, pas sur la page. `theme.test.ts` vérifie que ces valeurs restent celles de `@theme`.
- `--shadow-card` reste hors de `@theme` : Tailwind recopierait sa valeur dans l'utilitaire et le thème clair ne pourrait plus la redéfinir. L'utilitaire `shadow-card` la lit.
- Les motifs partagés (`eyebrow`, `rules-around`, `rule-after`, `photo-frame`, `shadow-card`) sont des `@utility` de `index.css` : leur CSS ne pèse pas dans le JavaScript du premier chargement, qui n'avait plus que 0,3 kB de marge.
- Les jetons `fg-strong`, `accent-soft` et `accent-pale` disparaissent (remplacés par `fg` et `accent-hover`).
- Sur la carte publique, les tags ne sont plus sur les cartes (ils restent sur la page du cocktail), comme sur les maquettes ; les ingrédients tiennent sur une ligne coupée par des points de suspension, sans « +N ».
- Sur téléphone, la bascule grille/liste ne montre que le bouton de l'autre vue, comme sur la maquette mobile ; les deux boutons restent dans le DOM avec `aria-pressed`.
- Admin : la jauge de remplissage des bouteilles est en laiton au-dessus de 50 % (au lieu du vert) ; la puce « Scellée » est neutre (`fg-muted`), « Ouverte » reste en avertissement ; le « Oui » des cartes publiques est en accent ; le point « disponible » des ingrédients est en `fg-muted`. Les statuts de correspondance de l'assistant d'import gardent le jeton `success` : « trouvé » n'est pas un état « activé ».
- La page de connexion affiche le nom et l'icône du site en titre, « Carta Cocktail » en petit dessous ; la clé `auth.welcome`, qui répétait le nom de l'application, est supprimée. La clé publique `public.moreIngredients` disparaît avec le « +N » ; `public.menuEyebrow` (« La carte ») est ajoutée.
- `e2e/tests/public-layout.spec.ts` : à 375 px, le bouton « Vue liste » actif est masqué ; le parcours vérifie la vue liste, le bouton masqué et le bouton « Vue grille » non pressé.
- Les chiffres des étapes sont en `lining-nums` : le 1 elzévirien de Cormorant se lit comme un petit I.
- Page cocktail : la section du cocktail (intertitre) et le nom de la carte (lien de retour) viennent de la carte déjà en cache quand on arrive du menu (`useCachedPublicMenu`, `getQueryData` avec la clé de `usePublicMenu`), sans nouvelle requête. Sur un lien direct, la page garde « Retour à la carte » sans intertitre.
- Grille publique : colonnes de 16.5rem au moins (et non 18rem) pour retrouver les 4 colonnes de la maquette à 1280 px : 1 colonne à 375 px, 2 à 768, 3 dès 900 px, 4 dès 1226 px environ ; 5 n'entrent jamais dans le conteneur de 88rem.

## Journal

- 2026-11-28 : l'humain choisit la direction A « Comptoir » parmi les trois de `directions.md` et valide les maquettes du canevas telles quelles (« c'est nickel »). Tâche créée.
- 2026-11-28 : faite. Jetons, polices et icônes ; composants publics et admin selon les maquettes ; contrastes vérifiés par `theme.test.ts` ; precache des polices vérifié par `bundle-budget.mjs`. Captures avant et après dans la PR, sur une pile compose (`carta-e-64`) avec les données de l'audit. Premier chargement public : 139,33 kB gzip contre 139,70 kB sur `develop`. E2E passée en local sur la pile (23 parcours, Chromium et profil téléphone).
- 2026-11-28 : relecture de la PR (changements demandés), corrigés dans la même PR : couverture des cartes admin bloquée en 4:3 (`overflow-hidden`, une photo en portrait agrandissait la boîte) ; nom et pastilles d'une ligne de la liste publique qui passent à la ligne au lieu de couper le nom ou de sortir de la carte ; anneau de focus de la navigation des sections dessiné à l'intérieur du lien (la liste qui défile le rognait) ; section et nom de la carte sur la page cocktail depuis le cache ; grille à 16.5rem (4 colonnes à 1280 px, `GRID_PHOTO_SIZES` recalculé, vérifié par un parcours e2e à 375, 768, 1280 et 1920 px) ; en-tête public de l'admin connecté à 375 px : « Tableau de bord » en icône, nom du site en 18 px, chevron du sélecteur de langue masqué, le nom tient sur une ligne. Points mineurs : `MenuSearchBar` réutilise `controlClasses`, titres d'import en `eyebrow`, `Alert` (ton info, `role="note"`) dans l'éditeur des cartes de bouteilles, tailles hors échelle remplacées par `text-meta` (13 px) et `text-lead` (17 px), champs et listes déroulantes à 40 px dès `sm` (16 px de texte sur téléphone, où iOS zoome un champ plus petit). Premier chargement public : 139,69 kB gzip. E2E passée en local (24 parcours).
- Notes de version : nouvelle identité visuelle « Comptoir » (noyer, laiton, crème, titres en Cormorant Garamond), sur la carte publique, en thème sombre et clair, comme dans l'admin, `breaking: false`, aucune action requise. Le service worker récupère les nouvelles polices au prochain chargement de la carte ; une carte ouverte hors ligne avant ce chargement garde l'ancienne présentation jusqu'au retour du réseau.
