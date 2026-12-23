---
id: E-91
title: "Tenir la fiche recette dans le téléphone avec le texte à 200 %"
phase: E
lane: frontend
criticite: basse
effort: S
status: in-progress
owner: agent
depends_on: []
touches: [frontend/src/pages/public/GlassCountField.tsx, frontend/src/pages/public/CocktailPublicPage.tsx, frontend/src/pages/public/SectionBlock.tsx, frontend/src/pages/public/MenuPublicPage.test.tsx, frontend/src/index.css, e2e/tests/public-layout.spec.ts, docs/agents/frontend.md, docs/plan/tasks/E-96-menu-names-cut.md, docs/plan/tasks/E-97-unit-list-200-percent.md, docs/plan/tasks/E-98-search-count-200-percent.md]
sources: []
branch: fix/E-91-recipe-text-200-percent
pr:
---

## Contexte

Constat fait pendant [E-78](E-78-long-public-title.md) (PR #396), au témoin avant/après de la carte publique. E-78 traite le nom de carte sans espaces. Ce débordement n'en dépend pas : il se produit aussi avec des noms ordinaires, avant et après E-78.

## Problème constaté

À 375 px, avec le texte à 200 %, la fiche recette publique déborde de la fenêtre.

### Mesuré

- Sur `develop` au commit `e40652e9` et sur la branche E-78 au commit `2a3737d2`, avec les mêmes largeurs.
- Deux builds de production, API simulée, Chromium 1255 de Playwright sans interface sur macOS, 375 px.
- Noms ordinaires (« Winter menu », « Le Grand Voyageur du Bout du Monde », « Lime », « Classics », 1 verre) : 90 px en anglais, 80 px en français. Le seul élément dont le masquage réduit la largeur est le `span` de 160 px (`w-20`) du champ « Number of glasses » (`GlassCountField.tsx`), à droite du libellé qui ne se replie pas à côté (`shrink-0`).
- Chaînes du premier échec en CI (cocktail, ingrédient et section suffixés, 4 verres) : 110 px en anglais, 80 px en français. La section des ingrédients et l'article de la recette débordent aussi ; leurs éléments ne sont pas tous isolés.

### Observation voisine, sur la carte

Avec la section « Classics mxzeqt3q0x28 », le titre de section de la carte dépasse de 6 px à 200 %, sur les deux mêmes commits. Avec « Classics », il ne dépasse pas. Le masquage du titre supprime le débordement. La cause est déduite de `rules-around` (`index.css`) : deux filets qui ne rétrécissent pas autour d'un mot sans coupure.

### Limites

La CI Linux avait relevé 456 px sur la fiche en français à 200 % (`aa430d30`). La mesure macOS (80 px) en est proche, sans prouver la cause sur Linux. Seule l'émulation d'un texte racine à 200 % a été observée, pas le réglage d'un téléphone.

## Ce qu'il faut faire

- Laisser le champ du nombre de verres et son libellé passer à la ligne quand la place manque.
- Autoriser la coupure des longs mots de la recette et des titres de section, sans masquer le débordement de la page ni tronquer.

## Critères d'acceptation

- [ ] À 375 px et texte à 200 %, la fiche recette tient dans la fenêtre avec des noms ordinaires, dans les deux langues.
- [ ] Un titre de section sans espaces tient dans la fenêtre à 200 %.
- [ ] La présentation à taille normale et l'impression de la fiche ne changent pas.

## Tests à ajouter ou adapter

Étendre `public-layout.spec.ts` : après E-78, la fiche à 200 % n'y contrôle que le lien de retour. Rétablir le contrôle de la largeur de la page.

## Points d'attention

- Seul Chromium a été observé.
- La liste des unités ouverte ([E-97](E-97-unit-list-200-percent.md)), les noms et le badge du menu ([E-96](E-96-menu-names-cut.md)) et la recherche ([E-98](E-98-search-count-200-percent.md)) débordent ou sont coupés à 200 % pour d’autres raisons. Ils ne sont pas corrigés ici. Le premier critère s’entend liste des unités fermée.

## Journal

- 2026-12-23 — Créée pendant E-78 (PR #396), identifiant réservé par le coordinateur.
- 2026-12-23 — **Témoin sur la base.** Build de production de `ee8df55c`, API simulée sur la boucle locale, Chromium 159.0.8154.6, Node 26.15.0, 480 cellules par passage : 408 mesures, 56 appuis et 16 listes ouvertes. Le défaut est reproduit : 465 px en anglais et 455 en français avec les noms ordinaires, 485 et 455 avec les chaînes de la CI et quatre verres. La section de la CI porte la carte à 381 px.
- 2026-12-23 — **Deux verdicts, à ne pas confondre.** La comparaison stricte des deux passages de la base échoue : 4 captures sur 408 diffèrent, de 1 à 10 pixels et d’un niveau sur 255 au plus. Avec la tolérance convenue avec le coordinateur, elle réussit. Cette tolérance ne porte que sur les pixels (mêmes dimensions, 16 pixels et 2 niveaux au plus par capture) et seulement si géométrie, textes, accessibilité et PDF sont identiques. Aucune exception n’est ajoutée.
- 2026-12-23 — **Appuis de F-23 sur la base.** À 320 px et taille normale, en anglais, quitter le champ en erreur remonte le bouton suivant de 20 px et l’appui est perdu, à la souris comme au toucher. En français, il bouge de 4 px et l’appui aboutit. Les 52 autres appuis sont sains. Taper 1000 passe par 1, 10 et 100, valides : le champ revient à 100 en le quittant, ce qui est prévu.
- 2026-12-23 — **Correction.** Le champ passe sous son libellé, les quantités se replient entre les mots, et un mot trop long se coupe dans la fiche et les titres. Les filets et leurs espaces cessent de grandir avec le texte sur un téléphone. L’erreur du champ garde sa place une fois masquée (`invisible`) : rien ne doit bouger quand elle disparaît. Selon le calcul, cette place tient dans la rangée à taille normale. Elle passe sous le champ, et y laisse un vide, quand le texte agrandi ne laisse plus de place à côté. À confirmer par la mesure.
- 2026-12-23 — **Extension de `touches`.** `SectionBlock.tsx` : le témoin confirme qu’un titre de catégorie sans espaces est coupé par sa carte, à 375 px (100 et 200 %) et à 320 px, dans les deux langues. C’est le même défaut de titre, corrigé par une classe et vérifié dans `MenuPublicPage.test.tsx`. Les fiches E-96, E-97 et E-98 décrivent les autres constats, sans correction.
- 2026-12-23 — **Test de F-23 adapté.** « Message absent » devient « aucune description accessible, message masqué, place gardée ». Le message reste décrit par le champ tant que la saisie est refusée. À examiner en relecture.
- 2026-12-23 — **Base avancée** à `cf84aac3` (avance rapide, aucun fichier commun). [E-88](E-88-small-dose-rounding.md) y change l’arrondi entre 0,01 et 0,02. Calculé sur toute la matrice, un seul affichage possible change, 8 traits en tasses, et aucune cellule ne l’affiche. La nouvelle base sera quand même mesurée et comparée à l’ancienne.
- 2026-12-23 — **Phase légère.** Avec les sources d’avant, 7 des 107 tests ciblés échouent, ceux qui décrivent la correction. Restent, au signal du coordinateur : builds et mesure des deux côtés, témoins négatifs, budget du chargement public, coût du parcours en requêtes, impression, puis PR et `verify --full`.
- 2026-12-23 — **Mesure de `385e7cc1` : échec.** Deux passages de 480 cellules de chaque côté. Les deux bases sont équivalentes au bruit de pixels près, les deux passages de la tête sont identiques. Le verdict base contre tête échoue, en strict comme avec `--raster-noise` : 119 échecs dans 15 cellules. Les témoins négatifs n’ont pas tourné, aucune exception n’est ajoutée.
- 2026-12-23 — **Ce qui tenait déjà.** Fiche ordinaire et chaînes de la CI à 375 px, titres sans espaces entiers, 56 appuis sains sur 56, PDF ordinaires identiques. Premier chargement : 139 834 octets sur la base, 139 896 sur la tête, pour 140 000.
- 2026-12-23 — **Deux défauts dans la liste des ingrédients.** À 200 %, en anglais, « tablespoons » et le minimum de la colonne des noms portent la fiche complète à 379 px. À 320 px et taille normale, en français, « pamplemousse » est coupé et la suite descend de 24 px, alors que la base le garde entier. Des noms ordinaires étaient aussi coupés à 150 et 200 %.
- 2026-12-23 — **Correction de la liste.** Sous 18 rem de large, le nom passe sous sa quantité, par une requête de conteneur (`quantity-list`, dans `index.css`). Une requête média ne suit pas la taille de texte de la page. 18 rem est la largeur de la liste à 320 px et taille normale : à partir de là, les deux colonnes de la base reviennent, avec leur espace. L’ordre et l’association des `dt` et `dd` ne changent pas.
- 2026-12-23 — **Mots très longs.** La colonne des noms garde au moins 7,25 rem (116 px), assez pour « pamplemousse ». Un mot plus long se coupe quand la place manque, au lieu d’élargir la page. Conséquence calculée : à 320 px, en français, la recette complète a une colonne de 116 px au lieu de 115,23, sans autre effet attendu.
- 2026-12-23 — **Limites.** Firefox 104 à 109 ignore les requêtes de conteneur et garde les deux colonnes : la fiche peut encore y déborder à 200 %. Safari 16 n’est pas essayé. À 320 px, une très grande quantité (999 verres) élargit la page comme sur la base. `touches` gagne `docs/agents/frontend.md`, pour la règle sur les requêtes de conteneur. Restent à mesurer : la nouvelle tête, les témoins négatifs et le coût du parcours en requêtes.
- 2026-12-23 — **Relecture intermédiaire de `5738bed4`, avant toute mesure : la requête de conteneur est retirée.** Firefox 104 à 109 l’ignore, et le minimum de 7,25 rem y aurait élargi la fiche à 200 %, même avec « 1 dash / Lime ». Avant Safari 18.4, un conteneur isole aussi sa mise en page : la fin d’une liste d’unités ouverte pouvait sortir de la zone de défilement, même à taille normale.
- 2026-12-23 — **Nouvelle règle, sans conteneur.** Une requête média en rem met le nom sous la quantité quand la fenêtre fait moins de 20 rem, à l’écran seulement. Elle suit la taille de texte du navigateur, dans tous les navigateurs pris en charge. Elle ignore une taille posée sur `<html>`, celle des mesures précédentes : là, les deux colonnes restent, bornées par la largeur de la fenêtre, et leur contenu se replie. La page tient alors, mais des mots ordinaires peuvent se couper. Les deux façons d’agrandir le texte seront mesurées.
- 2026-12-23 — **Titre à 200 %.** « Pamplemousse Fizz » se coupe dans « Pamplemousse » sur `385e7cc1`. Sur la base, le mot restait entier mais dépassait la fenêtre (446 px pour 375). Le nom du cocktail des chaînes de la CI se coupe aussi. À 150 %, aucun des deux.
- 2026-12-23 — **320 px, plusieurs verres.** Selon le calcul, la base déborde en français dès 5 verres : « 10 cuillères à soupe » prend un chiffre de plus. La quantité est maintenant bornée et passe à la ligne. À vérifier des deux côtés, à 5 et 999 verres. Si la mesure confirme, le défaut est antérieur et corrigé ici, sans autre fiche.
- 2026-12-23 — **Restent à mesurer** : la nouvelle tête, le choix réel de la dernière unité d’une longue recette sans étapes, les PDF à 200 % des deux builds, les témoins négatifs et le coût du parcours. Le parcours vérifie en plus la taille de texte du navigateur et la largeur de 320 px, sans requête prévue. Une fois le budget connu, la marge citée dans E-96 et E-98 sera mise à jour.
