---
id: B-31
title: "Corriger les quatre avis sur glob sous workbox-build après B-30"
phase: B
lane: deps
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [B-30]
touches: [frontend/package.json, frontend/package-lock.json]
sources: []
branch: chore/B-31-frontend-glob-workbox
pr: 520
---

## Contexte

Le 31 décembre 2026, sur `b7dc913b` et sur une copie des fichiers frontend de `9a7e10e6`, les audits avec les dépendances de développement signalent trois avis modérés sur `glob`. La chaîne part de `vite-plugin-pwa` 2.0.0, qui demande `workbox-build ^7.4.1`. Workbox 7.4.1 demande `glob ^11.0.1`. La surcharge limitée à ce parent impose `^14.0.6` et le verrou résout 14.0.6. Ces outils construisent le précache du menu public.

## Problème constaté

Après correction isolée de minimatch sur copie, npm signale encore trois entrées, une pour glob et deux par propagation à ses parents. Avec `--omit=dev`, le rapport est vierge. Ces résultats ne démontrent aucune exposition applicative.

Le relevé initial comptait trois avis modérés propres à glob, publiés le 30 décembre. Un quatrième, faible, a été publié le 31 décembre à 00 h 30 UTC et ajouté lors de l’étude du même jour.

| Avis propre à glob | Gravité | Plages touchées en 14 et 15 | Encore signalé sur 14.0.9 | Corrigé dans la 15 à partir de |
|---|---|---|---|---|
| [GHSA-c2rc-mfgr-7g6v](https://github.com/advisories/GHSA-c2rc-mfgr-7g6v) | Modérée | `>=14.0.0 <14.0.9`, `>=15.0.0 <15.0.3` | Non | 15.0.3 |
| [GHSA-hp5p-9wvv-f553](https://github.com/advisories/GHSA-hp5p-9wvv-f553) | Modérée | `>=14.0.6 <14.0.8`, `>=15.0.0 <15.0.1` | Non | 15.0.1 |
| [GHSA-ph72-6qx5-m2gq](https://github.com/advisories/GHSA-ph72-6qx5-m2gq) | Modérée | `>=10.4.0 <=15.0.4` | Oui | 15.0.5 |
| [GHSA-w4g8-mp59-hhc3](https://github.com/advisories/GHSA-w4g8-mp59-hhc3) | Faible | `>=9.2.0 <15.0.14` | Oui | 15.0.14 |

Les quatre avis ne sont tous corrigés qu’à partir de glob 15.0.14. Au relevé initial, le détail de GHSA-ph72-6qx5-m2gq incluait 15.0.4, alors que le résumé npm s’arrêtait à 15.0.3. La 15.0.4 est absente du registre. Vérifier de nouveau les bornes publiées à la reprise.

Le nombre d’avis diffère du nombre d’entrées npm. npm compte une entrée par paquet touché, soit glob, `workbox-build` et `vite-plugin-pwa`. Le total reste donc à trois entrées avec quatre avis sur 14.0.6, deux sur 14.0.9 et un seul sur 15.0.5.

## Ce qu'il faut faire

1. Après intégration de [B-30](B-30-minimatch-patch.md), repartir de `develop` à jour. Sérialiser les modifications du verrou frontend. Relever les PR, les versions résolues, les plages natives et la surcharge, puis comparer les deux audits par identifiant et chemin. Si les quatre avis sont déjà résolus, consigner les preuves sans changement superflu.
2. Sur copies isolées de cette même base, rechercher la plus petite correction complète. Vérifier d’abord les versions stables permises par la plage en place, puis les versions stables des parents compatibles avec Vite et le plugin. Si un retrait de surcharge devient possible, coordonner ce travail avec [B-22](B-22-deps-minimatch-overrides-removal.md). Ne pas inclure ce retrait dans B-31.
3. Si nécessaire, évaluer séparément une adaptation de la seule surcharge de glob sous Workbox. Pour tout changement majeur, examiner les notes de version, les API réellement utilisées par Workbox, les moteurs Node, les dépendances et la génération des fichiers. Comparer les solutions qui corrigent les quatre avis et conservent les contrats. Privilégier celle qui demande le moins de changements de versions, de manifeste et de portée. Justifier chaque écart du verrou.
4. Si aucune piste compatible n’est démontrée, consigner le blocage technique et sa condition de reprise. Si une décision humaine est nécessaire, suspendre selon le cycle de vie du plan et consigner la question.

## Critères d'acceptation

- [x] Le Journal précise la base, les versions, les contraintes, les deux audits avant et après et le motif du choix. Les quatre avis glob du tableau et les entrées npm de glob, `workbox-build` et `vite-plugin-pwa` disparaissent sans nouvelle alerte. Tout avis indépendant est suivi séparément.
- [x] L’installation verrouillée et l’arbre réel sont valides. La correction B-30, la copie 5.1.9 de `filelist` et les résolutions sans rapport sont préservées. Aucune surcharge globale ni modification backend.
- [x] Chaque URL précachée est unique, correspond à un fichier du build et appartient au graphe public attendu ou aux ressources publiques nécessaires. Il ne manque aucune de ces ressources. Les modules de connexion, d’administration, d’import, JSZip et Scalar sont exclus. Chaque changement d’URL ou de révision est expliqué. Le JavaScript initial reste à 140 000 octets gzip au plus.
- [x] Sur Chromium ordinateur et Pixel 7 émulé, après une première visite, vérifier la navigation hors ligne vers le menu et la recette, la conversion des quantités et le rechargement du menu. À la reconnexion, le menu modifié remplace l’ancien avec une seule lecture côté page, sans annulation. Si le service worker retrouve le réseau plus tard, la vue s’actualise sans deuxième lecture côté page. Les contrôles du dépôt passent sur le commit final.

## Tests à ajouter ou adapter

- Dans `frontend` sous Node 26, comparer `npm audit --package-lock-only --ignore-scripts --json` et la variante avec `--omit=dev`. Après `npm ci`, contrôler `npm ls vite-plugin-pwa workbox-build glob minimatch path-scurry --all`, les chemins réellement résolus depuis Workbox, les pairs et les avertissements. Vérifier format, lint, `npx tsc -b` et tests.
- Avant et après, construire avec `npm run build -- --sourcemap hidden`. Relever dans `dist/sw.js` chaque URL et sa révision. Comparer au HTML et au graphe des scripts et styles publics, y compris les modules d’enregistrement du service worker, leurs imports et leurs dépendances statiques. Pointer séparément index, manifeste, thème, quatre icônes et polices latines Inter normale et Cormorant Garamond normale et italique. Contrôler que chaque modification du contenu change le nom portant son empreinte ou sa révision. Justifier les révisions nulles. Vérifier les exclusions et les cartes des scripts. Les 20 entrées observées avant B-30 servent de repère. Exécuter `node ../.github/scripts/bundle-budget.mjs dist 140` et `node ../.github/scripts/css-media-ranges.mjs dist`.
- Rejouer les parcours de `e2e/tests/offline.public.spec.ts` avec le lanceur isolé. Distinguer la revisite de la recette hors ligne du rafraîchissement du menu à la reconnexion. Ces parcours ne vérifient pas l’actualisation d’une recette ouverte à la reconnexion. Utiliser `node scripts/workflow/verify.mjs B-31 --targeted` puis `node scripts/workflow/verify.mjs B-31 --full --json` sur le commit final propre. Garder les preuves hors du dépôt.

## Points d'attention

- La [veille de B-22](../../agents/dependencies.md) recherche un parent Workbox stable demandant glob à partir de 14.0.4 au minimum, avec une version stable correspondante. Ce seuil historique ne garantit pas la correction de ces avis. La surcharge actuelle ne change pas la demande native de Workbox. Laisser le retrait et la veille dans B-22.
- La piste glob 15.0.20 demande `minimatch ^11.0.31`. Vérifier que la résolution 11.0.31 de B-30 reste commune et refuser un doublon ou une régression. L’absence d’alerte sur une copie n’autorise pas un changement majeur.
- B-22 relate une chute de 24 à 7 fichiers précachés après une substitution incompatible de minimatch sous glob 11. Comparer le contenu sur la base réelle. Un audit vierge, un comptage de fichiers ou un arbre lu uniquement dans le verrou ne suffisent pas.
- Écarter la rétrogradation proposée vers `vite-plugin-pwa` 1.1.0, hors de `^2.0.0`, les corrections forcées, la déduplication globale et les modifications manuelles du verrou. Conserver les seuils de CI et le comportement du service worker. Aucun changement de `main`, de PR Dependabot ou d’alerte.

## Journal

- 2026-12-31 — Préparation sur copies des fichiers frontend de D-87. Après minimatch 11.0.31, glob 14.0.9 laisse un avis. Sur une autre copie repartant de l’état après minimatch, la surcharge `^15.0.20` résout glob 15.0.20 et path-scurry 4.1.8. Les deux audits et la lecture de l’arbre du verrou sortent en 0. Aucun module installé, aucune construction ni vérification du précache pour cette variante. Cette piste majeure reste à évaluer, sans choix de version arrêté.
- 2026-12-31 — Sur `ddcabbc6` après #509 puis sur le correctif minimatch `aaea338c`, les trois avis de glob 14.0.6 et les deux remontées restent identiques. L’audit frontend avec les outils de développement passe de quatre à trois entrées modérées (code 1) et celui de production reste vierge (code 0). Les versions de glob, de Workbox et du plugin ainsi que la surcharge sont inchangées.
- 2026-12-31 — Étude sur copies de `f1edcd6a` (Node 26.15.0, npm 11.21.3), sans changement des fichiers de dépendances suivis. Un quatrième avis, [GHSA-w4g8-mp59-hhc3](https://github.com/advisories/GHSA-w4g8-mp59-hhc3) (faible, publié le 31 décembre à 00 h 30 UTC), vise glob `>=9.2.0 <15.0.14`. L’audit de la base reste à trois entrées modérées, car npm regroupe les quatre avis sous glob. Les bornes des trois premiers sont confirmées. GHSA-ph72-6qx5-m2gq est corrigé en 15.0.5 et la 15.0.4 n’existe pas sur le registre.
  - **Pistes non majeures écartées.** glob 14.0.9, dernière 14.x, garde GHSA-ph72-6qx5-m2gq et GHSA-w4g8-mp59-hhc3. `workbox-build` 7.4.1 et `vite-plugin-pwa` 2.0.0 restent les dernières versions stables, et Workbox demande toujours `glob ^11.0.1`. La branche principale de Workbox demande `^13.0.6`, encore touchée.
  - **Piste majeure.** glob 15.0.5 corrige les trois avis du relevé initial, mais garde le quatrième. La surcharge `^15.0.14`, limitée à `workbox-build`, résout 15.0.20. Les deux audits sortent en 0. Le verrou ne change que glob, path-scurry (3.0.0 → 4.1.8) et retire minipass et la copie de lru-cache sous path-scurry. minimatch 11.0.31 reste commun et `filelist` garde 5.1.9. `npm ci` et `npm ls --all` sortent en 0.
  - **API et ruptures.** Workbox n’appelle que `globSync` avec `cwd`, `follow` et `ignore`. Les fonctions de flux retirées en 15 ne sont pas utilisées. Node 26 charge désormais l’entrée ESM de glob par `module-sync` depuis le `require` de Workbox.
  - **Précache.** Mêmes 20 URL et révisions qu’avant, en 15.0.14 comme en 15.0.20. Seul leur ordre change, donc `sw.js` change d’empreinte à taille égale. Sur les 411 fichiers du build, 409 sont identiques. Seuls `sw.js` et sa carte diffèrent. JavaScript initial à 138,59 ko gzip, contrôle CSS, format, lint, types et 145 tests ciblés réussis.
  - **Reste à faire.** Build Linux, parcours hors ligne, vérifications ciblée et complète.
- 2026-12-31 — **Question au propriétaire.** Autoriser la surcharge majeure `"workbox-build": { "glob": "^15.0.14" }`, limitée à l’outillage de développement du frontend, ou attendre une version stable de Workbox compatible avec glob 15.0.14 ou plus ? Recommandation de l’auteur, autoriser. Reprise dès la réponse, sur `develop` à jour, après un nouveau relevé des avis. Le seuil 14.0.4 suivi par B-22 ne suffit plus à corriger ces avis. Son ajustement reste à traiter dans B-22.
- 2026-12-31 — Titre, tableau, consignes et critères étendus au quatrième avis. Aucune réponse du propriétaire à ce stade. La question et la condition de reprise ci-dessus restent inchangées.
- 2026-12-31 — **Décision du propriétaire.** « Pour B31, on part sur ta recommandation. » La surcharge majeure `^15.0.14` de glob est autorisée sous `workbox-build` uniquement, pour l’outillage de construction du frontend, sous réserve de toutes les validations de la fiche. L’accord ne couvre aucune autre version majeure, aucune autre surcharge ni le retrait suivi par B-22. La fiche repasse en cours, confiée à l’agent.
- 2026-12-31 — Fusion locale de `develop` à `4ff6a3af`, qui ne modifie aucun fichier de dépendances du frontend. Nouveau relevé vers 18 h, heure de Paris. Versions stables, plages de Workbox et bornes des quatre avis inchangées. Aucun avis publié ne touche glob 15.0.20 ni minimatch 11.0.31.
  - **Changement appliqué.** Une ligne de `overrides`, puis verrou recalculé par npm 11.21.3 sans installer de modules. Manifeste et verrou identiques à ceux de la variante construite sur `f1edcd6a`. Quatre entrées de développement changent, glob 14.0.6 → 15.0.20, path-scurry 3.0.0 → 4.1.8, minipass et la copie de lru-cache sous path-scurry retirés.
  - **Contrôles du verrou.** L’audit avec développement passe de trois entrées modérées (code 1) à zéro (code 0). Celui de production reste à zéro. `npm ls --all --package-lock-only` et `npm ci --dry-run` sortent en 0. minimatch 11.0.31 reste commun et `filelist` garde 5.1.9.
  - **PR voisines.** #506 et #507 visent `main` et montent minimatch à 11.0.31, version déjà résolue ici. Elles restent intactes, comme B-22.
  - **Encore requis sur cette base.** Installation réelle, builds avant et après avec contrôle du précache, build Linux, parcours hors ligne, vérifications ciblée et complète. Aucun critère n’est coché.
- 2026-12-31 — Fusion de `develop` à `bf3b1b45`, puis validation locale sur `3af59af1`. Audits relus vers 19 h, heure de Paris, avec les mêmes résultats. Toujours aucune version stable plus récente de Workbox, du plugin ou de glob. PR #520 ouverte vers `develop`.
  - **Installation.** Avant et après, `npm ci` puis `npm ls` réussissent sans modifier le verrou. Workbox charge bien glob 14.0.6 et path-scurry 3.0.0 avant, 15.0.20 et 4.1.8 après, avec minimatch 11.0.31 dans les deux cas.
  - **Précache.** Les 20 URL sont uniques, présentes dans le build et conformes au graphe public attendu, sans module exclu. Révisions et contenus identiques. Sept entrées ont une révision, les treize autres n’en ont pas car leur nom porte une empreinte. Sur 409 fichiers, seuls `sw.js` et sa carte changent, à cause de l’ordre des entrées. path-scurry 3 les insérait en tête, path-scurry 4 garde l’ordre donné par Node. JavaScript initial à 138 784 octets gzip sur 140 000, contrôle CSS réussi.
  - **Vérification ciblée.** `passed`, 23 commandes sur 23, dont 3 696 tests frontend, les deux passages Smoke et les 88 exécutions Playwright. Les cinq parcours de `offline.public.spec.ts` passent sur Chromium ordinateur et Pixel 7 émulé. Au moins 122 places libres sur 600 par pile, aucun 429, aucun départ hors fenêtre.
  - **Réserves.** Le comparateur ne prouve pas qu’un nom à empreinte correspond à son contenu. Les critères sont cochés d’après ces résultats sur `3af59af1`. La vérification complète, la comparaison avec les fichiers de l’image Linux et la CI portent sur le commit de clôture. Leurs résultats figurent dans la PR et conditionnent la fusion.
