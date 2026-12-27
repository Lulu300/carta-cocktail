---
id: E-114
title: "Protéger les saisies des formulaires en fenêtre et des assistants"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: review
owner: agent
depends_on: [E-113, E-109, E-112]
touches: [frontend/src/hooks/useUnsavedChanges.ts, frontend/src/components/admin/useEntityForm.ts, frontend/src/components/admin/bottles/BottleFormModal.tsx, frontend/src/components/admin/categories/CategoryFormModal.tsx, frontend/src/components/admin/categories/CategoryTypesManager.tsx, frontend/src/components/admin/menus/MenuSectionsManager.tsx, frontend/src/pages/admin/IngredientsPage.tsx, frontend/src/pages/admin/UnitsPage.tsx, frontend/src/pages/admin/MenusPage.tsx, frontend/src/components/admin/ApiTokenSettings.tsx, frontend/src/components/import/WizardModal.tsx, frontend/src/components/import/ImportBottlesWizard.tsx, frontend/src/components/import/ImportCocktailWizard.tsx, frontend/src/components/ui/Modal.tsx, frontend/src/i18n/locales/admin/, e2e/tests/unsaved-changes.spec.ts, frontend/src/components/layout/AdminLayout.tsx, frontend/src/pages/admin/BottlesPage.tsx, frontend/src/components/import/importBottlesReducer.ts, frontend/src/components/import/ImportStepUpload.tsx, frontend/src/components/import/ImportCocktailWizard.unsaved.test.tsx, e2e/tests/bottle-import.spec.ts, frontend/src/components/admin/FormError.tsx, frontend/src/components/admin/bottles/bottleLinks.ts, frontend/src/components/admin/categories/useCategoryTypeForm.ts, frontend/src/components/ui/DateInput.tsx, frontend/src/components/ui/IconPicker.tsx, frontend/src/components/ui/Modal.test.tsx, frontend/src/hooks/unsavedDialogs.test.tsx, e2e/support/labels.ts, e2e/tests/modal-errors.spec.ts, frontend/src/components/import/bottleImportResolutions.ts, frontend/src/components/import/ImportCreateFields.tsx, frontend/src/components/import/ImportStepResolve.tsx, frontend/src/test/unsavedChanges.tsx, frontend/src/hooks/pageTransition.test.tsx, frontend/src/components/admin/bottles/useBottleFilters.ts]
sources: ["14-audit.md §V6", "14-audit.md §Accords"]
branch: feature/E-114-unsaved-dialogs
pr:
---

## Contexte

Les formulaires de création et de modification peuvent aussi s’ouvrir dans une fenêtre ou un assistant sans changement d’adresse.

## Problème constaté

Une fermeture par Échap, par le fond ou par un bouton peut démonter la saisie. La protection de navigation seule ne couvre pas ce cas.

## Ce qu'il faut faire

Recenser les formulaires modifiables de l’administration et compléter E-113 pour les fenêtres et les étapes où des choix de création restent à enregistrer. Centraliser les tentatives de fermeture et préserver le focus. Ne pas réactiver une fermeture déjà interdite.

## Critères d'acceptation

- [ ] Une fermeture autorisée mais destructive demande confirmation une fois. Refuser garde les champs, les choix et la fenêtre active.
- [ ] Pour les deux imports, une sortie autorisée qui ferait perdre la sélection du fichier demande une seule confirmation, même sans correction manuelle. Refuser conserve aussi la sélection. Aucune alerte si la fermeture conserve tout ou si l’import est terminé.
- [ ] Une sauvegarde réussie, un changement d’étape sans perte ou une fenêtre en consultation ne provoquent aucune alerte.
- [ ] Chaque formulaire recensé possède un cas testé ou une justification de son absence de changements en attente.

## Tests à ajouter ou adapter

Tester Échap, croix, annulation, fond, lien et retour navigateur après saisie, échec serveur, remise à zéro, sauvegarde puis duplication. Vérifier au clavier la confirmation imbriquée et le retour du focus dans les deux langues.

Pour les bouteilles et les recettes, tester le fichier seul, le refus puis l’accord, l’erreur d’aperçu avec sélection conservée et la fin sans alerte. Couvrir les recettes déjà lues et le lot en cours. Pour les bouteilles, fermer sans perte, rouvrir puis quitter la page avec une sélection en mémoire.

## Points d'attention

Conserver les protections existantes pendant un envoi ou après une réponse perdue. La liste de courses de F-24 n’est pas un formulaire de création.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (V6, Accords).
- 2026-12-27 — Recensement en lecture seule sur `2e79fb27`, sans essai navigateur. Sept fenêtres de saisie, deux assistants et deux formulaires en ligne (renommage de section et création de jeton). La matrice des sorties, des protections et des tests est conservée hors dépôt.
- 2026-12-27 — L’import de recettes perd son brouillon à la fermeture de l’assistant. Pour les bouteilles, la page conserve notamment l’envoi en cours et la reprise après une réponse perdue, même si la fenêtre est fermée. Quitter la page perd cette session. Aucune confirmation d’abandon si la fermeture conserve tout ou si l’écran présente seulement un résultat.
- 2026-12-27 — L’accord n° 10 protège déjà les modifications non enregistrées. Pour les deux assistants, si le fichier a seulement été sélectionné, faut-il avertir uniquement quand des choix ou corrections manuels seraient perdus, ou dès que la sélection du fichier serait perdue ? Le fichier d’origine reste intact dans les deux cas. Question transmise au propriétaire. Reprise après décision explicite du propriétaire relayée par la coordination.
- 2026-12-27 — Le propriétaire a répondu « oui » à la confirmation en cas de perte de la seule sélection du fichier dans les deux assistants. Le fichier d’origine reste intact. Cette décision complète l’accord n° 10 sans changer les règles d’écriture ou de reprise. Reprise autorisée par la coordination.
- 2026-12-27 — Sur la base fixe `7cb974a6` intégrée dans `ef66c563`, huit tests sous AdminLayout reproduisent la perte de sélection ou l’absence de protection. Extension à `components/layout/AdminLayout.tsx` pour distinguer l’abandon local de la navigation dans la question E-113, à `pages/admin/BottlesPage.tsx` pour suivre le fichier même fenêtre fermée et à `components/import/importBottlesReducer.ts` pour comparer les effets de la fermeture et les choix automatiques. `components/import/ImportStepUpload.tsx` garde le nom associé aux recettes tant que le remplacement n’est pas accepté. Coordination à prévoir avec E-116 sur ce fichier. `ImportCocktailWizard.unsaved.test.tsx` isole ces parcours du test E-104. `e2e/tests/bottle-import.spec.ts` accepte le remplacement volontaire par le second fichier homonyme. Aucun changement de la résolution E-102, de la présentation E-104 ni de la reprise E-112.
- 2026-12-27 — Extensions vérifiées avec les fiches du lot. Sous `frontend/src`, `components/admin/FormError.tsx` distingue la requête du brouillon actif des autres envois sur la même ligne. `components/admin/bottles/bottleLinks.ts` initialise la catégorie du lien sans fausse modification. `components/admin/categories/useCategoryTypeForm.ts` suit le premier brouillon dès l’ouverture du gestionnaire. `components/ui/DateInput.tsx` signale une date incomplète et `components/ui/IconPicker.tsx` un émoji en cours de saisie. `components/ui/Modal.test.tsx` couvre la fermeture native et `hooks/unsavedDialogs.test.tsx` les formulaires sous la navigation E-113. `e2e/support/labels.ts` fournit les libellés attendus dans les deux langues et `e2e/tests/modal-errors.spec.ts` conserve le parcours E-109 après refus, y compris le focus et la correction, avec confirmation explicite de l’abandon.
- 2026-12-27 — Réalisation locale sur la base fixe `7cb974a6`. Les confirmations d’abandon et de départ passent par le garde E-113. La fenêtre active reprend le focus après refus. Une fermeture locale autorisée qui conserve toute la session de bouteilles reste immédiate. La perte du fichier, des recettes reconstituées ou de corrections est protégée, y compris pendant la lecture. Une réponse réseau tardive se distingue d’un nouveau choix manuel. Les sept fenêtres, le renommage en ligne et la création de jeton suivent leur état initial ou enregistré. Aucun fichier ni secret n’est persisté.
- 2026-12-27 — Huit échecs initiaux sur les imports, puis dix sur les formulaires. Sur `de9145db`, 2 897 tests frontend réussis dans 179 fichiers avec deux workers, 99,53 % des lignes et 217/217 lignes modifiées mesurées. Sur `a528ccd8`, seule l’attente du test de navigation lente change. Les 33 tests dédiés passent sans avertissement React. Format, lint, types et build frontend, format et types E2E, plan, guides et diff contrôlés. Le JS initial passe de 139 985 à 139 987 octets gzip niveau 9, marge de 13 octets à remesurer après intégration. CSS initial stable à 13 670 octets gzip, 20 entrées de précache sans administration, cartes cachées. Aucun seuil ni découpage modifié.
- 2026-12-27 — Sur le code de `fb4ceb5c`, sonde Chrome locale avec API simulée en français et anglais. Refus et accord au clavier, focus, réouverture et retour navigateur sur sélection de recette. Après un refus 400 simulé, le focus et la saisie sont conservés à 320, 375 et 1 280 px. Les 14 analyses axe ne signalent aucune violation grave ou critique. Fiche en relecture locale, sans clôture ni PR. Les parcours réels sur pile, la vérification complète et la relecture indépendante restent à organiser par la coordination.
- 2026-12-27 — Reprise après avis indépendants sur `8dac6149`, décision sur le fichier seul reconfirmée. Sept échecs reproduits pour deux lectures concurrentes. Chaque lecture a désormais une identité et le premier fichier reste actif tant que le candidat valide n’est pas accepté. Le refus d’une extension ou d’un JSON conserve cette sélection sans question. Quatre autres échecs sur les choix de stock rétablis ou répétés et deux sur l’émoji non appliqué ont été reproduits sur `1ad557d8`.
- 2026-12-27 — Extensions vérifiées avec les fiches actives. Sous `frontend/src/components/import/`, `bottleImportResolutions.ts` compare les choix effectifs en réutilisant la catégorie de fichier sans modifier la charge de confirmation. `ImportStepResolve.tsx` associe l’émoji provisoire à la clé de chaque ingrédient, `ImportCreateFields.tsx` le restitue dans le sélecteur au dépliage et au retour du résumé. Seule l’action explicite applique cette valeur. Les contrôles et la présentation des lignes E-104 et E-126 restent intacts. Sous `frontend/src/`, `test/unsavedChanges.tsx` mutualise la destination différée avec `hooks/pageTransition.test.tsx` pour les essais de navigation sur les imports et les formulaires.
- 2026-12-27 — Deux pertes de saisie reproduites avec un GET de stock différé et une suppression de type encore en cours. Un ajout manuel consomme la demande du lien et seule la cible en suppression est verrouillée. Extension à `frontend/src/components/admin/bottles/useBottleFilters.ts` après reproduction d’une fausse alerte lors de la reprise E-112. Le filtre et le retrait des paramètres consommés utilisent le remplacement d’adresse qui conserve les brouillons, sans exempter les liens ou l’historique. Aucun chevauchement actif relevé. E-119 prévoit une intervention ultérieure sur ce filtre.
- 2026-12-27 — Le 409 différé du renommage annulait un départ accepté et fermait une question locale. La révision dépend maintenant du nom, l’identité de chaque envoi reste distincte. Un retour pendant la sauvegarde de carte conserve sa destination. Tests de coexistence de trois brouillons et des écritures du double de stockage avec un jeton synthétique. Un seul envoi de section suivi d’un abandon et d’une réouverture ne renvoie rien. Deux événements de soumission synchrones avant le premier rendu déclenchent deux POST dans la file existante. Témoin autonome transmis à la coordination, sans modification de cette file.
- 2026-12-27 — À 375 px, Chrome affichait « 1e » dans le prix avec une valeur vide et fermait sans question. Le signal de saisie numérique incomplète complète désormais la comparaison pour le prix, le degré et le facteur de conversion. Refus, focus et effacement vérifiés en français et anglais sur le prix. Les 14 analyses axe précédentes portaient sur la confirmation d’unité et la création de bouteille en erreur, seule ou avec confirmation. Nouvelles sondes simulées des deux assistants et de leurs confirmations, retour avec session de stock conservée et contrôle du fichier envoyé aux deux aperçus manuels. Les tests de recettes et d’erreurs modales réutilisent l’aide clavier WebKit. Relecture locale maintenue, parcours réels et intégration à venir.
