---
id: E-86
title: "Signaler une ligne d’import repliée dont le choix devient obligatoire"
phase: E
lane: frontend
criticite: basse
effort: S
status: blocked
owner: mixed
depends_on: [C-83]
touches: [frontend/src/components/import/ImportEntityRow.tsx, frontend/src/components/import/ImportEntityRow.test.tsx, frontend/src/components/import/ImportStepResolve.tsx, frontend/src/components/import/ImportCocktailWizard.test.tsx, frontend/src/i18n/locales/admin/, e2e/tests/recipe-import.spec.ts]
sources: []
branch:
pr:
---

## Contexte

Constat fait pendant [C-83](C-83-recipe-import-bottle-resolution.md). À l’étape des correspondances, l’assistant d’import d’une recette replie les lignes reconnues et déplie les autres. Depuis [C-71](C-71-recipe-import-identity.md), il recalcule la correspondance d’une bouteille quand la catégorie de destination ou la liste des bouteilles change. Une bouteille reconnue peut alors demander un choix.

## Problème constaté

`ImportEntityRow` ne décide de l’état replié qu’à son premier affichage. Une ligne repliée parce que reconnue le reste quand le choix devient obligatoire. La même sonde donne le même résultat sur `75682280`, avant C-83, et sur `45621873`.

**Origine.** D’après la lecture du code, le défaut vient de C-71 et n’est pas publié. La version 1.23.0 replie déjà une ligne reconnue à son premier affichage, mais elle ne recalcule pas la correspondance d’une ligne affichée et n’a pas de bouton d’actualisation. Le commit `5e870081` de C-71 ajoute les deux, et aucun tag ne le contient. La sonde n’a pas été lancée sur 1.23.0.

**Observé dans jsdom, en anglais, avec une API simulée.**

| Situation | Ligne qui demande un choix |
| --- | --- |
| L’administrateur choisit une catégorie qui contient deux bouteilles du même nom | Repliée |
| Même changement, ligne dépliée à la main auparavant | Dépliée |
| Actualisation après un refus, un homonyme étant apparu : les bouteilles arrivent après l’aperçu | Repliée |
| Même actualisation, les bouteilles arrivent avant l’aperçu | Dépliée |
| La ligne réutilise une création, l’administrateur la replie, puis ignore la ligne source | Repliée |
| La ligne demande déjà un choix et l’administrateur la replie | Repliée, de son fait |

**Le changement de catégorie suffit.** Le premier cas est déterministe : il ne dépend d’aucun délai réseau. Le troisième et le quatrième montrent que, pour le même stock, l’affichage dépend de l’ordre des réponses.

Reproduction la plus simple :

1. Avoir une bouteille Maison dans Rhum et deux bouteilles Maison dans Cane.
2. Importer une recette qui utilise Maison, de catégorie Rhum. Les deux lignes, catégorie et bouteille, sont reconnues et repliées.
3. Déplier la catégorie et choisir Cane.

Conséquences observées quand une ligne reconnue ou déjà choisie se met à demander un choix en restant repliée (premier, troisième et cinquième cas) :

- **Bouton Suivant.** Il passe d’actif à désactivé. Le message au-dessus de la liste passe de « All dependencies are resolved » à « 1 dependency to resolve », dans un élément `role="status"`. Ni ce message ni le bouton ne nomment la ligne, et le bouton n’a pas de description accessible.
- **Ligne.** Son badge passe à « Choice required », y compris dans le nom accessible de l’en-tête. L’explication, les boutons de choix et la liste des bouteilles sont absents de la page tant qu’elle est repliée.
- **Clavier.** Quand la ligne change d’état, le focus reste sur le contrôle utilisé, ce qui est voulu. L’en-tête de la ligne reste atteignable avec Tab, mais la touche suivante passe à la ligne d’après sans rencontrer de choix. Il faut déplier la ligne avec Entrée, et le focus reste alors sur l’en-tête.
- **Sélections.** Rien n’est perdu : la capacité saisie sur une autre ligne est conservée, et la confirmation envoie cette saisie et la bouteille choisie.

Dans le cas de l’arrivée tardive, tant que les bouteilles ne sont pas arrivées, l’ancienne correspondance reste affichée, le message annonce que tout est résolu et Suivant est actif.

**Cas voisin observé : de reconnue à « à créer ».** L’administrateur choisit une catégorie qui ne contient aucune bouteille de ce nom. La ligne reste repliée, avec le badge « To create ». Le message annonce que tout est résolu et Suivant reste actif. La demande envoyée à l’API simulée crée alors une bouteille de 700 ml pleine à 100 %, valeurs par défaut que l’administrateur n’a pas vues. Aucune bouteille réelle n’a été enregistrée pendant cet essai. Le résumé avant confirmation annonce la création sous « Maison · Rhum », avec la catégorie du fichier, alors que la bouteille est destinée à Cane. Seule une autre ligne du résumé, « Rhum → Cane », indique cette destination. La capacité n’y figure pas. Une ligne à créer dès le départ est dépliée et montre sa capacité. Aucun choix n’est exigé ici, et la règle de C-71 est respectée.

**À ne pas confondre avec le focus.** Après « Refresh matches », le focus est perdu avant même que la ligne change d’état. Ce défaut concerne toutes les étapes et se traite dans [E-87](E-87-wizard-step-focus.md).

**À vérifier.**

- Dans un navigateur, sur ordinateur et à 375 px : la liste défile dans une zone limitée à la moitié de l’écran. La ligne et son badge peuvent donc être hors de vue quand Suivant se désactive. jsdom ne mesure ni la position, ni le défilement, ni le contour du focus.
- Ce qu’annonce un lecteur d’écran quand le message et le badge changent.
- Ce qui se passe si l’administrateur clique sur Suivant avant l’arrivée des bouteilles, puis si elles arrivent à l’étape de confirmation.
- Le parcours en français.

## Décision à soumettre au propriétaire

Aucune décision n’est prise. La question est à poser au propriétaire avant la prochaine publication, car le défaut n’est pas encore publié. Que doit faire une ligne repliée quand son choix devient obligatoire ?

- **A. Se déplier seule.** Le choix est visible aussitôt, comme pour une ligne ambiguë dès le départ. La page bouge pendant que l’administrateur travaille ailleurs, et les lignes situées dessous descendent.
- **B. Rester repliée et être signalée.** La page ne bouge pas. Le message au-dessus de la liste nomme les lignes concernées et permet de les atteindre. Il faut un geste de plus pour choisir.

Questions liées :

- Une ligne que l’administrateur a repliée lui-même alors qu’elle demandait déjà un choix doit-elle suivre la même règle ?
- Une ligne reconnue qui passe à « à créer » doit-elle aussi être signalée, bien que ses valeurs par défaut soient acceptées ?

Reprise après la réponse, avec `status: todo` et `owner: agent`. Retirer alors des critères ce qui ne concerne pas l’option retenue.

## Ce qu'il faut faire

1. Rejouer les cas du tableau dans un navigateur et compléter les points à vérifier avant de modifier le code.
2. Appliquer l’option retenue à toute ligne de bouteille dont le choix devient obligatoire, quelle qu’en soit la cause et quel que soit l’ordre des réponses.
3. Rendre l’indication visible et accessible sans dépendre de la couleur, et permettre de savoir quelle ligne bloque Suivant.

## Critères d'acceptation

- [ ] Quand le choix d’une ligne repliée devient obligatoire, une indication visible et accessible nomme la ligne ou montre ses choix, sans action préalable de l’administrateur.
- [ ] Le résultat est le même que les bouteilles arrivent avant ou après l’aperçu actualisé.
- [ ] Tant que Suivant est désactivé par un choix manquant, l’administrateur peut savoir quelle ligne compléter et l’atteindre au clavier.
- [ ] Le focus reste sur le contrôle utilisé quand la ligne change d’état. Il ne passe jamais sur `BODY` ni sur une autre ligne sans action de l’administrateur, et la frappe en cours n’est pas interrompue.
- [ ] Les choix, les saisies et les autres recettes du lot sont conservés. Aucune bouteille n’est choisie d’office.
- [ ] Une ligne dont l’état ne change pas garde l’état replié ou déplié choisi par l’administrateur.
- [ ] Le corps envoyé à la confirmation est le même qu’avant pour les mêmes choix.

## Tests à ajouter ou adapter

- `ImportEntityRow.test.tsx` : passage de reconnue à ambiguë, avec le focus sur un autre contrôle, puis retour à reconnue.
- `ImportCocktailWizard.test.tsx` : changement de catégorie, réutilisation annulée, et actualisation dans les deux ordres d’arrivée avec des réponses retenues puis libérées. Vérifier le focus, le message, Suivant, les saisies et le corps envoyé.
- Le parcours et le test d’actualisation ajoutés par C-83 acceptent aujourd’hui une ligne repliée ou dépliée. Les rendre stricts selon l’option retenue.
- Dans un navigateur, en français et en anglais, sur ordinateur et à 375 px : position de la ligne dans la zone défilante, contour du focus et contrôle axe. Essayer si possible un lecteur d’écran. À défaut, l’indiquer comme limite.

## Points d'attention

- Ne modifier ni l’API, ni les règles de C-71 : une bouteille ambiguë exige un choix explicite.
- Ne pas recréer les lignes pour les déplier : cela ferait perdre le focus et la saisie en cours.
- Ne pas annoncer plusieurs fois le même changement si plusieurs lignes changent ensemble.
- [C-86](C-86-moved-preference-reimport.md) prévoit de modifier les mêmes composants. Coordonner l’ordre des deux fiches.
- L’assistant d’import de bouteilles est un autre composant. Il n’a pas été examiné.

## Journal

- 2026-12-22 — Créée pendant C-83 (PR #389), identifiant réservé par le coordinateur. Sondes jsdom temporaires, non versionnées : les six cas du tableau et le passage à « à créer » donnent les mêmes résultats sur `75682280` et `45621873`. Aucun navigateur utilisé.
- 2026-12-22 — Question au propriétaire : quand le choix d’une ligne repliée devient obligatoire, la ligne se déplie-t-elle seule (A) ou reste-t-elle repliée en étant signalée et atteignable (B) ? La même règle vaut-elle pour une ligne repliée à la main, et faut-il signaler le passage à « à créer » ? Condition de reprise : réponse consignée ici, critères réduits à l’option retenue, puis `status: todo` et `owner: agent`.
- 2026-12-23 — Précisions demandées à la relecture de C-83 : la capacité de 700 ml est observée dans la demande envoyée à l’API simulée, et le résumé nomme la bouteille à créer « Maison · Rhum » même si elle est destinée à Cane. Les sondes rejouées sur la base `1c0f973f` et sur la fusion `2d2a1039` donnent les mêmes résultats. La fiche reste bloquée, à proposer au propriétaire avant la prochaine publication.
