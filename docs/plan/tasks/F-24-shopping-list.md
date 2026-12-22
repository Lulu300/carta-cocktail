---
id: F-24
title: "Emporter la liste des courses depuis les pénuries"
phase: F
lane: frontend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [E-74, C-70, C-71]
touches: [frontend/src/components/admin/shortages/, frontend/src/pages/admin/ShortagesPage.tsx, frontend/src/i18n/locales/admin/, frontend/src/components/ui/CopyButton.tsx]
sources: ["13-produit.md §3 · Emporter"]
branch: feature/F-24-shopping-list
pr: 384
---

## Contexte

L’administrateur dispose déjà du stock souhaité par catégorie et des équivalents de bouteilles restants.

## Problème constaté

Il doit recopier les pénuries et convertir les écarts en achats avant de partir.

## Ce qu'il faut faire

Créer une liste sélectionnable par catégorie avec quantité entière suggérée pour atteindre la cible, ajustement manuel, copie et impression. Réutiliser le calcul corrigé.

## Critères d'acceptation

- [x] Une catégorie apparaît une seule fois même si plusieurs cocktails en dépendent. Les alertes désactivées sont exclues.
- [x] Aucun emplacement ni aucune note privée ne sont copiés. Le stock ne change pas.
- [x] L’impression reste possible si le presse-papiers est indisponible.

## Tests à ajouter ou adapter

Tester l’arrondi au nombre entier supérieur, des capacités différentes, la désélection, le refus du presse-papiers et le contenu du document imprimé.

## Points d'attention

Expliquer les équivalents de bouteilles. L’achat effectif est enregistré séparément.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
- 2026-12-22 — Première phase. Un bouton « Liste des courses » ouvre un panneau au-dessus des cartes : une ligne par catégorie, cochée au départ, avec l'écart de E-74 arrondi à l'entier supérieur et modifiable. Le calcul de E-74 passe de `ShortageCard.tsx` à `missingBottles.ts` pour être partagé, sans changement. La copie et le document imprimé reçoivent les mêmes lignes « quantité × nom de catégorie » et rien d'autre. Aucune requête d'écriture.
- 2026-12-22 — Les choix sont rattachés à l'identifiant de la catégorie. Après actualisation, une quantité saisie reste sur sa catégorie, les autres suivent la nouvelle suggestion. Une catégorie sortie des pénuries perd son choix. Une alerte désactivée n'est jamais listée par le serveur (déjà testé côté backend) et sort donc de la liste. Si l'actualisation échoue, la liste en cours reste affichée.
- 2026-12-22 — Impression par `window.print()`, comme les recettes. La feuille est hors de la page et porte ses propres règles d'impression : `index.css` impose à toutes les pages le format 15 × 10 cm des fiches de recette. Tant que le panneau est ouvert avec une liste valide, l'impression du navigateur donne aussi la liste.
- 2026-12-22 — Ajout au périmètre de `CopyButton.tsx` et de son test : la propriété `disabled` évite de copier une liste vide ou une quantité invalide. Les autres usages ne changent pas.
- 2026-12-22 — Tests ciblés, types et lint des fichiers modifiés passent. Restent, au signal du coordinateur, l'intégration de la dernière base, le contrôle au navigateur (français et anglais, 375 et 1024 px, clavier, refus du presse-papiers, aperçu d'impression), la validation complète et la relecture indépendante.
- 2026-12-22 — Avis indépendant favorable sur le fond pour `78239c71`, caduc depuis les changements ci-dessous. Demande du coordinateur : panneau ouvert, une quantité invalide ou une sélection vide laissait l'impression du navigateur sortir toute la page, emplacements compris.
- 2026-12-22 — Tant que le panneau est ouvert, l'impression ne sort jamais la page du stock : la liste si elle est valide, sinon une courte phrase neutre sans donnée. La règle vaut aussi après une actualisation, réussie ou en échec. Panneau fermé, ou plus aucune pénurie, l'impression habituelle de la page est conservée, avec les emplacements comme avant. Aucun raccourci n'est intercepté et `index.css` ne change pas. `ShoppingListSheet.tsx` devient `ShoppingListPrint.tsx`.
- 2026-12-22 — Près des boutons, un message annoncé aux lecteurs d'écran nomme les catégories dont la quantité est à corriger. Tests ajoutés en français et en anglais : quantité invalide, rien de sélectionné, retour à la validité, fermeture et réouverture, actualisation. Tests ciblés, types et lint passent. Le rendu reste à contrôler au navigateur, avec le reste de la phase finale.
- 2026-12-22 — Avis indépendant favorable sur le fond pour `8ca84c2d`, caduc depuis les changements ci-dessous. Test ajouté : une liste valide reste imprimée seule quand l'actualisation échoue.
- 2026-12-22 — Contrôle de rendu dans Chromium, en français et en anglais, à 375 et 1024 px, avec une API simulée et les en-têtes de `security-headers.conf` servis localement, sans nginx réel. Textes imprimés exacts, format A4, 70 lignes sur trois pages sans coupure, aucune donnée privée, impression habituelle inchangée une fois le panneau fermé. Défaut trouvé et corrigé : avec l'option d'impression des arrière-plans, les marges sortaient presque noires à cause du thème sombre. Axe ne signale que les doublons `landmark-unique` des cartes, déjà suivis par E-84. Firefox, Safari et la vraie boîte d'impression ne sont pas couverts.
- 2026-12-22 — Avis indépendants favorables sur le fond pour `5d273900`, puis pour `e34e2a45` après l'intégration de F-22 par ce commit de fusion. Les deux sont transcrits dans la PR et caducs depuis l'intégration suivante de `develop`. Les 12 scénarios et 70 PDF ont été rejoués sans constat sur `e34e2a45`.
- 2026-12-22 — Phase finale. `develop` intégré à `4a5becb0` par le commit de fusion `08205110`, sans conflit ni fichier commun. L'arbre `frontend/`, en-têtes compris, est identique à celui de `e34e2a45` (`c65cbb2c`) : le contrôle de rendu reste valable et n'a pas été relancé. Un contrôle négatif ajouté au script temporaire confirme que seuls les doublons des cartes suivis par E-84 sont écartés. Un doublon placé ailleurs est signalé.
- 2026-12-22 — Vérification ciblée réussie sur `08205110` : 2078 tests frontend, Smoke, Playwright 28/28 sur ordinateur et 14/14 sur téléphone, avec 158 et 375 requêtes restantes sur 600, aucun 429. Les trois critères sont couverts par `ShortagesPage.shoppingList.test.tsx`. L'exclusion des alertes désactivées vient du serveur, couverte par `shortages.test.ts`. Le bilan complet de la tête finale et la couverture figurent dans la PR.
- 2026-12-22 — Notes de version : `breaking: false`, aucune action, pas de migration. La page des pénuries propose une liste des courses à ajuster, copier ou imprimer. Elle ne modifie pas le stock.
- 2026-12-22 — Réserves. Rendu contrôlé dans Chromium avec une boîte d'impression simulée, sans nginx réel, Firefox ni Safari. Quitter la page perd les ajustements. Les en-têtes et pieds de page du navigateur peuvent imprimer le titre du site et l'adresse. E-84 reste à faire pour les doublons des cartes.
