---
id: E-65
title: "La page Pénuries montre les bouteilles de chaque catégorie"
phase: E
lane: frontend
criticite: haute
effort: S
status: done
owner: agent
depends_on: []
touches: [backend/src/routes/shortages.ts, backend/src/routes/shortages.test.ts, backend/src/validation/bottles.ts, backend/src/validation/categories.ts, backend/src/contracts/frontendTypes.ts, backend/src/routes/responseContracts.test.ts, backend/src/mcp/catalog.ts, backend/src/mcp/__snapshots__/tools.json, frontend/src/types/, frontend/src/pages/admin/ShortagesPage.tsx, frontend/src/pages/admin/ShortagesPage.test.tsx, frontend/src/pages/admin/BottlesPage.tsx, frontend/src/pages/admin/BottlesPage.test.tsx, frontend/src/components/admin/shortages/, frontend/src/components/admin/bottles/bottleLinks.ts, frontend/src/test/factories.ts, frontend/src/i18n/locales/admin/]
sources: []
branch: fix/E-65-shortages-bottles
pr: 327
---

## Contexte

La page Pénuries de l'admin (`/admin/shortages`) liste les catégories dont le stock passe sous le stock souhaité. Le calcul est fait par `GET /api/shortages` : somme des niveaux des bouteilles de la catégorie, comparée à `(stock souhaité - 1) × 100 + seuil`. L'outil MCP `list_shortages` appelle la même route.

## Problème constaté

Signalé par l'humain le 2026-12-01 : un ami qui découvrait l'app est tombé dessus tout de suite.

- Chaque carte montre une **catégorie** en pénurie (« Gin ») avec des pourcentages, mais **aucune bouteille** : on ne voit pas sur quelles bouteilles porte la pénurie, ni quoi racheter ou ouvrir.
- La route chargeait déjà le niveau des bouteilles (`bottles: { select: { remainingPercent: true } }`) pour le calcul, sans les renvoyer.
- Les indicateurs (« Stock actuel », « Seuil requis », « Seuil d'alerte »…) ne parlent pas à quelqu'un qui découvre l'app : rien ne dit en clair ce qui manque.
- Une catégorie sans aucune bouteille ressemble à une catégorie dont les bouteilles sont vides.

## Ce qu'il faut faire

1. **Backend** : chaque pénurie porte la liste de ses bouteilles (`id`, `name`, `capacityMl`, `remainingPercent`, `openedAt`, nul pour une bouteille scellée, `location`), les vides en premier, puis du niveau le plus bas au plus haut. Schéma de sortie strict `ShortageBottle`, déclaration OpenAPI, types générés, snapshot MCP relu.
2. **Page** : sur chaque carte,
   - une phrase de résumé (« Il vous manque l'équivalent de 0,4 bouteille pour atteindre 2 bouteilles souhaitées. ») et une phrase qui explique le seuil ;
   - les indicateurs existants, avec des libellés plus clairs ;
   - les bouteilles de la catégorie : nom en lien vers la bouteille dans l'admin, contenance, scellée ou ouverte, emplacement, petite barre de niveau et pourcentage, pastille « Vide » ;
   - sans bouteille : « Aucune bouteille dans cette catégorie. » ; un lien « Ajouter une bouteille » ouvre le formulaire avec la catégorie présélectionnée.
3. **Page Bouteilles** : une bouteille n'a pas de page à elle (elle se modifie dans une fenêtre). `?edit=<id>` ouvre le formulaire de la bouteille, `?newInCategory=<id>` celui d'une nouvelle bouteille dans la catégorie ; la demande est ensuite retirée de l'adresse.
4. Textes en anglais et en français.

## Critères d'acceptation

- [x] `GET /api/shortages` renvoie les bouteilles de chaque catégorie, vides en premier ; le schéma strict, l'OpenAPI, `generated.ts` et le snapshot MCP sont à jour.
- [x] Chaque carte liste ses bouteilles avec un lien vers leur formulaire, une barre de niveau, le pourcentage, la contenance et l'état (scellée, ouverte, vide).
- [x] Une catégorie sans bouteille le dit et propose d'en ajouter une, catégorie présélectionnée.
- [x] Une phrase de résumé lisible accompagne les indicateurs ; le seuil est expliqué.
- [x] Direction « Comptoir » : jetons, `eyebrow`, carte `border-line shadow-card`, titre en `font-serif`, aucune couleur de palette Tailwind.
- [x] Textes en et fr ; aucune violation axe.

## Tests à ajouter ou adapter

- `backend/src/routes/shortages.test.ts` : forme complète d'une pénurie avec sa bouteille ; ordre (vides en premier, puis par niveau et par nom) ; contenance, date d'ouverture et emplacement ; catégorie sans bouteille.
- `backend/src/routes/responseContracts.test.ts` : contrat `Shortage` (schéma déplacé dans `validation/bottles.ts`).
- `backend/src/mcp/mcp.test.ts` : snapshot `tools.json` mis à jour (schéma de sortie de `list_shortages`).
- `frontend/src/pages/admin/ShortagesPage.test.tsx` : carte avec bouteilles (ordre, niveau, barre, état, liens), carte sans bouteille (message, lien d'ajout), phrase de résumé (arrondi au dixième supérieur, singulier, pluriel, seuil), français, axe.
- `frontend/src/pages/admin/BottlesPage.test.tsx` : `?edit=` ouvre la bouteille, `?newInCategory=` présélectionne la catégorie, id inconnu sans effet, adresse nettoyée.

## Points d'attention

- Les bouteilles n'ont pas de nom traduit (`Bottle` n'a pas de `nameTranslations`) : le nom est renvoyé tel quel.
- `Shortage` passe de `validation/categories.ts` à `validation/bottles.ts`, comme `CategoryDetail` : `categories.ts` ne peut pas importer `bottles.ts`. Le nom du composant OpenAPI ne change pas.
- Le manque est arrondi au dixième de bouteille supérieur : un manque de 1 % affiche « 0,1 bouteille », jamais « 0 bouteille ».
- Budget du premier chargement public (140 kB gzip, 139,73 kB sur `develop`) : deux choix le gardent à 139,77 kB.
  - `useOpenBottleFromLink` lit l'adresse avec `useLocation` et `useNavigate`, déjà utilisés : `useSearchParams` ajoutait 0,33 kB au chunk `vendor-react`.
  - « Ajouter une bouteille » est un lien texte, pas un lien en forme de bouton : importer `buttonClasses` depuis la page Pénuries sortait `buttonClasses` et `Spinner` du chunk d'entrée en deux petits chunks préchargés (+0,6 kB). À revoir si le budget est relevé.
- Le lien d'ajout est proposé sur toutes les cartes, pas seulement sur celles sans bouteille : racheter une bouteille finit par son ajout.

## Journal

- 2026-12-01 : signalement de l'humain : un ami qui découvrait l'app ne voyait pas, sur la page Pénuries, sur quelles bouteilles portait la pénurie (« Gin » et des pourcentages, aucune bouteille), ni quoi racheter ou ouvrir. Tâche créée.
- 2026-12-01 : faite. Bouteilles renvoyées par `GET /api/shortages` (schéma `ShortageBottle`), cartes refaites (`ShortageCard`), liens `?edit=` et `?newInCategory=` sur la page Bouteilles (`bottleLinks.ts`), phrases de résumé et de seuil en et fr.
- Notes de version : correction visible, `breaking: false`, aucune action requise. La page Pénuries liste les bouteilles de chaque catégorie (niveau, contenance, scellée ou ouverte, vides en premier), avec un lien vers chacune et un lien pour en ajouter une, et dit en une phrase ce qui manque. L'outil MCP `list_shortages` et `GET /api/shortages` renvoient maintenant les bouteilles de chaque catégorie (champ `bottles`, ajout compatible).
