---
id: D-78
title: "Exercer les deux images complètes sur ARM64 natif avec le Compose de production"
phase: D
lane: ci
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [D-77, D-76]
touches: [.github/workflows/release.yml, .github/workflows/arm64-smoke.yml, .github/scripts/arm64-smoke.test.mjs, scripts/smoke/arm64.mjs, scripts/test-stack/README.md, README.md, docs/plan/README.md]
sources: ["14-audit.md §Q2", "14-audit.md §Q4", "14-audit.md §Accords"]
branch: chore/D-78-native-arm64-compose
pr: 428
---

## Contexte

La CI vérifie les dépendances backend sous émulation. Le propriétaire demande un premier contrôle informatif des deux images finales sur ARM64 natif.

## Problème constaté

Aucun essai relevé ne démarre le couple complet sur cette architecture avec `docker-compose.prod.yml`. Cela ne démontre aucune panne ARM.

## Ce qu'il faut faire

Utiliser un exécuteur ARM64 natif accessible dans les droits existants. Utiliser le fichier de production courant avec une surcharge de test limitée aux deux empreintes candidates et aux ports isolés. Fournir des données fictives. Contrôler architecture réelle, démarrage, migrations, santé, proxy, page publique et persistance après redémarrage. Publier un bilan informatif avec durée, versions et diagnostic.

## Critères d'acceptation

- [x] Les deux images exécutées correspondent aux empreintes attendues sur un hôte ARM64 sans émulation. Aucun `latest` implicite.
- [x] Échec applicatif, hôte indisponible et essai ignoré sont distingués. Le résultat est visible et non bloquant à ce stade.
- [x] Le projet isolé est nettoyé même en échec. La procédure documente les preuves nécessaires au passage à D-79.

## Tests à ajouter ou adapter

Tester à blanc mauvaise architecture, image absente, santé en retard, refus de démarrage et nettoyage. Exercer le parcours natif avec des images déjà autorisées. Vérifier que les tests amd64 existants restent actifs.

## Points d'attention

Ne pas déployer sur une installation réelle. Aucun tag d’essai, nouvel exécuteur privé, droit ou dépense sans accord. Si aucun hôte autorisé ne convient, consigner l’accès nécessaire et suspendre. D-73 concerne QEMU uniquement.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (Q2, Q4, Accords).
- 2026-12-25 — Phase 1 sur `cdb71509` après D-76 et D-77, accord 15. Le [workflow indépendant](../../../.github/workflows/arm64-smoke.yml) attend la fin de Release sans retenir son verrou. Il lit dans l’annonce l’identifiant du run, la révision et les deux empreintes validées par D-76. Un premier bilan sur Ubuntu signale la demande avant l’attente du runner standard `ubuntu-24.04-arm`. Une demande sans prise en charge reste sans preuve. La [procédure](../../../scripts/test-stack/README.md#native-arm64-production-smoke) distingue absence de résultat, essai ignoré, panne d’hôte, échec applicatif et nettoyage incomplet. Aucun changement de promotion, de protection, de test amd64 ni de droit d’écriture.
- 2026-12-25 — Sous Node 26.15.0, les 36 [tests à blanc](../../../.github/scripts/arm64-smoke.test.mjs) et les 54 tests sélectionnés des images, tags, contrôles de sécurité et guides passent sans exclusion. Couverture Node du [lanceur](../../../scripts/smoke/arm64.mjs) sur doublures de 100 % des lignes, 98,08 % des branches et 95,24 % des fonctions. Actionlint avec ShellCheck, Prettier, plan et diff conformes. Simulation ciblée sans écart de périmètre. Les tests de parité Compose, Smoke et Playwright restent à exécuter. Aucun contact avec un moteur ou un registre.
- 2026-12-25 — Complexité maximale de 10 dans le lanceur et 9 dans les tests selon les décisions de `scripts/quality/inspect.mjs`. Les 368 lignes du lanceur gardent les contrôles d’identité, la propriété du projet et le démontage dans le même cycle de vie. Les 573 lignes de tests comprennent un modèle Docker et HTTP à deux démarrages, les échecs partiels et les simulations des étapes Bash. Le nouveau workflow occupe 104 lignes, Release passe de 431 à 437 lignes.
- 2026-12-25 — Phase 2 en attente du signal du coordinateur. Sur la VM ARM64 privée du lot, conserver la garde, relever l’inventaire et les deux empreintes des index publics de la seule version autorisée `1.24.0`, puis contrôler la paire par empreinte avec la révision `893a0a153e4d0c1da7c2ad6006ad11615d308e3b`. Vérifier le port de boucle locale via la garde, la persistance et l’inventaire final. Aucun montage hôte requis. Disponibilité effective de GHCR, forme des métadonnées Docker, exécution native et démarrage du workflow GitHub sur la branche par défaut non démontrés. Le commentaire de l’annonce reste modifiable, recouper les empreintes avec les journaux de promotion avant D-79.
- 2026-12-25 — Phase 2 autorisée. Les SHA-256 des deux index publics de `1.24.0` correspondent aux preuves de publication [backend](https://github.com/Lulu300/carta-cocktail/actions/runs/51789744831/job/160110958163) et [frontend](https://github.com/Lulu300/carta-cocktail/actions/runs/51789744831/job/160110958187). Vérification anonyme des octets des manifestes ARM64 et de leurs configurations, puis contrôle des références et labels locaux sur la révision `893a0a15`. Fichier de production identique à celui du tag. Premier téléchargement interrompu à 210,427 s. Deuxième essai arrêté à 117,533 s avant démarrage sur le modèle de réseau. Le diagnostic autorisé en lecture seule a montré que Compose 5.8.1 ajoute `ipam: {}` au réseau par défaut. Le contrôle accepte désormais ce seul objet vide ou son absence. Il refuse les réglages IPAM, une valeur nulle, un autre nom, un réseau externe ou supplémentaire.
- 2026-12-25 — Contrôle préalable local réussi sans démarrage ni téléchargement, puis parcours réussi en 33,563 s sur Node 26.15.0 ARM64, moteur Linux aarch64 29.10.2 et Compose 5.8.1. Les deux conteneurs natifs correspondent aux index attendus aux deux démarrages. Historique des migrations à jour, santé, proxy, création de carte fictive, API publique et page HTML vérifiés sur deux ports successifs de boucle locale. Carte conservée après recréation. Projet, volumes, réseau et répertoires temporaires absents à la fin. Les deux images restent au coordinateur du lot.
- 2026-12-25 — Le workflow informatif recoupe le commentaire modifiable avec les deux index versionnés avant tout téléchargement. Les 97 tests sélectionnés dont 43 pour D-78 passent sans exclusion. Couverture Node du lanceur sur doublures de 100 % des lignes, 94,35 % des branches et 95,65 % des fonctions. Le contrôle préalable, les diagnostics filtrés et les refus supplémentaires portent le lanceur à 419 lignes et les tests à 662 lignes, complexités maximales inchangées de 10 et 9. Workflow de 116 lignes. La disponibilité des exécuteurs GitHub et la fiabilité en série restent à observer. Un essai local ne suffit pas pour D-79.
- 2026-12-25 — [PR #428](https://github.com/Lulu300/carta-cocktail/pull/428). Le ciblé sur `c79ec6d735670aba390fa11c7f6d83c170c8f952`, base `cdb71509cf35ec08eafa913fccf633601e58acd4`, passe avec 539 tests Node sans exclusion individuelle, les deux passages Smoke et les 46 exécutions Playwright. Nettoyage des quatre projets vérifié. Aucun chemin hors périmètre. Vérification complète et contrôles de PR distincts du ciblé.
- 2026-12-25 — L’essai natif précédent portait sur les images de `893a0a153e4d0c1da7c2ad6006ad11615d308e3b` dans le worktree de base `cdb71509`. Le lanceur et le Compose de production de `c79ec6d7` ont les mêmes SHA-256 que les fichiers testés, respectivement `6ef55f2397340e40f4a484527da119a329383d8ac70518806c579dfdfd40e25c` et `16e5bc617744c1a5415cb7256f13038b0fed341ceb7af580bf635065500b940c`. Le coordinateur a retiré les deux références après vérification. Aucun nouvel essai natif lors du ciblé. Le workflow reste indépendant de la publication, en lecture seule et sans secret de registre. Son activation sur la branche par défaut, le délai de prise en charge et les bilans distants restent à observer avant toute décision humaine sur D-79.
- 2026-12-25 — Avis intermédiaire sur `493f7fd2`. Avant correction, les doublures reproduisent un bilan `Passed` malgré une annulation ou un échec du job natif et la transmission des deux empreintes lorsque Buildx affiche la bonne valeur puis quitte avec le code 42 sur l’un ou l’autre service. L’étape de sélection déclare maintenant Bash avec `pipefail`. Les simulations reprennent les options du shell déclaré. Les deux erreurs Buildx ressortent avec le code 42 sans aucune sortie de candidature. Le bilan conserve les diagnostics et exige le succès du job en plus du verdict positif du lanceur.
- 2026-12-25 — Après correction, les 49 tests dédiés passent hors Docker. Le workflow atteint 124 lignes et les tests 707 lignes, avec une complexité maximale de 9 dans les tests. Les nouveaux cas isolent les deux services et les issues tardives du job. Les droits, le lanceur et le Compose restent inchangés. L’essai natif précédent couvre toujours ces deux fichiers. Les simulations ne prouvent pas le comportement distant de GitHub Actions.
- 2026-12-25 — L’[avis intermédiaire](https://github.com/Lulu300/carta-cocktail/pull/428#issuecomment-8073216625) sur `493f7fd2` est caduc après `f1e9c2af`. Avant correction, 42 tests sur 49 passaient, avec sept échecs en comptant le groupe parent. Les simulations corrigées refusent aussi un succès apparent suivi d’un job ignoré et signalent un verdict absent malgré le succès du job. Après intégration de `develop` à `2cd042ea`, les empreintes du lanceur et du Compose restent celles de l’essai local de v1.24.0. Cet essai ne valide ni les images d’une future version ni la disponibilité de l’hôte GitHub.
- 2026-12-25 — Ciblé sur `5bb38f4847469f2f941c4f7587e01902654f4c97` après E-109, 18 commandes réussies sur arbre propre, 545 tests Node sans omission, deux passages Smoke et 25/14/14 parcours Playwright. Réserves au pire de 208/400/398 requêtes sur 600, sans 429 ni requête sans réponse. Les quatre projets et leurs répertoires de lancement ont disparu. Aucun écart de périmètre. La [PR 428](https://github.com/Lulu300/carta-cocktail/pull/428) porte les résultats de la vérification complète du dernier commit et la nouvelle relecture.
