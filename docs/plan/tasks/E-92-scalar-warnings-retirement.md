---
id: E-92
title: "Retirer les exceptions du contrôle de console devenues inutiles après une mise à jour de Scalar"
phase: E
lane: frontend
criticite: basse
effort: S
status: blocked
owner: agent
depends_on: [E-79]
touches: [frontend/src/test/viewerConsole.ts, frontend/src/test/viewerConsole.test.ts, frontend/src/pages/admin/ApiDocsPage.test.tsx]
sources: []
branch:
pr:
---

## Contexte

[E-79](E-79-api-viewer-test-warnings.md) fait échouer le test de la page API sur tout message de console inattendu. `frontend/src/test/viewerConsole.ts` en excepte deux avertissements Vue, dus à des défauts internes à Scalar (`@scalar/api-reference` 1.85.0, `@scalar/api-client` 3.29.2) :

- `Extraneous non-props attributes (class)`, nommé sur `SectionContainer` ;
- `Invalid prop … "containerClass"`, valeur `border-t`, nommé sur `RequestAuthDataTableInput`.

## Problème constaté

Une exception reste en place après la correction du défaut chez le fournisseur, et le test ne le signale pas. Si le même défaut revenait plus tard, il passerait inaperçu.

Pendant E-79, le seul fichier `ApiDocsPage.test.tsx` a été joué une fois avec les dépendances de la PR Dependabot #366 (`@scalar/api-reference` 1.89.0, `@scalar/api-client` 3.33.1). L’avertissement `containerClass` n’apparaissait plus, les 9 `Extraneous` restaient. Ni la suite, ni le build, ni le navigateur n’ont été essayés avec ces versions.

## Ce qu'il faut faire

1. Relever les versions de Scalar installées sur `develop` et les comparer à celles citées dans `viewerConsole.ts`.
2. Sur une copie temporaire, vider la liste des exceptions et jouer `ApiDocsPage.test.tsx`. Compter les avertissements par message, composant et valeur.
3. Retirer chaque exception dont l’avertissement n’apparaît plus, avec ses cas de test. Actualiser les versions citées pour celles qui restent. Si la liste devient vide, supprimer la reconnaissance des avertissements et garder l’échec sur tout message.
4. S’il reste une exception, consigner le résultat au Journal et ouvrir ou prolonger une veille bloquée pour elle.

## Critères d'acceptation

- [ ] Les avertissements émis sans aucune exception sont comptés et attribués avec les versions installées.
- [ ] Aucune exception ne subsiste pour un avertissement qui n’est plus émis.
- [ ] Tout autre avertissement ou erreur fait toujours échouer le test de la page.

## Tests à ajouter ou adapter

`ApiDocsPage.test.tsx` et `viewerConsole.test.ts`. Pour chaque exception gardée, vérifier sur une copie que son retrait fait échouer le test de la page.

## Points d'attention

- Bloquée techniquement. Reprendre quand une nouvelle version de Scalar est effectivement fusionnée sur `develop`, par la PR #366 ou une autre. Une version seulement publiée ou une PR ouverte ne suffit pas.
- Ne changer aucune dépendance ici et ne pas intervenir sur la PR #366.
- Ne pas ajouter d’exception sans en établir la cause.

## Journal

- 2026-12-23 · Créée pendant E-79 (PR #399) à la demande de la relecture intermédiaire. Identifiant réservé par le coordinateur. Bloquée jusqu’au changement effectif de version de Scalar.
