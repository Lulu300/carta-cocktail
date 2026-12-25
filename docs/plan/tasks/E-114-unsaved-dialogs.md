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
touches: [frontend/src/hooks/useUnsavedChanges.ts, frontend/src/components/admin/useEntityForm.ts, frontend/src/components/admin/bottles/BottleFormModal.tsx, frontend/src/components/admin/categories/CategoryFormModal.tsx, frontend/src/components/admin/categories/CategoryTypesManager.tsx, frontend/src/components/admin/menus/MenuSectionsManager.tsx, frontend/src/pages/admin/IngredientsPage.tsx, frontend/src/pages/admin/UnitsPage.tsx, frontend/src/pages/admin/MenusPage.tsx, frontend/src/components/admin/ApiTokenSettings.tsx, frontend/src/components/import/WizardModal.tsx, frontend/src/components/import/ImportBottlesWizard.tsx, frontend/src/components/import/ImportCocktailWizard.tsx, frontend/src/components/ui/Modal.tsx, frontend/src/i18n/locales/admin/, e2e/tests/unsaved-changes.spec.ts]
sources: ["14-audit.md §V6", "14-audit.md §Accords"]
branch:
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
- [ ] Une sauvegarde réussie, un changement d’étape sans perte ou une fenêtre en consultation ne provoquent aucune alerte.
- [ ] Chaque formulaire recensé possède un cas testé ou une justification de son absence de changements en attente.

## Tests à ajouter ou adapter

Tester Échap, croix, annulation, fond, lien et retour navigateur après saisie, échec serveur, remise à zéro, sauvegarde puis duplication. Vérifier au clavier la confirmation imbriquée et le retour du focus dans les deux langues.

## Points d'attention

Conserver les protections existantes pendant un envoi ou après une réponse perdue. La liste de courses de F-24 n’est pas un formulaire de création.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (V6, Accords).
