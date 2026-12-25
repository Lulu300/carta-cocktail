---
id: C-107
title: "Empêcher un homonyme imbriqué de remplacer une variante photo régénérable à la restauration"
phase: C
lane: backend
criticite: basse
effort: M
status: todo
owner: agent
depends_on: [C-106]
touches: [backend/src/services/backupService.ts, backend/src/routes/backup.test.ts]
sources: []
branch:
pr:
---

## Contexte

Depuis [C-100](C-100-orphan-photo-cleanup.md), l’export omet les copies d’un original moderne lorsqu’il en est le seul propriétaire et qu’il se décode : la restauration les régénère. [C-106](C-106-restore-root-photo-variants.md) donne la priorité à la copie présente à la racine du ZIP sur ses homonymes des sous-dossiers. Quand le ZIP ne contient aucune copie à la racine, il conserve la règle précédente : la première entrée admissible est extraite à plat.

## Problème constaté

**Sonde du 2026-12-25**, sur le code de C-106, avec une base de test et des images synthétiques.

Conditions :

- un seul original moderne référencé, `U.webp` pour un UUID v4 `U`, lisible et envoyé par l’application ;
- ses copies à la racine, créées par ce même envoi ;
- un WebP de contenu différent, déposé à la main sous `uploads/sub/U-480.webp`.

Résultat d’un export suivi d’un import :

- le ZIP ne contient pas `uploads/U-480.webp`, mais contient `uploads/sub/U-480.webp` ;
- l’import répond HTTP 200 avec `skippedFiles = 0` ;
- `uploads/U-480.webp` reçoit les octets du fichier imbriqué, et non ceux de la copie d’origine ;
- après `backfillImageVariants`, ces octets sont toujours en place, car le rattrapage ne remplace aucun fichier existant.

Aucun message ne signale la substitution. D’après la lecture de `extractUploads`, le comportement existait avant C-106, qui ne modifie pas ce cas.

**Hypothèses à vérifier.**

- Les suffixes `-960.webp` et `-og.jpg` suivent le même chemin. Seul `-480.webp` a été reproduit.
- L’application n’écrit aucune photo dans un sous-dossier. Le cas demanderait donc un fichier déposé ou copié à la main.
- Aucune installation réelle n’a été examinée. La fréquence et l’intérêt de ces fichiers pour leur propriétaire sont inconnus.

## Ce qu'il faut faire

Traiter le cas où une copie peut être régénérée sans ambiguïté à partir d’un original moderne lisible, et où un homonyme imbriqué prendrait sa place faute de vraie copie dans le ZIP. La restauration ne doit plus substituer ce fichier en silence, et le contenu utile de l’archive doit rester récupérable.

La forme de la solution reste à choisir. Si elle impose d’abandonner, de déplacer ou de renommer un fichier de l’archive, ou de changer la réponse de l’API, demander d’abord la décision du propriétaire.

## Critères d'acceptation

- [ ] Dans les conditions de la sonde, la copie restaurée ou régénérée vient de l’original, pour les trois suffixes. Aucun fichier de l’archive n’est écarté ni substitué en silence.
- [ ] Quand l’original est illisible, incertain ou partagé, les copies et homonymes restent récupérables comme aujourd’hui.
- [ ] La priorité de la copie racine (C-106), les doublons ordinaires, le refus des liens et les anciens ZIP sans copies ne changent pas.
- [ ] Les trois plafonds de [C-69](C-69-backup-restore-limits.md) comptent toujours toutes les entrées. Les contrôles des originaux et la création exclusive de [C-70](C-70-backup-photo-integrity.md), l’isolation de la bascule de [C-97](C-97-restore-maintenance.md) et les protections de [C-100](C-100-orphan-photo-cleanup.md) sont conservés.

## Tests à ajouter ou adapter

Dans [backup.test.ts](../../../backend/src/routes/backup.test.ts), repartir des conditions de la sonde par un export réel puis un import. Comparer les octets après import et après rattrapage, la réponse et le compteur. Ajouter les trois suffixes, puis un original illisible, un original trop grand pour être vérifié et deux originaux partageant leurs copies.

## Points d'attention

La lisibilité d’un original est vérifiée à l’export. À la restauration, ne pas tenir une copie pour régénérable sans l’avoir vérifiée de nouveau : une archive peut avoir été modifiée ou venir d’une ancienne version. Un nom ressemblant à une copie ne prouve pas que le fichier en est une. Ne jamais écrire à partir d’un chemin de la base ni suivre un lien de l’archive. Travailler sur des données synthétiques isolées.

## Journal

### 2026-12-25 · Découverte pendant C-106

La sonde temporaire de la première phase de C-106 a reproduit le cas, puis a été retirée du worktree. Le coordinateur a décidé que C-106 garde le comportement actuel sans vraie copie à la racine et que ce cas fait l’objet de cette fiche. Aucun code écrit pour C-107.
