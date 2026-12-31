---
id: B-30
title: "Corriger les trois avis sur minimatch dans les deux verrous"
phase: B
lane: deps
criticite: moyenne
effort: S
status: done
owner: agent
depends_on: []
touches: [backend/package-lock.json, frontend/package-lock.json, docs/plan/tasks/B-31-frontend-glob-workbox.md]
sources: []
branch: chore/B-30-minimatch-patch
pr: 510
---

## Contexte

Le 30 décembre 2026, les deux verrous de `develop` à `6888be57` résolvent `node_modules/minimatch` en 11.0.10. [B-26](B-26-minimatch-patch.md) avait corrigé un autre avis (GHSA-3924-r96c-gp9w). Le [nouvel avis modéré GHSA-p9q2-3w37-w9wr](https://github.com/advisories/GHSA-p9q2-3w37-w9wr) couvre les versions à partir de 11.0.0 et strictement inférieures à 11.0.25.

## Problème constaté

Les audits avec les dépendances de développement signalent cette dépendance indirecte dans les deux paquets. Avec `--omit=dev`, seul le serveur reste concerné. En production, `archiver` dépend de `readdir-glob`, dont la surcharge impose `minimatch` en `^11.0.1`. Côté frontend, les deux copies sont réservées au développement. La version 11.0.10 sert au lint et, via `workbox-build → glob`, à la construction du précache. La copie 5.1.9 sous `filelist` est hors plage. L’audit de CI au seuil `high` ne suffit pas à vérifier cette correction. Les rapports décrivent les verrous, sans établir l’exposition de l’application.

## Ce qu'il faut faire

1. [Sérialiser les modifications des verrous](../README.md#travailler-en-parallèle) avec D-87 et les autres travaux de dépendances. Repartir de la tête actualisée de `develop`, relever les PR en cours et refaire les quatre audits. Si un arbre est déjà corrigé, consigner la preuve et le laisser intact.
2. Sur chaque arbre encore concerné, viser la plus petite modification compatible vers une version stable de la série 11 corrigée, à partir de 11.0.25. Vérifier les contraintes des parents et justifier chaque dépendance transitive modifiée. Les PR [#506](https://github.com/Lulu300/carta-cocktail/pull/506) et [#507](https://github.com/Lulu300/carta-cocktail/pull/507) proposaient le 30 décembre 2026 la version 11.0.31 sur `main`, avec deux sous-dépendances à actualiser pour cette version (`@isaacs/nonrecursive-glob-match` 1.1.14 et `brace-expansion` 5.1.6).
3. Comparer les résolutions et les contrôles ci-dessous avant et après. Consigner au Journal les SHA, les versions, les écarts et les résultats. Si les deux verrous sont déjà corrigés, éviter une PR de dépendances vide.

## Critères d'acceptation

- [x] Les deux audits par paquet ne signalent plus GHSA-p9q2-3w37-w9wr, GHSA-49wm-jrhm-7jr8 ni GHSA-2mvf-44v5-7m6v et ne révèlent aucune nouvelle alerte. Tout autre avis est consigné séparément.
- [x] Chaque paquet conserve une seule copie 11.x corrigée, sans dépendance invalide. La copie 5.1.9 du client, les manifestes, les surcharges et les résolutions sans rapport sont inchangés.
- [x] L’installation verrouillée et les contrôles des deux paquets passent. L’image serveur conserve la résolution corrigée après élagage. L’export ZIP et la restauration sur copie préservent les données et les photos.
- [x] Le précache public reste complet et sans code d’administration. Le chargement initial reste dans la limite de 140 000 octets gzip.

## Tests à ajouter ou adapter

- Dans chaque paquet sous Node 26, comparer `npm audit --package-lock-only --ignore-scripts --json` puis `npm audit --package-lock-only --ignore-scripts --omit=dev --json`. Après `npm ci`, vérifier `npm ls minimatch --all`, les parents, le lint et la liste des fichiers analysés, le format, les types, les tests et la construction.
- Uniquement sur des copies jetables de la base de test et des photos de test, rejouer `backend/src/routes/backup.test.ts` avec les originaux JPEG et WebP et leurs variantes. Contrôler `prod-deps` après les coupes de [D-30](D-30-backend-image-runtime-deps.md) et l’export par l’API du conteneur. Rejouer `e2e/tests/backup.spec.ts` via le [lanceur isolé](../../../scripts/test-stack/README.md), vérifier le WebP restauré à l’octet près et la réponse 404 pour le remplacement.
- Dans `frontend`, lancer `npm run build -- --sourcemap hidden` comme en CI, puis comparer `dist/sw.js` et la liste des fichiers précachés. Exécuter `node ../.github/scripts/bundle-budget.mjs dist 140` et relever la taille gzip exacte, les ressources initiales, les polices latines et les exclusions.
- Dans le dépôt, lancer `node scripts/workflow/verify.mjs B-30 --targeted` puis `node scripts/workflow/verify.mjs B-30 --full --json` sur le commit final propre. Garder les rapports hors du dépôt.

## Points d'attention

[D-87](D-87-frontend-msw.md) partage le verrou frontend. Attendre que ce verrou soit libre et préserver le lot MSW s’il est intégré entre-temps. Ne copier aucun verrou de `main`. Ne pas mélanger le correctif avec le retrait des surcharges suivi par [B-22](B-22-deps-minimatch-overrides-removal.md). Éviter la déduplication globale, les modifications manuelles du verrou et les corrections forcées. Conserver les seuils de CI. Aucune intervention sur `main`, les PR Dependabot, les alertes ou des données réelles.

## Journal

- 2026-12-30 — Sur `6888be57340af791b733588adf2a8c4d8abbfa00`, les audits avec puis sans les dépendances de développement renvoient les codes 1 et 1 au backend, 1 et 0 au frontend. Le seul avis est celui de minimatch. Le delta D-87 à `7fc79134` ne change aucune des trois copies. Fiche préparatoire, aucun verrou modifié.
- 2026-12-31 — Départ sur `ddcabbc6b955f08dcc87cd7451baa488ea4a990e` après D-87 (#509). Les PR ouvertes sur `develop` (#362 à #364) laissent les deux verrous libres. Les PR #416, #506 et #507 visent `main`. Les audits regroupent désormais trois avis sur 11.0.10, dont deux de gravité faible, [GHSA-49wm-jrhm-7jr8](https://github.com/advisories/GHSA-49wm-jrhm-7jr8) et [GHSA-2mvf-44v5-7m6v](https://github.com/advisories/GHSA-2mvf-44v5-7m6v). Extension de `touches` à [B-31](B-31-frontend-glob-workbox.md) pour suivre séparément les avis déjà présents sur glob et leurs remontées via Workbox, sans modifier cette chaîne.

### 31 décembre 2026 — Comparaison avec le correctif `aaea338cab4311aebd35a37b5d9a057bed6aa7e9`

Avec Node 26.15.0 et npm 11.21.3, `npm update minimatch --package-lock-only --ignore-scripts --no-audit --no-fund` modifie trois entrées par verrou. Minimatch 11.0.31 exige `brace-expansion ^5.1.6` et `@isaacs/nonrecursive-glob-match ^1.1.14`. Les versions 5.0.12 et 1.1.0 passent donc à 5.1.6 et 1.1.14. La plage `balanced-match ^4.0.2` admet toujours 4.0.4. Les manifestes, les surcharges, MSW 3.0.13 et la branche de `filelist` en 5.1.9 restent intacts.

| Audit du verrou | Entrées modérées avant → après | Code avant → après |
|---|---|---|
| Backend avec développement | 1 → 0 | 1 → 0 |
| Backend sans développement | 1 → 0 | 1 → 0 |
| Frontend avec développement | 4 → 3 | 1 → 1 |
| Frontend sans développement | 0 → 0 | 0 → 0 |

Les trois avis minimatch disparaissent sans nouvelle alerte. Les entrées de glob 14.0.6, workbox-build 7.4.1 et vite-plugin-pwa 2.0.0 restent identiques. Avant et après, les installations verrouillées, `npm ls --all`, le format, le lint, les types et les constructions passent. ESLint analyse les mêmes 270 fichiers serveur et 523 fichiers client. Les quatre parents de la copie 11 de chaque paquet admettent 11.0.31 via `^11.0.5` ou `^11.0.1`, en tenant compte de la surcharge de `readdir-glob`.

Après élagage de `prod-deps` sur Linux amd64 et arm64, la résolution depuis `archiver` 8.0.0 puis `readdir-glob` 3.0.0 passe de 11.0.10 à 11.0.31 dans le dossier prévu par le verrou. Sous Node 26.13.1, le témoin CommonJS et l’import ESM aboutissent désormais tous deux à `dist/esm/index.min.js`. Les 528 tests de `backup.test.ts` passent avant et après sur base et photos jetables, dont la restauration des originaux JPEG et WebP à l’octet près et la régénération des six variantes.

Le fichier `sw.js`, les 20 URL uniques, leurs révisions et leurs contenus sont identiques. Le graphe public comprend six scripts initiaux (138 587 octets gzip sur 140 000), une feuille de style et trois scripts d’enregistrement. S’y ajoutent trois polices latines, quatre icônes, l’index, le manifeste et le script de thème. Les contrôles des exclusions et des règles CSS passent. Sur 411 fichiers, seule la carte `sw.js.map`, hors précache, change d’empreinte. Deux constructions du correctif y donnent des chemins temporaires Workbox différents.

### 31 décembre 2026 — Vérification ciblée et clôture dans la [PR #510](https://github.com/Lulu300/carta-cocktail/pull/510)

Sur `33cd858c852d6ea04b3e1da84b773f11adb21c11` propre contre `ddcabbc6b955f08dcc87cd7451baa488ea4a990e`, les 29 commandes du ciblé passent sans chemin hors périmètre. Les 558 tests Node, 3 658 tests backend et 3 367 tests frontend avec deux workers réussissent. Six cas du serveur exigent un volume sensible à la casse et sont ignorés localement.

Les deux passages Smoke vérifient un export authentifié en HTTP 200, de type ZIP et non vide. Sur pile isolée, `backup.spec.ts` réimporte le même ZIP après ajout d’un cocktail et remplacement de la photo. L’ancienne session reçoit un 401, l’ajout disparaît, le nom et le chemin d’origine reviennent et le WebP servi retrouve ses octets initiaux. L’URL du remplacement renvoie 404.

Les 88 exécutions Playwright réussissent. Les profils principal, menus, public et Pixel 7 comptent 467, 206, 345 et 344 départs, dont neuf connexions au total et quatre GET sans réponse amont après transmission d’octets par nginx. Aucun 429 réel ni départ hors fenêtre. Il reste au moins 133 places sur 600 par pile. La PR porte les résultats du complet, des couvertures et de la CI sur le dernier commit.
