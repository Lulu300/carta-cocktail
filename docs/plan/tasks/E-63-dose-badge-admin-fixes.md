---
id: E-63
title: "Badge de doses lisible sur photo et défauts graphiques de l'admin"
phase: E
lane: frontend
criticite: haute
effort: M
status: done
owner: agent
depends_on: []
touches: [frontend/src/components/ui/, frontend/src/components/admin/, frontend/src/components/layout/AdminLayout.tsx, frontend/src/pages/admin/, frontend/src/pages/public/PublicCocktailItem.tsx, frontend/src/utils/servings.ts, frontend/src/i18n/, frontend/src/index.css, frontend/src/test/fileInput.ts, frontend/AGENTS.md, e2e/tests/catalog.spec.ts, e2e/tests/admin-phone-width.spec.ts]
sources: []
branch: fix/E-63-dose-badge-admin
pr: 321
---

## Contexte

L'audit graphique du 2026-11-28 (pile `carta-design`, v1.21.1) a relevé des défauts que l'on peut corriger sans attendre la nouvelle direction artistique : le badge de doses illisible sur les photos (D1), deux règles différentes pour les doses (I4), le cocktail indisponible fondu à 50 % sur la carte publique (M11) et plusieurs défauts de l'admin (I5 à I8, I11, I12). La palette et les polices viendront avec E-64 : cette tâche ne change ni les couleurs ni les polices, elle écrit tout avec les jetons existants, dont E-64 changera seulement les valeurs.

E-62 traite en parallèle la mise en page de la carte publique. Dans `PublicCocktailItem.tsx`, E-63 ne touche que le badge de doses et le cas indisponible.

## Problème constaté

- **D1** : dans la grille des cocktails de l'admin, `AvailabilityBadge` est posé sur la photo avec le ton générique de `Badge` (`bg-success/10 text-success`). Le fond à 10 % laisse voir la photo : le texte vert ou jaune tombe entre 1.28:1 et 2.46:1 sur huit photos sur douze (blanc, crème, ambre, vert pâle, saturées).
- **I4** : la carte publique recode la règle en dur (avertissement sous 3 doses, « 999 doses » pour un cocktail illimité), l'admin avertit à 3 doses ou moins et affiche « ∞ ».
- **M11** : un cocktail indisponible est à `opacity-50 grayscale` en entier : la description tombe à 2.54:1.
- **I5** : à 375 px, l'en-tête de l'admin déborde de 1 px (pastille des pénuries sur trois lignes) et l'éditeur de carte de 20 px (le bouton de retrait sort de l'écran).
- **I6** : les boutons ▲▼ pour réordonner mesurent 17×12 px, le bouton d'export d'une carte de cocktail 16×20 px.
- **I7** : deux boutons « Ajouter un ingrédient » voisins, l'un pour le catalogue, l'autre pour une ligne de la recette.
- **I8** : la photo d'un cocktail se choisit avec le champ fichier natif, « Choose File / No file chosen » en anglais sur une interface française.
- **I11** : Paramètres en `max-w-2xl` à gauche, les éditeurs en `max-w-3xl` centrés, les listes en pleine largeur : le titre saute de place d'une page à l'autre.
- **I12** : à 1280 px, le tableau des bouteilles passe les noms sur 2 ou 3 lignes, « 41,4 % vol. » et les en-têtes sur deux ou trois, et la colonne des actions sort du cadre.

## Ce qu'il faut faire

1. Une variante `onMedia` de `components/ui/Badge.tsx` : pastille opaque `bg-canvas/90 backdrop-blur-sm`, texte `text-fg` 600 en chiffres tabulaires, `ring-1 ring-black/30`, et un point de 6 px de la couleur d'état. L'utiliser pour le badge de doses de `CocktailCard.tsx`, via `AvailabilityBadge`.
2. Un utilitaire pur `utils/servings.ts` (ton et texte, avertissement à 3 doses ou moins, `∞` à partir de 999) et un composant `ServingsBadge`, partagés par `AvailabilityBadge` et la carte publique ; une seule clé `public.servings`.
3. Carte publique : un cocktail indisponible garde son texte à pleine opacité en `fg-muted`, seule la photo est désaturée, « Actuellement indisponible » est une pastille `onMedia` sur la photo de la grille. En vue liste, la vignette de 88 px (E-62) est trop petite pour la pastille : elle passe à côté du nom, avec le ton habituel.
4. Admin :
   - en-tête compact sous `sm` (pastille « ⚠ 8 », déconnexion en icône, textes gardés en `sr-only`) ; lignes de l'éditeur de carte et des sections sur deux lignes sur téléphone ;
   - `IconButton` à 44×44 px ; réordonner et exporter passent par `IconButton` ;
   - « + Ajouter une ligne » pour la recette, « Nouvel ingrédient… » en lien discret pour le catalogue ;
   - la photo se choisit avec `FileDropzone` (bouton traduit, dépôt d'un fichier), aperçu en 4:3 ;
   - un `PageContainer` commun : `form` (48rem) et `list` (pleine largeur), alignés à gauche ;
   - tableaux en `px-4 py-3`, nombres sur une ligne en chiffres tabulaires, « Ouverte le » et « Prix d'achat » masqués sous 96rem.
5. Une règle dans `frontend/AGENTS.md` : jamais de ton `/10` ni `/20` sur une image.

## Critères d'acceptation

- [x] Sur la grille des cocktails de l'admin, le badge de doses est une pastille opaque lisible sur photo blanche et ambre (captures avant et après dans la PR).
- [x] `Badge onMedia` n'a pas de fond translucide teinté ; l'état se lit par un point coloré.
- [x] Une seule règle de doses : 3 doses en avertissement et 999 en « ∞ », en public comme dans l'admin.
- [x] `AvailabilityBadge` n'entre pas dans le premier chargement public ; le budget (140 kB gzip) est respecté.
- [x] Cocktail indisponible : texte à pleine opacité en `fg-muted`, photo désaturée, pastille `onMedia`.
- [x] Aucun débordement horizontal à 375 px sur les pages admin (tableau de bord, cocktails, éditeur de carte, bouteilles, paramètres, formulaire de cocktail).
- [x] Réordonner et exporter offrent des cibles de 44×44 px.
- [x] Les deux actions d'ingrédient ont des libellés distincts, en et fr.
- [x] Plus de champ fichier natif : un bouton traduit choisit la photo.
- [x] Les pages admin partagent les paliers `form` (48rem) et `list` (pleine largeur) ; le titre reste à la même place.
- [x] Le tableau des bouteilles tient à 1280 px, actions comprises, nombres sur une ligne.
- [x] La règle « pas de ton `/10` ni `/20` sur une image » est dans `frontend/AGENTS.md`.

## Tests à ajouter ou adapter

- `Badge.test.tsx` : la variante `onMedia` a un fond opaque (`bg-canvas/90`, aucun ton à 10 %), un point d'état, aucun point hors photo.
- `servings.test.ts` : seuils 0, 1, 3, 4 et 999, `∞` à partir de 999.
- `AvailabilityBadge.test.tsx` : textes, règle partagée à 3 et 4 doses, variante `onMedia`.
- `PublicCocktailItem.test.tsx` : photo désaturée, texte pleine opacité en `fg-muted`, pastille « indisponible » sur la photo en grille et à côté du nom en liste, doses d'un admin connecté (3, 999, 0).
- `AdminLayout.test.tsx` : pastille des pénuries et déconnexion compactes sur téléphone, cible de 44 px.
- `MenuItemRow.test.tsx`, `MenuSectionsManager.test.tsx` : boutons de 44 px, réglages et actions sur une seconde ligne sur téléphone.
- `ExportCocktailButton.test.tsx`, `IconButton.test.tsx` : cibles de 44 px.
- `ImagePicker.test.tsx`, `CocktailFormPage.test.tsx` : bouton traduit (fr), nom du fichier choisi, type refusé, aperçu 4:3, libellés distincts des actions d'ingrédient.
- `PageContainer.test.tsx`, `BottlesPage.test.tsx` : paliers de largeur, cellules compactes, colonnes secondaires.
- E2E : `admin-phone-width.spec.ts` (aucun débordement à 375 px), `catalog.spec.ts` adapté aux nouveaux libellés.

## Points d'attention

- La pastille `onMedia` est écrite avec les jetons `canvas` et `fg` : sombre dans l'admin et dans le thème sombre public, claire (fond crème, texte sombre) dans le thème clair public. Le contraste reste élevé dans les deux cas ; E-64 décidera s'il la veut identique dans les deux thèmes.
- `IconButton` passe de 40 à 44 px partout, `ThemeToggle` de la carte publique compris.
- Le premier chargement public passe de 139,27 kB (`develop` avec E-62) à 139,70 kB gzip (`Badge`, `ServingsBadge`, `servings.ts` et deux tracés d'icône), sous le budget de 140 kB. Il ne reste que 0,3 kB de marge : E-64 devra la regagner ou revoir le budget.
- Les jetons `danger-bg`, `warning-bg` et `success-bg` (`index.css`) ne servaient qu'à l'ancien badge public : retirés.
- Les pages de formulaire sont désormais alignées à gauche (elles étaient centrées) : c'est ce qui garde le titre à la même place que sur les listes.

## Journal

- 2026-11-28 : plainte de l'humain : le badge de doses des cartes cocktail de l'admin est illisible sur les photos claires. L'audit graphique du même jour le mesure (1.28:1 à 2.46:1) et relève les autres défauts de l'admin indépendants de la direction artistique. Tâche créée, faite en parallèle de E-62.
- 2026-11-28 : faite. `Badge onMedia`, `ServingsBadge` et `utils/servings.ts` ; carte publique indisponible ; en-tête et éditeur de carte sans débordement à 375 px ; `IconButton` à 44 px ; `FileDropzone` pour la photo ; `PageContainer` ; `tableClasses.ts`. Vérifié sur une pile compose (`carta-e-63`) avec les données de l'audit : aucun débordement à 375 px sur six pages admin, boutons de 44×44 px, titres à la même abscisse à 1920 px, tableau des bouteilles entier à 1280 px.
- 2026-11-28 : `origin/develop` mergée après E-62 (#320). Gardé sa mise en page (grille 4:3, liste compacte à vignette de 88 px) ; la pastille « indisponible » ne tient pas sur la vignette de la liste (environ 170 px pour 88) : en vue liste, elle passe à côté du nom. Budget : 139,70 kB contre 139,27 kB sur `develop`.
- Notes de version : correction visible, `breaking: false`, aucune action requise. Le badge de doses des cocktails de l'admin se lit sur toutes les photos ; la carte publique et l'admin suivent la même règle de doses (« ∞ » pour un cocktail illimité) ; un cocktail indisponible garde un nom lisible ; l'admin tient sur un téléphone, avec des boutons plus grands, un bouton traduit pour la photo et des libellés distincts pour les ingrédients.
