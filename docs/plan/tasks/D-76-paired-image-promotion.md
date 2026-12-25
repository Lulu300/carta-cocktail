---
id: D-76
title: "Valider les deux images versionnées avant de déplacer les alias Docker"
phase: D
lane: ci
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [D-28]
touches: [.github/workflows/release.yml, .github/scripts/release-tags.mjs, .github/scripts/release-tags.test.mjs, .github/scripts/release-images.mjs, .github/scripts/release-images.test.mjs, README.md, docs/plan/README.md, docs/operations.md]
sources: ["14-audit.md §Q3", "14-audit.md §Accords"]
branch: chore/D-76-paired-image-promotion
pr: 423
---

## Contexte

Les deux services sont publiés par une matrice. Une installation peut suivre les alias de version mineure, majeure ou `latest`.

## Problème constaté

Chaque service peut déplacer ses alias avant le succès de l’autre. Cette asymétrie est possible à la lecture du workflow, sans incident stable établi.

## Ce qu'il faut faire

Publier les deux références versionnées puis relire et valider leurs empreintes, version, révision et plateformes amd64 et arm64. Faire dépendre la promotion des deux validations. Promouvoir les manifestes exacts sans reconstruction et contrôler le résultat avant annonce. Décrire le traitement d’une erreur partielle.

## Critères d'acceptation

- [x] Une construction, publication ou validation manquante ou en échec laisse tous les alias intacts.
- [x] Une préversion ne déplace aucun alias. Un correctif ancien respecte D-28. Une relance ne fait pas reculer une version supérieure.
- [x] L’annonce attend les deux services. Les attestations restent attachées et la procédure de reprise vérifie les empreintes des deux côtés.

## Tests à ajouter ou adapter

Simuler les deux ordres de fin, une architecture absente, une mauvaise révision, une publication concurrente, un échec au second déplacement et une relance. Vérifier dépendances des jobs, permissions et sélection des tags hors publication.

## Points d'attention

Deux registres de manifestes ne fournissent pas de transaction commune. Rendre visible la fenêtre résiduelle. Aucun tag réel pour tester, aucune réécriture de version publiée.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (Q3, Accords).
- 2026-12-25 — Phase 1 hors ligne, base `ea1d7287`. Les [essais des images](../../../.github/scripts/release-images.test.mjs) et du [classement des tags](../../../.github/scripts/release-tags.test.mjs) passent (32 tests sous Node 26). Le registre simulé vérifie notamment les deux ordres, la conservation de chaque index, le second déplacement en échec, la reprise et deux publications intercalées. Le [workflow](../../../.github/workflows/release.yml) passe actionlint avec ShellCheck. Le dry-run ciblé ne signale aucun écart de périmètre. Les contrôles réels restent à faire.
- 2026-12-25 — Complexité maximale de 10 dans les scripts et de 9 dans les tests, mesurée sur l’arbre syntaxique avec les décisions de `scripts/quality/inspect.mjs`. Le script de 196 lignes regroupe le client GHCR et les contrôles pour partager une seule lecture par empreinte. Les 335 lignes de tests comprennent le registre en mémoire, les arbres OCI à empreintes calculées et les contrôles du YAML. Le workflow passe de 321 à 431 lignes pour séparer les droits de publication et d’annonce et revérifier les deux images lors d’une relance. La [procédure de reprise](../../../README.md#recovering-a-release) décrit le décalage résiduel entre écritures et suppose que ce workflow est seul à publier.
- 2026-12-25 — [PR #423](https://github.com/Lulu300/carta-cocktail/pull/423). Vérification ciblée de `a1126f48` sur `ea1d7287` réussie, 444 tests dont 33 sur les images et les tags, aucun ignoré. Les contrôles supplémentaires couvrent la disparition ou le changement d’une version pendant une relance, une erreur 404 ambiguë et le passage des empreintes entre jobs. Le fichier de tests atteint 362 lignes et une complexité maximale de 10. Les simulations vérifient les empreintes des index, des manifestes, des configurations et des attestations ainsi que leurs sujets. Elles ne vérifient ni les signatures ni le démarrage des images. L’agrégation des sorties de matrice par Actions, le format émis par Buildx, les écritures conditionnelles de GHCR et l’annonce GitHub restent à observer lors d’une publication autorisée. Aucun changement de parcours ni action de mise à niveau.
