---
id: D-87
title: "Mettre à jour MSW seul après le diagnostic des imports multipart"
phase: D
lane: deps
criticite: basse
effort: S
status: review
owner: agent
depends_on: [D-85]
touches: [frontend/package.json, frontend/package-lock.json, docs/plan/tasks/E-140-multipart-file-content.md, docs/plan/tasks/D-88-jsdom-vitest-multipart.md]
sources: []
branch: chore/D-87-frontend-msw
pr:
---

## Contexte

Le propriétaire a demandé le 29 décembre 2026 de fermer [la PR 478](https://github.com/Lulu300/carta-cocktail/pull/478) sans fusion, de corriger semver séparément puis de reprendre les mises à jour par petits lots. La [PR 493](https://github.com/Lulu300/carta-cocktail/pull/493) a intégré [D-85](D-85-frontend-semver-audit.md).

## Problème constaté

Sur `841ee28d`, les 369 tests de neuf fichiers passent avec jsdom 31.0.1 et MSW 3.0.8 ou 3.0.13. Avec jsdom 31.3.0 et Vitest 5.1.2, 120 échouent dans les deux cas. Un témoin supplémentaire révèle un défaut distinct dès la référence. Le harnais perd le nom et les octets du fichier avant l’entrée dans le gestionnaire MSW.

## Ce qu'il faut faire

Passer la seule dépendance directe de développement MSW à `^3.0.13` et vérifier la résolution 3.0.13. Expliquer les changements transitifs. Consigner séparément les deux constats dans [E-140](E-140-multipart-file-content.md) et [D-88](D-88-jsdom-vitest-multipart.md) sans modifier le harnais dans ce lot.

## Critères d'acceptation

- [ ] Seul MSW change parmi les dépendances directes. Le verrou résout MSW 3.0.13 et conserve la correction de D-85 (semver 6.3.2), la copie imbriquée 7.8.6 déjà présente, jsdom 31.0.1 et Vitest 5.1.2.
- [ ] Les témoins JSON et ZIP, les neuf fichiers de tests et les utilitaires MSW passent avant et après. La sonde de fidélité est comptée séparément et ses six comparaisons négatives sont identiques sur les deux versions.
- [ ] Les deux audits frontend, la suite frontend, la construction, le budget public et le précache sont vérifiés. Les deux suivis sont distincts.

## Tests à ajouter ou adapter

Rejouer les tests des imports et des erreurs réseau, des réponses différées et des réinitialisations sans modifier les assertions. Comparer les noms et le contenu des fichiers dans le formulaire, la requête et une copie du corps reçu par MSW. Effectuer les comparaisons après la réponse normale du gestionnaire. Retirer la sonde temporaire avant validation. E-140 suit la restitution exacte des noms et des octets.

## Points d'attention

Conserver le Chromium actuel, les autres lots de dépendances et le seuil du budget public. Ne pas attribuer une limite du harnais aux navigateurs réels.

## Journal

- 2026-12-29 — Premier lot isolé après D-85. La relecture du diagnostic retrouve 118 signatures d’échec identiques entre la PR 478 et les variantes avec jsdom 31.3.0. Dans SettingsPage, un cas de refus de restauration sur `a554d0aa` devient deux variantes en anglais et en français sur `841ee28d`. Cela explique le passage de 119 à 120 échecs.

### 2026-12-29 · Comparaison avant publication

Avant le commit de dépendances `f268b9a5`, la comparaison porte sur la référence `841ee28d` (A) puis sur le manifeste et le verrou finalement enregistrés dans ce commit (B). Sous Node 26.15.0 et npm 11.21.3, `npm ci`, `npm ls --all` et les audits du verrou avec et sans dépendances de développement passent sur A et B. Les six parents en `^6.3.1` conservent semver 6.3.2 et typescript-estree sa copie 7.8.6. Vitest et sa couverture restent en 5.1.2, jsdom en 31.0.1 et undici npm en 8.13.1.

MSW 3.0.13 exige des versions plus récentes de cinq dépendances. Le verrou résout `@mswjs/interceptors` 0.45.16, `rettime` 0.11.13, `tough-cookie` 6.1.1 partagé avec jsdom, `until-async` 3.0.3 et `@inquirer/confirm` 6.4.2. La copie de `cookie` 2.0.2 sous MSW satisfait déjà la nouvelle plage.

`@inquirer/confirm` entraîne `@inquirer/core` 12.1.2 et `@inquirer/type` 4.3.2, puis `@inquirer/ansi` 2.1.2 et `@inquirer/figures` 2.1.1 via core. Ce dernier demande désormais directement `fast-string-width@^3.0.2`, déjà résolu en 3.0.2 via `fast-wrap-ansi`. Aucun paquet supplémentaire. Seule différence avec le lot B du diagnostic, `fast-wrap-ansi` reste en 0.2.2, compatible avec `^0.2.0`.

Les deux séries de 369 tests et les sondes ont également précédé le commit. Les neuf fichiers passent sur A et B, y compris les 17 tests des utilitaires MSW, dont les témoins JSON et ZIP. Hors de ce total, la sonde temporaire a donné les mêmes neuf relevés de part et d’autre. Les trois contrôles au formulaire passent. Les six comparaisons du nom et des octets dans Request puis MSW échouent déjà sur la référence. Champ et type restent corrects.

Le témoin sans MSW distingue deux effets. Vitest ajoute un Blob Node sans troisième argument à FormData. Le nom par défaut devient `blob` avec les deux constructeurs File. Seul File de jsdom remplace aussi le contenu par `[object Blob]`. La sonde a été retirée. E-140 suit cette perte et D-88 reste en attente d’une combinaison compatible.

Sur `54c0c4cb`, les 3 241 tests frontend de 191 fichiers passent avec deux processus Vitest simultanés au maximum. La couverture atteint 99,61 % des lignes, 96,18 % des branches, 99,12 % des fonctions et 99,11 % des instructions. Aucune ligne exécutable modifiée. Les audits, le typage, le lint et le contrôle du format passent. Les constructions de A et de `54c0c4cb` donnent 139 868 octets gzip sur 140 000 et 20 entrées précachées, sans code d’administration. Le contrôle CSS statique pour Safari 16 passe.

Sur `cfa44727`, le complément documentaire laisse les arbres applicatifs inchangés. Le plan, le diff et les liens locaux ont été vérifiés. Pour les URL externes, seule la syntaxe a été contrôlée. Les simulations ciblée et complète n’ont exécuté aucune des commandes prévues. Après la relecture locale, la validation réelle, la PR et la relecture indépendante de la tête finale restent à faire.
