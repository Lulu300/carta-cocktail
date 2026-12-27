---
id: D-84
title: "Préserver la destination des liens relatifs des fiches dans le tableau du plan"
phase: D
lane: docs
criticite: basse
effort: S
status: done
owner: agent
depends_on: []
touches: [docs/plan/build.mjs, docs/plan/build.test.mjs]
sources: []
branch: docs/D-84-plan-relative-links
pr: 465
---

## Contexte

Une fiche dans `docs/plan/tasks/` peut renvoyer à un autre fichier du dépôt. Le tableau affiche son contenu depuis `docs/plan/index.html`, un niveau plus haut. Dans `docs/plan/build.mjs`, `buildHtml` appelle `md` pour chaque fiche et `inline` conserve le chemin relatif du lien. Le gabarit `docs/plan/template.html` insère ce HTML dans la vue de détail.

## Problème constaté

Le renvoi de C-115 au guide existe déjà à la ligne 47 sur `2e79fb279b262663158fb23ff4634a1ec80f9092`. Sur `351955e6`, génération avec `node docs/plan/build.mjs --out "$D/tableau.html"` dans un dossier temporaire, puis lecture du `href` de la fiche dans les données de la page. Le lien reste `../../operations.md#deux-photos-pour-une-même-copie-réduite`.

Avec `new URL(href, base)`, depuis le fichier Markdown de C-115, le chemin désigne bien `docs/operations.md`. Depuis l’emplacement par défaut du tableau, il désigne `operations.md` à la racine du dépôt, fichier absent. Le fragment est le même dans les deux cas. Ce contrôle porte sur les URL calculées, sans navigation dans un navigateur.

## Ce qu'il faut faire

Lors du rendu des fiches dans le tableau, préserver la destination des liens relatifs vers les fichiers du dépôt, y compris leur fragment. Garder les sources Markdown intactes.

## Critères d'acceptation

- [x] Depuis `docs/plan/index.html`, le lien de l’exemple atteint `docs/operations.md` avec le fragment `#deux-photos-pour-une-même-copie-réduite`.
- [x] Les liens externes et la navigation interne du tableau conservent leurs destinations et leurs protections.
- [x] Les sources Markdown restent inchangées et le filtrage des liens reste au moins aussi strict.

## Tests à ajouter ou adapter

Dans `docs/plan/build.test.mjs`, utiliser le dépôt temporaire et le rendu de la vue de détail existants. Ajouter une fiche avec un lien relatif vers un fichier parent et une section accentuée. Comparer les URL résolues depuis la fiche et depuis le tableau généré à son emplacement par défaut, chemin et fragment compris. Couvrir aussi un lien HTTPS, une navigation interne et une cible interdite.

## Points d'attention

Le lecteur Markdown sert aussi aux contrôles des guides. Limiter le changement au rendu des fiches. Le fichier temporaire sert à examiner le HTML produit. Cet essai ne définit pas le comportement des liens pour une sortie déplacée avec `--out`.

## Journal

### 2026-12-27 · Relecture de C-115

Suivi indépendant ouvert pour le tableau. La fiche de diagnostic photo conserve le lien Markdown valide et précise le chemin et le titre de la section.

### 2026-12-27 · Correction locale en relecture (`review`)

Sur `7cb974a6`, le test de la vue de détail et les deux liens de C-115 dans les données du tableau reproduisent le décalage vers `operations.md` à la racine. Le rendu des fiches ajoute désormais `tasks/` aux seuls chemins relatifs admis par le filtre. Depuis `docs/plan/index.html`, l’URL calculée rejoint celle de la fiche, `docs/operations.md#deux-photos-pour-une-même-copie-réduite`.

Les tests comparent les URL résolues et contrôlent les liens HTTPS, la navigation interne, l’échappement et les cibles refusées. Aucune navigation dans un navigateur. La sortie temporaire sert uniquement à lire le HTML. La validation complète et la publication attendent le signal du coordinateur.

### 2026-12-27 · Relecture locale indépendante

Sur `d3dc1654d442682fc15d09da50379ebbae81e0aa`, la relecture confirme la correction des liens et ne relève aucune modification indispensable du code ou des tests. La PR reste à ouvrir et à relire sur sa tête définitive.

### 2026-12-27 · Intégration et PR nº 465

Après intégration de `e50b41e5`, les 11 commandes ciblées passent sur `6a3ffe89`. Les 373 liens relatifs de 88 fiches donnent la même URL depuis le tableau par défaut et depuis leur source, y compris les deux renvois de C-115. Les 113 balises ouvrantes HTTPS et les 3 390 balises dont le lien commence par un dièse restent identiques, tout comme le guide du plan et les 16 rapports.

La comparaison porte sur les URL calculées, sans clic dans le tableau ni contrôle systématique de l’existence des cibles. Le bilan complet sur la tête définitive est à consigner dans la PR.
