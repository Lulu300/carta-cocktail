---
id: E-114
title: "Protéger les saisies des formulaires en fenêtre et des assistants"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [E-113, E-109, E-112]
touches: [frontend/src/hooks/useUnsavedChanges.ts, frontend/src/components/admin/useEntityForm.ts, frontend/src/components/admin/bottles/BottleFormModal.tsx, frontend/src/components/admin/categories/CategoryFormModal.tsx, frontend/src/components/admin/categories/CategoryTypesManager.tsx, frontend/src/components/admin/menus/MenuSectionsManager.tsx, frontend/src/pages/admin/IngredientsPage.tsx, frontend/src/pages/admin/UnitsPage.tsx, frontend/src/pages/admin/MenusPage.tsx, frontend/src/components/admin/ApiTokenSettings.tsx, frontend/src/components/import/WizardModal.tsx, frontend/src/components/import/ImportBottlesWizard.tsx, frontend/src/components/import/ImportCocktailWizard.tsx, frontend/src/components/ui/Modal.tsx, frontend/src/i18n/locales/admin/, e2e/tests/unsaved-changes.spec.ts, frontend/src/components/layout/AdminLayout.tsx, frontend/src/pages/admin/BottlesPage.tsx, frontend/src/components/import/importBottlesReducer.ts, frontend/src/components/import/ImportStepUpload.tsx, frontend/src/components/import/ImportCocktailWizard.unsaved.test.tsx, e2e/tests/bottle-import.spec.ts, frontend/src/components/admin/FormError.tsx, frontend/src/components/admin/bottles/bottleLinks.ts, frontend/src/components/admin/categories/useCategoryTypeForm.ts, frontend/src/components/ui/DateInput.tsx, frontend/src/components/ui/IconPicker.tsx, frontend/src/components/ui/Modal.test.tsx, frontend/src/hooks/unsavedDialogs.test.tsx, e2e/support/labels.ts, e2e/tests/modal-errors.spec.ts]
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
