---
id: E-121
title: "Vérifier l’affichage d’un nom sans espace dans les avis et champs de l’import de recettes"
phase: E
lane: frontend
criticite: basse
effort: S
status: done
owner: agent
depends_on: []
touches: [frontend/src/components/import/MatchStatus.tsx, frontend/src/components/import/ImportEntityRow.tsx, frontend/src/components/import/ImportCreateFields.tsx, frontend/src/components/import/ImportEntityRow.test.tsx]
sources: []
branch: fix/E-121-recipe-import-ambiguous-long-names
pr: 479
---

## Contexte

Hypothèse relevée à la lecture du code pendant la relecture intermédiaire d’[E-101](E-101-bottle-import-long-names.md). E-101 limite ses changements à l’import de bouteilles et ne modifie ni `MatchStatus.tsx` ni l’import de recettes.

## Problème constaté

**Hypothèse initiale confirmée dans Chromium sur `a554d0aa` (mesures au Journal).**

- Dans `ImportEntityRow.tsx`, la carte d’une dépendance porte `overflow-hidden`. Son en-tête replie déjà le nom.
- Sur la base, la carte coupe les noms longs sans espace dans l’avis d’`AmbiguousMatches`, les indices et erreurs de création de `ImportCreateFields` et le bouton de réutilisation d’une bouteille créée. La zone défilante garde pourtant sa largeur.

## Ce qu'il faut faire

1. Reproduire et mesurer dans un navigateur (375 × 812 et 1280 × 720, français et anglais) une carte dépliée d’`ImportEntityRow` avec un nom de 80 caractères sans espace dans les états ambigu, création avec doublon/collision et réutilisation de bouteille.
2. Si une coupure ou un dépassement est mesuré, autoriser le repli complet du nom sans troncature ni masquage ; si `MatchStatus.tsx` reçoit la règle partagée, vérifier l’impact sur l’import de bouteilles.
3. Laisser inchangés les cas non reproduits et les cartes aux noms courts.

## Critères d'acceptation

- [x] À 375 et 1280 px, en français et en anglais, les avis d’ambiguïté, les indices et erreurs de création et les boutons de choix de l’import de recettes affichent en entier un nom de 80 caractères sans espace, sans coupure ni dépassement horizontal.
- [x] Les cartes aux noms courts gardent leur mise en page.

## Tests à ajouter ou adapter

Mesurer avant et après dans un navigateur. Ajouter un cas de nom long sans espace aux tests adjacents (`ImportEntityRow.test.tsx`) si le défaut est confirmé.

## Points d'attention

- Ne pas modifier le code sur simple hypothèse : commencer par une mesure navigateur sur la base.
- [E-103](E-103-recipe-match-narrow-width.md) touche aussi `ImportEntityRow.tsx` (en-tête et préférence) et `ImportEntityRow.test.tsx`, et [E-104](E-104-settled-row-red-status.md) touche `MatchStatus.tsx`, `ImportEntityRow.tsx` et `ImportEntityRow.test.tsx`. Coordonner l’ordre de ces fiches.
- [E-87](E-87-wizard-step-focus.md) touche l’assistant d’import de recettes.

## Journal

- 2026-12-26 — Créée comme fiche de diagnostic distincte pendant la suite locale d’E-101. Hypothèse fondée uniquement sur la lecture de `MatchStatus.tsx`, `ImportEntityRow.tsx` et `ImportCreateFields.tsx` sur `3481248b` ; aucune sonde navigateur ni mesure effectuée.
- 2026-12-28 — Avant correction sur `a554d0aa`, diagnostic relu indépendamment. Sonde locale de composants dans Chromium 159.0.8154.112, polices et traductions du projet, 375 × 812 et 1280 × 720 en français et anglais. Le nom « MangoRhumX » répété huit fois et ses variantes de casse dépassent la découpe dans 68 des 88 états longs de recettes plausibles. Les 84 textes coupés comprennent 32 avis, 16 indices, 12 erreurs et 24 libellés de réutilisation. Le bouton de 664,67 px dépasse la carte de 393,67 et 64,67 px respectivement. Document, dialogue et zone défilante restent à +0 px.
- 2026-12-28 — Sur `cc8a10d1`, ajout de `wrap-anywhere` au paragraphe partagé, au champ du nom de catégorie ou de l’abréviation d’unité et au seul libellé de réutilisation. Les 3 nouveaux tests échouent sur la règle de repli absente avant correction (53 existants réussis). Après correction, 220 tests réussis dans les trois fichiers de la carte et des deux assistants. Aucune modification du calcul des choix, des contrôles génériques, des en-têtes ou des préférences.
- 2026-12-28 — Rejeu des 224 états sur `cc8a10d1` propre. Les 1 456 textes mesurés tiennent, y compris les deux candidats, les 80 lettres et la référence de ligne. Bouton de réutilisation long de 255 ou 584 px. Géométrie conservée pour les 20 états longs de recettes déjà lisibles, les 88 courts et les 32 états de l’import de bouteilles. L’inspection brute signale 24 écarts sur les boutons courts car le navigateur renvoie deux fois les mêmes rectangles pour le nouveau `span` et son texte. Coordonnées et boîtes identiques après retrait des doublons exacts. Sur les 16 états distincts d’ingrédient ambigu injectés, les 8 coupures longues disparaissent. L’aperçu réel ne produit pas cette ambiguïté.
- 2026-12-28 — Données synthétiques partielles fournies aux composants, sans serveur applicatif ni confirmation. Seules les boîtes des contrôles natifs monolignes sont visées, leur texte interne peut défiler ou rester tronqué. Lisibilité des titres et listes (E-103) et focus entre étapes (E-87) hors périmètre. Preuves hors dépôt. Relecture du correctif et validation complète encore attendues.
- 2026-12-28 — Relecture indépendante de `7a69fe83` contre `a554d0aa`. La sonde complémentaire mesure une seule fois le contenu du libellé et conserve la boîte du bouton. Les 84 textes de recette et les 8 textes longs injectés tiennent, les 148 états témoins conservent leur géométrie. Les 16 parcours de réutilisation au clavier et au clic donnent le même choix. Sur les 104 dialogues sombres contrôlés par axe, aucune violation ni résultat incomplet.
- 2026-12-28 — Après intégration de `83f27f33`, arbre frontend de `42e96eac` identique à celui de `7a69fe83`. Validation ciblée réussie sur `42e96eac` avec 23 commandes, 3 022 tests frontend, deux passages Smoke et 86 exécutions Playwright sur quatre piles. Au moins 158 requêtes libres sur 600 par lancement, aucun HTTP 429. [PR 479](https://github.com/Lulu300/carta-cocktail/pull/479) ouverte pour la validation complète et la relecture de la tête finale.
