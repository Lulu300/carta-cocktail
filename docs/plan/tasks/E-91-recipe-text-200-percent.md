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
touches: [frontend/src/pages/public/GlassCountField.tsx, frontend/src/pages/public/CocktailPublicPage.tsx, frontend/src/pages/public/SectionBlock.tsx, frontend/src/pages/public/MenuPublicPage.test.tsx, frontend/src/index.css, e2e/tests/public-layout.spec.ts, docs/agents/frontend.md, docs/plan/tasks/E-96-menu-names-cut.md, docs/plan/tasks/E-97-unit-list-200-percent.md, docs/plan/tasks/E-98-search-count-200-percent.md, docs/plan/tasks/E-100-section-nav-centring.md]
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
- **Deux agrandissements à distinguer.** La taille de texte du navigateur change la mise en page (le nom passe sous la quantité). Une taille posée sur `<html>` ne la change pas : les deux colonnes restent, la page tient, mais des mots ordinaires se coupent à 200 % (« pamplemousse », « framboise », « tablespoons », « Raspberry »). Rien n’est promis pour les réglages d’un iPhone, d’Android ou le zoom du texte seul de Firefox.
- **« teaspoon » entre 369 et 374 px, à 200 % sur `<html>` : coupé**, alors que la version précédente de la correction le gardait entier en réduisant la flèche. Limite acceptée par le coordinateur : le mot reste lisible sur deux lignes, sans texte perdu ni débordement. Calculé, à mesurer. À 375 px, il tient avec 0,38 px de reste : une autre police ou un autre moteur peut le couper.
- **Titre de la fiche à 200 %.** « Pamplemousse Fizz » et le nom des chaînes de la CI se coupent dans un mot, avec les deux agrandissements. Sur la base, le mot restait entier mais sortait de la fenêtre.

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
- 2026-12-23 — **Mesures de `048f8366`.** Deux passages de 480 cellules concordants, au bruit de pixels près. Contre la base, le verdict échoue, en strict comme avec la tolérance, sur 16 lignes dans six cellules à 320 px, toutes annoncées. À 375 px et 200 %, la fiche tient dans les deux langues avec les deux agrandissements, et les titres de section sans espaces sont entiers. Un premier passage avait été arrêté sur un décalage de 2 px de la bande des catégories : il existe aussi sur la base, voir [E-100](E-100-section-nav-centring.md).
- 2026-12-23 — **Témoins.** Un témoin (`reserve`) a été manqué quatre fois : la page, en bout de défilement, compensait la hauteur perdue. Refait sur la recette complète, il est attrapé. Résultat final : 18 témoins sur 18, puis 5 sur 5. Les premiers échecs sont conservés avec les preuves.
- 2026-12-23 — **Correction volontaire du saut de F-23.** À 320 px et taille normale, l’erreur du champ ajoutait une hauteur à la page : la suite descendait de 20 px en anglais, de 4 px en français, puis remontait quand on quittait le champ, et l’appui était perdu en anglais. Sa place est maintenant gardée. Quatre des six cellules différentes viennent de là. Toute autre différence avec la base reste un défaut à expliquer.
- 2026-12-23 — **Défaut à 320 px dans `048f8366`.** Le minimum de la colonne des noms (116 px au lieu de 115,23) déplaçait les colonnes, et « 2½ » ou « 10 cuillères à soupe » à côté d’un nom court passaient sur deux lignes, alors qu’elles tenaient sur une. Le troisième critère n’était donc pas tenu.
- 2026-12-23 — **5 et 999 verres à 320 px.** Confirmé : la base déborde en français (327 et 350 px), la correction tient à 320 px. Le défaut est antérieur et corrigé ici, sans fiche E-99.
- 2026-12-23 — **Précisions sur deux entrées précédentes.** La requête en rem est lue par tous les navigateurs pris en charge, mais seul le réglage de Chromium sur ordinateur a été essayé. Un conteneur isolait aussi sa mise en page dans Chrome et Edge avant 129 et Firefox avant 133, pas seulement dans Safari.
- 2026-12-23 — **Quatre essais courts, règles ajoutées à la page de `048f8366`.** Écartés : une borne qui rendait à la base ses débordements, une autre qui donnait aux noms d’une même liste des largeurs différentes, une troisième qui coupait un mot entier sur la base ; pour la flèche, `flex-shrink: 0` (coupe « 4 495,5 ») et la flèche en ligne (seule sur sa ligne). Le troisième essai ne prouve rien, à cause d’un appui impossible sur la base, et garde ce verdict.
- 2026-12-23 — **Règles retenues à l’écran.** De 20 à 23 rem, la liste prend la marge de droite avant de replier une quantité, comme la base, et les noms partagent une seule colonne. La flèche suit le dernier mot, à sa taille. Jusqu’à 23,5 rem, les quantités gagnent 0,25 vw sur les noms, assez pour « teaspoon » et sa flèche à 375 px et 200 %. Au dernier essai, aucun défaut dans 81 cellules, et mêmes colonnes et lignes que la base dans les 35 où elle tenait. Le même réglage à toutes les largeurs coupait quatre noms entre 393 et 430 px.
- 2026-12-23 — **Règles retenues sur papier.** Dans `048f8366`, la fiche ordinaire à 200 % passait d’une à deux pages. Les espaces de la ligne du nombre de verres sont maintenant en points, égaux aux anciens à 100 %. À 200 %, sur 28 PDF (14 par agrandissement), aucune page de plus et le nombre reste dans le cadre, 999 compris, alors qu’il en sortait sur la base.
- 2026-12-23 — **Vérifié sans navigateur.** Le CSS, compilé seul, donne à chaque élément de la recette les valeurs essayées, de 300 à 1 300 px, avec quatre tailles de texte et sur papier. Il n’atteint que le bouton de la quantité, pas ceux de la liste ouverte. Un test unitaire garde cette structure. Le parcours contrôle en plus, sans page ni requête, la flèche à 320 px et 999 verres et le nombre imprimé à 200 %. Il n’a pas encore tourné.
- 2026-12-23 — **Restent à mesurer sur le vrai build** : la matrice en double, les deux agrandissements, les largeurs 369 à 377, 384 et 428 px, les appuis, la liste ouverte, les PDF, les témoins négatifs, le poids et le coût du parcours en requêtes. Les critères restent décochés. Les marges citées dans E-96 et E-98 seront mises à jour ensuite.
- 2026-12-23 — **Mesures de `bb1c8d5c` contre `cf84aac3` (v19), complètes.** L’essai précédent (v18) s’était arrêté avant la fin et reste incomplet. À 375 px, menu des unités fermé, la fiche tient à 200 % avec les deux agrandissements, dans les deux langues. À 100 %, les PDF sont ceux de la base ; à 200 %, aucune page de plus et le nombre de verres reste dans le cadre. Les 23 témoins négatifs sont attrapés.
- 2026-12-23 — **Refus bruts de la v19, conservés tels quels.** Le contrôle d’écran rend `FAIL` : 11 défauts. Le contrôle contre la base rend `FAIL` (81 et 82 lignes selon le passage), puis le tri rend `UNEXPECTED` à cause de 12 fiches imprimées. *Interprétation séparée* : six défauts d’écran sont la coupure de « teaspoon », maintenant mesurée de 369 à 374 px, et cinq une écriture différente des colonnes, sans pixel d’écart. Les 12 refus d’impression viennent des 4 pt gardés après le nombre de verres, arrondis au 1/64 px par Chromium, sans pixel d’écart non plus. Un filtre strict n’accepte que ces cas ; aucun seuil n’a changé.
- 2026-12-23 — **Écart à taille normale confirmé (complément A1).** 18 listes construites avec de longs mots allemands et néerlandais, choisis près du seuil, de 320 à 390 px. 14 changent. Dans 11, un mot entier et visible sur la base est coupé sans trait d’union ; 4 fois, une seule lettre reste sur la seconde ligne. Dans les 3 autres, le mot est coupé aussi, mais il débordait de l’écran sur la base. La liste gagne une ligne et la suite descend de 24 px. Aucune lettre n’est perdue et la page tient. Sur la base, ces 11 mots mordaient sur la marge de 16 px, jusqu’à 0,3 px du bord. Avec les colonnes de la base, la nouvelle version la retrouve au pixel près. Le code 0 de ce contrôle confirme l’écart, il ne l’accepte pas.
- 2026-12-23 — **Portée d’A1.** Ces cas sont construits : leur fréquence sur de vraies cartes est inconnue. Les six listes ordinaires mesurées à taille normale sont identiques à la base. Avec 5 et 999 verres, seul 320 px change, là où la base débordait. Limites communes : Chromium sur Mac seulement, ni Firefox, ni Safari, ni vrai téléphone, ni develop actualisé ; le parcours E2E et `verify --full` n’ont pas tourné.
- 2026-12-23 — **Bloquée, question au propriétaire**, posée par le coordinateur sur le troisième critère : à taille normale, un long nom d’ingrédient qui tenait sans déborder doit-il rester entier (A), ou accepte-t-on qu’il se coupe au lieu de mordre sur la marge (B) ? Condition de reprise : réponse consignée ici. Avec A, revoir les colonnes de la liste, puis refaire le build et les mesures. Avec B, écrire cette limite dans le troisième critère et les points d’attention, puis reprendre l’intégration sur develop. D’ici là, les trois critères restent ouverts et le code ne change pas.
- 2026-12-23 — **Choix du propriétaire : A.** « Revoir les colonnes pour garder entiers les mots qui tenaient déjà, sans réintroduire de débordement (recommandé). » La tâche revient à l’agent. Aucune exception au troisième critère ; les trois restent ouverts jusqu’aux nouvelles mesures.
