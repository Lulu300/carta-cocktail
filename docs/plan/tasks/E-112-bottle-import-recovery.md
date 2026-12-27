---
id: E-112
title: "Reprendre un import de bouteilles sans risquer un double envoi"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: review
owner: agent
depends_on: []
touches: [frontend/src/components/import/ImportBottlesWizard.tsx, frontend/src/components/import/ImportBottlesWizard.test.tsx, frontend/src/components/import/importBottlesReducer.ts, frontend/src/components/import/importBottlesReducer.test.ts, frontend/src/components/import/BottleImportConfirmStep.tsx, frontend/src/components/import/bottleImportResolutions.ts, frontend/src/pages/admin/BottlesPage.tsx, frontend/src/queries/bottles.ts, frontend/src/i18n/locales/admin/, e2e/tests/bottle-import.spec.ts]
sources: ["14-audit.md §V5", "14-audit.md §Mesures", "14-audit.md §S7"]
branch: feature/E-112-bottle-import-recovery
pr:
---

## Contexte

La confirmation peut être refusée avant écriture ou réussir sans que la réponse atteigne le navigateur. Les doublons sont signalés mais peuvent être créés.

## Problème constaté

Le seul bouton après échec ferme l’assistant et perd les choix. Renvoyer directement la demande après une coupure pourrait doubler le stock.

## Ce qu'il faut faire

Isoler les transitions de l’assistant avec des états explicites. Après refus certain, permettre de corriger les choix conservés. En cas de résultat incertain, relire le stock, prévenir l’administrateur et imposer une nouvelle prévisualisation avant toute confirmation.

## Critères d'acceptation

- [x] Après un refus de validation, le retour conserve le fichier, les lignes et les catégories choisies.
- [x] Aucun renvoi automatique ou direct après perte de réponse. Les nouveaux doublons sont visibles avant la décision suivante.
- [x] Après succès, la liste et ses dépendances sont actualisées. Le focus et les messages français et anglais suivent chaque étape.

## Tests à ajouter ou adapter

Tester les transitions isolées, un 400, une perte de réponse après écriture, un double clic et un nouvel aperçu. Rejouer au navigateur, contrôler le nombre de confirmations et les quantités finales. Comparer la complexité avant et après.

## Points d'attention

Coordonner E-87 et E-101 sur les mêmes fichiers. Ne pas modifier le sens des clés de C-93. Une erreur serveur ambiguë ne garantit pas l’absence d’écriture.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (V5, Mesures, S7).

- 2026-12-27 — Avant modification sur `ee514736`, les 51 tests de l’assistant passent. Sonde jsdom et MSW avec double clic pour un 400, un 500 et une réponse perdue après écriture. Dans chaque cas, une confirmation, aucune relecture, seulement « Fermer » et le focus sur `BODY`. Le stock simulé contient respectivement 0, 0 et 2 bouteilles.
- 2026-12-27 — Sur `ed208fa7`, les refus 400 et 409 (validation et transaction), 413 et 429 (limites avant traitement) permettent de modifier les choix sans perdre le fichier, les lignes ignorées ni les catégories. Les autres erreurs, y compris une réponse sans résultat exploitable, retirent immédiatement la confirmation. Seule la relecture est proposée si elle échoue. Le stock présente ensemble les bouteilles de même nom et contenance, par catégorie, car le choix précédent peut différer du fichier. Le nouvel aperçu demandé par l’administrateur recalcule les choix et indique les doublons. L’avertissement reste visible sur les lignes et le résumé. Une écriture tardive reste possible après la relecture.
- 2026-12-27 — Ajout de `frontend/src/queries/bottles.ts` au périmètre pour réutiliser la requête du stock avec sa version, écarter une lecture antérieure à la confirmation et faire apparaître un échec même hors ligne. Après succès, le test avec une première lecture encore en cours trouvait zéro nouvelle requête. En annulant cette lecture avant l’invalidation, il en trouve une. Le test du réducteur vérifie séparément les transitions interdites. Le focus va à la section nommée de l’étape, sans rouvrir le dialogue. La règle commune aux deux assistants reste à E-87, les compteurs à E-124. Clés de C-93 et contrat serveur inchangés.
- 2026-12-27 — Mesure TypeScript de `scripts/quality/inspect.mjs` entre `ee514736` et `ed208fa7`. La fonction `ImportBottlesWizard` passe de 259 à 102 lignes et son score de 33 à 8 (ESLint de 38 à 10). Maximum de 10 dans les six fichiers de production TypeScript concernés, 9 dans le réducteur. La somme des décisions passe de 86 à 124 avec les garde-fous et la reprise. Le fichier de l’assistant passe de 305 à 405 lignes, au-delà du repère de 200 d’E-08. Il garde les composants locaux du fichier et des lignes avec les appels et le focus. Les transitions pures sont isolées pour tester le risque de double envoi.
- 2026-12-27 — Chromium local avec API simulée et données synthétiques, français et anglais à 375 et 1 280 px. Après le 400, les choix sont conservés. Après le double clic et la perte de réponse, le stock contient deux bouteilles et aucune confirmation supplémentaire ne part. Deux aperçus et trois confirmations au total, dont le refus puis les deux envois décidés par l’administrateur. La dernière confirmation ignore les doublons et ajoute trois bouteilles dans l’autre catégorie. Aucun débordement ni violation axe grave ou critique sur l’écran de reprise. 20 requêtes simulées par parcours, hors préparation. À 375 px en anglais, le 500 et la relecture en échec puis réussie ne renvoient jamais la confirmation. Parcours Playwright préparé, coût réel et quantités à vérifier sur la pile isolée du lot. Pas de lecteur d’écran ni de validation complète à ce stade.
- 2026-12-27 — Contrôles locaux de `ed208fa7` sous Node 26.15.0. Les 2 647 tests frontend passent, avec 99,59 % des lignes, 95,59 % des branches, 98,68 % des fonctions, 99 % des instructions et 153 lignes modifiées sur 153. Formatage, types, lint, compilation, CSS et budget public vérifiés (139,87 ko gzip sur 140). Types et formatage du paquet Playwright vérifiés. Vérification complète et PR en attente du signal du coordinateur.
