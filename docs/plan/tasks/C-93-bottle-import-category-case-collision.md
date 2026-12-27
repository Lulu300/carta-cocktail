---
id: C-93
title: "Ne plus réunir sans le dire deux catégories d’un fichier de bouteilles qui ne diffèrent que par la casse"
phase: C
lane: backend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [C-89, C-103]
touches: [backend/src/utils/bottlesImport.ts, backend/src/routes/bottles.ts, backend/src/validation/bottleImport.ts, backend/src/i18n/, backend/src/contracts/frontendTypes.ts, frontend/src/types/generated.ts, frontend/src/services/api.ts, frontend/src/components/import/, frontend/src/i18n/locales/admin/, docs/agents/backend.md, backend/src/services/bottleImport.ts]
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

## Décision du propriétaire du 27 décembre 2026

En JSON comme en ZIP, avertir avant de réunir des catégories qui ne diffèrent que par la casse. Montrer les catégories, celle qui sera retenue et les informations perdues. Si les deux existent en stock, conserver chacune et la destination de ses bouteilles. Étendre la règle aux formes Unicode équivalentes si la sonde confirme la fusion.

## Ce qu'il faut faire

1. Commencer par tester `Crème` composé et décomposé avant toute correction. Consigner ce que la lecture, l’aperçu et la confirmation font des deux formes.
2. Garder les lignes sources jusqu’à l’analyse des collisions, notamment à la lecture du ZIP. Dans l’aperçu et l’assistant, indiquer les graphies, la catégorie retenue et les différences de traductions, de stock désiré ou de seuil avant la fusion. Réutiliser la présentation de C-88 si possible.
3. Dans le service de confirmation de [C-103](C-103-bottle-import-service.md), vérifier les destinations effectives. Refuser sans écriture toute fusion avec perte non acceptée explicitement, même pour un client de l’API qui confirme sans aperçu. Laisser passer les confirmations sans perte.
4. Vérifier les contrats et les clients existants. Définir la forme de l’acceptation dans la PR d’implémentation.

## Critères d'acceptation

- [ ] Pour `Rum` et `RUM`, l’avertissement précède la fusion et correspond au résultat enregistré, quel que soit l’ordre des lignes, en JSON et en ZIP.
- [ ] Si les deux catégories existent en stock, elles restent distinctes et chaque bouteille rejoint sa propre destination.
- [ ] Une fusion avec perte exige une acceptation explicite. Une confirmation directe sans perte reste possible sans cette acceptation.
- [ ] Le résultat de la sonde Unicode est consigné. Si la fusion est reproduite, les mêmes garanties s’appliquent aux deux formes.
- [ ] La priorité de `categories.csv` est préservée et l’effet sur les clients existants est documenté.

## Tests à ajouter ou adapter

Rejouer le tableau dans les deux ordres, en base vide puis avec les deux catégories en stock. Contrôler les valeurs, les langues et les destinations, y compris après renommage. Comparer les messages français et anglais de l’assistant au résultat de la confirmation. Tester par API directe une perte refusée sans écriture, la même perte acceptée et une demande sans perte d’un ancien client. Couvrir les formes Unicode selon le résultat de la sonde et une archive mêlant `bottles.json` et `categories.csv`.

## Points d'attention

- Conserver la priorité actuelle de `categories.csv` sur les catégories de `bottles.json`. Le CSV des bouteilles seul ne porte ni traduction, ni stock désiré, ni seuil.
- Respecter C-07 à la création. La présence de deux catégories historiques ne justifie pas de créer un nouveau doublon.
- Un ancien client peut aujourd’hui confirmer une fusion avec perte sans l’accepter explicitement. Évaluer la rupture dans la PR d’implémentation. En cas d’action ou de rupture, renseigner « Required actions » en anglais, les étapes avant et après mise à niveau, l’épinglage recommandé et « Notes de version » au Journal, avec `breaking: true` si nécessaire.

## Journal

- 2026-12-23 — Créée pendant C-89, identifiant réservé par le coordinateur. Questions au propriétaire : préserver, avertir ou refuser, et règle quand la base contient déjà les deux catégories. Condition de reprise : les deux réponses consignées ici.
- 2026-12-23 — Compléments demandés par la relecture de C-89. Deux questions de plus au propriétaire : règle pour deux noms qui ne diffèrent que par la forme Unicode, et confirmation directe par l’API sans aperçu. La fusion des formes Unicode est déduite du code de `2e5c3626e323170b8d9ec8e45132a071a0bc3656`, aucune sonde ne l’a reproduite. Aucune règle n’est choisie. Condition de reprise : les quatre réponses consignées ici.
- 2026-12-25 — Utiliser le service de confirmation extrait par C-103, ajouté au périmètre. La détection des doublons de bouteilles ne répond à aucune des quatre questions sur les catégories. Reprise après C-103 et les quatre réponses du propriétaire.
- 2026-12-27 — Le propriétaire retient l’avertissement préalable en JSON et ZIP, le maintien des destinations déjà distinctes en stock et l’acceptation explicite de toute perte, même sans aperçu. Même règle pour Unicode si la sonde confirme la fusion. C-89 et C-103 terminées, reprise autonome. Ajout des contrats et du client à `touches` pour traiter la compatibilité des confirmations existantes.
