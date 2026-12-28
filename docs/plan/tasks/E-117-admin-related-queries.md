---
id: E-117
title: "Rafraîchir les usages et les noms après modification du catalogue"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: review
owner: agent
depends_on: [E-110]
touches: [frontend/src/queries/invalidate.ts, frontend/src/queries/keys.ts, frontend/src/queries/cocktails.ts, frontend/src/queries/queryClient.ts, frontend/src/pages/admin/CategoriesPage.tsx, frontend/src/pages/admin/IngredientsPage.tsx, frontend/src/pages/admin/UnitsPage.tsx, frontend/src/pages/admin/CocktailsPage.tsx, frontend/src/components/admin/ApiTokenSettings.tsx, frontend/src/components/admin/menus/AddCocktailModal.tsx, frontend/src/components/admin/menus/BottlesToAdd.tsx, frontend/src/components/admin/menus/ExcludedBottles.tsx, frontend/src/components/admin/LoadError.tsx, frontend/src/i18n/locales/admin/, frontend/src/queries/invalidate.test.tsx, frontend/src/components/admin/LoadError.test.tsx, frontend/src/components/admin/ApiTokenSettings.test.tsx, frontend/src/pages/admin/CocktailsPage.test.tsx]
sources: ["14-audit.md §S2"]
branch: fix/E-117-admin-related-queries
pr:
---

## Contexte

Les dépendances entre recettes, unités, catégories et ingrédients sont réparties entre les pages et les requêtes.

## Problème constaté

Après modification, les usages ou les noms peuvent rester anciens jusqu’à la prochaine lecture. Plusieurs vues masquent aussi des données disponibles après un échec de rafraîchissement.

## Ce qu'il faut faire

Regrouper les invalidations par mutation avec `qk` et les aides existantes. Reprendre la distinction introduite par E-110 entre erreur initiale et erreur avec données. Corriger le commentaire supposant que seule l’interface écrit.

## Critères d'acceptation

- [ ] Retirer la dernière utilisation d’une unité permet de la supprimer sans attendre. Un renommage actualise les noms dans les recettes.
- [ ] Un rafraîchissement raté est signalé sans effacer les listes encore utilisables. Une première lecture ratée ne simule pas une liste vide.

## Tests à ajouter ou adapter

Tester création, modification et suppression de recette, renommages inverses et navigation immédiate. Simuler une panne avec et sans données, puis contrôler la reprise et les clés effectivement relues.

## Points d'attention

Ne pas supprimer les protections serveur contre un choix périmé. Garder le cache invité indépendant et éviter une invalidation générale.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (S2).
- 2026-12-28 — Phase locale sur `7a0cc702`. Les quatre fichiers de tests adjacents ajoutés à `touches` couvrent les dépendances entre pages, les lectures des huit vues, la création de jeton et le filtre de disponibilité. Sur cette base, 40 échecs et 44 réussites dans la sélection initiale. Après création, renommage, retrait de ligne ou suppression de recette, aucun GET des unités à la visite immédiate et le cache considère encore les anciens usages des ingrédients comme valides. Après renommage de catégorie, d’ingrédient ou d’unité, seule la disponibilité est relue parmi les quatre requêtes observées. Le 429 masque des lignes ou laisse la panne sans annonce. L’erreur des bouteilles retirées est repliée sous un compteur à zéro.
- 2026-12-28 — Dans `5b9a9112`, les écritures de recette périment les usages et les disponibilités. Une suppression forcée qui retire des lignes périme aussi les unités. Après mise à jour du catalogue, une seule lecture à la prochaine visite pour la liste de recettes, le détail, la carte et les disponibilités. Une création de référence ou sa suppression sans usage épargne les recettes. Le résumé des cartes reste frais après renommage et la file de composition conserve sa relecture finale. Le cache invité, les refus serveur et les imports restent inchangés.
- 2026-12-28 — Une lecture retardée reproduisait aussi un dialogue d’usages figé sur l’ancien nom après actualisation du tableau. Le dialogue suit désormais l’identifiant sélectionné et se ferme à la disparition du dernier usage, sans envoi. Le test de suppression vérifie ensuite la confirmation et un seul DELETE. Les vues distinguent le premier échec des données précédentes, y compris une liste vide. Réessayer relit la source en erreur. La recherche de bouteilles, le brouillon de jeton et son secret à usage unique survivent à la panne dans la même vue. Le secret tardif de la vue démontée ne rejoint pas la session suivante.
- 2026-12-28 — À mesurer sur pile isolée avant tout nouveau parcours. Quand les deux listes sont actives dans l’éditeur, une sauvegarde de recette peut ajouter un GET des unités et un des ingrédients. La suppression sur la liste peut aussi relire les disponibilités. Les clés inactives attendent leur prochaine consultation. Vérifier les annulations lors des navigations, les 429 et une réserve d’au moins 100 requêtes sur 600 par pile. Aucun changement de contrat, de dépendance ou de procédure de mise à niveau.
- 2026-12-28 — Node 26.15.0, deux processus Vitest au maximum, 375 tests ciblés sur 12 fichiers puis 3 088 tests frontend sur 185 fichiers réussis. Sur `5b9a9112`, couverture de 99,59 % des lignes, 96,11 % des branches, 99,07 % des fonctions et 99,09 % des instructions. Les 48 lignes modifiées mesurables sont couvertes. Aucun nouveau score de complexité supérieur à 10. Les deux nouvelles suites de 191 et 355 lignes partagent les montages MSW pour les huit vues et les mutations dans les deux sens.
- 2026-12-28 — Formatage, lint, typage, build, CSS, plan, guides et liens locaux réussis. Deux versions intermédiaires dépassaient le seuil JS de 1 et 2 octets. L’alerte est désormais limitée aux vues visées, sans doubler celle des paramètres. Deux builds du frontend retenu donnent 139 997 octets gzip pour 6 fichiers, contre 139 985 sur la base. Seul le fichier d’entrée varie. Précache de 20 fichiers sans administration. Marge de 3 octets à recontrôler après intégration. Simulations ciblée et complète sans chemin hors périmètre. Restent la mesure réseau, les contrôles isolés avec navigateur, les vérifications effectives et la relecture indépendante.
