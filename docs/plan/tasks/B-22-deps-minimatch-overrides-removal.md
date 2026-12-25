---
id: B-22
title: "Retirer les surcharges minimatch (backend et frontend) quand leurs parents acceptent minimatch 11"
phase: B
lane: deps
criticite: basse
effort: S
status: blocked
owner: agent
depends_on: [B-20, B-21, B-23]
touches: [backend/package.json, backend/package-lock.json, frontend/package.json, frontend/package-lock.json]
sources: []
branch:
pr:
---

## Décisions validées

- 2026-11-12, humain : la surcharge `minimatch` de l'outillage de dev du frontend (B-21) se suit ici (« dans les deux cas, étendre B-22 au frontend »). Puis, à la question de la relecture de la PR #170 sur le `minimatch` de dev du backend : « Task run in this batch » (B-23, même surcharge ciblée qu'au frontend, suivie ici aussi).

## Contexte

L'avis `moderate` GHSA-g3hv-75wg-m249 touche `minimatch` 7.0.0 à 11.0.0 ; le correctif est en 11.0.1. Trois groupes de surcharges `"minimatch": "^11.0.1"` le corrigent :

- backend, production : `"readdir-glob"` (B-20, PR #164), sur le chemin `archiver` → `readdir-glob` → `minimatch` ;
- backend, dev : `"eslint"`, `"@eslint/config-array"`, `"@typescript-eslint/typescript-estree"` (B-23, PR #172) ;
- frontend, dev : les trois mêmes (B-21, PR #170).

Au 2026-11-12 :

- `archiver` 8.0.0, dernière version publiée, demande `readdir-glob ^3.0.0` ; `readdir-glob` 3.0.0 demande `minimatch ^10.2.2` ; `readdir-glob` 4.0.0 (2026-11-09) demande `minimatch ^11.0.1`, avec un `dist/` identique à celui de 3.0.0 ;
- les dernières versions des parents de dev demandent toujours `^10` : `eslint` 10.14.0 (`^10.2.6`), `@eslint/config-array` 0.23.5 (`^10.2.4`), `@typescript-eslint/typescript-estree` 8.72.2 (`^10.2.2`) ;
- depuis B-23, `backend/package-lock.json` n'a plus d'entrée `node_modules/readdir-glob/node_modules/minimatch` : `minimatch` 11.0.8 est une seule entrée `node_modules/minimatch`, de production, partagée par `readdir-glob` et l'outillage de dev. Au frontend, `node_modules/minimatch` 11.0.8 est de dev.

B-16 a suivi de la même façon le retrait des surcharges posées par B-11.

## Problème constaté

- Une surcharge reste active après les montées de version : si un futur parent demande `minimatch` 12, la surcharge lui impose 11 sans le dire. Dependabot n'ouvre pas de mise à jour de version npm tant que D-21 n'est pas faite.
- Le masquage relevé par la relecture de la PR #164 (après le retrait de la surcharge `readdir-glob`, entrée imbriquée 11.0.8 gardée `invalid`, audit muet) ne se reproduit plus depuis B-23. Relecture de la PR #172, sur des copies du lockfile : tout retrait prématuré fait revenir un `minimatch` 10.2.6 imbriqué, et `npm audit` signale de nouveau GHSA-g3hv-75wg-m249. Ces avis sont `moderate` : l'étape d'audit de la CI (`npm audit --omit=dev --audit-level=high`) reste verte. Seul le contrôle `npm audit` à la main le montre.

## Ce qu'il faut faire

1. Conditions, chacune vérifiée seule ; une entrée dont le parent demande encore `^10` reste en place :
   - `readdir-glob` (backend) : une version stable d'`archiver` dépend de `readdir-glob` ≥ 4, ou une version de `readdir-glob` compatible avec la borne d'`archiver` dépend de `minimatch` ≥ 11.0.1 (`npm view archiver version dependencies`, `npm view readdir-glob version dependencies`) ;
   - `eslint`, `@eslint/config-array`, `@typescript-eslint/typescript-estree` (backend et frontend) : une version stable du parent, dans la plage installée ou après sa montée, déclare `minimatch` ≥ 11.0.1 (`npm view <paquet> dependencies.minimatch`).

   Si aucune condition n’est remplie, consigner le résultat au Journal et laisser la veille en `blocked`.
2. Sur une copie du paquet : monter le parent si besoin, retirer de `overrides` l'entrée ou les entrées dont la condition est remplie (le bloc entier s'il devient vide), puis `npm install`. Ne supprimer aucune entrée du lockfile à la main, ne pas lancer de `npm dedupe` nu ni de `npm audit fix --force`. Condition remplie : `node_modules/minimatch` 11.x reste la seule entrée `minimatch`, et le lockfile ne change pas au-delà de la montée du parent. Un `minimatch` 10.x imbriqué qui apparaît veut dire que la condition n'est pas remplie : remettre l'entrée. Au frontend, `--package-lock-only` ajoute des entrées `@tailwindcss/oxide-wasm32-wasi/node_modules/*` (bruit de npm 11.9) : ne pas les garder.
3. Contrôles : `npm ls minimatch` (une seule version 11.x, aucun `invalid`), `npm audit` **et** `npm audit --omit=dev` à 0, puis `npm ci`, lint (même liste de fichiers), `tsc` (`npx tsc --noEmit` au backend, `npx tsc -b` au frontend), `npm test`, build (et budget du bundle au frontend). Si l'entrée `readdir-glob` est retirée ou si `node_modules/minimatch` du backend change (entrée de production partagée avec l'outillage de dev depuis B-23) : image backend (`prod-deps`, coupes D-30 de `backend/docker/prune-unused-deps.mjs`, un seul `minimatch` dans `/app/node_modules`) et export de sauvegarde par l'API dans le conteneur. Lire les notes de version d'un parent monté.
4. Refaire dans le dépôt avec le même lockfile que sur la copie. Repasser en `blocked` si les surcharges restantes attendent leurs parents et les énumérer au Journal.

## Critères d'acceptation

- [ ] `backend/package.json` et `frontend/package.json` n'ont plus de surcharge `minimatch`.
- [ ] `npm ls minimatch` : une seule version 11.x par paquet, aucun `invalid` ; `npm audit` et `npm audit --omit=dev` à 0 dans les deux paquets.
- [ ] `npm ci`, `tsc`, lint, build et `npm test` passent dans les paquets modifiés ; jobs « Docker build (backend) » et Smoke verts.

## Tests à ajouter ou adapter

Aucun si aucune ligne de code ne change :

- `backup.test.ts` passe par `archiver` pour l'export ZIP. La relecture de la PR #164 a montré qu'un `minimatch` sans export `Minimatch` fait échouer ce fichier dès l'import d'`archiver` ; aucun test ne construit de motif, car `backup.ts` appelle `archive.directory()` sans motif.
- Le lint passe par `eslint` et `@eslint/config-array`. Les relectures des PR #170 et #172 ont comparé la liste des fichiers analysés et des sondes (dossiers ignorés, dossier pointé, chemin profond) avec `minimatch` 10.2.6 puis 11.0.8 : refaire cette comparaison si un parent change de version majeure de `minimatch`.

## Points d'attention

- Ne remettre la fiche en `todo` qu’après vérification d’au moins une condition externe.
- Les entrées se retirent une par une, selon leur parent : le frontend et le backend dev n'attendent pas `archiver`.
- D-21 ne dépend pas de B-22. La veille ne bloque pas Dependabot.
- Une seule tâche à la fois sur chaque `package-lock.json`.
- Ne pas passer sur une pré-version d'un parent pour retirer une surcharge.
- Pas de `npm audit fix --force` (il propose de descendre `archiver` en 7.0.1 au backend, `eslint` en 9.39.5 au frontend) ; ne pas baisser le seuil de l'audit dans `ci.yml`.

## Journal

- 2026-11-12 : tâche créée par la PR docs de suivi du lot D-35/E-18/B-20/C-12 à partir de la relecture de la PR #164 (B-20). Condition de retrait et entrée de lockfile vérifiées sur `develop` (9799168) : surcharge présente, `archiver` 8.0.0 → `readdir-glob ^3.0.0`, `readdir-glob` 3.0.0 → `minimatch ^10.2.2`, entrée imbriquée `minimatch` 11.0.8 ; sur le registre, `archiver` 8.0.0 et `readdir-glob` 4.0.0 sont toujours les dernières versions.
- 2026-11-12 : étendue au backend dev (B-23, PR #172) et au frontend (B-21, PR #170), par la PR docs de suivi du lot C-47/C-48/B-21/C-46, d'après les relectures des PR #170 et #172 (texte proposé par la seconde). L'entrée imbriquée `readdir-glob/node_modules/minimatch` n'existe plus ; retraits prématurés simulés sur des copies : l'avis revient toujours dans `npm audit` (`moderate`, sous le seuil de la CI). Revérifié sur `develop` (923c4ed), Node 24.14.0, npm 11.9.0, copies avec `npm install --package-lock-only` : sans les trois entrées de dev, trois `minimatch` 10.2.6 imbriqués et `npm audit` à 10 `moderate` dans chaque paquet, `--omit=dev` à 0 (6 entrées `oxide-wasm32-wasi` ajoutées au frontend) ; sans l'entrée `readdir-glob`, `node_modules/readdir-glob/node_modules/minimatch` 10.2.6 de production et `--omit=dev` à 3 `moderate` ; dans tous les cas `npm audit --omit=dev --audit-level=high` sort en 0. Les cas « condition remplie » (parents simulés qui déclarent `^11`) n'ont pas été rejoués : ils viennent de la relecture de la PR #172. La procédure par `npm dedupe` notée dans le Journal de B-21 est remplacée : la relecture de la PR #170 a montré qu'un `npm dedupe` nu fait aussi monter des paquets sans rapport. Titre et fichier renommés (`B-22-deps-readdir-glob-override-removal.md` → `B-22-deps-minimatch-overrides-removal.md`) : la branche proposée par `build.mjs` suit le nom du fichier. Étape 3 : l'image backend se contrôle aussi quand `node_modules/minimatch` du backend change, même si l'entrée `readdir-glob` reste (relecture de la PR #173, point 2).
- 2026-11-24 : B-24 ajoute au même bloc `overrides` du backend une surcharge d'un autre paquet, `"@prisma/config": { "effect": "^3.22.1" }` (GHSA-7589-6fvf-x4pw, `high`). Même règle de retrait que les entrées `minimatch` : dès qu'une version **stable** de Prisma déclare `effect` ≥ 3.22.1 (`npm view prisma dist-tags` pour trouver la stable, puis `npm view @prisma/config@<version> dependencies.effect`), monter Prisma, retirer l'entrée, `npm install`, puis `npm ls effect` (une seule version ≥ 3.22.1, aucun `invalid`) et `npm audit --omit=dev --audit-level=high` à 0. Condition et contrôles détaillés dans B-24, « Points d'attention ». L'entrée se retire seule, sans attendre les parents de `minimatch`.
- 2026-11-24 : PR #215, retrait partiel. Conditions de l'étape 1 revérifiées sur le registre : `eslint` 10.15.0 (2026-11-13) déclare `minimatch ^11.0.5`, `@eslint/config-array` 0.23.6 (même jour, demandé par `eslint` 10.15.0) `^11.0.5`, `@typescript-eslint/typescript-estree` 8.73.0 puis 8.74.0 `^11.0.1` ; `archiver` 8.0.0 reste la dernière version et demande `readdir-glob ^3.0.0`, dont la 3.0.0 déclare toujours `minimatch ^10.2.2`. Les trois entrées de dev sont retirées au backend et au frontend (le bloc `overrides` du frontend disparaît) ; `eslint` passe de `^10.12.0` à `^10.15.0` et `typescript-eslint` de `^8.71.1` à `^8.74.0` dans les deux paquets, notes de version lues (eslint 10.13.0 à 10.15.0, `@eslint/config-array` 0.23.6, typescript-eslint 8.71.2 à 8.74.0). Lockfile du dépôt identique à celui de la copie (au frontend, hors les 6 entrées `oxide-wasm32-wasi` de `--package-lock-only`) : 14 entrées changées au backend, 15 au frontend, toutes de dev ; `node_modules/minimatch` 11.0.8 inchangé, entrées de production inchangées (325 et 34), donc image backend et export non rejoués. `npm ls minimatch` : un seul 11.0.8 par paquet, aucun `invalid` ; `npm audit` et `--omit=dev` à 0 dans les deux paquets ; `npm ci`, lint, `tsc`, build et tests (backend 1439, frontend 1235) passent ; liste des fichiers analysés par le lint (145 et 315) et sondes (`dist/`, `coverage/`, `src/generated/`, dossier pointé commençant par un point, chemin profond, `.js` à la racine) identiques avant et après ; budget du bundle 135,73 kB. Reste l'entrée `"readdir-glob": { "minimatch": "^11.0.1" }` du backend : tâche laissée en `todo`, à reprendre quand une version stable d'`archiver` acceptera `readdir-glob` 4 (ou qu'une 3.x déclarera `minimatch` ≥ 11.0.1). La surcharge `@prisma/config` → `effect` (B-24) n'est pas touchée.
- 2026-11-26 : conditions de l'étape 1 revérifiées sur le registre et sur `develop` (10baf9c). Seule l'entrée `"readdir-glob": { "minimatch": "^11.0.1" }` du backend reste dans `overrides` (le frontend n'en a plus) ; `archiver` 8.0.0 (dernière version stable, aucune publiée depuis) demande toujours `readdir-glob ^3.0.0`, et `readdir-glob` 3.0.0 déclare toujours `minimatch ^10.2.2` (4.0.0, `^11.0.1`, est hors de la borne d'`archiver`). Condition non remplie : aucun fichier de dépendance modifié, tâche laissée en `todo`. La surcharge `@prisma/config` → `effect` (B-24) n'est pas concernée.
- 2026-11-27 : alerte Dependabot n°20 (GHSA-g3hv-75wg-m249) sur `frontend/package-lock.json`, en dev : `node_modules/glob/node_modules/minimatch` 10.2.6, tiré par `vite-plugin-pwa` 2.0.0 → `workbox-build` 7.4.1 → `glob` 11.1.0 (`minimatch ^10.1.1`). Aucun parent à monter : `vite-plugin-pwa` et `workbox-build` 7.4.1 sont les dernières versions, `workbox-build` demande `glob ^11.0.1`, et aucune `glob` 11.x ou 12.x ne déclare `minimatch` 11 (la 14.0.4 à 14.0.6 le fait, `^11.0.5`). Une surcharge de `minimatch` sous `glob` 11.1.0 a été essayée et écartée : `glob` 11.1.0 avec `minimatch` 11 ne trouve plus aucun fichier, le précache du service worker tombe de 24 à 7 entrées (le budget du bundle de la CI l'a vu, pas les tests). Surcharge retenue, ciblée sur le seul parent : `"overrides": { "workbox-build": { "glob": "^14.0.6" } }` au frontend (même forme que `readdir-glob` au backend, pas globale). Précache à 24 entrées, `glob` 14.0.6 sans `foreground-child`, `jackspeak`, `@isaacs/cliui` ni `package-json-from-dist`, `minimatch` 11.0.8 déjà présent partagé ; `minimatch` 5.1.9 de `filelist`, hors de la plage touchée, n'est pas concerné. `npm audit` et `--omit=dev` à 0 (l'avis `glob` GHSA-3g3m-2fjr-6pw4, qui visait `glob` ≤ 14.0.1, disparaît aussi). La surcharge se retire quand `workbox-build` demandera `glob` ≥ 14.0.4. Statut inchangé.
- 2026-12-13 · Veille bloquée après lecture du registre npm. `archiver` 8.0.0 demande encore `readdir-glob` 3.x, dont la 3.0.0 demande `minimatch` 10. `workbox-build` 7.4.1 demande `glob` 11. Reprendre dès qu’un de ces parents stables accepte respectivement `readdir-glob` 4 ou une 3.x avec `minimatch` ≥ 11.0.1, ou `glob` ≥ 14.0.4. Suivre séparément la condition de B-24 (`@prisma/config` 7.10.1 demande encore `effect` 3.20.0). La mise à jour corrective B-26 reste indépendante.
