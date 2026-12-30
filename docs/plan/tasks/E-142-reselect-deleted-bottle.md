---
id: E-142
title: "Retirer une bouteille supprimée des préférences du brouillon et empêcher son retour"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: review
owner: agent
depends_on: [E-137]
touches: [frontend/src/queries/invalidate.test.tsx, frontend/src/queries/invalidate.ts, frontend/src/queries/bottles.ts, frontend/src/queries/bottles.test.tsx, frontend/src/queries/cocktails.ts, frontend/src/queries/cocktails.deletion.test.tsx, frontend/src/services/http.ts, frontend/src/components/admin/AdminFeedback.test.tsx, frontend/src/components/admin/useForcedDelete.tsx, frontend/src/components/admin/cocktails/CocktailForm.tsx, frontend/src/components/admin/cocktails/CocktailEditor.tsx, frontend/src/components/admin/cocktails/IngredientRowFields.tsx, frontend/src/components/admin/cocktails/cocktailFormSchema.ts, frontend/src/i18n/locales/admin/fr.json, frontend/src/i18n/locales/admin/en.json]
sources: []
branch: feature/E-142-reselect-deleted-bottle
pr:
---

## Contexte

Après le succès d’un DELETE ordinaire, [E-137](E-137-deleted-preferred-bottle.md) retire la bouteille des préférences du détail en cache. Ce détail initialise les préférences de l’[éditeur](../../../frontend/src/components/admin/cocktails/CocktailEditor.tsx). Les [cases du formulaire](../../../frontend/src/components/admin/cocktails/IngredientRowFields.tsx) dépendent du [stock](../../../frontend/src/queries/bottles.ts), lu séparément. Le PUT reprend les valeurs du [formulaire](../../../frontend/src/components/admin/cocktails/cocktailFormSchema.ts). Une préférence peut donc être absente du détail et rester dans le brouillon ou y revenir.

## Problème constaté

Deux diagnostics temporaires sous Vitest et MSW utilisent le cache de l’application et le formulaire réel sur données synthétiques. La ligne de catégorie préfère les bouteilles 7 et 8. Le lien d’identifiant 8 vise la bouteille 7 et le lien 7 vise la bouteille 8. Les tableaux indiquent les identifiants de bouteilles.

### La 7 est recochée après le succès du DELETE

Sur `5f97240e`, le DELETE de la 7 sans forçage réussit avec un impact vide. À la réouverture de la recette, le GET du détail répond 200 avec la seule préférence 8. Tant que le stock reste ancien, la 8 est cochée et la 7 est proposée décochée.

Dans chaque paire, le seul geste supplémentaire est de recocher la 7 pendant que sa case est disponible, avant de changer le nom. Le tableau donne les identifiants `preferredBottleIds` capturés dans le PUT.

| Relecture du stock | Case 7 à la sauvegarde après le clic | Renommage seul | Clic sur 7 puis renommage |
|---|---|---|---|
| Réponse encore en attente | Cochée | `[8]` | `[8, 7]` |
| Réponse 200 sans 7 reçue après le clic et avant la sauvegarde | Disparue | `[8]` | `[8, 7]` |
| Réponses 429 sur Bouteilles puis à la réouverture | Cochée | `[8]` | `[8, 7]` |

Le détail en cache contient toujours `[8]`. Quand le stock frais arrive, la case 7 disparaît mais le formulaire soumet encore le choix ajouté au brouillon.

### La 9 est cochée pendant que le DELETE de la 7 est en attente

Sur `d4e3b7e0`, la sonde quitte Bouteilles après le départ de l’unique DELETE sans paramètre et avant sa réponse. Elle ouvre la recette dans le même client. Le GET du détail répond 200 avec `[7, 8]`. Les cases 7 et 8 sont cochées, la 9 disponible est décochée. La sonde change le nom de `Original` en `Summer` et, dans une variante sur deux, coche la 9. Elle libère ensuite la réponse du DELETE. Aucun clic sur la 7 dans l’éditeur, aucun changement de case après la réponse.

| DELETE simulé | Saisie avant la réponse | Stock après | Détail en cache après | Cases cochées après | PUT observé |
|---|---|---|---|---|---|
| 200, impact vide | Nom seul | `[8, 9]` | `[8]` | 8 | `[8]` |
| 200, impact vide | Nom et ajout de 9 | `[8, 9]` | `[8]` | 8 et 9 | `[7, 8, 9]` |
| 409, refus | Nom seul | `[7, 8, 9]` | `[7, 8]` | 7 et 8 | `[7, 8]` |
| 409, refus | Nom et ajout de 9 | `[7, 8, 9]` | `[7, 8]` | 7, 8 et 9 | `[7, 8, 9]` |

Après succès, les GET du stock et du détail répondent 200. La case 7 disparaît et seul le lien 7 vers la bouteille 8 reste en cache. Le PUT contient encore l’identifiant de la bouteille 7 après ajout de la 9 avant la réponse du DELETE. Empêcher de recocher la 7 après succès ne suffit donc pas. Après refus, aucune de ces relectures ne part. Les quatre PUT conservent le nouveau nom, la catégorie 1, la quantité 2, l’unité 1 et les choix valides.

Dans les deux diagnostics, la capture s’arrête au corps du PUT. Le 409 concerne exclusivement le DELETE. Aucune réponse de sauvegarde, aucun rejet réel ni aucune persistance serveur n’ont été observés.

## Ce qu'il faut faire

Après confirmation du succès du DELETE ordinaire dans ce client, retirer uniquement la préférence de la bouteille supprimée du brouillon concerné et de la valeur envoyée. Empêcher sa réintroduction depuis un stock périmé. Signaler le retrait par un avis accessible en français et en anglais. Laisser l’administrateur enregistrer sans confirmation supplémentaire. Ne déclencher aucun enregistrement automatique.

## Critères d'acceptation

- [ ] Dans les trois situations de stock périmé, après succès du DELETE, le renommage seul conserve `[8]` et la 7 ne peut plus réintégrer le brouillon ni le PUT, même si sa case disparaît avant la sauvegarde.
- [ ] Si la 9 a été cochée avant la réponse 200 du DELETE, le brouillon et le PUT contiennent exactement `[8, 9]`. Le nom, la catégorie, la quantité, l’unité, les autres préférences valides et les autres saisies sont conservés.
- [ ] Le retrait dans le brouillon est annoncé de façon accessible dans les deux langues. Enregistrer reste possible sans confirmation supplémentaire. Aucun PUT ne part sans action de l’administrateur.
- [ ] En cas de refus ou d’annulation, toutes les préférences et saisies sont conservées, sans faux avis de retrait. Une lecture incomplète ou en erreur, une bouteille vide ou déplacée ne déclenchent aucun retrait.

## Tests à ajouter ou adapter

Reprendre le groupe de suppression ordinaire de [invalidate.test.tsx](../../../frontend/src/queries/invalidate.test.tsx). Charger les deux bouteilles et amorcer le détail avec les deux préférences. Confirmer le DELETE sans paramètre, quitter Bouteilles et rouvrir le formulaire dans les 30 secondes. Contrôler les GET du stock après la suppression et au remontage, ainsi que le détail correct. Dans le diagnostic, quitter Bouteilles annule la relecture encore en attente. Le formulaire en lance une nouvelle. Dans le cas des 429, les deux lectures ont chacune reçu une réponse.

Ne cliquer sur la case de la 7 que si elle est visible, activée et décochée. Comparer les cases visibles, le brouillon, le détail en cache et le corps du PUT pour chaque paire. Vérifier également la conservation d’une autre saisie.

Rejouer les quatre variantes avec la 9 dans la même catégorie. Retenir la réponse du DELETE jusqu’à la fin des saisies. Vérifier le départ de la requête avant le démontage, les identifiants croisés des liens et des bouteilles, les relectures et les cases après la réponse. Après 200, exiger `[8]` pour le nom seul et `[8, 9]` après ajout de la 9. Après 409, exiger respectivement `[7, 8]` et `[7, 8, 9]`. Comparer les tableaux complets pour détecter un identifiant invisible en trop.

Vérifier en français et en anglais le contenu et l’annonce accessible du retrait, l’absence de PUT avant le geste d’enregistrement puis un seul PUT sans nouvelle confirmation. Contrôler le nom et les valeurs de la ligne. Vérifier l’absence de faux avis et la conservation des saisies après refus ou annulation, ainsi qu’en cas de stock incomplet ou de lecture en erreur sans suppression confirmée.

## Points d'attention

Seul le succès du DELETE ordinaire dans ce client établit ici la suppression. Ne rien déduire d’une absence dans le stock, d’une indisponibilité, d’un changement de catégorie, d’une erreur de lecture ou d’un impact vide. Garder les préférées vides ou [déplacées](E-83-show-moved-preference.md) visibles et décochables. Ne pas modifier le couple liste et version du stock partagé avec les imports et les exports. Le contrat d’écriture suivi par [C-102](C-102-recipe-write-conflicts.md) reste hors périmètre.

## Journal

- 2026-12-29 — Constat issu de la relecture d’E-137. Six variantes sur données synthétiques avec un ajout temporaire à `5f97240ea1dc9c9c46302ad32540cb8e6fb568d2`, retiré après le diagnostic. Les 429 simulés concernent le stock. Aucun essai navigateur ou serveur pour ces trois paires.
- 2026-12-29 — Sur `d4e3b7e0509fd83a748643b4521a528627641cbe` propre contre `37e0b4c00f3e579bfa8ced3d8ba7c27aa53870b3`, 648 tests Vitest réussis dans 16 fichiers. Diagnostic MSW distinct sur cette même révision avec quatre variantes temporaires retirées ensuite. La sonde vérifiait la conservation des valeurs valides. La capture du PUT a révélé la 7 en trop quand la 9 était cochée avant le succès du DELETE. Aucun essai sur pile pour ces variantes.
- 2026-12-29 — Décision du propriétaire pour le brouillon déjà modifié avant le retour du DELETE. « Retirer seulement la bouteille supprimée, afficher un avis et permettre d’enregistrer ». Extension de `touches` à `CocktailEditor.tsx` pour traiter le champ déjà modifié sans réinitialiser les autres saisies, et à `frontend/src/i18n/locales/admin/fr.json` et `en.json` pour l’avis accessible dans les deux langues. Correction à réaliser dans E-142 après E-137.
- 2026-12-29 — Tests seuls sur `ee1b34fc` depuis `008e5c4c` après #503. Les huit témoins d’E-137 passent. Sous MSW, le renommage seul envoie bien `[8]`. Dans les trois paires, recocher la 7 donne `[8, 7]` dans le brouillon et le PUT. L’ajout de la 9 avant le succès donne `[7, 8, 9]` et le focus revient au corps de page. Les deux refus conservent les choix.
- 2026-12-29 — Sur `5a8801e5`, le succès ordinaire de la session retire la préférence de chaque ligne concernée, y compris pendant la validation. Un avis de statut français ou anglais signale le retrait effectif. Un GET commencé après la confirmation doit réussir pour renouveler les choix. Aucun changement de la liste et de sa version partagées. Ajout du test associé [bottles.test.tsx](../../../frontend/src/queries/bottles.test.tsx) à `touches` après contrôle des tâches actives, pour isoler les lectures concurrentes, les changements de session et le signal de lecture de l’import.
- 2026-12-29 — Les six variantes de stock périmé gardent `[8]`. Avec ou sans ajout de 9, le PUT volontaire unique contient respectivement `[8, 9]` ou `[8]` après succès, `[7, 8, 9]` ou `[7, 8]` après refus. Deux retraits avant le même rendu ont révélé un retour du focus au corps de page. Le repli ignore désormais les deux cases et rejoint l’unité si nécessaire. Sous Node 26, les 3 368 tests frontend passent dans 195 fichiers, avec 121 lignes modifiées couvertes sur 121. Types, lint, format, compilation et contrôle CSS réussis. Chargement public de 139,85 ko gzip sur 140. Contrôles locaux sur données synthétiques, sans mesure de persistance. Vérification réelle du workflow, parcours sur piles, publication et relecture indépendante à venir.
- 2026-12-29 — Après deux relectures statiques de `a1b00dfa`, les [tests de l’éditeur monté](../../../frontend/src/queries/cocktails.deletion.test.tsx) seuls sur `d9b04623` reproduisent douze échecs sur treize cas. Le POST antérieur remet la 7 en cache après la photo. Une écriture en pause envoie encore `[7, 8, 9]` à la reconnexion. La réponse d’un PUT déjà parti efface une nouvelle sélection explicite après relecture fraîche. Au changement de session, les lignes divergent, une confirmation peut manquer le brouillon et une ancienne réponse peut encore déclencher une notification ou une relecture. La rotation locale du jeton conserve déjà la génération.
- 2026-12-29 — Extension de `touches` après contrôle des tâches actives, sans recoupement. Le nouveau test garde la navigation et la confirmation réelles pendant l’attente de l’aperçu. [Les mutations](../../../frontend/src/queries/cocktails.ts) appliquent les confirmations à la recette validée au départ réseau et réutilisent le filtre d’E-137 pour le détail créé. Le [traitement de suppression](../../../frontend/src/components/admin/useForcedDelete.tsx) ignore les annulations liées à un changement de session. Les abonnements des lignes restent communs au client.
- 2026-12-29 — Sur `18416855`, les treize cas passent. Réouverture après photo et seul PUT `[8]`, reprise volontaire avec `[8, 9]` sans les saisies ultérieures, aucun rejeu d’un PUT parti. Le brouillon conserve les nouvelles saisies et la référence permet de retrouver un formulaire sans modification. Les 3 381 tests frontend passent dans 196 fichiers. Les 160 lignes modifiées mesurées contre `008e5c4c` sont couvertes. Format, types, lint, compilation, budget public de 139,86 ko gzip sur 140 et contrôle CSS réussis. Vérification réelle, parcours sur piles, publication et nouvelle relecture à venir.
- 2026-12-29 — Fusion locale de #504 sur `c2ec9401`, 69 tests ciblés réussis. Après deux relectures, les tests seuls sur `c6c2e2dd` donnent dix échecs sur quarante. Après départ confirmé de l’éditeur, le POST ou PUT en pause manque le retrait. Deux suppressions avec relecture entre elles laissent partir `[7, 8, 9]`. Le passage à une autre session sur le même stock après 429 permet encore `[8, 7]`. L’expiration courante perd son explication, tandis qu’un 401 de l’ancien jeton après rotation en affiche une à tort.
- 2026-12-29 — Extension de `touches` sans recoupement avec E-136 ou E-96. Le [client HTTP](../../../frontend/src/services/http.ts) identifie le rejet qui a effectivement clos la session pour préserver son explication, sans modifier les règles d’authentification. Le [test des notifications](../../../frontend/src/components/admin/AdminFeedback.test.tsx) réutilise l’application et ses fournisseurs pour contrôler suppression ordinaire et forcée, redirection et reconnexion.
- 2026-12-29 — Sur `c3b6b777`, la soumission suit les confirmations de sa génération jusqu’au départ réseau même après démontage. Les exclusions restent liées à l’entrée de stock conservée. Le PUT unique contient `[9]` après deux retraits, `[8, 9]` après un et `[7, 8, 9]` après refus. Une photo refusée après deux retraits peut être renvoyée sans seconde création. Le 401 courant est expliqué une fois en français ou en anglais. Le lint a conduit à corriger le rappel d’un test de stockage sur `196bb3d5`. Les 94 tests ciblés et les 3 399 tests frontend dans 196 fichiers passent sur cette dernière révision. Les 173 lignes modifiées mesurées contre `6c0ba76e` sont couvertes. Format, types, lint, compilation, contrôle CSS et budget public de 139,90 ko gzip sur 140 réussis. Vérification réelle, parcours sur piles, publication et nouvelle relecture à venir.
- 2026-12-29 — Après relecture de `cc605540`, les tests seuls sur `9edf3a34` reproduisent dix échecs sur 52. En A, le POST répond 201 avec `[7, 8]`, puis l’envoi de la photo commence. Après passage en B, le DELETE envoyé et accepté en B retire la 7 du brouillon. Malgré un GET frais, le retour de la photo la rétablit dans le détail puis le PUT. Une écriture en pause manque aussi ce retrait. Un 401 sans jeton perd son refus traduit.
- 2026-12-29 — Sur `24e19d9b`, le contrôle de génération porte sur le DELETE de bouteille. Si la réponse à un DELETE envoyé en A arrive en B, ce client l’ignore. Le serveur a pu appliquer la suppression déjà transmise. Une suppression ordinaire réussie en B sur le même client corrige la copie validée en A jusqu’à son départ réseau, même après démontage. Si l’écriture reprend en B, elle envoie une fois `[8, 9]` sans les saisies ultérieures. Dans le cas à deux retraits, les deux clics et départs des DELETE précèdent la pause et la sortie. Les réponses suivent la sortie avec une relecture entre elles, puis le PUT envoie `[9]`. Aucune règle de transfert ou de rejeu entre connexions n’est ajoutée.
- 2026-12-29 — Après le départ réseau, l’éditeur encore monté préserve les retraits appliqués au brouillon quand la sauvegarde ou la photo répond. La référence et le détail avec photo conservent `[8]`, comme le seul PUT après réouverture et renommage volontaire. Une nouvelle sélection explicite après GET frais reste à enregistrer.
- 2026-12-29 — Après déconnexion externe avant le dernier clic ordinaire ou forcé, un DELETE sans jeton recevant un 401 dans la même génération sans session affiche un refus unique en français ou en anglais, sans déconnexion ni relecture. Une nouvelle connexion avant la réponse écarte ce refus. Seul le 401 authentifié qui a clos la session explique la redirection. La rotation locale conserve la génération. Ces règles concernent le DELETE de bouteille. L’aperçu GET et les autres requêtes gardent leur traitement.
- 2026-12-29 — Sur `24e19d9b`, les 217 tests ciblés et les 3 413 tests frontend dans 196 fichiers passent. Les 171 lignes modifiées mesurées contre `6c0ba76e` sont couvertes. Format, types, lint, compilation et contrôle CSS réussis. Chargement public de 139 905 octets gzip sur 140 000. Vérification réelle, parcours sur piles, publication et nouvelle relecture à venir.
- 2026-12-30 — Après relecture de `f2b39e3b` sur `6888be57`, les tests seuls sur `e7ab43ec` reproduisent quatre échecs sur 33 dans l’éditeur routé. Sous MSW, le PUT de Summer `[7, 8, 9]` est appliqué avant la suppression ordinaire de la 7. Le GET de Summer `[8, 9]` atteint le cache avant la réponse du PUT. Il écrase le retour à Spritz et, dans une variante, recoche la 9. La garde disparaît puis l’éditeur se ferme. Même sans nouvelle saisie ou en cas de refus du PUT, le bouton redevient actif avant la réponse.
- 2026-12-30 — Sur `e0d85b9a`, le retrait et son avis restent immédiats. Pendant la soumission, le GET met à jour le cache sans réinitialiser les champs. Après succès, le brouillon reste sur Spritz `[8, 9]` ou `[8]`, avec la garde active. Seul un second clic envoie ces valeurs. Sans nouvelle édition, la réouverture montre Summer `[8, 9]` sans modification. Après refus, la note relue rejoint la description saisie pendant l’attente et un nouvel enregistrement est possible. Un seul client, sans changement de session ni modification du contrat d’écriture.
- 2026-12-30 — Les 255 tests ciblés de huit fichiers passent sur `e0d85b9a`, dont la relecture hors écriture d’E-137, les photos et les reprises après démontage. Types, lint, format, compilation et contrôle CSS réussis. Le budget public échoue à 140 002 octets gzip sur 140 000, contre 139 995 sur `f2b39e3b`. Les cinq préchargements sont identiques et seuls les noms de fichiers référencés diffèrent dans l’entrée. Seuil inchangé, E-144 reste séparée. Vérification réelle de la nouvelle tête, parcours sur piles, publication et nouvelle relecture à venir.
- 2026-12-30 — Après relecture de `ea7db4c4`, les tests seuls sur `c4e5f8d6` reproduisent sept pertes sur 42 cas routés. Quand MSW simule une réponse perdue après écriture et suppression de la 7, le GET de Summer `[8, 9]` efface le retour à Spritz `[8]` dans quatre ordres de livraison et de saisie. Après un refus 400, une note distante remplace la note volontairement vidée dans deux ordres. Une ligne retirée réapparaît aussi. Un témoin supplémentaire a mis en défaut une première correction locale si un deuxième PUT était refusé avant le GET.
- 2026-12-30 — Sur `f8e7e692`, après échec de la sauvegarde ayant croisé la suppression, la première relecture différente compare le brouillon aux valeurs initiales et à la copie du clic, corrigées des retraits. Les champs intacts reprennent les données reçues. Chaque liste éditée reste entière pour éviter de confondre deux lignes après retrait. Le focus est conservé sur la case, la note ou l’étape testée. L’avis reste visible, la garde est active après réception de Summer face au brouillon Spritz et seul un nouveau clic envoie Spritz `[8]` ou l’effacement `notes: null` selon le cas.
- 2026-12-30 — Les 266 tests ciblés de huit fichiers passent sur `f8e7e692`, dont 44 cas routés. Ils couvrent aussi la note non retouchée, E-137 hors écriture, un nouvel envoi réussi ou refusé avant le GET retardé, un deuxième retrait, les photos, le démontage et les changements de session. Ces témoins sur un client ne définissent pas de résolution de conflits entre rédacteurs. Mesures de la nouvelle tête consignées séparément. Vérification réelle, parcours sur piles, publication et nouvelle relecture à venir.
