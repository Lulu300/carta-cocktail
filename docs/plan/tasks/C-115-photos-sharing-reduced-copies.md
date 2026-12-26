---
id: C-115
title: "Diagnostiquer les photos différentes qui partagent les mêmes copies réduites"
phase: C
lane: backend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [C-110]
touches: [docs/plan/tasks/C-115-photos-sharing-reduced-copies.md]
sources: []
branch:
pr:
---

## Contexte

Le nom des copies réduites vient du nom de la photo sans son extension (`derivedVariantNames`). Deux photos référencées de même radical ont donc les mêmes copies : `photo.jpg` et `photo.webp` partout, `A.jpg` et `a.png` sur un volume insensible à la casse.

[C-106](C-106-restore-root-photo-variants.md), [C-107](C-107-nested-namesake-regenerable-variant.md) et [C-110](C-110-root-case-variant-other-copies.md) protègent ces copies à la restauration. Aucune fiche ne suit le fait qu’elles montrent la mauvaise image.

## Problème constaté

**Prouvé par une sonde du 2026-12-26**, pendant C-110, avec une photo rouge et une photo bleue synthétiques, sur un APFS insensible à la casse et sur un APFS sensible. `photo.jpg` et `photo.webp` se comportent de même sur les deux. `A.jpg` et `a.png` ne partagent leurs copies que sur le volume insensible.

- Le rattrapage ne fait qu’un jeu de copies, celui de la première photo dans l’ordre de lecture de la base. Les noms des copies `-480.webp` et `-og.jpg` de l’autre photo désignent alors la mauvaise image.
- Un export suivi d’une restauration garde ces copies telles quelles.
- `removeImageFile` d’une des deux photos supprime les copies communes. Le rattrapage suivant refait celles de la photo restante.
- Si une photo référencée porte le nom d’une copie d’une autre (`old.jpg` et `old-480.webp`), `removeImageFile('old.jpg')` **supprime la photo principale de l’autre recette**, sur les deux volumes. Avec `OLD-480.WEBP`, seulement sur le volume insensible.

**Déduit de la lecture du code, non exécuté.**

- La carte affiche la mauvaise miniature : le frontend construit les mêmes noms dans `srcset`. Aucun navigateur n’a été lancé.
- La suppression d’une recette et le remplacement de sa photo passent par `removeImageFile`, donc ont ces effets. Les routes n’ont pas été appelées.
- L’application n’a jamais produit de tels noms en pratique. La première version écrivait `<horodatage>-<aléa>.<extension>`, puis les envois ont reçu un UUID. Il faut une base ou des fichiers modifiés à la main, ou une coïncidence très improbable.

Aucune installation réelle n’a été examinée : la fréquence est inconnue.

## Ce qu'il faut faire

Un diagnostic, sans changer le comportement :

- reproduire les effets déduits, par les routes et dans un navigateur ;
- comparer les réponses possibles, par exemple un avertissement au démarrage, ou épargner à la suppression un fichier encore référencé ;
- proposer une suite au propriétaire, ou conclure que le [remède du guide](../../operations.md#deux-photos-pour-une-même-copie-réduite) suffit.

## Critères d'acceptation

- [ ] Chaque effet déduit est reproduit ou écarté, avec la commande et le résultat.
- [ ] Une recommandation chiffrée est au Journal, avec la question à poser au propriétaire si elle change le produit.
- [ ] Aucune règle de refus, migration ni modification de photo n’est ajoutée par cette fiche.

## Tests à ajouter ou adapter

Aucun test permanent pour le diagnostic. Une correction retenue aura sa propre fiche et ses tests.

## Points d'attention

- Données synthétiques seulement.
- Refuser ces archives à la restauration empêcherait une instance de reprendre son propre export : C-110 l’a écarté.
- Traiter à part la perte d’une photo principale, plus grave qu’une miniature fausse.

## Journal

### 2026-12-26 · Découverte pendant C-110

Fiche ouverte à la demande du coordinateur après la relecture intermédiaire. Sonde temporaire retirée du worktree. Aucun code écrit.
