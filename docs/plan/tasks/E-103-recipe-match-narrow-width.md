---
id: E-103
title: "Rendre lisibles les correspondances d’une recette importée à petite largeur"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [C-86]
touches: [frontend/src/components/import/ImportEntityRow.tsx, frontend/src/components/import/ImportEntityRow.test.tsx, frontend/src/components/import/ImportStepResolve.tsx, frontend/src/i18n/locales/admin/fr.json]
sources: []
branch:
pr:
---

## Contexte

Constats faits sur les captures des essais navigateur de [C-86](C-86-moved-preference-reimport.md), à l’étape « Vérifier les ingrédients » de l’import d’une recette. C-86 ne modifie pas la mise en page des en-têtes et n’a rien corrigé ici.

[E-101](E-101-bottle-import-long-names.md) traite un autre écran : l’import de bouteilles, où un nom sans espace dépasse en largeur. Ici, rien ne dépasse. Le texte se replie, mais il se lit mal.

## Problème constaté

**Observé dans Chromium 159 sur `3553c32d`, avec les réponses du vrai serveur.**

- **En-têtes serrés, 375 px, en français.** À côté de la pastille « Correspondance trouvée », le nom de la bouteille se coupe tous les trois à cinq caractères et l’en-tête prend plus de cinq lignes. En anglais, à côté de « Match found », le même nom tient sur deux lignes. Les noms de l’essai ont une quinzaine de caractères sans espace.
- **Guillemets isolés, en français, à 375 et 1280 px.** Dans le message d’une préférence en conflit, le guillemet ouvrant reste en fin de ligne, séparé du nom. Avec un nom long à 375 px, il est seul sur sa ligne.
- **Valeur coupée dans la liste native fermée, à 375 px, dans les deux langues.** Une fois la bouteille choisie, la liste montre son nom et le début de la catégorie. La fin de la catégorie, le niveau et le numéro sont cachés. À 1280 px, la même valeur est entière.

**Mesuré, sans défaut confirmé.** À 375 px, après défilement jusqu’à lui, le bouton « Retirer la préférence » est visible à 98,0 ou 98,7 % dans six mesures. Il manque 0,4 à 0,6 px sur 30, sous le seuil de 99 % de l’essai. Son libellé n’est pas coupé.

| État | Source | Anglais | Français |
| --- | --- | --- | --- |
| Choix possible | Observé | 98,7 % | 98,7 % |
| Liste des bouteilles en échec | Panne simulée | 98,7 % | 98,0 % |
| Liste des bouteilles en retard | Retard simulé | 98,7 % | 98,7 % |

Le même bouton est visible à 100 % dans les autres états mesurés à 375 px et partout à 1280 px.

**Lu dans le code.** `admin/fr.json` met une espace ordinaire après tous ses guillemets ouvrants. C-86 a gardé cet usage pour rester cohérent avec le fichier. Dans l’import d’une recette, neuf textes sont concernés :

- `cocktails.importWizard` : `preferenceConflict`, `mergedValuesLost` et `conversionDiffers`
- `importMatches.usedAsItIs`
- `validation.unsettledPreference`
- `validation.unresolved` : `unit`, `category`, `bottle` et `ingredient`

Seul `preferenceConflict` a été vu avec un guillemet isolé. `bottles.importWizard.rowErrors.valueRead` a le même usage, dans l’import de bouteilles. Les messages envoyés par le serveur n’ont pas été relevés.

**À vérifier.**

- L’en-tête avec des noms courants, qui contiennent des espaces, et avec les autres pastilles.
- La liste native ouverte : montre-t-elle la valeur entière ? Deux bouteilles proches restent-elles distinctes une fois la liste fermée ?
- L’écart du bouton : arrondi du défilement ou bord réellement caché ? Le mesurer aussi après un défilement à la main.
- La présence de ces points avant C-86 et dans la version 1.23.0. Aucun essai ne l’a mesurée.

## Ce qu'il faut faire

1. Reproduire les trois constats et le cas du bouton sur `develop`, puis consigner les mesures au Journal.
2. Rendre l’en-tête lisible à 375 px sans tronquer le nom ni masquer la pastille.
3. Garder le guillemet avec le nom qu’il entoure. Vérifier la liste des textes ci-dessus, puis proposer au coordinateur de traiter l’assistant seul ou tout le fichier.
4. Vérifier si la valeur coupée gêne le choix, puis soumettre la suite à donner au coordinateur. Aucune présentation n’est décidée.
5. Ne corriger le bouton que si la vérification confirme un défaut. Sinon, le consigner.

## Critères d'acceptation

- [ ] À 375 px, en français et en anglais, le nom d’une bouteille reste lisible à côté de chaque pastille, avec un nom courant et avec un nom sans espace.
- [ ] Le nom et la pastille sont affichés en entier, sans défilement horizontal.
- [ ] La décision sur la valeur coupée dans la liste fermée figure au Journal, et elle est appliquée.
- [ ] Dans les textes retenus, aucun guillemet n’est séparé du nom qu’il entoure par un retour à la ligne.
- [ ] Le cas du bouton est tranché par une mesure consignée au Journal.
- [ ] L’affichage à 1280 px ne régresse pas.

## Tests à ajouter ou adapter

jsdom ne calcule pas la mise en page : mesurer dans un navigateur, avant et après, dans les deux langues et aux deux largeurs. Ajouter un test des textes si leurs espaces changent.

## Points d'attention

- Ne pas masquer un dépassement avec `overflow-hidden`.
- Une espace insécable peut élargir un texte. Vérifier qu’un nom long se replie encore.
- [E-86](E-86-folded-row-required-choice.md), [E-102](E-102-stale-manual-substitute.md) et [E-104](E-104-settled-row-red-status.md) concernent le même écran. Coordonner leur ordre.
- Si plusieurs présentations restent défendables, soumettre le choix au coordinateur avant de coder.

## Journal

- 2026-12-23 — Créée pendant C-86 (PR #412), identifiant réservé par le coordinateur. Constats repris des captures et des mesures de C-86, gardées hors dépôt. Aucune sonde propre à cette fiche.
- 2026-12-23 — Complétée après la relecture des essais : valeur coupée dans la liste native fermée, et relevé des guillemets dans les textes de l’assistant.
