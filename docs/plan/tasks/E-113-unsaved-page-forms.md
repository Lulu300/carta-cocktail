---
id: E-113
title: "Avertir avant de quitter une page de modification avec une saisie en attente"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [E-108, E-110, E-107]
touches: [frontend/src/main.tsx, frontend/src/App.tsx, frontend/src/components/layout/AdminLayout.tsx, frontend/src/components/admin/UpdateAvailableBanner.tsx, frontend/src/hooks/useUnsavedChanges.ts, frontend/src/components/admin/cocktails/CocktailEditor.tsx, frontend/src/components/admin/cocktails/CocktailForm.tsx, frontend/src/components/admin/menus/MenuInfoForm.tsx, frontend/src/pages/admin/SettingsPage.tsx, frontend/src/components/admin/EmbedMenuSettings.tsx, frontend/src/i18n/locales/admin/, e2e/tests/unsaved-changes.spec.ts]
sources: ["14-audit.md §V6", "14-audit.md §Accords"]
branch:
pr:
---

## Contexte

Le propriétaire veut avertir avant la sortie des formulaires de création ou modification. Ce premier volet couvre les pages et fournit le mécanisme commun à E-114.

## Problème constaté

Changer de page, revenir en arrière ou recharger peut perdre la saisie sans avertissement. Le routeur actuel est `BrowserRouter`.

## Ce qu'il faut faire

Comparer la saisie à la dernière version réellement chargée ou enregistrée pour recettes, informations de carte, site, intégration et profil. Protéger les navigations internes, l’historique, le rechargement et la sortie du navigateur quand celui-ci le permet. Réutiliser la confirmation de l’application et le dialogue natif pour la sortie du document.

## Critères d'acceptation

- [ ] Rester conserve tout le brouillon. Quitter poursuit une seule fois la destination demandée.
- [ ] Aucune alerte à l’ouverture, après retour à la valeur initiale ou après succès. Un échec conserve la protection.
- [ ] Sauver un formulaire ne supprime pas la protection d’un autre. La composition enregistrée au fil de l’eau ne déclenche pas d’alerte parasite.

## Tests à ajouter ou adapter

Tester création et édition, changements annulés, succès, refus, lien latéral, retour, actualisation proposée et `beforeunload` dans le navigateur. Contrôler FR/EN et remesurer le JS public.

## Points d'attention

Ne jamais persister de brouillon sensible ni bloquer une fin de session imposée. Documenter les limites natives. Vérifier la compatibilité du routeur avant de choisir l’interception.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (V6, Accords).
