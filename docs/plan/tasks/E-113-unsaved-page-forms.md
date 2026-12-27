---
id: E-113
title: "Avertir avant de quitter une page de modification avec une saisie en attente"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: review
owner: agent
depends_on: [E-108, E-110, E-107]
touches: [frontend/src/main.tsx, frontend/src/App.tsx, frontend/src/components/layout/AdminLayout.tsx, frontend/src/components/admin/UpdateAvailableBanner.tsx, frontend/src/hooks/useUnsavedChanges.ts, frontend/src/hooks/useUnsavedChanges.test.tsx, frontend/src/hooks/pageHistory.ts, frontend/src/utils/chunkReload.ts, frontend/src/components/admin/cocktails/CocktailEditor.tsx, frontend/src/components/admin/cocktails/CocktailForm.tsx, frontend/src/components/admin/cocktails/NewIngredientField.tsx, frontend/src/components/admin/menus/MenuEditorLayout.tsx, frontend/src/components/admin/menus/MenuInfoForm.tsx, frontend/src/pages/admin/SettingsPage.tsx, frontend/src/components/admin/EmbedMenuSettings.tsx, frontend/src/i18n/locales/admin/, e2e/tests/unsaved-changes.spec.ts]
sources: ["14-audit.md §V6", "14-audit.md §Accords"]
branch: feature/E-113-unsaved-page-forms
pr:
---

## Contexte

Le propriétaire veut avertir avant la sortie des formulaires de création ou modification. Ce premier volet couvre les pages et fournit le mécanisme commun à E-114.

## Problème constaté

Changer de page, revenir en arrière ou recharger peut perdre la saisie sans avertissement. Le routeur actuel est `BrowserRouter`.

## Ce qu'il faut faire

Comparer la saisie à la dernière version réellement chargée ou enregistrée pour recettes, informations de carte, site, intégration et profil. Protéger les navigations internes, l’historique, le rechargement et la sortie du navigateur quand celui-ci le permet. Réutiliser la confirmation de l’application et le dialogue natif pour la sortie du document.

## Critères d'acceptation

- [x] Rester conserve tout le brouillon. Quitter poursuit une seule fois la destination demandée.
- [x] Aucune alerte à l’ouverture, après retour à la valeur initiale ou après succès. Un échec conserve la protection.
- [x] Sauver un formulaire ne supprime pas la protection d’un autre. La composition enregistrée au fil de l’eau ne déclenche pas d’alerte parasite.

## Tests à ajouter ou adapter

Tester création et édition, changements annulés, succès, refus, lien latéral, retour, actualisation proposée et `beforeunload` dans le navigateur. Contrôler FR/EN et remesurer le JS public.

## Points d'attention

Ne jamais persister de brouillon sensible ni bloquer une fin de session imposée. Documenter les limites natives. Vérifier la compatibilité du routeur avant de choisir l’interception.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (V6, Accords).
- 2026-12-27 — Accord n° 10 acquis. Sur `8a8381f4`, Chromium à 375 px et API simulée. Après une saisie puis un clic sur « Units », Retour retrouve la valeur initiale dans les six cas (création et modification de recette, description de carte, site, intégration et mot de passe). Aucun avertissement de sortie du document.
- 2026-12-27 — React Router 7.18.7 réserve `useBlocker` aux routeurs de données. Le garde de l’administration enveloppe le navigateur fourni par `UNSAFE_NavigationContext` sans le modifier. Il rétablit l’entrée courante après un `popstate`, garde la première destination et rejoue son déplacement une seule fois après accord. La clé de la recette reste la même si la création devient une modification avec une photo ou du texte en attente. Aucun champ dans le garde ni dans le stockage.
- 2026-12-27 — Extension à `hooks/pageHistory.ts` pour enregistrer le relais avant `BrowserRouter`. Dans Chromium, la capture seule arrivait après le démontage. Extension à `utils/chunkReload.ts` pour empêcher le rechargement sur erreur de module tant qu’une saisie reste en attente. Le contrôle public passe de 139 983 à 140 022 octets pendant les essais du relais. Le regroupement des routes administratives dans `App.tsx` conserve le chargement à la demande sans changer de dépendance ni de contrôle.
- 2026-12-27 — Extension à `menus/MenuEditorLayout.tsx` pour déplacer l’écriture des informations dans `MenuInfoForm`. La réponse de cette écriture fait foi indépendamment des relectures de composition, dans la même file par carte. Extension à `cocktails/NewIngredientField.tsx` pour protéger le nom saisi dans la recette, y compris pendant une création d’ingrédient. Les tests de parcours communs sont regroupés dans `hooks/useUnsavedChanges.test.tsx`. Les fenêtres et assistants restent réservés à E-114.
- 2026-12-27 — Limites natives. Les déplacements dans le document reposent sur les indices `history.state.idx` de `BrowserRouter`. Une entrée créée hors du routeur sans indice ne permet pas de déduire le déplacement. Une sortie du document, y compris vers une autre page de l’historique, relève de `beforeunload`. Le navigateur choisit le texte et peut ignorer la demande, notamment sans interaction préalable ou à la fermeture forcée d’une application mobile. Le dialogue interne ne retient pas une session révoquée.
- 2026-12-27 — Sur `aefa3598`, 2 721 tests du frontend réussis, dont 18 nouveaux, et 186 lignes modifiées couvertes sur 192. Lint, format, types, construction et contrôle CSS réussis. Le contrôle officiel mesure 139 984 octets gzip pour 140 000 autorisés et 20 fichiers en précache. À l’ouverture en clair et en sombre, aucune requête supplémentaire vers un module de l’administration.
- 2026-12-27 — À 375 px sur API simulée, Chromium (EN) et WebKit (FR) conservent les six saisies après Échap et laissent partir sans avertissement après annulation des modifications. Retour, Avancer et tentatives rapprochées vérifiés. Sous Chromium, le refus du rechargement natif garde le texte et l’accord sur la bannière recharge une seule fois. WebKit récent ne remplace pas un essai sur Safari 16. Le parcours Playwright est préparé. La pile isolée, la vérification complète et la publication attendent le signal de coordination.
