---
id: B-30
title: "Corriger l’avis GHSA-p9q2-3w37-w9wr sur minimatch dans les deux verrous"
phase: B
lane: deps
criticite: moyenne
effort: S
status: todo
owner: agent
depends_on: []
touches: [backend/package-lock.json, frontend/package-lock.json]
sources: []
branch:
pr:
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

- [ ] Les deux audits par paquet ne signalent plus GHSA-p9q2-3w37-w9wr et ne révèlent aucune nouvelle alerte. Tout autre avis est consigné séparément.
- [ ] Chaque paquet conserve une seule copie 11.x corrigée, sans dépendance invalide. La copie 5.1.9 du client, les manifestes, les surcharges et les résolutions sans rapport sont inchangés.
- [ ] L’installation verrouillée et les contrôles des deux paquets passent. L’image serveur conserve la résolution corrigée après élagage. L’export ZIP et la restauration sur copie préservent les données et les photos.
- [ ] Le précache public reste complet et sans code d’administration. Le chargement initial reste dans la limite de 140 000 octets gzip.

## Tests à ajouter ou adapter

- Dans chaque paquet sous Node 26, comparer `npm audit --package-lock-only --ignore-scripts --json` puis `npm audit --package-lock-only --ignore-scripts --omit=dev --json`. Après `npm ci`, vérifier `npm ls minimatch --all`, les parents, le lint et la liste des fichiers analysés, le format, les types, les tests et la construction.
- Uniquement sur des copies jetables de la base de test et des photos de test, rejouer `backend/src/routes/backup.test.ts` avec les originaux JPEG et WebP et leurs variantes. Contrôler `prod-deps` après les coupes de [D-30](D-30-backend-image-runtime-deps.md) et l’export par l’API du conteneur. Rejouer `e2e/tests/backup.spec.ts` via le [lanceur isolé](../../../scripts/test-stack/README.md), vérifier le WebP restauré à l’octet près et la réponse 404 pour le remplacement.
- Dans `frontend`, lancer `npm run build -- --sourcemap hidden` comme en CI, puis comparer `dist/sw.js` et la liste des fichiers précachés. Exécuter `node ../.github/scripts/bundle-budget.mjs dist 140` et relever la taille gzip exacte, les ressources initiales, les polices latines et les exclusions.
- Dans le dépôt, lancer `node scripts/workflow/verify.mjs B-30 --targeted` puis `node scripts/workflow/verify.mjs B-30 --full --json` sur le commit final propre. Garder les rapports hors du dépôt.

## Points d'attention

[D-87](D-87-frontend-msw.md) partage le verrou frontend. Attendre que ce verrou soit libre et préserver le lot MSW s’il est intégré entre-temps. Ne copier aucun verrou de `main`. Ne pas mélanger le correctif avec le retrait des surcharges suivi par [B-22](B-22-deps-minimatch-overrides-removal.md). Éviter la déduplication globale, les modifications manuelles du verrou et les corrections forcées. Conserver les seuils de CI. Aucune intervention sur `main`, les PR Dependabot, les alertes ou des données réelles.

## Journal

- 2026-12-30 — Sur `6888be57340af791b733588adf2a8c4d8abbfa00`, les audits avec puis sans les dépendances de développement renvoient les codes 1 et 1 au backend, 1 et 0 au frontend. Le seul avis est celui de minimatch. Le delta D-87 à `7fc79134` ne change aucune des trois copies. Fiche préparatoire, aucun verrou modifié.
