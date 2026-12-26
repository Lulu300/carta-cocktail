---
id: C-117
title: "Ne jamais supprimer une photo principale encore référencée par une autre recette"
phase: C
lane: backend
criticite: haute
effort: M
status: todo
owner: agent
depends_on: [C-110]
touches: [backend/src/services/cocktail/cocktailImage.ts, backend/src/services/cocktail/cocktailImage.test.ts, backend/src/services/cocktail/cocktailService.ts, backend/src/routes/cocktails.test.ts, docs/operations.md, docs/agents/backend.md]
sources: []
branch:
pr:
---

## Contexte

Supprimer une recette ou remplacer sa photo appelle `removeImageFile` ([cocktailImage.ts](../../../backend/src/services/cocktail/cocktailImage.ts)). Cette fonction supprime la photo et les trois fichiers qui portent le nom de ses copies (`derivedVariantNames`). Elle ne regarde pas si une autre recette référence l’un d’eux.

**Règle à garantir : ne pas perdre de données.** Un fichier encore référencé par une recette n’est jamais supprimé.

Les noms que l’application écrit sont uniques : horodatage et nombre aléatoire dans la première version, UUID ensuite. La collision suppose une base ou des fichiers modifiés à la main, ou une coïncidence très improbable. La gravité tient à la perte, pas à la fréquence, qui est inconnue.

## Problème constaté

**Prouvé par une sonde du 2026-12-26**, pendant [C-110](C-110-root-case-variant-other-copies.md), en appelant directement `removeImageFile('old.jpg')` avec des images synthétiques et deux recettes en base :

| Photo principale de l’autre recette | APFS insensible à la casse | APFS sensible |
| --- | --- | --- |
| `old-480.webp` | supprimée | supprimée |
| `OLD-480.WEBP` | supprimée | conservée |

**Établi par lecture, à reproduire par les routes.**

- `DELETE /api/cocktails/:id` passe par `removeCocktail`, puis `removeImageFile`.
- `POST /api/cocktails/:id/image` passe par `setImage`, puis `removeImageFile` sur l’ancienne photo.
- Les suffixes `-960.webp` et `-og.jpg` suivent le même chemin que `-480.webp`. La sonde n’a essayé que ce dernier.
- Deux recettes qui référencent le même `imagePath` : la suppression de l’une retire la photo de l’autre.
- L’export suivant devrait être refusé pour photo manquante ([C-70](C-70-backup-photo-integrity.md)). L’instance n’aurait alors plus de sauvegarde possible avant réparation.

**Inconnu.** Aucune installation réelle n’a été examinée. L’effet d’une suppression et d’un remplacement simultanés n’a pas été étudié.

## Ce qu'il faut faire

1. **Reproduire d’abord par les deux routes**, avant tout correctif, et consigner les réponses HTTP et les octets restants.
2. Avant de supprimer un fichier, vérifier qu’aucune recette restante ne le référence. La vérification porte sur la photo et sur chacune de ses copies, et suit les règles du volume : deux noms qu’il confond désignent le même fichier.
3. **Dans le doute, conserver.** Si la vérification échoue (base ou volume), ne supprimer aucun fichier et le journaliser. Un fichier en trop se retire plus tard avec la commande des photos orphelines ([C-100](C-100-orphan-photo-cleanup.md)), une photo perdue ne se retrouve pas.
4. Continuer à supprimer les fichiers qui ne sont plus référencés par personne.
5. Mettre à jour l’avertissement de [docs/operations.md](../../operations.md#deux-photos-pour-une-même-copie-réduite) et la ligne de `docs/agents/backend.md`.

Le contrat des deux routes ne change pas : la recette est déjà supprimée ou modifiée quand les fichiers sont traités. **Si un arbitrage produit apparaît**, par exemple refuser l’opération, avertir l’administrateur ou choisir le sort d’une copie commune, passer la fiche en `blocked` et poser la question au propriétaire avant tout changement de contrat.

## Critères d'acceptation

- [ ] La perte est reproduite par les deux routes avant correctif, avec les preuves au Journal.
- [ ] Après suppression ou remplacement, toute photo principale encore référencée garde ses octets et sa référence, pour les trois suffixes et sur les deux types de volumes.
- [ ] Une photo référencée par deux recettes reste en place tant que l’une d’elles l’utilise, et disparaît avec la dernière.
- [ ] Si la vérification des références échoue, aucun fichier n’est supprimé, la réponse de la route ne change pas et l’échec est journalisé.
- [ ] Les fichiers que plus aucune recette n’utilise sont toujours supprimés, y compris dans le cas ordinaire sans collision.
- [ ] Un export suivi d’une restauration réussit après chaque opération, avec les octets des photos restantes.
- [ ] Aucune règle de refus à la restauration, aucune migration.

## Tests à ajouter ou adapter

Dans [cocktails.test.ts](../../../backend/src/routes/cocktails.test.ts), par les routes, sur un volume insensible à la casse et sur un volume sensible. Chaque cas vaut pour les **deux opérations**, suppression et remplacement.

**Photos envoyées par l’application**, sans intervention dans la base :

- sans collision, la photo et ses trois copies disparaissent, celles des autres recettes gardent leurs octets.

**Base modifiée à la main**, dans un groupe de tests séparé qui écrit `imagePath` avec Prisma :

- `old.jpg` avec une photo principale nommée `old-960.webp`, `old-480.webp` ou `old-og.jpg` ;
- les mêmes noms dans une autre casse : fichier commun sur le volume insensible, fichiers distincts sur le volume sensible ;
- l’ordre inverse, où la recette de `old-480.webp` est traitée en premier : `old.jpg` reste ;
- deux recettes avec le même `imagePath`, la première puis la seconde traitée ;
- deux photos de même radical, `photo.jpg` et `photo.webp` : aucune photo principale perdue ;
- vérification des références en échec, côté base puis côté volume.

Pour chaque cas, comparer les octets de la photo voisine et la valeur de sa référence, la liste exacte des fichiers restants, puis exporter et restaurer.

Le volume insensible peut être simulé comme dans [backup.test.ts](../../../backend/src/routes/backup.test.ts) (`foldSpelling`). Cette aide ne couvre pas `fs.promises.unlink`, que `removeImageFile` utilise : l’étendre ou essayer sur un vrai volume, et dire au Journal ce qui est mesuré ou simulé.

## Points d'attention

- **Concurrence.** Lire les références après la modification de la recette ne suffit pas si une autre requête modifie une recette entre la lecture et la suppression du fichier. L’étudier et consigner la garantie obtenue.
- **Comparaison des noms.** `photoReferences` ([photoInventory.ts](../../../backend/src/services/photoInventory.ts)) compare en minuscules, ce qui conserve par prudence sur un volume sensible mais ne couvre pas les formes Unicode. Ne pas créer de fichier à partir d’un nom lu en base : `safeUploadPath` reste le seul passage.
- **Copie commune.** La supprimer est sans perte si la photo restante permet de la refaire. La garder peut montrer l’image de la photo supprimée. Le sort de la miniature relève de [C-115](C-115-photos-sharing-reduced-copies.md), jamais au prix d’une photo principale.
- `setImage` retire aussi les fichiers d’un envoi qui échoue. Leur nom est un UUID neuf : ce nettoyage doit continuer.
- Données synthétiques seulement, aucun détail d’installation réelle dans la fiche ou la PR.

## Journal

### 2026-12-26 · Découverte pendant C-110

Fiche ouverte à la demande du coordinateur, séparée de C-115 parce qu’elle porte sur une perte de données. La sonde a été retirée du worktree. Aucun code écrit.
