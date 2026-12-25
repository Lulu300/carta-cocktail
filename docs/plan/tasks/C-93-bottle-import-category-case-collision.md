---
id: C-93
title: "Ne plus réunir sans le dire deux catégories d’un fichier de bouteilles qui ne diffèrent que par la casse"
phase: C
lane: backend
criticite: moyenne
effort: M
status: blocked
owner: mixed
depends_on: [C-89, C-103]
touches: [backend/src/utils/bottlesImport.ts, backend/src/routes/bottles.ts, backend/src/validation/bottleImport.ts, backend/src/i18n/, frontend/src/types/generated.ts, frontend/src/components/import/, frontend/src/i18n/locales/admin/, docs/agents/backend.md, backend/src/services/bottleImport.ts]
sources: ["14-audit.md §BE-06", "14-audit.md §BE-14"]
branch:
pr:
---

## Contexte

Constat fait pendant [C-89](C-89-bottle-import-category-languages.md), à la suite de sa relecture. Une base ancienne peut contenir `Rum` et `RUM` : [C-07](C-07-schema-integrity.md) refuse seulement d’en créer une seconde. [C-88](C-88-recipe-ingredient-case-collision.md) traite le même sujet pour les recettes, pas pour les bouteilles.

## Problème constaté

**Reproduit par les routes.** La base source contient `Rum` et `RUM`, avec des traductions, un stock désiré et un seuil différents, et une bouteille chacune. L’export JSON répond 200 et liste les deux catégories, `RUM` d’abord.

| Fichier importé dans une base vide | Aperçu | Après une confirmation 201 |
| --- | --- | --- |
| JSON, un choix sous la clé `rum` | Les deux catégories | Une seule catégorie, celle du choix, avec les deux bouteilles |
| JSON, un choix par nom exact, sous leur propre nom | Les deux catégories | Une seule catégorie, la première créée, avec les deux bouteilles |
| JSON, un choix par nom exact, sous deux noms distincts | Les deux catégories | Deux catégories. Les deux bouteilles vont dans la seconde, la première reste vide |
| ZIP avec `categories.csv` | Seulement la dernière ligne | Une seule catégorie, la dernière ligne, avec les deux bouteilles |

- Mesuré dans les deux ordres du fichier. L’ordre décide seul de la catégorie gardée. Les traductions, le stock désiré et le seuil de l’autre sont perdus.
- Il n’y a jamais d’erreur ni d’avertissement.
- Si la base contient déjà les deux catégories, elles ne changent pas. Avec un seul choix, les deux bouteilles importées vont dans la même. Sans aucun choix de catégorie, chaque bouteille va dans la bonne.

**Déduit pour l’assistant, non essayé dans l’interface.** Ses choix automatiques ont été calculés en appelant sa fonction hors de l’écran : une seule clé en minuscules, et la dernière catégorie du fichier l’emporte. Lu dans le code : l’écran afficherait deux cartes reliées au même choix. Une ligne de bouteille peut encore être déplacée à la main vers une catégorie existante.

**Hypothèse déduite du code, non reproduite.** Le même sujet existerait pour deux noms qui ne diffèrent que par la forme Unicode : `Crème` composé (un seul caractère `è`) et `Crème` décomposé (`e` suivi d’un accent). Ils s’affichent de la même façon. Une base antérieure à [C-65](C-65-names-unicode-normalization.md) peut contenir les deux.

- Les clés des choix et la lecture du ZIP mettent seulement les noms en minuscules. Les deux noms resteraient donc distincts dans l’aperçu, avec un choix chacun, et le ZIP garderait les deux lignes, contrairement à `Rum` et `RUM`.
- La confirmation compare les catégories sans tenir compte de la forme Unicode (`caseInsensitiveKey`). Dans une base vide, le premier choix créerait la catégorie et le second la réutiliserait. Les traductions, le stock désiré et le seuil du second seraient perdus, sans avertissement.

**Non mesuré.** La fréquence. Aucune base réelle n’a été examinée.

## Révisions

Même sonde temporaire, non versionnée, sur deux sources propres :

- `8356391fbe0edeed10f75a00e8941b3129c86c43`, `develop` avant C-89.
- `c4907dbc9cdcfab49744094ebbf09b40a3e5b433`, première phase de C-89.

La réunion, la catégorie gardée et la destination des bouteilles sont les mêmes. C-89 ne crée donc pas cette perte. La seule différence est que la catégorie gardée conserve ses autres langues, au lieu de perdre toutes ses traductions.

## Décision à soumettre au propriétaire

Quand un fichier de bouteilles contient deux catégories qui ne diffèrent que par la casse, que doit faire l’import ?

1. **Préserver.** Garder les deux catégories et envoyer chaque bouteille dans la sienne. Cela contredit la règle de C-07, qui interdit d’en créer une seconde. Il faudrait une exception, ou un autre nom choisi par l’administrateur.
2. **Avertir.** Les réunir, mais nommer avant la confirmation les catégories réunies, les valeurs perdues et la catégorie gardée.
3. **Refuser.** Bloquer l’import tant que le fichier contient les deux noms, en donnant les lignes.

Préciser aussi si la règle est la même quand la base contient déjà les deux catégories.

Pour comparaison, C-88 réunit et avertit pour les catégories d’une recette, mais refuse le fichier si les deux sont déjà en stock.

Avis de l’auteur, à confirmer : avertir comme C-88, mais garder les bouteilles séparées, sans refus, si la base contient déjà les deux catégories.

Deux questions restent ouvertes, sans avis de l’auteur :

- **Formes Unicode.** Si une sonde confirme la fusion décrite plus haut, `Crème` composé et `Crème` décomposé doivent-ils suivre la même règle que `Rum` et `RUM`, ou une règle propre ? À l’écran, rien ne distingue les deux noms.
- **Confirmation directe par l’API, sans aperçu.** Ce client ne voit aucun avertissement. Faut-il accepter cette limite, le dire dans la réponse de la confirmation, ou refuser la demande ?

Reprise après les quatre réponses, avec `status: todo` et `owner: agent`.

## Ce qu'il faut faire

Appliquer la réponse au JSON et au ZIP, dans l’aperçu, la confirmation et l’assistant. Le ZIP réunit les lignes dès la lecture : l’aperçu doit d’abord les connaître toutes. Reprendre si possible les textes et la présentation de C-88.

## Critères d'acceptation

- [ ] Dans le parcours avec aperçu, aucune valeur d’une catégorie du fichier n’est perdue sans que l’administrateur le sache avant la confirmation.
- [ ] La fusion de deux formes Unicode est confirmée ou infirmée par une sonde. Si elle existe, elle suit la réponse du propriétaire.
- [ ] La confirmation directe, sans aperçu, suit la réponse du propriétaire ou sa limite est documentée.
- [ ] La destination de chaque bouteille suit la réponse du propriétaire, consignée au Journal.
- [ ] Le résultat ne dépend pas de l’ordre du fichier sans le dire.
- [ ] Le JSON et le ZIP suivent la même règle.

## Tests à ajouter ou adapter

Reprendre les cas du tableau dans les deux ordres, avec contrôle des valeurs, des langues et de la destination des bouteilles. Ajouter une base qui contient déjà les deux catégories. Reprendre ces cas avec `Crème` composé et décomposé : commencer par la sonde, puis corriger la fiche selon son résultat. Tests de l’assistant en français et en anglais.

## Points d'attention

- Une archive peut contenir `bottles.json` avec ses catégories et `categories.csv`. Aujourd’hui, `categories.csv` l’emporte. Décider si cette priorité change avant d’y toucher.
- Les clients de l’API qui confirment sans aperçu ne reçoivent aucun avertissement. Le premier critère ne promet donc rien pour eux : seule la confirmation pourrait refuser ou le dire dans sa réponse.
- Le CSV des bouteilles seul ne porte ni traduction, ni stock désiré, ni seuil.

## Journal

- 2026-12-23 — Créée pendant C-89, identifiant réservé par le coordinateur. Questions au propriétaire : préserver, avertir ou refuser, et règle quand la base contient déjà les deux catégories. Condition de reprise : les deux réponses consignées ici.
- 2026-12-23 — Compléments demandés par la relecture de C-89. Deux questions de plus au propriétaire : règle pour deux noms qui ne diffèrent que par la forme Unicode, et confirmation directe par l’API sans aperçu. La fusion des formes Unicode est déduite du code de `2e5c3626e323170b8d9ec8e45132a071a0bc3656`, aucune sonde ne l’a reproduite. Aucune règle n’est choisie. Condition de reprise : les quatre réponses consignées ici.
- 2026-12-25 — Utiliser le service de confirmation extrait par C-103, ajouté au périmètre. La détection des doublons de bouteilles ne répond à aucune des quatre questions sur les catégories. Reprise après C-103 et les quatre réponses du propriétaire.
