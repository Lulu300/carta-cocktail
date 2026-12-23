---
id: E-79
title: "Qualifier les avertissements du lecteur de documentation API"
phase: E
lane: frontend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [D-54]
touches: [frontend/src/pages/admin/ApiDocsPage.tsx, frontend/src/pages/admin/ApiDocsPage.test.tsx, frontend/src/test/viewerConsole.ts, frontend/src/test/viewerConsole.test.ts, e2e/tests/api-docs.spec.ts, docs/plan/tasks/E-92-scalar-warnings-retirement.md, docs/plan/tasks/E-93-export-test-act-warnings.md]
sources: ["12-mesures.md §Résultats sur la révision auditée"]
branch: feature/E-79-api-viewer-test-warnings
pr: https://github.com/Lulu300/carta-cocktail/pull/399
---

## Contexte

La suite frontend passe et le lecteur est utilisable sous la politique de sécurité de nginx.

## Problème constaté

Des avertissements Vue récurrents rendent les nouvelles erreurs difficiles à identifier.

## Ce qu'il faut faire

Isoler les avertissements par origine, corriger les propriétés passées par l’application si nécessaire et documenter les cas dépendant du fournisseur.

## Critères d'acceptation

- [x] Chaque avertissement reproduit est attribué au composant qui l’émet.
- [x] Les nouvelles erreurs restent visibles. Le rendu et les requêtes de démonstration fonctionnent.

## Tests à ajouter ou adapter

Rejouer le test de la page, le scénario E2E API et le cas de chargement en erreur. Vérifier la sortie console.

## Points d'attention

Ne pas neutraliser globalement les avertissements. Traiter un éventuel changement de dépendance séparément.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
- 2026-12-23 · Diagnostic sur `e40652e9`, Node 26.15.0, Vitest 5.1.2, Vue 3.5.46, `@scalar/api-reference-react` 0.9.98. `CI=true npm test -- src/pages/admin/ApiDocsPage.test.tsx` émet à lui seul les 22 avertissements relevés par la revue. Ils viennent de deux défauts de Scalar.

  | Avertissement | Nombre | Composant nommé par Vue | Composant à l’origine | Cause |
  |---|---|---|---|---|
  | `Extraneous non-props attributes (class)` | 9 | `SectionContainer` (`@scalar/api-reference` 1.85.0) | `TraversedEntry`, même paquet | `TraversedEntry` transmet toujours une classe. Pour une route rangée dans un tag, `SectionContainer` reçoit `omit` et ne rend aucun élément qui puisse la porter. La classe est vide, aucun style n’est perdu. |
  | `Invalid prop … "containerClass"`, valeur `border-t` | 13 | `RequestAuthDataTableInput` (`@scalar/api-client` 3.29.2) | `RequestAuthTab`, même paquet | Le type TypeScript accepte une chaîne, mais la déclaration compilée n’admet qu’un objet ou une fonction. Vue avertit et applique quand même la bordure. |

  - **Notre application.** `ApiReference` ne transmet que `configuration`. Ces deux propriétés sont fixées à l’intérieur de Scalar et aucun réglage que nous passons ne les porte. `ApiDocsPage.tsx` reste donc inchangé. Seule la version de développement de Vue émet ces messages.
  - **Version suivante.** Le seul fichier `ApiDocsPage.test.tsx` a été joué une fois avec les dépendances de la PR Dependabot #366 (`b7cd5da6`, `@scalar/api-reference` 1.89.0), dans une copie temporaire du code de la base. `containerClass` n’apparaît plus et les 9 `Extraneous` restent. Le test corrigé y réussit aussi. Ni la suite, ni le build, ni le navigateur n’ont été essayés avec ces versions.
- 2026-12-23 · `ApiDocsPage.test.tsx` surveille `console.warn` et `console.error`. Seuls les deux défauts ci-dessus sont retirés de la sortie, reconnus par leur message exact, la suite des composants et la valeur reçue. Tout autre message s’affiche, et fait échouer le test en cours s’il arrive avant la fin du fichier. Aucune configuration globale ne change.

  | Témoin, avec le vrai lecteur | Résultat |
  |---|---|
  | Test corrigé, puis six ordres mélangés et deux passages sous `taskpolicy -b`, avant le commit `f34537a2` et sur le même code | Réussis, aucun avertissement affiché |
  | Document avec un schéma OAuth2, qui produit `containerClass` avec la valeur `border-r-0` | Affiché, échec du seul test concerné |
  | Retrait de l’entrée `Extraneous`, puis de l’entrée `containerClass` | 9 puis 13 messages affichés, échec |
  | `console.error` pendant un test | Affiché, échec du seul test concerné |
- 2026-12-23 · Extensions de `touches`. `frontend/src/test/viewerConsole.ts` et son test séparent la reconnaissance des messages de la page et vérifient ce qu’elle refuse. `e2e/tests/api-docs.spec.ts` contrôle désormais les avertissements et erreurs de la console, ainsi que les exceptions de la page, pendant le parcours qui envoie une demande de démonstration.
- 2026-12-23 · Relecture intermédiaire de `4a2e53fb` : changements demandés. La CI Linux de ce commit est verte, parcours E2E compris, mais le parcours lisait la console dès la réponse HTTP, avant son affichage par Scalar. Corrections :
  - **Parcours.** Il attend le statut `200 OK` et le champ `"email"` dans la région « Response » du lecteur, puis vérifie la console, la politique de sécurité et les requêtes externes. Avant la requête, cette région n’affiche qu’un écran d’attente, sans statut ni corps. Vérifié sous jsdom avec le vrai lecteur, dans une copie temporaire. Aucune valeur de la réponse n’est lue.
  - **Arrêt de la surveillance.** Un test vérifie que `console.warn` et `console.error` sont tous deux rendus, puis que tout s’affiche sans être retenu. Il échoue si l’une des deux fonctions n’est pas rendue.
  - **Portée dans le temps, test de la page.** Un message émis entre deux tests fait échouer le suivant, qui n’en est pas forcément la cause. Après le dernier test, il fait échouer le fichier. Après `afterAll`, il est seulement affiché.
  - **Portée du parcours.** Il couvre l’application, le lecteur et le navigateur jusqu’à sa dernière vérification. Les avertissements propres à Vue n’existent que dans sa version de développement, absente du build servi.
  - **Autre valeur observée.** Le panneau de demande ouvert sous jsdom émet aussi `containerClass` avec la valeur `false`. La suite ne l’ouvre pas. Cet avertissement n’est pas excepté et ferait échouer un test qui l’ouvrirait.
- 2026-12-23 · Ajout de [E-92](E-92-scalar-warnings-retirement.md) à `touches`. La fiche suit le retrait des exceptions après une mise à jour effective de Scalar. Aucune dépendance ne change ici.
- 2026-12-23 · Relecture intermédiaire de `897a42e6` : favorable sur le fond. Précisions apportées :
  - **Journaux perdus.** Une commande relancée depuis le mauvais dossier a écrasé quatre journaux de la première phase : le témoin OAuth2, le témoin `console.error` et les deux témoins sans exception. Leurs résultats, dans le tableau plus haut, ne sont plus vérifiables par ces fichiers. Les mêmes témoins ont été rejoués pendant la deuxième phase, avec les mêmes résultats. Ces nouveaux journaux, dans le sous-dossier `light2/` des preuves, n’indiquent pas le SHA essayé.
  - **Écran d’attente.** Le commentaire du parcours et cette fiche disaient la région « Response » vide avant la réponse. Elle affiche un écran d’attente.
- 2026-12-23 · Ajout de [E-93](E-93-export-test-act-warnings.md) à `touches`, identifiant réservé par le coordinateur. La sortie de la CI contient encore 11 blocs d’avertissements React, 43 lignes « not wrapped in act », tous dans `ExportCocktailButton.test.tsx`. Ils sont sans rapport avec le lecteur. La fiche les suit, ni l’export ni ses tests ne changent ici.
- 2026-12-23 · Base `71c775c8` intégrée par fusion, sans conflit. Les versions de Scalar et de Vue y sont celles du diagnostic, et E-92 cite les bonnes.
- 2026-12-23 · Test de la page rejoué sur `29cdbe66`, base intégrée, avec le SHA inscrit dans chaque journal. Réussi seul, dans trois ordres mélangés et deux fois sous `taskpolicy -b`, ces cinq derniers passages en parallèle, sans aucun avertissement Vue. Les témoins échouent tous comme prévu : OAuth2, `console.error` et avertissement Vue inconnu sur le même composant (échec du seul test concerné), retrait de chacune des deux exceptions (9 puis 13 messages, échec des quatre tests).
- 2026-12-23 · Témoin dans le navigateur, sur `29cdbe66` : build de production servi par nginx avec sa CSP, Chromium 159 sans interface, pile isolée. Le parcours inchangé réussit. Quatre copies injectent un seul message au moment où la réponse s’affiche, et chacune échoue sur la seule assertion attendue, avec ce seul message.

  | Message injecté | Assertion en échec |
  |---|---|
  | `console.warn` | `consoleProblems` |
  | `console.error` | `consoleProblems` |
  | Exception non rattrapée | `consoleProblems` |
  | Script en ligne, refusé par la CSP | `violations` |

  - **Verdict du script.** `FAILED`, pour une seule raison : il exige qu’aucun processus n’ait de fichier ouvert dans la copie du dépôt. Après 180 s, la machine virtuelle du moteur Docker gardait encore ouvert un fichier de configuration que la pile avait monté. Le lanceur avait terminé son démontage et l’inventaire du moteur était vide. L’essai n’a pas été relancé.
  - **Quota.** 51 requêtes sur 600, aucune réponse 429.
- 2026-12-23 · `verify.mjs E-79 --targeted` réussi sur `29cdbe66` : 384 tests Node de scripts et de support, 2 215 tests frontend, aucun ignoré, Smoke et 43 parcours Playwright. Au plus 472 requêtes sur 600 pour le profil Chromium et 227 sur 600 pour le profil Pixel 7, aucune réponse 429. La sortie frontend ne contient aucun avertissement Vue. Il y reste les 11 blocs suivis par E-93.
- 2026-12-23 · Limites. Le parcours API n’est joué que dans Chromium, au format bureau. Ni Firefox ni Safari n’ont été essayés. Les deux exceptions sont à réévaluer dès que Scalar change de version, voir E-92. La comparaison avec la PR #366 reste celle du diagnostic, sur `e40652e9`, et n’a pas été refaite sur la nouvelle base.
- 2026-12-23 · Critères cochés, fiche terminée. Le bilan de `--full` sur ce commit est consigné dans la PR.
