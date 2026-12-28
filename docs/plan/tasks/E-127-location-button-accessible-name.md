---
id: E-127
title: "Faire correspondre le nom accessible du bouton des emplacements à son libellé visible"
phase: E
lane: frontend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [E-118]
touches: [frontend/src/pages/public/BottleGroupRow.tsx, frontend/src/pages/public/MenuPublicPage.test.tsx, frontend/src/i18n/locales/public/fr.json, frontend/src/i18n/locales/public/en.json]
sources: []
branch: fix/E-127-location-button-accessible-name
pr: 469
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

- [x] En français et en anglais, pour les invités et en aperçu, le nom accessible contient le libellé visible et décrit l’ouverture de tous les emplacements. Axe ne signale plus `label-content-name-mismatch` sur ce bouton.
- [x] Jusqu’à trois emplacements, aucun bouton de détail n’apparaît. Au-delà, les trois premiers restent visibles et le compteur indique le nombre d’emplacements masqués.
- [x] Le détail s’ouvre et se ferme. Il conserve tous les emplacements, leur ordre et leurs comptages. La capacité et le nombre total de bouteilles du groupe restent réservés à l’administrateur.
- [x] Le chargement initial public respecte le budget de 140 000 octets JS gzip et le contrôle du précache passe.

## Tests à ajouter ou adapter

- Adapter le test du dialogue dans `MenuPublicPage.test.tsx` avec les traductions réelles FR et EN. Couvrir les deux publics avec zéro à trois emplacements, quatre (« +1 ») et plus de quatre (par exemple cinq, « +2 »). Vérifier le texte visible, le nom par rôle, l’ouverture du détail au clavier et au clic, sa fermeture et les informations visibles selon la session.
- Sur build réel, identifier la cible axe et relever son nom accessible avant et après correction. Rejouer les cas de carte aux deux largeurs et dans les deux thèmes. Mesurer le JS initial gzip niveau 9 et contrôler le précache avec les sourcemaps cachées et le budget CI.

## Points d'attention

Coordonner avec [E-96](E-96-menu-names-cut.md), qui modifie aussi `BottleGroupRow.tsx` et `MenuPublicPage.test.tsx` pour la mise en page. [E-89](E-89-availability-warning-contrast.md) a traité un autre bouton, celui de visibilité dans l’éditeur de menu. Conserver les limites de visibilité actuelles. Soumettre au propriétaire toute décision produit nécessaire.

## Journal

- 2026-12-27 — Suivi distinct ouvert pendant E-118 pour l’alerte déjà présente sur sa base. Le composant commun impose de traiter E-127 après E-118.
- 2026-12-27 — Sur `d4230b29`, Chrome 159.0.8154.113 calcule « Voir les 4 emplacements » ou « Show all 4 locations » pour « +1 ». Sur `214fc9f9`, le nom commence par le compteur visible, par exemple « +1 – Voir les 4 emplacements » et « +2 – Show all 5 locations ». La traduction reçoit le libellé et le total des emplacements, toujours supérieur à trois. Les huit tests qui recherchent le bouton par rôle et par nom ont échoué avant correction. Les 101 tests ciblés passent avec les traductions, les fournisseurs de session et de paramètres et MSW.
- 2026-12-27 — Sur chaque build, 32 cas avec API simulée et données synthétiques croisent quatre et cinq emplacements, invité et aperçu, français et anglais, 375 et 1 440 px, clair et sombre. Axe 4.14.1 passe de 32 alertes sérieuses à 32 réussites pour `label-content-name-mismatch` sur le bouton `.underline`. Contraste, largeur, ordre, quantités, ouverture au clavier et au clic, fermeture et retour du focus vérifiés. La capacité et le total du groupe restent absents pour l’invité et jusqu’à confirmation de la session. Ces contrôles ne couvrent ni un lecteur d’écran ni les autorisations du serveur.
- 2026-12-27 — Avec les cartes de sources cachées, le JS initial passe de 139 980 à 139 982 octets gzip niveau 9, soit 18 octets de marge. La feuille publique reste identique. Les contrôles CSS, précache (20 fichiers) et modules interdits passent sur les deux builds. Relecture locale demandée avant intégration et contrôles sur pile.
- 2026-12-27 — Après relecture de `37473214`, le test de la carte publiée partage le scénario de stock. MSW retient la session jusqu’à l’affichage de « Mojito » et au contrôle qu’aucune requête de stock n’est partie. Le test libère la réponse dans `finally`, puis attend « 4 doses », réservé à l’administrateur, avant de vérifier l’absence du bandeau. Sur une carte volontairement non publiée, l’ancienne assertion réussissait avant confirmation et le nouveau contrôle détecte le bandeau dans cinq essais sur cinq. Avec les données prévues, les 100 tests ciblés passent.
- 2026-12-27 — La suite de page passe de 785 lignes sur la base à 824. Les 24 cas paramétrés remplacent un test du dialogue et réutilisent les fabriques, les fournisseurs et le rendu de la page. Les garder ensemble évite de dupliquer ce montage. Cette reprise modifie uniquement le test et la fiche. Les matrices Chrome restent celles de `d4230b29` et `214fc9f9` avec API simulée. Le build de `37473214` a confirmé les tailles du correctif. L’intégration devra remesurer la marge et valider sur pile.
- 2026-12-28 — Sur `ba0904c7`, après intégration d’E-125, E-97 et E-114, les 32 scénarios Chrome avec API simulée confirment les noms, le contraste et les quantités. Échap, le clic sur la fermeture et le clic sur le fond rendent le focus au bouton et libèrent le défilement. Après une réouverture rapide par script, l’événement de fermeture retardé laisse le dialogue ouvert. Le build avec cartes cachées mesure 139 999 octets JS gzip niveau 9, soit un octet de marge. Le précache de 20 fichiers et les contrôles CSS passent.
- 2026-12-28 — Vérification ciblée réussie sur cette tête avec 3 013 tests frontend, deux passages Smoke et les quatre profils Playwright isolés. Aucun HTTP 429 et au moins 158 requêtes libres sur 600 par lancement, requêtes sans réponse incluses. Le rapport complet sur le dernier commit et les résultats de CI sont suivis dans la PR #469.
- 2026-12-28 — La CI de la PR #469 sur `8afac023` a refusé le budget de 140 000 octets malgré le succès du complet local. Sous Linux, la comparaison stricte et l’affichage arrondi à 140,00 kB situent le total entre 140 001 et 140 005 octets. La valeur exacte manque. Le fichier d’entrée diffère du build local, sans cause établie. La relecture demande une réduction et une nouvelle vérification.
- 2026-12-28 — Reprise locale sur Node 26.15.0. Sur une archive de la base `ee72bb1c`, axe reproduit 32 alertes sur le bouton. Sur `8afac023`, les 32 cas passent et la nouvelle mesure confirme 139 999 octets. La ligne réutilise désormais le degré, le nombre de bouteilles et les emplacements du groupe, distingue le total des lieux du compte par lieu et calcule le libellé seulement au-delà de trois. Les traductions et les règles de visibilité restent inchangées.
- 2026-12-28 — Avant commit, le build corrigé avec cartes cachées mesure 139 973 octets JS gzip niveau 9, soit 27 octets de marge. Le CSS public reste identique et les contrôles du précache de 20 fichiers et des modules interdits passent. Les 126 tests ciblés passent, dont les 24 cas de zéro à cinq emplacements. La fiche reste en revue dans l’attente des validations de la nouvelle tête, notamment de la CI Linux.
- 2026-12-28 — Sur `d29ac570`, le composant compte 70 lignes. Les 3 013 tests frontend passent, dont les 24 cas paramétrés dans la suite de 824 lignes qui partage le montage de la page. Chrome vérifie 48 profils sur chacune des trois versions (archive de `ee72bb1c`, PR `8afac023`, correction `d29ac570`). La première sonde de réouverture trouvait deux boutons, le déclencheur et la fermeture. Ses 16 cas sont exclus. La sonde corrigée cible le déclencheur pour le geste programmatique. Sur la correction, les 32 boutons passent les contrôles axe du nom et du contraste.
- 2026-12-28 — La fusion locale `b3415404` de `c9e25feb` apporte uniquement la fiche C-118. Le build avec cartes cachées confirme 25 367 octets gzip pour l’entrée et 114 606 pour les cinq préchargements, soit 139 973 octets au niveau 9. Les empreintes des fichiers initiaux concordent avec celles de `d29ac570`. La limite reste à 140 000 octets.
- 2026-12-28 — Sur `0d24da42` contre `c9e25feb`, les 23 commandes du ciblé passent. Les 3 013 tests frontend, les deux passages Smoke et les 86 tests Playwright sur quatre profils réussissent. Au moins 159 requêtes restent libres sur 600 par lancement, requêtes sans réponse incluses, sans HTTP 429. Le [contrôle Linux du budget](https://github.com/Lulu300/carta-cocktail/actions/runs/52301496255/job/161749252742) passe au seuil inchangé. La mesure exacte de 139 973 octets reste locale. La PR #469 porte le bilan du complet et les contrôles du dernier commit.
