---
id: E-122
title: "Vérifier l’affichage des noms longs sur la page Bouteilles à 375 px"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: []
touches: [frontend/src/components/admin/bottles/BottleGroupRow.tsx, frontend/src/components/admin/bottles/BottleRow.tsx, frontend/src/components/admin/bottles/BottleHistoryTable.tsx, frontend/src/components/admin/DataTable.tsx, frontend/src/pages/admin/BottlesPage.test.tsx]
sources: []
branch:
pr:
---

## Contexte

Relevé pendant la relecture d’[E-101](E-101-bottle-import-long-names.md), qui ne traite que l’assistant d’import.

La page Bouteilles affiche un tableau. Depuis [E-29](E-29-admin-layout-horizontal-scroll.md), un tableau trop large défile dans son cadre au lieu d’élargir la page.

## Problème constaté

**Constat à confirmer.** Sur une capture en français à 375 × 812, prise après un import, le nom sans espace d’un groupe s’arrête au bord droit du tableau. La fenêtre d’import couvre une partie de l’écran, et le tableau n’a été ni mesuré ni fait défiler.

La capture ne dit donc pas si la fin du nom est perdue ou s’il suffit de faire défiler le tableau. Dans le code, rien ne permet à un nom sans espace de passer à la ligne, dans `BottleGroupRow.tsx` comme dans `BottleRow.tsx`.

**Non essayé.** L’anglais, une bouteille isolée, une bouteille sous son groupe ouvert, l’historique et un nom long avec des espaces.

## Ce qu'il faut faire

1. Mesurer dans un navigateur, sur `develop` au moment de la tâche : largeur du nom, du cadre et de la page, puis position après défilement.
2. Trancher entre deux cas. Un texte qu’aucun défilement ne montre est un défaut à corriger. Un nom entier après défilement est le comportement voulu par E-29 : évaluer alors la gêne, car le nombre, les autres colonnes et les boutons sont repoussés d’autant.
3. Si une correction se justifie, laisser le nom passer à la ligne sans le tronquer. Sinon, consigner les mesures et classer la fiche (`dropped`).

## Critères d'acceptation

- [ ] Le constat est confirmé ou écarté par des mesures à 375 px, en français et en anglais, pour un nom de 80 caractères sans espace et un nom long avec espaces, sur un groupe, une bouteille isolée, une bouteille d’un groupe ouvert et l’historique.
- [ ] En cas de correction, chaque nom se lit en entier sans faire défiler le tableau pour lui seul, et la page ne défile pas horizontalement.
- [ ] Les noms courts gardent leur mise en page à 375 et 1280 px.

## Tests à ajouter ou adapter

Mesures avant et après dans un navigateur, jsdom ne calculant pas la mise en page. En cas de correction, un cas de nom long dans `BottlesPage.test.tsx`.

## Points d'attention

- Ne rien modifier sur la seule capture. Commencer par la mesure.
- `DataTable.tsx` sert aux autres listes de l’administration. Préférer un changement limité aux lignes de bouteilles.
- [E-118](E-118-bottle-strength-groups.md) modifie aussi `BottleRow.tsx` et `BottleGroupRow.tsx`. Ne pas les traiter en parallèle.
- [E-96](E-96-menu-names-cut.md) traite les noms coupés du menu public, dans d’autres composants.

## Journal

- 2026-12-26 — Fiche de diagnostic créée depuis la branche de [C-105](C-105-filtered-bottle-export.md), à partir d’une capture relevée pendant la relecture d’E-101 et de la lecture du code. Aucune mesure ni correction. Le contrôle de C-105 à 375 px pourra dire séparément si le défaut est réel.
- 2026-12-26 — Premières mesures, prises pendant les essais de C-105 sur `5c25f39f` (base `1a7df2ee`), Chromium 159, 375 × 812, français et anglais. Le cadre du tableau montre 325 px et la page ne déborde jamais.
  - **80 caractères sans espace.** Le nom occupe 720 px sur une ligne, pour un groupe, une bouteille du groupe ouvert, une bouteille isolée et l'historique. Le défilement en montre la fin, mais jamais le nom entier à la fois. Le tableau passe de 1010 à 1656 px en français, de 971 à 1619 en anglais, et l'historique d'environ 610 à 1239. Les autres colonnes et les boutons reculent d'autant.
  - **80 caractères avec espaces.** Le nom se lit en entier sans défilement, sur 10 lignes pour un groupe ou l'historique, 7 pour une bouteille du groupe et 5 pour une bouteille isolée. La largeur du tableau ne change pas.
  - Aucun texte n'est donc perdu. Restent à évaluer la gêne d'un nom sans espace, puis à mesurer Firefox et WebKit. La fiche reste à faire.
