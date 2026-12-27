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
touches: [frontend/src/components/import/ImportBottlesWizard.tsx, frontend/src/components/import/ImportBottlesWizard.test.tsx, frontend/src/components/import/importBottlesReducer.ts, frontend/src/components/import/importBottlesReducer.test.ts, frontend/src/components/import/BottleImportConfirmStep.tsx, frontend/src/components/import/bottleImportResolutions.ts, frontend/src/components/import/bottleImportResolutions.test.ts, frontend/src/components/import/bottleImportResponses.ts, frontend/src/pages/admin/BottlesPage.tsx, frontend/src/pages/admin/BottlesPage.import.test.tsx, frontend/src/queries/bottles.ts, frontend/src/i18n/locales/admin/, e2e/tests/bottle-import.spec.ts]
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

Les trois coches correspondent aux vérifications locales avec API simulée. La seconde porte sur les écritures visibles au moment de la dernière consultation de chaque destination.

- [x] Après un refus de validation, le retour conserve le fichier, les lignes et les catégories choisies.
- [x] Aucun renvoi automatique ou direct après perte de réponse. Les nouveaux doublons sont visibles avant la décision suivante.
- [x] Après succès, la liste et ses dépendances sont actualisées. Le focus et les messages français et anglais suivent chaque étape.

## Tests à ajouter ou adapter

Tester les transitions isolées, un 400, une perte de réponse après écriture, un double clic et un nouvel aperçu. Rejouer au navigateur, contrôler le nombre de confirmations et les quantités finales. Comparer la complexité avant et après.

- [x] Reproduire localement l’écriture tardive hors catégorie du fichier et contrôler les fichiers homonymes dans le corps multipart.
- [ ] Rejouer le parcours sur pile isolée avec l’API du lot et mesurer la marge de requêtes.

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

- 2026-12-27 — Reproduction des quatre demandes de relecture sur `2aaf9142` dans Chromium à 375 px. Après fermeture par la croix ou Échap pendant le premier envoi, un second aperçu restait confirmable après la perte de réponse et la relecture. Le relevé regroupait une vide et deux disponibles sans distinction. La réaffectation perdait le relevé et la resélection effaçait l’alerte. Un aperçu 204 ou incomplet faisait quitter le dialogue. Une confirmation partielle passait pour un succès. Une catégorie absente de la liste laissait continuer malgré le sélecteur vide.
- 2026-12-27 — La page Bouteilles conserve la session en mémoire tant qu’elle reste montée. La fermeture rend le focus à « Importer » et laisse la requête aboutir. La réouverture restitue l’attente, le résultat tardif ou l’échec de la relecture. Fermer un résumé de reprise le rend inutilisable. Ajout de `BottlesPage.import.test.tsx` pour exercer la page et le dialogue réels ensemble, avec leurs requêtes, sans modifier les tests réservés à E-122. Ajout de `bottleImportResponses.ts` pour contrôler les réponses avant le rendu et valider les trois compteurs de confirmation. Le 401 de la session courante entraîne la déconnexion sans lecture supplémentaire.
- 2026-12-27 — Le relevé par nom, contenance et catégorie distingue total enregistré, disponibles et vides de l’historique. Il reste consultable avec l’alerte malgré une resélection, une nouvelle affectation ou un refus ultérieur. Les doublons de l’aperçu restent propres à la catégorie du fichier. La reprise attend une liste de catégories à jour si une destination manque ou si la lecture a échoué. Avec le client réel hors ligne, l’échec reste visible après le GET de reconnexion. La relecture volontaire reste obligatoire et aucun POST n’est mis en attente.
- 2026-12-27 — Limites vérifiées avec 60 bouteilles simulées en deux lignes de 50 et 10. Les 50 écrites entre le GET et l’aperçu apparaissent sur les deux lignes, sans changer le relevé précédent. Une écriture après l’aperçu n’apparaît qu’à une nouvelle consultation. Le dernier envoi volontaire ignore les 50 et ajoute les 10. Aucun relevé ne prouve l’origine des créations. La session ne survit ni au départ de la page ni au rechargement. Pas de coordination entre onglets ni de garantie d’idempotence serveur.
- 2026-12-27 — De `2aaf9142` à `05e4e0e5`, la fonction `ImportBottlesWizard` passe de 102 à 116 lignes, son score TypeScript de 8 à 6 et son score ESLint de 10 à 7. Le maximum passe de 10 à 9 dans les modules de production mesurés. Les décisions cumulées passent de 124 à 151 avec la fermeture, les contrôles de réponse et les catégories. Au-delà des repères E-05 et E-08, `BottlesPage.tsx` (237 à 266 lignes) garde la session avec le bouton qui rend le focus et invalide les listes. L’assistant (405 à 453) garde la navigation et les contrôles de chaque écran. Le composant de confirmation (189 à 215) partage le même relevé entre les étapes. Les résolutions (334 à 351) réunissent les vérifications de destination et le regroupement par catégorie.
- 2026-12-27 — Contrôles de `05e4e0e5` sous Node 26.15.0. Les 2 661 tests frontend passent, dont 13 sur l’intégration page et dialogue. Lignes 99,57 %, branches 95,59 %, fonctions 98,70 %, instructions 98,96 %, delta 215/216 depuis `ee514736`. Format, types, lint, compilation, CSS et budget public conformes (139,87 ko gzip sur 140). Types et format Playwright conformes. Chromium local simulé en français et anglais à 375 et 1 280 px, sans débordement ni violation axe grave ou critique sur la reprise. La croix et Échap pendant l’envoi rendent le focus au bouton « Importer ». Le double clic sur « Suivant » laisse le focus au résumé et n’envoie rien. Après le refus, la perte et la dernière décision, deux aperçus, trois confirmations et trois GET du stock, quantités finales 2 et 3. Un GET 503 suivi d’Échap puis d’une relecture volontaire et un aperçu aux longueurs incohérentes ne déclenchent aucun envoi supplémentaire. Fiche en relecture locale. Restent le parcours sur pile isolée, la marge réelle de requêtes, la validation complète et la PR sur signal du coordinateur.

- 2026-12-27 — Deuxième avis, reproduction sur `c9a4d980`. Après une première lecture vide, deux bouteilles de 700 ml écrites en B avant le nouvel aperçu restaient invisibles au résumé après réaffectation de A vers B ou choix de B pour une ligne sans catégorie. Après resélection et réouverture, seul le nom du premier fichier apparaissait alors que le corps multipart contenait le second, y compris pour deux fichiers homonymes.
- 2026-12-27 — À l’entrée du résumé de reprise, une seule requête relit le stock pour les destinations hors comparaison, quel que soit le nombre de lignes. Les règles existantes donnent la destination effective. Le premier relevé, les doublons de l’aperçu et les quantités trouvées au résumé sont présentés séparément. Échec, retour aux lignes ou fermeture retirent l’accès à la confirmation. Un résultat tardif ne peut valider un autre brouillon. Une écriture suivant la dernière consultation reste indétectable sans nouvelle lecture. Le test associé `bottleImportResolutions.test.ts` rejoint le périmètre pour vérifier la réaffectation par identifiant, le renommage, la contenance et les lignes ignorées.
- 2026-12-27 — Toute nouvelle sélection est explicitement signalée jusqu’au résumé. Fermer puis rouvrir ramène au choix du fichier courant avec le premier relevé et son alerte. Sous Node, le fichier jsdom arrive dans MSW sous forme de blob sans ses octets d’origine. Vitest contrôle l’objet choisi dans le formulaire transmis à `fetch`, Chromium vérifie le nom et le contenu multipart sur le serveur simulé. Après GET 503, double clic sur la relecture, fermeture puis réponse tardive, l’aperçu reste obligatoire. Un seul POST de confirmation dans les essais de reprise en français et anglais. Le test Vitest des longueurs incohérentes passe.
- 2026-12-27 — De `c9a4d980` à `8cb5d708`, la fonction de l’assistant passe de 116 à 129 lignes, score TypeScript de 6 à 8 et ESLint de 7 à 9. Maximum de 9 à 10, décisions cumulées de 151 à 180 sur les sept modules mesurés. Au-delà des repères historiques, l’assistant (453 à 487 lignes) garde la navigation et la lecture à la demande. Les résolutions (351 à 383) réutilisent le calcul des catégories effectives. La confirmation (215 à 246) partage le rendu des deux relevés. Le réducteur (148 à 170) vérifie que la réponse appartient toujours au brouillon présenté.
- 2026-12-27 — Contrôles de `8cb5d708` sous Node 26.15.0. Les 2 670 tests frontend passent, dont 168 ciblés. Lignes 99,60 %, branches 95,68 %, fonctions 98,70 %, instructions 99,01 %. Delta 255/255 depuis `ee514736`, 63/63 depuis la dernière relecture. Format, types, lint, compilation, CSS et budget public conformes (139,88 ko gzip sur 140). Format et types Playwright vérifiés. Parcours simulé en français et anglais à 375 et 1 280 px, sans débordement ni violation axe grave ou critique sur les écrans mesurés. Quatre aperçus, trois confirmations dont le refus, cinq GET du stock et 24 requêtes simulées hors préparation. Quantités finales 2 et 3. À vérifier sur la pile du lot en `chromium-main` avec au moins 100 requêtes de marge et sans 429. Relecture locale demandée avant validation réelle.
