---
id: E-104
title: "Accorder la couleur d’une correspondance avec le choix déjà fait"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [C-86]
touches: [frontend/src/components/import/MatchStatus.tsx, frontend/src/components/import/ImportEntityRow.tsx, frontend/src/components/import/ImportEntityRow.test.tsx, frontend/src/components/import/entitySelection.ts]
sources: ["14-audit.md §Mesures"]
branch:
pr:
---

## Contexte

Constat fait sur les captures des essais navigateur de [C-86](C-86-moved-preference-reimport.md), à l’étape « Vérifier les ingrédients » de l’import d’une recette. Le code de ces couleurs existait avant C-86, qui ne le modifie pas. C-86 montre ce statut plus souvent, car chaque préférence en conflit est ambiguë et demande un choix.

[E-86](E-86-folded-row-required-choice.md) traite un autre défaut : une ligne repliée dont le choix devient obligatoire. Ici, le choix est fait et la ligne est dépliée.

## Problème constaté

**Observé dans Chromium 159 sur `3553c32d`, à 1280 px, en anglais et en français.** L’administrateur retire une préférence en conflit ou choisit une autre bouteille. Le bandeau passe au vert avec « Toutes les dépendances sont résolues » et Suivant devient actif. L’étiquette de la ligne passe de « Choix requis » à « Choix effectué », mais elle reste rouge, comme la pastille devant le nom. Les quatre captures de ces deux états le montrent. À 375 px, l’en-tête était hors de vue sur ces captures.

**Lu dans le code, sans essai.** `MatchBadge` et `MatchDot` prennent leur couleur du statut de l’aperçu, qui reste `ambiguous` après le choix. Seul le texte tient compte du choix. Une bouteille ambiguë ordinaire suit le même chemin et devrait donc donner le même résultat.

**À vérifier.**

- L’affichage d’une bouteille ambiguë ordinaire après un choix, et celui des autres types de lignes.
- L’effet pour l’administrateur : croit-il qu’il reste une erreur ? Personne ne l’a signalé.
- La version 1.23.0. Elle a les mêmes couleurs par statut, mais pas ce libellé. Elle n’a pas été essayée.

## Ce qu'il faut faire

1. Relever dans un navigateur la couleur et le texte de chaque statut, avant et après le choix.
2. Proposer au coordinateur l’apparence d’une ligne résolue à la main avant de coder. Aucune règle n’est décidée. Dire en quoi elle se distingue d’une correspondance trouvée d’office, si elle doit s’en distinguer.
3. Appliquer la règle retenue à la pastille et à l’étiquette ensemble.

Distinguer le statut reçu de l’état du choix dans une seule fonction de présentation partagée par la pastille et l’étiquette. Comparer la complexité d’`ImportEntityRow` avant et après et justifier les branches maintenues.

## Critères d'acceptation

- [ ] La règle retenue et la personne qui l’a validée figurent au Journal.
- [ ] Une fois le choix fait, la ligne ne porte plus le signal d’un choix manquant.
- [ ] Si le choix redevient nécessaire, le signal revient.
- [ ] L’état reste compréhensible sans la couleur, en français et en anglais, et les contrastes passent axe.
- [ ] Les choix, le bouton Suivant et le contenu envoyé sont inchangés.

## Tests à ajouter ou adapter

Couvrir le croisement entre ambiguïté et préférence en conflit, sans modifier la résolution envoyée.

`ImportEntityRow.test.tsx` : couleur et texte avant le choix, après un remplacement, après un retrait et après l’annulation du choix. Vérifier le résultat dans un navigateur, à 375 et 1280 px.

## Points d'attention

- `BottleImportCategoryStep` utilise aussi `MatchBadge` et `MatchDot`. Ne pas changer l’import de bouteilles sans le vouloir.
- Ne pas changer le statut reçu de l’aperçu : les règles de C-71 et de C-86 en dépendent.
- [E-86](E-86-folded-row-required-choice.md) et [E-103](E-103-recipe-match-narrow-width.md) concernent les mêmes en-têtes. Coordonner leur ordre.

## Journal

- 2026-12-23 — Créée pendant C-86 (PR #412), identifiant réservé par le coordinateur. Constat repris des captures de C-86, gardées hors dépôt. Aucune sonde propre à cette fiche.
- 2026-12-23 — Précision après la relecture des essais : le code est antérieur, mais C-86 expose plus souvent ce statut.
- 2026-12-25 — Le score d’`ImportEntityRow` est passé de 14 à 21 depuis C-83. L’audit du 24 décembre cible la présentation du choix. Aucune apparence supplémentaire validée.
