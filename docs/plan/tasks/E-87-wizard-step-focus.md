---
id: E-87
title: "Garder le focus dans l’assistant d’import quand l’écran change"
phase: E
lane: frontend
criticite: basse
effort: M
status: review
owner: agent
depends_on: [C-83]
touches: [frontend/src/components/import/WizardModal.tsx, frontend/src/components/import/ImportCocktailWizard.tsx, frontend/src/components/import/ImportCocktailWizard.test.tsx, frontend/src/components/import/ImportBottlesWizard.tsx, frontend/src/components/import/ImportBottlesWizard.test.tsx, e2e/tests/recipe-import.spec.ts, e2e/tests/bottle-import.spec.ts, docs/plan/tasks/E-143-recipe-import-double-click.md]
sources: []
branch: fix/E-87-wizard-step-focus
pr:
---

## Contexte

Constat fait pendant [C-83](C-83-recipe-import-bottle-resolution.md). L’assistant d’import d’une recette et celui des bouteilles partagent `WizardModal`. Chaque étape remplace le contenu de la fenêtre, avec le bouton qui vient d’être activé.

## Problème constaté

**Observé dans jsdom, avec le même résultat sur `75682280` et sur `45621873`.** C-83 n’a donc rien changé.

- **Après « Refresh matches ».** Le bouton disparaît et le focus passe sur `BODY`, que les bouteilles arrivent avant ou après l’aperçu.
- **Autres étapes de l’import de recette.** Même résultat pour Suivant, Retour, la confirmation acceptée ou refusée, un nouvel essai, la recette suivante d’un lot et le bilan.
- **Import de bouteilles.** Le focus passe sur `BODY` vers l’étape des lignes et vers le résultat. Entre les lignes et la confirmation, il reste sur le même bouton du pied de page, dont le texte passe de « Next » à « Confirm import ». Au retour, il reste sur « Back ».

**Confirmé dans Chromium pour deux étapes de l’import de recette.** Le parcours ajouté par C-83, joué par la CI sur `f4bee8ab` au format ordinateur, relève `BODY` comme élément actif après la confirmation refusée, puis après « Refresh matches ». Le premier bouton est cliqué, le second est activé avec Entrée. Depuis `BODY`, tous les arrêts de Tab du parcours restent ensuite dans la fenêtre, jusqu’au bouton « Refresh matches », puis jusqu’à la ligne de la bouteille. Le focus est donc perdu, mais Tab permet de revenir dans la fenêtre.

**À ne pas confondre avec la conservation du focus.** Une fois l’aperçu actualisé affiché, un clic dans le champ Capacité y place le focus. Il y reste quand les bouteilles arrivent et changent l’état d’une autre ligne. Ce résultat ne dit rien du focus juste après « Refresh matches ». L’état replié de cette ligne relève d’[E-86](E-86-folded-row-required-choice.md).

**Limites.** jsdom ne reproduit ni la fenêtre modale native, ni le point de départ de Tab après le retrait d’un élément. La sonde a trouvé le bouton de fermeture au premier Tab, mais un navigateur peut faire autrement. Le parcours Chromium ne couvre ni Maj+Tab, ni les autres étapes, ni l’import de bouteilles, ni le format téléphone.

**À observer dans un navigateur.**

- L’élément actif après les autres changements d’étape des deux assistants, au clavier et à la souris.
- Les arrêts de Tab et Maj+Tab ensuite : le premier contrôle atteint, et toute sortie de la fenêtre.
- Un double appui sur Entrée à l’étape des lignes de l’import de bouteilles : le même bouton confirme-t-il l’import sans que l’administrateur ait lu le résumé ?
- Ce qu’annonce un lecteur d’écran à l’arrivée sur une étape, sur une erreur et sur le résultat.

## Ce qu'il faut faire

1. Observer d’abord ces points dans un navigateur, sur ordinateur et à 375 px, et les consigner au Journal. Partir des deux étapes déjà relevées par le parcours de C-83.
2. Après chaque changement d’écran, placer le focus dans la fenêtre, à un endroit visible et prévisible, avec une seule règle partagée par les deux assistants.
3. Chercher d’abord un mécanisme existant à réutiliser. Consigner la règle au Journal. Si plusieurs comportements restent défendables, soumettre le choix au coordinateur avant de coder.

## Critères d'acceptation

- [ ] Après chaque changement d’étape des deux assistants, le focus est sur un élément visible de la fenêtre et jamais sur `BODY`, dans un navigateur.
- [ ] Depuis cet élément, chaque arrêt de Tab et de Maj+Tab vérifié sur le chemin des contrôles de l’étape reste dans la fenêtre.
- [ ] Une même touche maintenue ou répétée ne confirme pas un import avant que le résumé ait reçu le focus.
- [ ] Une mise à jour des données sans changement d’étape ne déplace pas le focus et n’interrompt pas la frappe.
- [ ] À la fermeture, le focus revient comme avant sur le contrôle qui a ouvert l’assistant.
- [ ] Les choix, les saisies et le contenu envoyé sont inchangés.

## Tests à ajouter ou adapter

- `ImportCocktailWizard.test.tsx` et `ImportBottlesWizard.test.tsx` : l’élément actif après chaque étape, y compris l’erreur, l’actualisation et la recette suivante d’un lot. Garder un cas où le focus est dans un champ pendant l’arrivée des bouteilles.
- Parcours Playwright : relever l’élément actif après chaque étape, puis vérifier que chaque arrêt de Tab reste dans la fenêtre, avec `tabInDialogTo` de `recipe-import.spec.ts`. Remplacer le simple relevé après « Refresh matches » par un résultat attendu. Couvrir au moins une étape de l’import de bouteilles et mesurer le coût en requêtes.
- Contrôle axe et contour du focus à 375 px. Essayer si possible un lecteur d’écran. À défaut, l’indiquer comme limite.

## Points d'attention

- Ne pas recréer la fenêtre à chaque étape : elle perdrait le piège à focus natif et le retour du focus à la fermeture.
- Un focus déplacé ne doit pas faire défiler la liste hors de vue ni ouvrir le clavier d’un téléphone.
- [E-86](E-86-folded-row-required-choice.md) modifie les mêmes tests. Coordonner l’ordre des deux fiches.
- [E-85](E-85-preference-untick-focus.md) traite un autre focus perdu, dans le formulaire d’un cocktail. Comparer les deux règles.

## Journal

- 2026-12-22 — Créée pendant C-83 (PR #389), identifiant réservé par le coordinateur. Sonde jsdom temporaire, non versionnée, avec des résultats identiques sur `75682280` et `45621873`. Aucun navigateur utilisé pour ce constat. La date d’apparition du défaut n’est pas établie : seul le bouton « Refresh matches » vient de C-71, qui n’est pas publiée.
- 2026-12-23 — Première observation dans un navigateur, par la CI de C-83 sur `f4bee8ab` (run 51177607461, job 158063429203) : `BODY` après la confirmation refusée et après « Refresh matches », puis des arrêts de Tab qui restent dans la fenêtre. La sonde jsdom rejouée sur `1c0f973f` et sur la fusion `2d2a1039` donne les mêmes résultats qu’avant. E-85 est intégrée, son lien est ajouté.
- 2026-12-29 — **Premier bilan avant correction** sur `37e0b4c0` avec E-126. 140 parcours à la souris et au clavier dans Chromium 1255 sans interface, à 375 × 667 et 1 440 × 900, sur le build local avec API simulée et données synthétiques.
  - **Recettes.** À l’ouverture, la croix reçoit le focus. Sans navigation pendant les requêtes, les 376 arrivées sur un écran prêt et les 240 relevés pendant les attentes ou envois donnent `BODY` alors que `document.hasFocus() === true`. La fenêtre perd le focus dès le changement d’écran, avant toute nouvelle pression de Tab. Cela inclut le refus puis l’actualisation de C-83 dans les deux ordres d’arrivée des réponses, les retours, les nouveaux essais, la recette suivante, le bilan, le succès simple et le retour automatique aux ingrédients quand le stock invalide le résumé.
  - **Saisies.** L’actualisation conserve la catégorie choisie et les 800 ml. Dans huit essais, saisir 81, recevoir les bouteilles puis saisir 5 garde le même champ actif sans défilement et envoie 815 ml. Pour chaque scénario, les corps des confirmations interceptées sont identiques entre tailles, modes et sens de navigation.
  - **Bouteilles.** Depuis [E-112](E-112-bottle-import-recovery.md), les 760 relevés trouvent le focus sur la section nommée, dont le haut reste visible, y compris pendant les attentes, en erreur et à la reprise. Sur le bouton « Suivant » de l’étape des lignes, huit doubles appuis sur Entrée et huit maintiens simulés avec cinq répétitions donnent le focus au résumé avant le deuxième appui ou la première répétition. Aucun POST de confirmation, puis exactement un par parcours après activation volontaire de « Confirmer ». Les 140 fermetures finales des deux assistants rendent le focus à « Importer ».
  - **Trajets internes.** Sur les écrans prêts après ouverture, les 316 premiers Tab et 316 premiers Maj+Tab restent dans la fenêtre, avec un contour visible. Maj+Tab atteint la croix. Après le refus de C-83, Tab passe par Fermer et Voir le résumé avant Actualiser. Après actualisation, il passe par la catégorie, ses deux actions et la liste avant la ligne de bouteille. La coordination confirme qu’il faut vérifier chaque arrêt des deux sens jusqu’aux contrôles et à la croix, sans intercepter Tab.
  - **Limite native du document.** Au-delà du dernier contrôle dans le sens parcouru, y compris pendant une attente sans action suivante, Chromium peut quitter le document. Sur 9 428 arrêts incluant les tours complets, 1 492 donnent alors `BODY` avec `document.hasFocus() === false`. Aucun contrôle de la page derrière la fenêtre ne reçoit le focus. Dans les 1 332 cas où la même combinaison est pressée à nouveau, elle ramène le focus dans la fenêtre. Documenter cette limite séparément de la perte de focus à l’arrivée.
  - **Accessibilité.** À 375 px, 207 contrôles axe sans violation. Le contour clavier de la section des bouteilles reste visible en haut et sur les côtés, même si le bas dépasse la fenêtre. Aucun lecteur d’écran ni téléphone réel utilisé. Les rôles `alert` et `status` observés ne permettent pas de conclure sur les annonces vocales.
- 2026-12-29 — **En attente du propriétaire.** Quelle cible commune doit recevoir le focus à chaque nouvel écran et à chaque nouvelle recette, la section nommée existante ou un titre d’étape visible ? La coordination a posé la question. La section d’E-112 est recommandée pour réutiliser `StepContent` dans `WizardModal` sans ajouter de titre ni activer une action ou un champ. Un titre aurait un contour plus court, mais il faudrait aussi en prévoir un sur les écrans sans indicateur. E-85 déplace le focus au clavier quand une case disparaît dans le même écran. Ici, la règle doit couvrir aussi la souris et préserver la frappe quand seules les données changent. **Reprise** après réponse explicite du propriétaire et consignation de son choix au Journal, avant toute modification applicative.
- 2026-12-29 — **Décision du propriétaire.** « Viser la zone nommée de chaque étape, comme pour les bouteilles, sans ajouter de texte à l’écran ». La condition de reprise est levée. La branche réservée signale le travail en cours. Les deux assistants partageront la zone de `WizardModal`, nommée avec les traductions existantes.
- 2026-12-29 — **Correction locale.** Dans `f59aad67`, `WizardModal` reprend `StepContent` des bouteilles. Le focus va à la section nommée à l’ouverture et à chaque changement d’écran, de recette ou d’état d’envoi. Le dialogue reste monté. Seul son défilement revient en haut. Une saisie, une nouvelle traduction ou une mise à jour des listes sans changement d’écran ne déplace pas le focus. Huit contrôles Vitest échouaient auparavant, dont le passage en français pendant la saisie du nom d’une catégorie de bouteilles.
- 2026-12-29 — **Question d’abandon.** Si une réponse arrivait pendant la question ouverte par la croix, Chromium rendait le focus à la croix en quittant la question. Dans `4c53dfd1`, la question garde la priorité. À sa fermeture, la nouvelle étape reprend le focus depuis la croix ou `BODY`. Les 16 essais avec aperçu ou confirmation en attente passent, y compris « Rester » et la fermeture automatique de la question après succès.
- 2026-12-29 — **Comparaison de `37e0b4c0` et `4c53dfd1`.** Même protocole sur 140 parcours. Les 1 716 relevés trouvent la section nommée active, haut visible, sans recréer le dialogue. Les 376 arrivées principales sur une recette prête passent de `BODY` à la section. À 375 px, contour clavier de 2 px sur les 414 relevés au clavier, aucun débordement horizontal et aucune violation signalée par axe sur 207 contrôles, ni sur les 22 complémentaires. Les limites concernant le lecteur d’écran et le téléphone réel demeurent.
  - Sur 9 428 arrêts, 8 012 restent dans le dialogue et 1 416 correspondent à la sortie native du document. Aucun arrêt dans la page sous le dialogue. Les 1 332 pressions suivantes mesurées après une sortie ramènent le focus dans la fenêtre. Les 140 fermetures finales le rendent au déclencheur.
  - Les 3 140 appels simulés restent identiques en nombre et par route. Les 220 confirmations conservent leurs corps JSON. La saisie aboutit à 815 ml sans déplacement dans les huit essais tardifs. Sur chaque assistant, huit doubles appuis et huit maintiens d’Entrée ne confirment rien avant l’action volontaire. Les huit paires de la recette font partie des essais complémentaires.
  - Les deux parcours de `recipe-import.spec.ts` vérifient la zone avant toute touche et chaque arrêt interne jusqu’aux contrôles et à la croix. Le parcours des bouteilles vérifiait déjà les zones et le double appui. Aucun appel ajouté. Les séquences d’interface des deux parcours de recette rejouées avec API simulée coûtent respectivement 13 et 27 appels du navigateur par largeur. Le coût sur pile isolée reste à mesurer.
- 2026-12-29 — **Relecture locale.** Sur `4c53dfd1`, Node 26.15.0, les 3 298 tests frontend passent à deux workers. Couverture de 99,61 % des lignes, 96,21 % des branches, 99,13 % des fonctions, 99,15 % des instructions et 31/31 lignes modifiées. Audit de production frontend, lint, types, format, build, CSS et budget public (139,85 ko gzip sur 140) conformes. Types et format Playwright conformes. Critères ouverts en attendant la relecture, les vérifications réelles sur pile isolée et la PR sur signal de la coordination.
- 2026-12-29 — **Complément demandé en relecture.** La coordination autorise l’ajout de `e2e/tests/bottle-import.spec.ts` à `touches` pour vérifier chaque arrêt entre le résumé, Retour, Confirmer et la croix, dans les deux sens. Garder le parcours d’E-112 et ses contrôles de reprise, sans ajouter d’appel ni de parcours.
- 2026-12-29 — **Double clic distinct de la répétition clavier.** Avec l’accord de la coordination, ajout de la seule fiche [E-143](E-143-recipe-import-double-click.md) à `touches` pour suivre un défaut antérieur à E-87. Sur une recette simple, le second clic de souris simulé au même endroit sur « Suivant » atteint « Confirmer l’import » et envoie un POST à l’API simulée, même quand la section garde le focus. Reproduit à 375 et 1 440 px sur `37e0b4c0`, `4c53dfd1` et `72298d4b`. Aucun changement de la confirmation des recettes dans E-87.
- 2026-12-29 — **Corrections de relecture dans `72298d4b`.**
  - **CSV refusé.** Après Tab jusqu’à Suivant, déposer un fichier invalide et accepter l’abandon du précédent supprimait Suivant et laissait `BODY` actif sur `4c53dfd1`. Une nouvelle erreur locale a désormais sa propre identité. Les quatre essais, avec et sans erreur d’aperçu préalable, donnent le focus à la section nommée par l’erreur. À 375 px le dialogue revient en haut depuis 118 ou 180 px. Une sélection valide garde le contrôle actif. Le passage au français entre les frappes « Rh » et « um » conserve le champ et sa valeur.
  - **Fermeture de la question.** En séquence native ordinaire, Maj+Tab après « Rester » atteignait déjà la croix. En retardant artificiellement l’événement `close` jusqu’après cette touche, `4c53dfd1` annulait le déplacement. Le changement de l’attribut `open` permet maintenant de reprendre le focus dès la fermeture effective, même si le document avait perdu le focus pendant la question. Les 14 essais complémentaires préservent les déplacements volontaires, la frappe, le retour au déclencheur et la réouverture. Le cas de deux transitions derrière la même question utilise une seconde transition provoquée par script.
  - **Stock retardé.** Avant correction, Tab sautait à « Retirer la préférence » aux deux largeurs. Le parcours attend maintenant l’activation de « Utiliser existant » sur la ligne du conflit et vérifie que Tab atteint ce même bouton. Toujours 13 et 27 appels simulés par largeur pour les deux recettes. En français et en anglais, les résumés des deux assistants donnent les arrêts Retour, Confirmer, Retour, Fermer avec deux Tab puis deux Maj+Tab. Aucun POST de confirmation avant la décision volontaire sur ces trajets clavier.
- 2026-12-29 — **Relecture locale sur la base `37e0b4c0`.** Les 140 parcours rejoués sur `72298d4b` reproduisent les 1 716 arrivées sur la section, les 414 contours clavier à 375 px, les 1 416 sorties natives du document sans arrêt dans la page sous le dialogue et les 140 retours au déclencheur. Mêmes 3 140 appels simulés et mêmes corps pour les 220 confirmations. Aucune violation signalée sur 207 contrôles axe principaux, 22 complémentaires et 27 de relecture. Les 3 300 tests frontend passent à deux workers, couverture de 99,61 % des lignes, 96,24 % des branches, 99,13 % des fonctions, 99,15 % des instructions et 38/38 lignes modifiées. Contrôles du paquet et types et format Playwright conformes. La référence partagée a avancé à `70f93268` avec F-27. Restent la vérification sur base actualisée, la pile isolée, la validation complète et la relecture indépendante. Critères ouverts et PR en attente.
- 2026-12-29 — **Fusion et ciblé avant correction de la sélection.** Fusion de `70f93268` dans `6a0cdfdf`, sans conflit. Les 23 commandes du ciblé passent, dont 3 329 tests frontend, Smoke et 88 exécutions Playwright. Sur les quatre piles Playwright, respectivement 466, 201, 345 et 347 requêtes sur 600, sans 429. Les deux parcours de recettes coûtent 19 et 32 appels, dont 14 et 28 du navigateur. Les autres couvrent les préparations, l’ajout de l’homonyme et les lectures de contrôle. E-112 coûte 27 appels, dont deux préparations et deux confirmations relayées par le client API. Les assertions de focus n’ajoutent aucun appel.
- 2026-12-29 — **Sélection de texte dans `ec7c53d6`.** Sur `6a0cdfdf`, quand la section garde le focus, le second appui d’un double clic commencé sur le résumé ou l’erreur de recette empêche de sélectionner un mot. Trois nouveaux tests reproduisent l’annulation avant correction. La protection de l’écran suivant ne couvre désormais que les appuis qui prolongent le geste précédent. Le premier appui ordinaire la retire. Un changement d’écran la réarme.
  - À 375 et 1 440 px, le premier double clic et les suivants sélectionnent le mot voulu, comme le glisser. Dans les deux assistants, seul ce mot est remplacé dans le champ. Sur Suivant des bouteilles, le second appui atteint encore le dialogue sans confirmer. Le double clic de recette suivi par E-143 envoie toujours un POST simulé. Le traitement du clic est inchangé.
  - Sur le build corrigé, les 140 parcours avec API simulée gardent les 1 716 arrivées sur la section, les 414 contours clavier à 375 px et les 140 retours au déclencheur. Mêmes 3 140 appels et mêmes corps des 220 confirmations. Les quatre contrôles de simulation de soirée de F-27 passent aussi. Aucune violation signalée sur 260 contrôles axe au total. Aucun lecteur d’écran ni appareil réel utilisé.
  - Les 3 332 tests frontend passent à deux workers, dont les trois nouveaux. Couverture de 99,62 % des lignes, 96,32 % des branches, 99,14 % des fonctions, 99,18 % des instructions et 39/39 lignes modifiées. Contrôles du paquet, budget public (139,88 ko gzip sur 140), types et format Playwright conformes. Le ciblé de `6a0cdfdf` ne couvre pas ce correctif. Critères ouverts en attendant les vérifications sur la nouvelle tête, la relecture indépendante et la PR.
