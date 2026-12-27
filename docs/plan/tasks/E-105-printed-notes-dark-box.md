---
id: E-105
title: "Rendre lisibles les notes de l’administrateur sur la fiche imprimée avec ses fonds"
phase: E
lane: frontend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [E-91]
touches: [frontend/src/index.css, frontend/src/pages/public/CocktailPublicPage.test.tsx]
sources: []
branch: fix/E-105-printed-notes-dark-box
pr: 462
---

## Contexte

Constat fait pendant [E-91](E-91-recipe-text-200-percent.md), qui ne le corrige pas. Le défaut existe aussi sans E-91. Seul l’administrateur connecté voit ces notes ; un invité ne les imprime jamais.

## Problème constaté

Quand la fiche recette est imprimée avec les fonds, les notes sont en noir sur leur encadré sombre : on ne peut pas les lire. Sans les fonds, réglage habituel d’un navigateur, elles se lisent.

### Mesuré

Chromium 159 sur Mac, vrais builds, une recette d’administrateur construite pour l’essai : 12 étapes, notes, section et bouteilles préférées.

- **Avec les fonds** : 21 PDF par build, en français et en anglais, à 100 et 200 %, avec et sans photo, sur la carte de 15 × 10 cm, A4 et A3. Dans les 21, de 31 à 37 mots sont noirs sur l’encadré sombre.
- **Sans les fonds** : tous les mots des notes se voient.
- **Avant et après E-91** : même défaut sur `953adf7d` (base), `448ec5d8` et `1646cfcb`. Les comptes diffèrent sur 4 PDF (35 ou 36 mots contre 37), parce qu’un mot est compté une fois par page et que le saut de page tombe ailleurs.

### Pas mesuré

Firefox, Safari, une vraie imprimante, les autres feuilles et les autres encadrés de l’application.

## Cause lue dans le code

À l’impression, `index.css` met tous les textes de `#recipe-card` en noir et le fond de la fiche en blanc. L’encadré des notes (`bg-surface`, `CocktailPublicPage.tsx`) garde son propre fond, celui du thème sombre.

## Ce qu’il faut faire

Donner à l’encadré des notes un fond clair à l’impression, en gardant son cadre. La règle reste dans le bloc d’impression et ne touche pas l’écran.

## Critères d’acceptation

- [x] Fiche imprimée avec les fonds : chaque mot des notes se lit, à 100 et 200 %, avec et sans photo.
- [x] Fiche imprimée sans les fonds : rien ne change.
- [x] Les mots restent aux mêmes places et le nombre de pages ne change pas.
- [x] L’écran ne change pas.

## Tests à ajouter ou adapter

`CocktailPublicPage.test.tsx` lit déjà les règles d’impression de `index.css` : y contrôler que l’encadré des notes a un fond clair. Regarder un PDF imprimé avec les fonds, avant et après.

## Points d’attention

- Vérifier qu’aucun autre bloc de la fiche ne garde un fond sombre sous un texte noir.
- E-91 modifie le même bloc d’impression : partir de sa version fusionnée.

## Journal

- 2026-12-23 — Constat pendant les essais d’impression d’E-91. Fiche demandée par le coordinateur. Rien n’est corrigé.
- 2026-12-27 — **Reproduction et correction locales.** Sur `2e79fb27`, le PDF français avec photo montre les notes noires sur fond sombre en page 2. Le test du fond blanc échoue, celui du sélecteur atteint le seul encadré des notes. Sur `316fe40c`, seule sa couleur de fond change à l’impression. Les 69 tests de la page passent. Le PDF relu montre le même cadre et les mêmes lignes, désormais sur blanc.
- 2026-12-27 — **Comparaison des deux builds Vite.** Chromium 159.0.8154.6 sur macOS, API simulée, recette fictive indisponible avec section, 4 verres, bouteilles préférées, 12 étapes et 35 mots de notes. Par build, 480 PDF en croisant administrateur et invité, français et anglais, thème sombre et clair, avec et sans photo, avec et sans fonds, trois tailles de texte et cinq réglages de papier.
  - Texte à 100 % (16 px), puis 200 % sur `<html>` ou par `Page.setFontSizes` (32 px dans les deux cas). Impression à l’échelle 1 sur carte 15 × 10 cm, A4 et A3 demandés dans les deux sens. La règle `@page` reste en place. Chromium produit des PDF en paysage de 425,04 × 282,96, 842,88 × 595,92 et 1 191,12 × 842,88 pt. L’orientation demandée joue sur la disposition, notamment sur A4 avec photo.
  - **Avec les fonds**, les 60 PDF administrateur en thème sombre passent de 1,22 à 21 pour le contraste des mots (noir sur `#201a15`, puis sur blanc) et de 1,36 à 12,63 pour le titre. En thème clair, le fond crème devient blanc. Mesure par couleur du texte et couleur dominante dans chaque boîte de mot rendue à 108 ppp. Aucun autre bloc de texte sous 4,5. Le cadre calculé reste de 1 px dans les deux thèmes. Les 240 PDF invités ne contiennent ni titre des notes ni texte privé, même avec les notes dans la réponse simulée.
  - **Avant et après**, mêmes 2 264 pages et mêmes 44 640 mots aux mêmes coordonnées. Rendus identiques à 108 ppp pour les 240 PDF sans fonds et tous ceux des invités. À l’écran, textes, boîtes et 96 captures de page entière identiques à 375 × 812 et 1 440 × 900 px. Aucun autre moteur, téléphone ou tirage physique essayé.
  - **Budget local.** JavaScript initial en gzip niveau 9 de 139 976 à 139 993 octets, identique après neutralisation des noms de fichiers générés. Il reste 7 octets sur 140 000, à remesurer avec E-104. CSS de 13 670 à 13 679 octets gzip, précache de 20 fichiers de 664 831 à 664 886 octets bruts. Intégration, validation complète et publication sur signal du coordinateur.
- 2026-12-27 — **Après relecture de `88fe2733`, test seul.** En déplaçant en mémoire la règle du fond blanc après la fermeture du dernier bloc d’impression, le test réussissait à tort. Avec `readBraceBlock`, il échoue sur ce même témoin. Les 148 tests des trois fichiers ciblés passent avec la vraie feuille. Aucun changement de production ni nouveau tirage. La relecture des PDF de `2e79fb27` et `316fe40c` relève dans les deux versions 92 tirages administrateur sur 240 où le texte des notes commence sur la page qui suit le titre, tous à 200 %. Cette pagination est conservée.
- 2026-12-27 — **Intégration locale d’E-104.** Le témoin en mémoire et les 148 tests ci-dessus ont tourné avant le commit `8d4078a9`. Fusion de cette tête avec `6caaee7e` dans `0e663fea`, sans chemin commun et avec des diffs identiques dans les deux sens.
  - **Build de `0e663fea` avec cartes cachées.** Feuille publique identique à celle de `316fe40c` (13 679 octets gzip). Les six scripts initiaux totalisent 139 987 octets gzip niveau 9, soit 13 de marge sur 140 000. Précache de 20 fichiers, 664 886 octets bruts. Aucun module interdit au chargement initial ou dans le précache.
  - **Témoins rejoués sur `0e663fea`**, même recette simulée dans Chromium 159 sur Mac. Les 24 PDF ont les mêmes 116 pages, 2 232 mots, positions et rendus à 108 ppp que les tirages correspondants de `316fe40c`. Contraste de 21 pour le texte noir et de 12,63 pour le titre gris sur blanc, cadre de 1 px conservé. Aucun encadré dans les 12 PDF invités. Les 24 captures à 375 et 1 440 px sont identiques. Le titre reste sur la page précédente dans 4 des 12 PDF administrateur, tous à 200 %. Les 92 cas sur 240 concernent la campagne initiale.
  - **Contrôles frontend sur la fusion propre.** Types, lint, format et budget réussis. 2 865 tests réussis dans 177 fichiers. Couverture de 99,47 % des lignes, 95,84 % des branches, 98,77 % des fonctions et 98,97 % des instructions. Delta non applicable contre `6caaee7e`, car seuls le CSS et le test changent dans le paquet. Validation sur pile et publication sur signal.
- 2026-12-27 — **Fusion de `7cb974a6` et vérification ciblée de `39815a79`.** Seules les fiches C-115 et D-84 arrivent de develop. L’arbre frontend est identique à celui de `0e663fea`. Pas de nouveau tirage. Les 24 PDF de cette précédente fusion reprennent six configurations de la campagne initiale, sous deux rôles et deux réglages de fonds, avec une seule orientation demandée sur A3.
  - Les 23 commandes ciblées ont réussi, dont deux passages Smoke et les quatre profils de bout en bout. Sur 600 requêtes par lancement, les profils principal, menus, public et mobile en utilisent respectivement 416, 188, 349 et 347, dont 0, 0, 3 et 2 sans réponse. Au moins 184 restent libres, sans HTTP 429. Les résultats de la vérification complète sur la tête finale seront consignés dans la [PR nº 462](https://github.com/Lulu300/carta-cocktail/pull/462).
