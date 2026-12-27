---
id: E-127
title: "Faire correspondre le nom accessible du bouton des emplacements à son libellé visible"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [E-118]
touches: [frontend/src/pages/public/BottleGroupRow.tsx, frontend/src/pages/public/MenuPublicPage.test.tsx, frontend/src/i18n/locales/public/fr.json, frontend/src/i18n/locales/public/en.json]
sources: []
branch:
pr:
---

## Contexte

Sur une carte de bouteilles, les invités et l’administrateur en aperçu peuvent ouvrir le détail des emplacements d’un produit. Les contrôles d’[E-118](E-118-bottle-strength-groups.md) ont relevé une alerte axe sur la carte avant et après la correction des degrés.

## Problème constaté

**Relevés enregistrés.** Les deux builds de production ont été examinés dans Chromium 159.0.8154.6 avec une API simulée et les mêmes données synthétiques. Pour chaque commit, les 16 scénarios de carte combinent invité et aperçu, français et anglais, 375 et 1 440 px, thèmes clair et sombre.

| Commit | Scénarios avec « +1 » visible et alerte sérieuse `label-content-name-mismatch` sur `.underline` | Autres scénarios |
|---|---|---|
| Base `2e79fb279b262663158fb23ff4634a1ec80f9092` | 16 sur 20 | 4 vues du stock sans alerte |
| E-118 `4a018ad09c09d9ebfc104f9132d770efff90b210` | 16 sur 20 | 4 vues du stock sans alerte |

Les relevés montrent trois emplacements sur la ligne et quatre dans le détail. Le contrôle axe du contraste passe dans les 20 scénarios de chaque commit. Les traces conservent le sélecteur de la cible, sans capture du nom accessible calculé. Aucun essai avec un lecteur d’écran ni avec plus de quatre emplacements n’a été réalisé dans cette série.

**Diagnostic déduit du code et des traductions.** Dans `BottleGroupRow.tsx`, le bouton de classe `underline` apparaît au-delà de trois emplacements. Son texte indique combien restent masqués. Son `aria-label` utilise le nombre total avec `public.showAllLocations`. Avec quatre emplacements, les traductions donnent « Voir les 4 emplacements » et « Show all 4 locations ». Ces noms décrivent l’action sans reprendre le « +1 » visible. Ce rapprochement explique l’alerte sur `.underline` et reste à confirmer directement sur le bouton.

## Ce qu'il faut faire

Vérifier le nom accessible calculé sur le bouton signalé et le faire correspondre au libellé visible dans les deux langues. Préserver le sens du compteur et de l’action qui ouvre la liste complète.

## Critères d'acceptation

- [ ] En français et en anglais, pour les invités et en aperçu, le nom accessible contient le libellé visible et décrit l’ouverture de tous les emplacements. Axe ne signale plus `label-content-name-mismatch` sur ce bouton.
- [ ] Jusqu’à trois emplacements, aucun bouton de détail n’apparaît. Au-delà, les trois premiers restent visibles et le compteur indique le nombre d’emplacements masqués.
- [ ] Le détail s’ouvre et se ferme. Il conserve tous les emplacements, leur ordre et leurs comptages. La capacité et le nombre total de bouteilles du groupe restent réservés à l’administrateur.
- [ ] Le chargement initial public respecte le budget de 140 000 octets JS gzip et le contrôle du précache passe.

## Tests à ajouter ou adapter

- Adapter le test du dialogue dans `MenuPublicPage.test.tsx` avec les traductions réelles FR et EN. Couvrir les deux publics avec zéro à trois emplacements, quatre (« +1 ») et plus de quatre (par exemple cinq, « +2 »). Vérifier le texte visible, le nom par rôle, l’ouverture du détail au clavier et au clic, sa fermeture et les informations visibles selon la session.
- Sur build réel, identifier la cible axe et relever son nom accessible avant et après correction. Rejouer les cas de carte aux deux largeurs et dans les deux thèmes. Mesurer le JS initial gzip niveau 9 et contrôler le précache avec les sourcemaps cachées et le budget CI.

## Points d'attention

Coordonner avec [E-96](E-96-menu-names-cut.md), qui modifie aussi `BottleGroupRow.tsx` et `MenuPublicPage.test.tsx` pour la mise en page. [E-89](E-89-availability-warning-contrast.md) a traité un autre bouton, celui de visibilité dans l’éditeur de menu. Conserver les limites de visibilité actuelles. Soumettre au propriétaire toute décision produit nécessaire.

## Journal

- 2026-12-27 — Suivi distinct ouvert pendant E-118 pour l’alerte déjà présente sur sa base. Le composant commun impose de traiter E-127 après E-118.
