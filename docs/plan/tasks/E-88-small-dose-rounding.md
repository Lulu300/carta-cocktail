---
id: E-88
title: "Arrondir plus finement les petites doses converties"
phase: E
lane: frontend
criticite: basse
effort: S
status: in-progress
owner: agent
depends_on: [E-76]
touches: [frontend/src/utils/unitConverter.ts, frontend/src/utils/unitConverter.test.ts, frontend/src/components/ui/UnitConverter.test.tsx]
sources: []
branch: feature/E-88-small-dose-rounding
pr: https://github.com/Lulu300/carta-cocktail/pull/404
---

## Contexte

Le convertisseur de la recette publique arrondit une conversion à deux décimales dans une unité de plus de 1 ml, comme la tasse. Depuis [E-76](E-76-positive-conversions.md), une valeur sous 0,01 garde trois chiffres significatifs pour ne jamais afficher zéro.

## Problème constaté

Juste au-dessus de 0,01, l’arrondi à deux décimales fausse nettement la dose. Exemples pour des traits de 0,6 ml convertis en tasses de 250 ml, calculés avec les fonctions de l’application :

| Dose | Valeur exacte | Affichage | Écart |
| --- | ---: | ---: | ---: |
| 4 traits | 0,0096 tasse | 0,0096 tasse | aucun |
| 5 traits | 0,012 tasse | 0,01 tasse | −17 % |
| 6 traits | 0,0144 tasse | 0,01 tasse | −31 % |
| 7 traits | 0,0168 tasse | 0,02 tasse | +19 % |

Cinq et six traits donnent la même mesure, et quatre traits s’affichent avec plus de précision que cinq.

## Ce qu'il faut faire

Revoir la précision de `roundQuantity` pour les petites valeurs au-dessus du seuil, sans ajouter de décimales inutiles aux doses courantes.

À titre d’illustration, trois décimales au-dessus du seuil suffisent pour ces exemples : 0,012, 0,014 et 0,017 tasse, soit au plus 3 % d’écart. Une autre méthode convient si elle respecte les critères.

## Critères d'acceptation

- [ ] Les quatre exemples du tableau donnent quatre valeurs distinctes et croissantes, chacune avec un écart relatif absolu strictement inférieur à 5 %.
- [ ] Les conversions courantes en cl, ml, onces et cuillères gardent leur affichage actuel, comme les fractions de tasse.
- [ ] Une dose positive ne devient jamais nulle.

## Tests à ajouter ou adapter

Tester les quatre doses du tableau en français et en anglais, les valeurs de part et d’autre du seuil et les conversions courantes déjà couvertes.

## Points d'attention

Le seuil de 5 % ne vaut que pour les quatre exemples du tableau. Les autres conversions n’y sont pas soumises ici, par exemple 10 et 11 traits en tasses ou 1 ml en onces.

Ne pas modifier la quantité enregistrée ni le calcul du nombre de verres de [F-23](F-23-scale-recipe.md), qui multiplie avant d’arrondir. Le chargement initial de la carte publique est proche de sa limite.

## Journal

- 2026-12-22 — Créée pendant F-23, à la suite de la relecture de la PR #391. L’arrondi à deux décimales est antérieur à F-23 et à E-76, qui l’a gardé au-dessus de 0,01. Il touche déjà une recette de cinq traits pour un verre. Choisir plusieurs verres rend le cas plus fréquent. Distincte d’E-76, qui traitait les doses affichées à zéro.
- 2026-12-22 — Décision du coordinateur : le critère de 5 % est technique et limité aux quatre exemples du tableau, qui doivent aussi rester distincts et croissants. Le défaut à corriger n’est pas étendu aux autres petites doses.
- 2026-12-23 — Phase légère. Dans les unités à deux décimales (plus de 1 ml), une valeur de 0,01 à moins de 0,02 garde désormais trois décimales. Les seuils sont inchangés sous 0,01 et à partir de 0,02, comme les unités de 1 ml ou moins. La fenêtre est volontairement étroite : 1 ml en onces (0,0338) reste « 0,03 ». Seuls les affichages de cette plage changent, par exemple 0,5 ml en onces passe de 0,02 à 0,017.
- 2026-12-23 — Tests ciblés sous Node 26 (convertisseur et page publique) : 127 réussis, `tsc -b`, ESLint des fichiers touchés et format corrects. Les mêmes tests du convertisseur, sur l’ancien code, échouent seulement sur les quatre nouveaux cas des quatre doses. Preuves et inventaire dans le dossier temporaire privé `/private/var/folders/36/rh_jckwx667d1dt3g_wnf1rr0000gn/T/carta.sv7Vjw`, créé par `mktemp -d`.
- 2026-12-23 — Restent pour la phase finale, au signal du coordinateur : intégration de la dernière base, mesure du budget du chargement public, `verify.mjs E-88 --full`, puis critères cochés et `status: done`.
- 2026-12-23 — Historique des essais. Un premier témoin était faux : 0,009999 attendu tel quel, alors que trois chiffres significatifs écrivent « 0,01 » ; remplacé par 0,00999. La première implémentation ajoutait la troisième décimale avant le test « sous un pas d’arrondi », ce qui abaissait aussi ce seuil à 0,001 : six tests ont échoué, puis l’ordre des deux règles a été corrigé. `tsc -b` a ensuite refusé un indice possiblement `undefined` dans le test (TS2532), réécrit en paires valeur exacte et valeur affichée.
- 2026-12-23 — Les résultats ci-dessus (127 tests, `tsc`, ESLint, format) viennent de l’arbre de travail avant commit, sur la base `32e19cfb`. Après la relecture intermédiaire : ajout de huit et neuf traits (0,019 et 0,02, en français et en anglais), hors du critère de 5 %, et correction d’un commentaire de test. Comportement inchangé. Les contrôles sur la tête propre sont reportés dans la PR, et leurs journaux, nommés par SHA, dans le dossier de preuves.

