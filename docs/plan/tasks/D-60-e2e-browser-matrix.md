---
id: D-60
title: "Étendre les parcours critiques au français et à plusieurs moteurs"
phase: D
lane: ci
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [D-54]
touches: [.github/workflows/e2e.yml, e2e/playwright.config.ts, e2e/tests/, e2e/support/, e2e/package.json, e2e/package-lock.json, README.md, docs/agents/frontend.md]
sources: ["10-workflow.md §Parcours"]
branch: chore/D-60-e2e-browser-matrix
pr: 371
---

## Contexte

La suite Chromium couvre déjà les parcours principaux sur ordinateur et une partie sur mobile. Les cibles incluent Safari et Firefox.

## Problème constaté

Tous les parcours actuels s’appuient sur les libellés anglais. La vérification CSS ne couvre ni l’exécution dans WebKit ni la navigation au clavier.

## Ce qu'il faut faire

1. Étendre le déclenchement de la suite Chromium aux PR visant `main` et maintenir son nom actuel.
2. Ajouter sur lancement manuel et périodique une sélection de parcours en français à 375 px et sur WebKit et Firefox. Isoler les piles, états de session et données par exécution. Réutiliser les parcours et les fabriques existants.
3. Vérifier navigation clavier, contraste clair et sombre en navigateur et stabilité des éléments accessibles. Relever les temps avec des données synthétiques fixes et la cause des échecs.

## Critères d'acceptation

- [x] Les PR de chaque branche protégée reçoivent un résultat Chromium. Les autres moteurs produisent un rapport distinct et informatif.
- [x] Publication et lecture invitée, recherche et retour ainsi que connexion sont testés dans la matrice retenue. Les messages en français et la largeur réelle sont contrôlés.
- [x] Aucune relance automatique ne masque un échec. Les traces utiles sont disponibles sans données d’une instance réelle.

## Tests à ajouter ou adapter

Provoquer localement un débordement et un libellé inaccessible, vérifier la détection puis restaurer les exemples. Rejouer la matrice et contrôler qu’une restauration ne perturbe aucune autre session.

## Points d'attention

WebKit ne remplace pas un essai Safari 16. Les règles de fusion restent inchangées ici. Coordonner le lockfile avec Dependabot.

## Journal

- 2026-12-13 · Fiche créée à partir de la revue du workflow.
- 2026-12-22 · Matrice Chromium, Firefox et WebKit en français à 375 px, choisie par `E2E_BROWSER`, un moteur par lancement et donc une pile, une session, des données et un quota distincts. Le lanceur isolé suffit sans modification. Les parcours étiquetés `@matrix` (connexion, publication et lecture invitée, recherche et retour) servent aux deux suites. Les contrôles `@matrix-only` (clavier, contraste clair et sombre, noms accessibles, témoins négatifs) restent hors de la suite principale, proche du quota décrit dans [D-68](D-68-playwright-api-rate-limit.md). Libellés français écrits en toutes lettres pour qu’une mauvaise traduction échoue.
- 2026-12-22 · Ajout de `README.md` et `docs/agents/frontend.md` à `touches` pour décrire le déclenchement et la commande de la matrice. Ajout de la seule dépendance de développement `axe-core` 4.14.1, qui chevauche la [PR Dependabot #364](https://github.com/Lulu300/carta-cocktail/pull/364) dans `e2e/package.json` et le lockfile. La mise à jour Dependabot reste séparée.
- 2026-12-22 · Essais locaux sur macOS arm64, Node 26.13.1, Playwright 1.65.1. Firefox 8/8 et 120 requêtes API hors santé, Chromium 8/8 et 122, WebKit 8/8 et 120, aucune réponse 429. Suite principale 35/35 avec 568 requêtes en 34 s, au niveau des 567 relevées pour D-68. Deux échecs initiaux corrigés dans le test, un sélecteur attendu du témoin et la touche Tab. WebKit sur macOS n’atteint les liens qu’avec Option+Tab, le comportement sous Linux reste à confirmer en CI. Durées indicatives, d’autres piles tournaient sur la machine.
- 2026-12-22 · Isolation. Une sauvegarde restaurée à 07:39:47 UTC sur la pile de la suite principale a coupé ses seules sessions. Au même moment, la pile WebKit a poursuivi ses écritures admin avec la session ouverte à 07:39:40 et réussi ses huit tests. Une pile d’une autre session démarrait aussi à cet instant.
- 2026-12-22 · Témoins dans les sources. Avec un titre large de 420 px et le nom du bouton de vue retiré, quatre tests sur sept échouent sur la largeur et sur le nom manquant. Sources restaurées.
- 2026-12-22 · Rejeu final interrompu au démarrage de Chromium par l’arrêt de la session, sans test exécuté. Pile orpheline supprimée après contrôle de propriété et d’inactivité. Restent à faire le rejeu des trois moteurs sur les sources restaurées, un passage de la matrice sous Linux et la vérification complète.
- 2026-12-22 · Bloquée en attente du propriétaire. L’agent SSH refuse de signer et GitHub refuse le push HTTPS, car l’identité `gh` n’a pas le droit `workflow` nécessaire pour modifier `e2e.yml`. Question posée au propriétaire : peut-il déverrouiller son agent SSH ? Aucun droit n’est élargi. Reprise dès que le coordinateur confirme l’accès SSH, avec le push de `d880206e`, la PR en brouillon et l’essai sous Linux.
- 2026-12-22 · Reprise après déverrouillage de l’agent SSH par le propriétaire. `d880206e` poussé sans force, [PR #371](https://github.com/Lulu300/carta-cocktail/pull/371) ouverte en brouillon et [essai Linux](https://github.com/Lulu300/carta-cocktail/actions/runs/51009442919) lancé.
- 2026-12-22 · Essai Linux réussi sur `d880206e`, 8/8 pour chaque moteur et suite principale 35/35, sans relance. La touche Tab atteint bien les liens dans WebKit sous Linux. Tests en 9,8 s sous Chromium, 12,8 s sous Firefox et 18,3 s sous WebKit. Le job WebKit a duré 11 min 38 s, dont 9 min 7 s de téléchargement des paquets Ubuntu à 256 ko/s. Délai maximal de 20 min inchangé, à surveiller si cette lenteur revient.
- 2026-12-22 · Relecture initiale favorable sur `d880206e`, cinq remarques non bloquantes traitées. `isWebKit` remplace `isSafari`, les deux libellés restants rejoignent `labels.ts`, une transition annulée ou une animation sans fin ne décide plus du résultat. La page de connexion n’a qu’un thème sombre, le test vérifie donc qu’elle le garde pour un invité en thème clair. Les contrastes qu’axe ne peut pas déterminer restent hors contrôle, la limite est écrite dans le code. Ces ajustements attendent le rejeu des trois moteurs.
- 2026-12-22 · [Second essai Linux](https://github.com/Lulu300/carta-cocktail/actions/runs/51011950469) réussi sur `4af1d1e0`, avec les ajustements de la relecture. 8/8 pour chaque moteur et suite principale 35/35, sans relance. Le job WebKit a duré 2 min 9 s, le miroir Ubuntu ayant retrouvé un débit normal. L’avis favorable sur `d880206e` est caduc.
- 2026-12-22 · Coordinateur indisponible, choix de la base et du créneau laissé à l’auteur. Intégration de `develop` à `d1c668c7`, qui contient B-28 et C-80, sans attendre E-80 encore en brouillon. Le rejeu local attend la fin des mesures d’E-80. La vérification complète reste soumise au signal du coordinateur.
- 2026-12-22 · Rejeu local sur `a518ba57`, sources restaurées et une pile à la fois. Chromium 8/8 en 7,3 s et 122 requêtes API hors santé, Firefox 8/8 en 10,4 s et 120, WebKit 8/8 en 9,2 s et 120, aucune réponse 429. Aucun chevauchement avec E-80, dont la dernière pile s’est arrêtée à 09:45:58, avant la première du rejeu à 09:47:20.
- 2026-12-22 · Coordinateur de retour, `develop` intégré à `400d6766` avec E-80 sur son accord. Depuis `a518ba57`, seuls le test unitaire d’E-80 et sa fiche changent. Le code applicatif, le lanceur et la matrice sont identiques, le rejeu reste donc valable. Les résultats de la vérification complète et de l’essai Linux de la version intégrée figurent dans la PR.
- 2026-12-22 · Limites. La matrice ne remplace pas un essai Safari 16. L’exécution hebdomadaire démarre quand le workflow atteint `main` et teste `develop`. Le déclenchement sur une PR vers `main` est configuré mais n’a pas encore été observé. La marge de la suite principale avant le quota reste faible, voir D-68.
