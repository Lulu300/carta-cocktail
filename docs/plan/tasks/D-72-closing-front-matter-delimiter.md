---
id: D-72
title: "Refuser une note de version dont l’en-tête YAML n’est pas fermé"
phase: D
lane: ci
criticite: basse
effort: S
status: done
owner: agent
depends_on: [D-64]
touches: [.github/scripts/release-notes.mjs, .github/scripts/release-notes.test.mjs]
sources: ["10-workflow.md §Outillage"]
branch: chore/D-72-closing-front-matter-delimiter
pr: 397
---

## Contexte

Une note `docs/releases/vX.Y.Z.md` commence par un en-tête YAML, ouvert et fermé par une ligne `---`. D-64 a mis sa validation en commun entre les PR et le tag, en gardant exactement les motifs de refus précédents. Le cas ci-dessous était déjà accepté avant D-64 et l’est resté.

## Problème constaté

La validation exige la ligne d’ouverture `---`, mais pas la ligne de fermeture. `yq --front-matter=extract` s’arrête à la première ligne qui commence par `---`, ou lit tout le fichier s’il n’y en a pas. Les deux lecteurs de la note cherchent, eux, la première ligne exactement égale à `---`.

- Dans `release.yml`, l’étape « Build the release body » écarte le texte rédigé (Summary, Changes, Required actions) jusqu’à cette ligne, ou en entier si elle manque. Les sections automatiques « Pull requests » et « Docker images » restent présentes.
- Dans `backend/src/services/upgradeNoticeService.ts`, `frontMatterOf` renvoie `null` sans cette ligne. Le guide intégré ignore la note et ses actions requises, avec un simple avertissement dans les journaux. `upgradeNoticeService.test.ts` couvre ce comportement (« whose front matter is not closed »).

Sonde du 22 décembre 2026 sur 57 notes temporaires, avec yq 4.55.1, la commande `awk` de `release.yml` et `loadReleaseNotes` avec `yaml` 2.9.1. L’étape du tag de `98101a43` et le script de D-64 donnent la même décision partout. « Clé-valeur » désigne un texte dont chaque ligne hors titres a la forme `Note: this release is safe.`. C’est du YAML valide. Un texte courant n’en est pas. Sans autre ligne `---` plus bas :

| Ligne de fermeture | Rien ou des titres ensuite | Clé-valeur ensuite | Texte courant ensuite | Texte rédigé et guide |
| --- | --- | --- | --- | --- |
| `---` exact | acceptée | acceptée | acceptée | texte conservé, note lue |
| absente | **acceptée** | **acceptée** | refusée (`yaml`) | texte perdu, note ignorée |
| `---` suivi d’une espace ou d’une tabulation | **acceptée** | **acceptée** | **acceptée** | texte perdu, note ignorée |
| `----` ou `--- # texte` | **acceptée** | **acceptée** | **acceptée** | texte perdu, note ignorée |
| `...` | **acceptée** | refusée (`version`, `breaking` et `required-actions`) | refusée (`breaking` et `required-actions`) | texte perdu, note ignorée |
| `---` précédé d’une espace | refusée (`yaml`) | refusée (`yaml`) | refusée (`yaml`) | sans objet |

L’espace en fin de ligne est le cas le plus discret. La note paraît correcte à la relecture et passe avec un texte ordinaire.

Un séparateur Markdown `---` plus bas dans le texte change le résultat, car la release et le guide le prennent pour la fermeture :

| Ligne de fermeture | Texte avant le séparateur | Tag | Release | Guide |
| --- | --- | --- | --- | --- |
| espace, tabulation, `----`, `--- # texte` | titres, clé-valeur ou texte courant | **acceptée** | seule la suite du séparateur reste | note ignorée, erreur YAML |
| absente ou `...` | titres seuls | **acceptée** | seule la suite du séparateur reste | note et actions lues |
| absente | clé-valeur | **acceptée** | seule la suite du séparateur reste | note et actions lues |
| `...` | clé-valeur | refusée | sans objet | sans objet |
| absente ou `...` | texte courant | refusée | sans objet | sans objet |

Les erreurs YAML relevées sont « Source contains multiple documents » (espace, tabulation, `--- # texte`) et « Implicit map keys need to be followed by map values » (`----`).

## Ce qu'il faut faire

1. Dans la validation commune, chercher après l’ouverture la première ligne qui commence par `---`. Refuser la note si elle manque ou si elle n’est pas exactement `---`, avec la règle `front-matter` et un message qui demande de fermer l’en-tête par cette ligne. C’est le découpage de yq. Un séparateur plus bas ne masque donc pas une fermeture mal écrite.
2. Garder un seul contrôle pour la PR et le tag, afin que l’erreur apparaisse dès la PR.

## Critères d'acceptation

- [x] Une note sans ligne `---` après l’ouverture, ou dont la première ligne commençant par `---` n’est pas exactement `---`, est refusée sur la PR et au tag, avec le fichier et la règle.
- [x] Les autres décisions de la validation ne changent pas. Les notes publiées restent valides et inchangées.

## Tests à ajouter ou adapter

Dans `release-notes.test.mjs`, avec `changed` et `tag` :

- refuser une fermeture absente ou écrite `...`, y compris une fermeture absente suivie d’un texte clé-valeur ;
- refuser `----`, `--- # texte` et `---` suivi d’une espace ou d’une tabulation, avec et sans séparateur `---` plus bas ;
- accepter une note bien fermée qui contient des commentaires YAML dans l’en-tête, et une autre avec un séparateur `---` dans le texte rédigé.

## Points d'attention

Ce changement ajoute volontairement un motif de refus au tag. Ne modifier aucune note publiée, ne poser aucun tag et ne pas toucher aux autres règles.

**Limite acceptée.** Deux cas suivis d’un séparateur `---` restent acceptés : des titres seuls sans fermeture (ou avec `...`), et un texte clé-valeur sans fermeture. Un titre Markdown `## Summary` est aussi un commentaire YAML, et `Note: this release is safe.` une clé YAML. L’en-tête est alors valide et bien fermé par le séparateur, et rien ne permet de distinguer ces cas de commentaires ou de clés voulus. Ne pas interdire les commentaires ou les clés inconnues, ni reconnaître du texte par heuristique. Le guide lit bien les actions, mais la release perd le texte placé avant le séparateur. À cet endroit, un texte qui n’est pas du YAML valide est déjà refusé, tout comme un texte clé-valeur après `...`.

## Journal

- 2026-12-22 · Fiche créée à partir d’un constat fait pendant D-64, qui devait garder les motifs de refus du tag à l’identique.
- 2026-12-22 · Tableaux établis sur les sorties réelles de la release et du guide, après la relecture de D-64. Une première sonde ne vérifiait que la présence de texte et d’un délimiteur. Pour un séparateur tardif, « kept » n’y garantissait pas la conservation de tout le texte, ni « read » une lecture YAML réussie.
- 2026-12-22 · Seconde relecture de D-64 : ajout du texte clé-valeur, accepté quand la fermeture manque, et des deux règles signalées après `...` suivi d’un texte courant. Sonde refaite sur 57 notes, sans différence entre l’ancienne étape du tag et le script. La règle proposée ne change pas.
- 2026-12-23 · Contrôle ajouté dans `validateNotes`, commun à `changed` et `tag`, avant la lecture par yq. La première ligne qui commence par `---` après l’ouverture doit être exactement `---`. Sinon, règle `front-matter` et message « Close the front matter with a line that is exactly --- ».
- 2026-12-23 · Même série de 100 cas temporaires avant et après, dans les deux modes, avec yq 4.55.1 : 37 notes mal fermées acceptées avant sont refusées, aucun écart inattendu. 8 notes sans fermeture étaient déjà refusées (`yaml`, `version`, `breaking` ou `required-actions`) et le sont maintenant sous `front-matter`, car yq n’est plus appelé. Un retour chariot reste signalé en premier (`line-endings`). Les cas de la limite acceptée restent acceptés. Les 20 notes publiées restent valides et inchangées.
- 2026-12-23 · Phase légère terminée, PR #397 en brouillon. Restent l’intégration de la dernière base, `--full` et la clôture de la fiche.
- 2026-12-23 · Relecture intermédiaire de `c56f22a3`, favorable sur le fond. Le corps de la PR décrit maintenant les cas acceptés avec un séparateur plus bas. Les premières sondes précèdent le commit du code : elles sont refaites sur le commit de clôture.
- 2026-12-23 · Fusion de `develop` (`110af1df`) sans conflit. `--targeted` réussi sur `71851814`, 142 tests de scripts sans cas ignoré avec yq 4.55.1, actionlint 1.7.12 et ShellCheck 0.12.0. Critères cochés. Le bilan de `--full` et la série des 100 cas sur le commit de clôture sont consignés dans la PR #397.
- 2026-12-23 · Limite : la série appelle le mode `tag` du script sur des fichiers temporaires. Le job `verify` de `release.yml` n’a pas été exécuté en réel, faute de tag. Le premier tag autorisé par l’humain le fera.
