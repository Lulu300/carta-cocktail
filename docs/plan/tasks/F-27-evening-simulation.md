---
id: F-27
title: "Simuler les besoins cumulés d’une soirée sans modifier le stock"
phase: F
lane: frontend
criticite: basse
effort: M
status: done
owner: agent
depends_on: [F-23, F-24, C-77]
touches: [backend/src/app.ts, backend/src/middleware/maintenance.ts, backend/src/services/availabilityService.ts, backend/src/routes/availability.ts, backend/src/validation/availability.ts, backend/src/contracts/frontendTypes.ts, backend/src/i18n/, frontend/src/types/generated.ts, frontend/src/types/index.ts, frontend/src/services/api.ts, frontend/src/queries/evening.ts, frontend/src/components/admin/cocktails/, frontend/src/components/admin/FormError.tsx, frontend/src/pages/admin/CocktailsPage.tsx, frontend/src/i18n/locales/admin/, frontend/src/utils/unitConverter.ts, frontend/src/utils/glassCount.ts, frontend/src/pages/public/GlassCountField.tsx, docs/agents/api.md]
sources: ["13-produit.md §6 · Vérifier"]
branch: feature/F-27-evening-simulation
pr: 497
---

## Contexte

Un organisateur doit préparer plusieurs recettes utilisant des bouteilles communes.

## Problème constaté

Chaque recette peut sembler réalisable séparément alors que leur cumul dépasse la réserve.

## Décision du propriétaire du 27 décembre 2026

Simuler plusieurs recettes avec un nombre de verres par recette. Appliquer [C-77](C-77-stock-overlap.md) à l’ensemble de la soirée sans compter deux fois une réserve. Signaler les ingrédients impossibles à quantifier. Ne pas garantir la faisabilité tant qu’un besoin reste à vérifier. Aucun débit de stock.

## Ce qu'il faut faire

1. Permettre à l’administrateur de choisir plusieurs recettes et de saisir le nombre de verres de chacune. Multiplier les besoins par ces nombres avant de les regrouper.
2. Réutiliser le calcul de disponibilité. Comparer les demandes directes cumulées de chaque bouteille à son volume restant. Pour chaque catégorie demandée, comparer les besoins génériques et les demandes directes sur ses bouteilles à leur réserve totale.
3. Afficher les volumes nécessaires, les manques et les lignes non quantifiables ou non résolues, en indiquant à quelle recette elles appartiennent.

## Critères d'acceptation

- [x] Avec 300 ml au total, quatre verres à 50 ml et trois à 40 ml passent séparément. Ensemble ils demandent 320 ml et il manque 20 ml.
- [x] Pour 30 ml nommés dans une recette et 30 ml de la même catégorie dans une autre, une seule bouteille de 50 ml laisse un manque de 10 ml. Avec 60 ml, les deux besoins sont couverts.
- [x] Une autre bouteille de la catégorie ne compense que la demande générique. Les préférences ne limitent pas la réserve de la catégorie.
- [x] Tout besoin non résolu reste visible et empêche d’annoncer la soirée réalisable, même si les besoins mesurés sont couverts.
- [x] Le stock reste inchangé après chaque simulation.

## Tests à ajouter ou adapter

Vérifier ces exemples dans le service et par les routes. Pour les deux besoins de 30 ml, tester aussi 30 ml dans chacune de deux bouteilles (besoins couverts), puis 20 ml dans la bouteille nommée et 700 ml dans l’autre (il manque 10 ml de la première). Couvrir les lignes répétées, les préférences, une unité sans conversion et un ingrédient non quantifiable. Dans l’interface en français et en anglais, varier les nombres de verres et vérifier les écarts et l’avertissement sur les besoins à vérifier. Comparer les stocks avant et après plusieurs simulations.

## Points d'attention

Conserver le calcul partagé des disponibilités. L’accord porte sur la simulation seule. [F-28](F-28-stock-precision-study.md), [F-29](F-29-precise-stock-model.md) et [F-30](F-30-record-servings.md) restent en attente.

## Journal

- 2026-12-13 — En attente de la décision indiquée dans les points d’attention.
- 2026-12-27 — Le propriétaire valide la simulation de plusieurs recettes selon C-77, avec signalement des besoins non quantifiables, sans garantie en présence d’un besoin non résolu ni débit de stock. F-23, F-24 et C-77 terminées, reprise autonome. Ajout des traductions serveur à `touches` pour les erreurs de saisie. Aucun accord pour F-28 à F-30.
- 2026-12-29 — Phase locale. Depuis les cocktails, la sélection reprend les cases de l’export en lot. La simulation accepte une ligne par recette et de 1 à 999 verres comme F-23. Toute modification du nombre de verres efface le résultat précédent. Le serveur lit le stock, multiplie les quantités puis applique C-77 à l’ensemble. Le total de catégorie inclut les demandes nommées. Les écarts ne s’additionnent pas.
- 2026-12-29 — Les ingrédients libres, les unités sans conversion, les lignes sans source et les recettes vides restent à vérifier, avec la recette concernée. Une recette absente fait refuser la simulation entière. Les tests comparent les stocks après plusieurs calculs, vérifient les manques par bouteille et catégorie et couvrent les saisies et résultats en français et en anglais.
- 2026-12-29 — Périmètre. Ajout de `backend/src/app.ts` pour réserver la route à la session admin dans `SESSION_ONLY_ROUTES` et éviter son exposition automatique par Code Mode. Le module admin `frontend/src/queries/evening.ts` remplace dans `touches` le module de disponibilité chargé par la carte publique, dont les tests excluent l’import de `services/api.ts`. Tests associés du service, des routes, du contrat, d’OpenAPI et de la page. Critères et PR laissés ouverts pour la prochaine phase. Rendu au navigateur, vérification complète et relecture indépendante restent à faire.
- 2026-12-29 — Après la première passe Chromium à 375 px et la relecture locale, un ancien export ZIP ne peut plus effacer une nouvelle sélection. Les homonymes portent leur identifiant dans les libellés, les contrôles reprennent les abréviations traduites et un manque inférieur au pas d’arrondi reste lisible. Tests des réponses tardives, de la limite JSON et de l’exclusion de la route dans Code Mode. Aucun changement de C-77 ou du stock.
- 2026-12-29 — Ajout à `touches` de `unitConverter.ts` pour réutiliser la traduction des abréviations et de `glassCount.ts` et `GlassCountField.tsx` pour partager la seule validation du nombre de verres, sans changer le comportement public à la perte de focus. La liste des routes réservées à la session dans `docs/agents/api.md` inclut la simulation. Vérification complète et nouvelle relecture à venir.
- 2026-12-29 — Le contrat accepte « Sour #1 » comme nom. Si un nom saisi et un repère créé pour un homonyme se confondent encore, chaque libellé de l’ensemble concerné reçoit son identifiant final. Sans cette collision, les noms uniques restent inchangés. Le test couvre les recettes et les bouteilles.
- 2026-12-29 — La seconde relecture et la reproduction au clavier confirment la perte du focus à l’entrée en sélection et pendant le calcul. La case « Tout sélectionner » reçoit le focus, le bouton de calcul le garde pendant l’attente et le formulaire bloque les doubles soumissions dès le premier événement. Un changement de quantité ou une fermeture détache la requête précédente. Ajout de `frontend/src/components/admin/FormError.tsx` à `touches` pour permettre à la soirée seule de préserver le focus déplacé avant un refus. Le libellé français devient « Verres pour ». Aucun changement de recherche ou du bouton partagé.
- 2026-12-29 — Un clic sur la croix de l’erreur précédente pouvait détacher le deuxième calcul avant son affichage et bloquer le suivant. La soirée protège désormais ce réessai comme E-129, indépendamment du détachement à la modification ou à la fermeture. « Annuler » rend le focus au bouton qui a ouvert la sélection de soirée ou d’export. La fin d’un téléchargement laisse le focus déplacé par l’utilisateur.
- 2026-12-29 — Intégration locale de develop à d3f03db0 sans conflit, sans changement du diff de F-27. Sur 9aaaadee, le ciblé isolé à deux workers passe les 29 commandes. Les deux passages Smoke et les 88 exécutions Playwright réussissent. Réserve minimale de 135 requêtes sur 600, aucun 429. Les parcours intégrés ne sollicitent pas la route de soirée. Les tests de service, de route et des deux langues passent. Les contrôles privés à 375 px avec API simulée portent sur 125f08cb. Les indéterminés axe et le focus à la réouverture de l’export restent documentés. Les échecs initiaux de couverture sur fa8aab0e n’ont pas été reproduits dans les diagnostics séparés. Couverture et budget de la tête finale, vérification complète, nouvelle relecture et CI restent à faire.
- 2026-12-29 — Diagnostic distinct sur 9aaaadee avec un test temporaire ajouté au profil chromium-main puis supprimé. Les 34 exécutions passent sur une pile isolée, avec 481 requêtes sur 600, dont 16 pour ce test, et aucun 429. Dans l’interface anglaise, deux recettes sur la même bouteille demandent 370 ml pour 350 ml disponibles. Le premier calcul affiche le manque de 20 ml. Avec un verre de moins, le second confirme les 330 ml demandés. Les deux POST de simulation répondent 200. La bouteille reste à 350 ml avant et après chaque calcul. L’arbre comportait la sonde pendant cet essai, qui ne vaut ni ciblé ni validation complète sur une tête propre.
- 2026-12-29 — Complément après C-99. Sur 9398f2c6, les 348 tests backend sélectionnés passaient sans soumettre la soirée pendant une restauration. Avec les deux nouveaux tests et le code de ce parent, la simulation reçoit 503 pendant la préparation. Sous verrou SQLite exclusif hors WAL, elle reçoit aussi 503 et annonce à tort une modification non enregistrée en anglais et en français. Ajout de `backend/src/middleware/maintenance.ts` à `touches` pour classer ce POST sans écriture parmi les lectures de C-97. La session admin reste obligatoire. Aucun changement de la gestion globale des erreurs, du calcul ou des autres routes.
- 2026-12-29 — Sur 3ccfdc35 contre 291172ee, les 991 tests backend sélectionnés dans 19 fichiers passent avec un worker sur SQLite jetable. Pendant la préparation, le POST de soirée répond 200 et signale 20 ml manquants pour 320 ml demandés sur 300 ml. La bascule renvoie 503 avant authentification et calcul. Pendant la rétention après restauration au schéma courant, l’ancienne session reçoit 401, la nouvelle retrouve 600 ml et l’export de sauvegarde concurrent reçoit 409. Stock inchangé par les calculs, jetons API refusés avec 403 et aucune exposition MCP.
- 2026-12-29 — Même révision, sous verrou exclusif hors WAL, la lecture reçoit l’erreur générique 500 en anglais et en français. La même session obtient 200 avant et après le verrou. OpenAPI couvre les réponses 200, 401, 403 et 503 de maintenance. Le 500 générique reste hors des réponses déclarées. Formatage, types, lint et compilation backend réussis, contrats régénérés à l’identique. Ces tests de routes ne mesurent ni le navigateur ni la durée de la bascule. Validation sur pile, couverture, budget et nouvelle relecture de la tête finale restent à faire.
- 2026-12-29 — Après intégration d’E-119, le ciblé sur `5001f33f7678e46019740c2f61f7790223c229a7` contre `eb6ac799fd63200c8caab64fef904416740d8243` réussit les 29 commandes sur arbre propre, avec deux workers frontend et `complete: false`. Les 557 contrôles Node, 3 601 tests backend et 3 300 frontend passent. Six cas de cocktails ignorés sur volume insensible à la casse. Les neuf suites associées hors `touches` passent, dont les deux suites CocktailsPage et les témoins directs de restauration et de verrou sur Express et SQLite. L’installation backend signale une alerte modérée sur le verrou suivi par D-86.
- 2026-12-29 — Sur `5001f33f`, les deux passages Smoke et les 88 exécutions Playwright standard réussissent, dont quatre préparations. Préparations et parcours réunis, neuf requêtes de connexion donnent huit réponses 200 et une 401. Les profils principal, menus, public et mobile laissent respectivement 135, 395, 254 et 254 requêtes sur 600 par lancement. Les 1 362 départs incluent 283 réponses 304, sans 429, appel sans réponse ni départ hors fenêtre. Les exports JSON et CSV d’E-119 passent. Aucun POST de soirée dans ces parcours. Les deux POST sur pile et les trois lectures à 350 ml restent propres à la sonde retirée de `9aaaadee`.
- 2026-12-29 — Construction locale distincte sur `5001f33f`. Les six scripts initiaux totalisent 139 876 octets gzip, soit 124 de marge. Les seuls scripts du précache de 20 fichiers totalisent 143 579 octets gzip. Le planificateur, la route et les 38 textes de soirée restent hors des deux ensembles. L’entrée servie par Smoke a une autre empreinte. Budget, couvertures globale et différentielle, vérification complète et nouvelle relecture restent à établir sur la tête finale.
- 2026-12-29 — Après intégration d’E-126, le ciblé de `3a12720a74db676a9c68a4a71cab5d4e0f2b8221` contre `37e0b4c00f3e579bfa8ced3d8ba7c27aa53870b3` réussit les 29 commandes sur arbre propre. Les 557 contrôles Node, 3 601 tests backend et 3 324 frontend passent, dont les neuf suites associées hors périmètre et les témoins directs Express sur SQLite. Six cas de cocktails ignorés sur le volume insensible à la casse. Les deux passages Smoke et les 88 exécutions Playwright standard réussissent, dont les imports de recettes et les exports d’E-119. Réserves par lancement sur 600 de 134, 395, 256 et 253, en comptant un GET sans réponse sur le profil menus. Aucun 429 ni POST de soirée dans ces parcours. Le complet, les mesures sur le dernier commit et la relecture sont à suivre dans la PR #497.
