---
id: E-79
title: "Qualifier les avertissements du lecteur de documentation API"
phase: E
lane: frontend
criticite: basse
effort: S
status: in-progress
owner: agent
depends_on: [D-54]
touches: [frontend/src/pages/admin/ApiDocsPage.tsx, frontend/src/pages/admin/ApiDocsPage.test.tsx, frontend/src/test/viewerConsole.ts, frontend/src/test/viewerConsole.test.ts, e2e/tests/api-docs.spec.ts]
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

- [ ] Chaque avertissement reproduit est attribué au composant qui l’émet.
- [ ] Les nouvelles erreurs restent visibles. Le rendu et les requêtes de démonstration fonctionnent.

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
  - **Version suivante.** Dans une copie temporaire avec les dépendances de la PR Dependabot #366 (`@scalar/api-reference` 1.89.0), `containerClass` disparaît et les 9 `Extraneous` restent. Le test corrigé y réussit aussi. L’entrée `containerClass` de `viewerConsole.ts` sera à retirer après cette mise à jour.
- 2026-12-23 · `ApiDocsPage.test.tsx` surveille `console.warn` et `console.error`. Seuls les deux défauts ci-dessus sont retirés de la sortie, reconnus par leur message exact, la suite des composants et la valeur reçue. Tout autre message s’affiche et fait échouer le test concerné. Aucune configuration globale ne change.

  | Témoin, avec le vrai lecteur | Résultat |
  |---|---|
  | Test corrigé, puis six ordres mélangés et deux passages sous `taskpolicy -b` | Réussis, aucun avertissement affiché |
  | Document avec un schéma OAuth2, qui produit `containerClass` avec la valeur `border-r-0` | Affiché, échec du seul test concerné |
  | Retrait de l’entrée `Extraneous`, puis de l’entrée `containerClass` | 9 puis 13 messages affichés, échec |
  | `console.error` pendant un test | Affiché, échec du seul test concerné |
- 2026-12-23 · Extensions de `touches`. `frontend/src/test/viewerConsole.ts` et son test séparent la reconnaissance des messages de la page et vérifient ce qu’elle refuse. `e2e/tests/api-docs.spec.ts` contrôle désormais les avertissements et erreurs de la console, ainsi que les exceptions de la page, pendant le parcours qui envoie une demande de démonstration.
- 2026-12-23 · Reste à faire avant `done` : intégrer la dernière base, jouer le parcours E2E dans le navigateur et lancer la validation complète. Le nouveau contrôle E2E n’a encore été vérifié que par TypeScript.
