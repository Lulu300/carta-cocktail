---
id: E-149
title: "Revenir aux correspondances si une bouteille reconnue devient ambiguë au résumé d’import"
phase: E
lane: frontend
criticite: basse
effort: S
status: done
owner: agent
depends_on: []
touches: [frontend/src/components/import/ImportCocktailWizard.tsx, frontend/src/components/import/ImportCocktailWizard.test.tsx, e2e/tests/recipe-import.spec.ts, docs/plan/tasks/E-152-recipe-import-replaced-auto-match.md]
sources: []
branch: fix/E-149-recipe-import-lost-auto-match
pr: 514
---

## Contexte

Après un refus, l’assistant actualise l’aperçu de la recette et les listes de stock en parallèle. Si l’administrateur a réaffecté une catégorie du fichier, les bouteilles proposées dans la destination dépendent de la liste reçue. [E-86](E-86-folded-row-required-choice.md) demandait de vérifier ce qui se passe si l’administrateur atteint le résumé avant cette réponse.

## Problème constaté

Le 30 décembre 2026 sur `f5e1d301`, avec l’assistant en anglais sous jsdom, un ZIP simulé et des réponses MSW préparées, Mojito est importé puis Punch est refusé. Pour Punch, l’administrateur a affecté Cane à Rhum n° 10, replié Maison reconnue comme n° 1 et saisi 800 ml pour Reserve. Il actualise les correspondances.

- Si la liste contenant deux Maison arrive avant l’aperçu, l’assistant demande un choix et bloque Suivant.
- Si l’aperçu arrive en premier, Suivant permet d’atteindre le résumé avec Maison n° 1. Quand la liste arrive avant tout nouvel envoi, Maison disparaît du résumé et Confirmer reste actif. Un clic envoie les deux ingrédients de Punch sans `resolutions.bottleOccurrences["0"]`. La création de Reserve à la clé `1` est conservée.
- Si la confirmation est déjà partie, le résumé soumis garde Maison n° 1 pendant l’attente. Dans trois essais avec réponse retenue, aucun renvoi. Après un refus simulé, Réessayer redemande le choix et conserve les 800 ml.

**Contrôle distinct sur Express et SQLite.** Avec deux Maison déjà présentes dans Rhum, les corps capturés avant et après l’arrivée de la liste, avec le n° 1 automatique ou sans choix, donnent chacun HTTP 400 pour ambiguïté. Aucune différence persistante observée dans les relevés. Le seul ajout de `explicit: true` au choix du n° 1 donne HTTP 201. C’est un témoin du service. L’assistant ne doit jamais ajouter ce marqueur sans choix réel.

## Ce qu'il faut faire

1. Quand la liste reçue rend la correspondance automatique ambiguë au résumé, **si aucun envoi n’est en cours**, revenir automatiquement aux correspondances de la même recette et signaler la ligne à choisir, comme pour le remplacement manuel perdu d’[E-102](E-102-stale-manual-substitute.md).
2. Empêcher toute nouvelle confirmation incomplète. Dans `ImportCocktailWizard.tsx`, vérifier les choix effectifs de l’aperçu courant avant `confirmMutation.mutate` dans `handleConfirm`. Réutiliser le contrôle de complétude de l’étape des correspondances.
3. Conserver les autres choix, les saisies et le reste du lot. Laisser l’administrateur choisir puis confirmer volontairement.

## Critères d'acceptation

- [x] En français et en anglais, l’arrivée des deux Maison au résumé sans envoi en cours ramène aux correspondances de Punch. La ligne Maison indique « Choix requis » ou « Choice required », sans bouteille présélectionnée. Suivant est désactivé.
- [x] Au clavier comme à la souris, le focus revient à la section nommée des correspondances dans le même dialogue, conformément à [E-87](E-87-wizard-step-focus.md). La ligne signalée est accessible. Une simple mise à jour sur la même étape ne déplace pas le focus et n’interrompt pas la frappe.
- [x] Aucun nouveau POST de confirmation tant que le choix manque. Aucune bouteille, création ou omission n’est choisie d’office. Après sélection d’une des deux Maison, son numéro concorde dans le champ, le résumé et l’unique envoi volontaire avec `explicit: true` pour cette occurrence.
- [x] La destination Rhum, Reserve à 800 ml, les autres saisies et le résultat acquis de Mojito sont conservés. Si la liste arrive avant l’aperçu, le choix reste obligatoire. Une correspondance qui reste unique conserve son comportement.
- [x] Une confirmation en cours garde le résumé et le corps soumis. L’arrivée de la liste ne provoque ni retour aux correspondances pendant l’envoi ni nouvel envoi. Le traitement du succès ou du refus reste inchangé.

## Tests à ajouter ou adapter

- Dans `ImportCocktailWizard.test.tsx`, reprendre le lot avec les deux ingrédients dans le fichier de Punch. Après le refus, retenir les deux réponses avec `holdApiResponse` et les libérer dans les deux ordres. Dans le cas tardif, passer au résumé avec le n° 1 avant de libérer la liste. Vérifier le retour, le focus, la ligne et le compteur bloqué à deux confirmations. Garder les témoins de correspondance unique et de perte manuelle.
- Installer `captureRequest` après le deuxième POST de confirmation. Choisir réellement le n° 1 parmi les deux homonymes et comparer le troisième corps complet à celui de Punch avant actualisation. Seul `explicit: true` s’ajoute à la clé `0`. Pour le n° 2, l’identifiant change aussi. Vérifier le bilan du lot.
- Retenir séparément la réponse du troisième POST, puis livrer la liste pendant l’envoi. Vérifier le résumé soumis et les boutons désactivés. Après refus simulé, Réessayer redemande le choix sans quatrième POST. Contrôler aussi le traitement d’un succès simulé.
- Dans un navigateur, en français et en anglais, au clavier puis à la souris, vérifier le retour automatique, la section active avant tout geste, le trajet par Tab et Maj+Tab, le choix et la confirmation distincte. Réutiliser le parcours du lot de `recipe-import.spec.ts` et ses contrôles de focus et de requêtes.

## Points d'attention

- Garder les règles par occurrence de [C-71](C-71-recipe-import-identity.md) et [C-83](C-83-recipe-import-bottle-resolution.md). Ne changer ni l’API ni le serveur. Ne pas imposer une attente générale du stock. Ne pas annuler ou relancer une confirmation en vol.
- Coordonner les tests et le repli des lignes avec E-86, la présentation à petite largeur avec [E-103](E-103-recipe-match-narrow-width.md) et l’assistant du lot avec [E-116](E-116-mixed-recipe-zip.md). Éviter les modifications simultanées des mêmes fichiers. Aucune des trois fiches n’est un prérequis. Si E-86 est intégrée, reprendre son indication pour une ligne repliée.

## Journal

- 2026-12-30 — Défaut relevé en préparant E-86. Les essais avec réponse retenue distinguent l’envoi en cours du résumé au repos. Dans Chromium, les n° 1 et 2 de Maison sont lisibles dans le champ fermé et au résumé en français et en anglais à 375 et 1 280 px. La mesure porte sur ces deux noms courts.
- 2026-12-30 — Question posée au propriétaire. Quand la liste actualisée impose un choix au résumé au repos, faut-il revenir aux correspondances avec une indication ciblée ou rester au résumé avec une explication, la confirmation bloquée et un moyen de revenir au choix ?
- 2026-12-30 — Décision du propriétaire. « Revenir aux correspondances et signaler la ligne à choisir, comme pour un choix manuel devenu invalide (recommandé) ». La condition de reprise est remplie. La fiche passe à `todo` et `owner: agent`.
- 2026-12-31 — Début sur `ddcabbc6`. E-86, E-103 et E-116 sont inactives. Le retour concerne le résumé au repos. Une confirmation déjà envoyée conserve son résumé jusqu’à la réponse.
- 2026-12-31 — Sur `40c5ecff`, quatre échecs sur neuf essais ciblés. Le résumé reste affiché pour les deux choix tardifs en anglais et le retour en français. Un test isolant le contrôle au clic observe un POST malgré un décompte incomplet simulé. Les cinq témoins passent, dont les réponses 400 et 201 retenues pendant l’envoi.
- 2026-12-31 — Sur `faac70d0`, les neuf essais passent. Le résumé au repos et la commande de confirmation vérifient les choix effectifs avec le même décompte que Suivant. Aucun changement de contrat, de sélection automatique ni d’attente du stock. Les deux choix volontaires de Maison sont comparés au corps complet de Punch refusé. Pour le n° 1 seul le marqueur explicite change, pour le n° 2 l’identifiant change aussi.
- 2026-12-31 — Le premier passage élargi a révélé un ancien test qui attendait l’envoi d’une préférence devenue incomplète. Sur `9632d0d3`, deux cas distinguent le retour sans envoi et le détail du refus simulé d’un envoi déjà parti. Les 373 tests ciblés de dix fichiers passent avec un seul worker, ainsi que les types et le format des deux paquets concernés et le lint frontend.
- 2026-12-31 — Le parcours Playwright anglais du lot retient la lecture du stock jusqu’au résumé et contrôle le focus avant tout geste, puis la navigation, le choix et la confirmation. Il est typé et reste à exécuter. Les contrôles en navigateur en français et anglais au clavier et à la souris, la vérification complète et la relecture indépendante restent à faire. Les cases restent ouvertes.
- 2026-12-31 — Ajout de la fiche [E-152](E-152-recipe-import-replaced-auto-match.md) à `touches` pour suivre séparément le remplacement d’une proposition complète par une autre au résumé. Déjà observé sur `ddcabbc6`, ce cas ne laisse aucun choix manquant. E-152 reste bloquée dans l’attente de la décision du propriétaire.
- 2026-12-31 — Pour E-152, le propriétaire a demandé le retour aux correspondances, le signalement de la ligne modifiée et un choix explicite dans les deux cas de remplacement. L’attente de décision est levée. Cette correction distincte attend la fusion d’E-149.
- 2026-12-31 — Sur une copie jetable de `acfd1044`, les essais Chromium en français et anglais confirment le retour dans le même dialogue, le focus de section, le choix requis et les 800 ml conservés. Au clavier, la touche m choisit le premier homonyme. Au pointeur, les boutons sont cliqués et `selectOption` règle la liste sur le second, sans clic natif sur une option. Sur la même étape, taper 81 puis 5 de part et d’autre de l’actualisation donne 815 sans perte du focus ni enregistrement. Ces variantes remplaçaient le deuxième scénario suivi.
- 2026-12-31 — PR #514 vers `develop` à `750c70fd`. Après intégration de #513, le ciblé de `f6ef0b81` propre passe les 23 commandes sans chemin hors périmètre, dont 3 525 tests frontend à deux workers, deux passages Smoke et 88 exécutions Playwright. Dans `chromium-main`, le parcours suivi Water et Punch passe en 2,9 s avec 32 départs. Il vérifie le signalement de Maison et bascule la ligne depuis son état observé, sans imposer de dépliage automatique. Les trois confirmations répondent 201, 400 puis 201. Les quatre profils comptent 466, 207, 344 et 346 départs, dont neuf connexions et cinq sans réponse. Au moins 134 places libres sur 600, aucun 429 réel ni départ hors fenêtre.
- 2026-12-31 — Les réponses retenues pendant la confirmation, le refus puis Réessayer, le succès final et le stock avant l’aperçu restent des essais jsdom avec MSW. E-152 reste distincte en attente de la fusion d’E-149. Le rapport complet, la CI et la relecture indépendante du commit de clôture seront consignés dans la PR.
