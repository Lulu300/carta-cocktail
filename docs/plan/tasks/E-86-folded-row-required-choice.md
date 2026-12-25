---
id: E-86
title: "Signaler une ligne d’import repliée dont le choix devient obligatoire"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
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

## Décision du propriétaire du 23 décembre 2026

L’option B est retenue. L’option A, où la ligne se déplie seule, est écartée.

- Les lignes restent repliées et la page ne bouge pas.
- Une indication accessible donne un lien vers chaque ligne repliée qui attend un choix, y compris celles que l’administrateur a repliées lui-même.
- Le passage d’une ligne reconnue à « à créer » est signalé aussi, sans bloquer Suivant.
- Les choix, la saisie et le focus sont respectés.

Comme prévu dans l’option B, il faut un geste de plus pour choisir. Le lien mène à la ligne et l’administrateur la déplie.

## Ce qu'il faut faire

1. Rejouer les cas du tableau dans un navigateur et compléter les points à vérifier avant de modifier le code.
2. Garder repliée une ligne repliée dont le choix devient obligatoire, quelle qu’en soit la cause. Après une actualisation, une ligne qui était repliée le reste, que les bouteilles arrivent avant ou après l’aperçu.
3. Compléter le message au-dessus de la liste par un lien nommé vers chaque ligne repliée qui attend un choix. Le lien amène la ligne dans la partie visible de la liste et place le focus sur son en-tête.
4. Signaler à part, avec un lien, les lignes repliées passées de reconnues à « à créer ». Ne pas les compter parmi les choix manquants.
5. Rendre ces indications visibles et accessibles sans dépendre de la couleur, en français et en anglais.

## Critères d'acceptation

- [ ] Une ligne repliée dont le choix devient obligatoire reste repliée jusqu’à ce que l’administrateur la déplie.
- [ ] Une indication visible et accessible nomme chaque ligne repliée qui attend un choix et donne un lien vers elle, y compris si l’administrateur l’a repliée lui-même.
- [ ] Chaque lien fonctionne au clavier et à la souris. Il rend la ligne visible et place le focus sur son en-tête, sans la déplier ni choisir à la place de l’administrateur.
- [ ] Une ligne repliée passée de reconnue à « à créer » est signalée avec un lien. Ce signal ne désactive pas Suivant et n’ajoute aucun choix manquant.
- [ ] Le résultat est le même que les bouteilles arrivent avant ou après l’aperçu actualisé.
- [ ] Tant que Suivant est désactivé par un choix manquant, l’administrateur peut savoir quelle ligne compléter et l’atteindre au clavier.
- [ ] Le focus reste sur le contrôle utilisé quand la ligne change d’état. Il ne passe jamais sur `BODY` ni sur une autre ligne sans action de l’administrateur, et la frappe en cours n’est pas interrompue.
- [ ] Les choix, les saisies et les autres recettes du lot sont conservés. Aucune bouteille n’est choisie d’office.
- [ ] Une ligne dont l’état ne change pas garde l’état replié ou déplié choisi par l’administrateur.
- [ ] Le corps envoyé à la confirmation est le même qu’avant pour les mêmes choix.

## Tests à ajouter ou adapter

- `ImportEntityRow.test.tsx` : passage de reconnue à ambiguë, avec le focus sur un autre contrôle, puis retour à reconnue.
- `ImportCocktailWizard.test.tsx` : changement de catégorie, réutilisation annulée, et actualisation dans les deux ordres d’arrivée avec des réponses retenues puis libérées. Vérifier la ligne repliée, le focus, le message, Suivant, les saisies et le corps envoyé.
- Liens de l’indication, avec plusieurs lignes en attente, une ligne repliée à la main et une ligne passée à « à créer » alors que Suivant reste actif. Vérifier qu’un lien disparaît quand le choix est fait.
- Le parcours et le test d’actualisation ajoutés par C-83 acceptent aujourd’hui une ligne repliée ou dépliée. Les rendre stricts, avec une ligne attendue repliée et atteinte par son lien.
- Dans un navigateur, en français et en anglais, sur ordinateur et à 375 px : position de la ligne dans la zone défilante, contour du focus et contrôle axe. Essayer si possible un lecteur d’écran. À défaut, l’indiquer comme limite.

## Points d'attention

- Ne modifier ni l’API, ni les règles de C-71 : une bouteille ambiguë exige un choix explicite.
- Ne pas déplier une ligne à la place de l’administrateur. Ne pas recréer les lignes, car cela ferait perdre le focus et la saisie en cours.
- Une ligne ambiguë ou à créer dès le premier aperçu reste dépliée au départ, comme aujourd’hui.
- Ne pas annoncer plusieurs fois le même changement si plusieurs lignes changent ensemble.
- [C-86](C-86-moved-preference-reimport.md) modifie les mêmes composants et [E-87](E-87-wizard-step-focus.md) les mêmes tests. Ne pas mener ces fiches en même temps que celle-ci.
- L’assistant d’import de bouteilles est un autre composant. Il n’a pas été examiné.

## Journal

- 2026-12-22 — Créée pendant C-83 (PR #389), identifiant réservé par le coordinateur. Sondes jsdom temporaires, non versionnées : les six cas du tableau et le passage à « à créer » donnent les mêmes résultats sur `75682280` et `45621873`. Aucun navigateur utilisé.
- 2026-12-22 — Question au propriétaire : quand le choix d’une ligne repliée devient obligatoire, la ligne se déplie-t-elle seule (A) ou reste-t-elle repliée en étant signalée et atteignable (B) ? La même règle vaut-elle pour une ligne repliée à la main, et faut-il signaler le passage à « à créer » ? Condition de reprise : réponse consignée ici, critères réduits à l’option retenue, puis `status: todo` et `owner: agent`.
- 2026-12-23 — Précisions demandées à la relecture de C-83 : la capacité de 700 ml est observée dans la demande envoyée à l’API simulée, et le résumé nomme la bouteille à créer « Maison · Rhum » même si elle est destinée à Cane. Les sondes rejouées sur la base `1c0f973f` et sur la fusion `2d2a1039` donnent les mêmes résultats. La fiche reste bloquée, à proposer au propriétaire avant la prochaine publication.
- 2026-12-23 — Le propriétaire a retenu l’option B. Les lignes restent repliées et une indication accessible donne un lien vers chacune, y compris les lignes repliées à la main. Le passage à « à créer » est signalé sans devenir bloquant. Les choix, la saisie et le focus sont respectés. Les critères sont recentrés sur cette option. La condition de reprise est remplie et le prérequis C-83 est terminé. La fiche passe à `todo` et `agent`. Aucun code n’est modifié.
