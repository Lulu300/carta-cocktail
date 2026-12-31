---
id: E-155
title: "Garder le focus clavier visible quand une notification est affichée"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: []
touches: [frontend/src/components/ui/Toaster.tsx, frontend/src/components/ui/Toaster.test.tsx, e2e/tests/toast-focus.spec.ts]
sources: []
branch:
pr:
---

## Contexte

Les notifications de [E-04](E-04-toasts-confirm-dialog.md) s’affichent en bas de la fenêtre, par-dessus la page : au centre sous 640 px, à droite au-delà. Par défaut, une erreur reste 8 s, un succès ou une information 4 s, avec une pause au survol et au focus. [Toaster](../../../frontend/src/components/ui/Toaster.tsx) est monté une fois à la racine, pour les pages publiques comme pour l’administration.

[E-85](E-85-preference-untick-focus.md) demande qu’au clavier le focus reste sur un contrôle visible. Ici le focus est sur le bon contrôle, mais la notification le cache.

## Problème constaté

**Observé** dans l’éditeur de recette, à 375 × 812, avec Chromium 159 sans fenêtre, en français, sur un build de production et une API simulée. Après un enregistrement refusé, l’erreur est affichée. L’administrateur avance au clavier jusqu’à la case d’une bouteille préférée en bas de l’écran.

Même mesure sur `d875607bd557d4a589663be428ad4235354ad208` et sur `2cc1f7e75f407731661245bfbde04a02609e99e5` (correctif d’[E-153](E-153-refused-hidden-preference.md), non intégré au moment du relevé), avant puis juste après un changement de connexion fait dans une autre page :

| Élément | Haut | Bas |
| --- | --- | --- |
| Case au focus | 772 px | 785 px |
| Notification (de 16 à 359 px en largeur) | 710 px | 788 px |

- La notification couvre toute la case et 95 % de la surface de la case avec son contour. Les neuf points sondés sont sous la notification.
- Seul le côté bas du contour reste peint. Les trois autres sont absents.
- Tab mène à la case suivante, elle aussi sous la notification. Maj+Tab revient à la première, toujours couverte. La page ne défile pas.
- La notification retirée, aux mêmes coordonnées, la case et son contour sont entiers.

Le défaut existe donc sur la base. Le changement de connexion et le message de ligne d’E-153 ne déplacent pas la case sur ce parcours.

**Non mesuré.** La durée réelle du recouvrement (l’horloge était gelée). La fermeture de la notification au clavier et l’action sur un contrôle couvert. Une notification qui apparaît sur un contrôle déjà au focus. Les autres écrans, contrôles et largeurs, l’anglais pour cette mesure, plusieurs notifications, les dialogues, Firefox, Safari, un navigateur avec fenêtre et un lecteur d’écran. La fréquence pour un utilisateur n’est pas connue : elle dépend de la position de défilement.

[C-105](C-105-filtered-bottle-export.md) avait noté au Journal que deux messages recouvraient « Réessayer » sur téléphone, sans traiter l’affichage commun.

## Ce qu'il faut faire

1. Reproduire d’abord le recouvrement dans un navigateur, et mesurer les deux ordres : Tab ou Maj+Tab vers la zone occupée, puis notification qui apparaît sur le contrôle au focus. Essayer aussi une page publique qui affiche une notification.
2. Au clavier, garder le contrôle au focus et son contour hors de toute notification.
3. Hors dialogue modal, garder la notification lisible, annoncée une fois comme aujourd’hui, avec son action et son bouton de fermeture atteignables au clavier.
4. Ne pas obtenir ce résultat en retirant, masquant ou raccourcissant la notification, ni en déplaçant le focus.

La mise en œuvre reste libre.

## Critères d'acceptation

Vérifier le rectangle du contrôle et son contour réel (4 px de chaque côté pour la case mesurée). Ils doivent rester dans la fenêtre et hors des notifications qui pourraient les masquer. Ne pas compter comme recouvrement le fond de la notification qui contient le bouton au focus, ni une notification derrière un dialogue modal.

- [ ] Sur le parcours de l’éditeur à 375 × 812, la case atteinte avec Tab puis avec Maj+Tab n’est pas couverte pendant que l’erreur est affichée. Les quatre côtés du contour sont peints.
- [ ] Une notification qui apparaît ne laisse pas couvert le contrôle qui avait déjà le focus clavier.
- [ ] Les deux points précédents sont vérifiés à 320, 375 et 1 280 px de large sur des fenêtres de 812 px de haut, en français et en anglais, avec une erreur seule puis avec trois notifications empilées, dont un message long et une action.
- [ ] Le focus reste sur le même élément quand une notification apparaît ou disparaît par son délai. La saisie et la sélection en cours sont conservées.
- [ ] Hors dialogue modal, le texte entier de chaque notification reste lisible. Son action et son bouton de fermeture sont atteignables au clavier, et la fermeture garde le retour de focus actuel.
- [ ] Les durées, la pause au survol et au focus, et les deux régions d’annonce sont inchangées.
- [ ] Un clic ou un toucher ne provoque aucun défilement qui n’existait pas avant.
- [ ] Dans un dialogue ouvert, le contrôle au focus n’est pas couvert, et les erreurs de formulaire de [E-109](E-109-modal-save-errors.md) restent affichées dans le dialogue.
- [ ] Le JavaScript initial des invités reste sous 140 000 octets gzip niveau 9, le précache ne contient aucun code d’administration et le contrôle du CSS passe.

## Tests à ajouter ou adapter

- [Toaster.test.tsx](../../../frontend/src/components/ui/Toaster.test.tsx) : focus conservé à l’apparition et au retrait, durées, pause, régions d’annonce, action et fermeture au clavier.
- Un parcours Playwright, `e2e/tests/toast-focus.spec.ts`, qui compare les rectangles du contrôle au focus et des notifications et vérifie les pixels du contour. jsdom ne calcule ni position ni recouvrement. Attendre la stabilisation du défilement avant de mesurer, et ne pas laisser la notification expirer pendant la mesure. Respecter les [conventions Playwright](../../agents/frontend.md#playwright) et mesurer la marge du profil `chromium-main`.
- Depuis `frontend`, `npm run build -- --sourcemap hidden` puis `node ../.github/scripts/bundle-budget.mjs dist 140`, avant et après sur la même base.
- Essayer un lecteur d’écran. À défaut, l’indiquer comme limite.

## Points d'attention

- `Toaster` et [ToastStore](../../../frontend/src/components/ui/ToastStore.ts) font partie du chargement public. [E-144](E-144-public-js-headroom-after-menu.md) a relevé 1 413 octets de marge sur sa construction : la remesurer.
- **Empilement.** Le conteneur n’a pas de hauteur maximale dans le code. Plusieurs erreurs peuvent occuper une grande part d’un petit écran (déduit, non mesuré). Si aucune disposition ne garde à la fois le focus visible et les notifications lisibles, passer à `blocked` et demander au propriétaire.
- **Dialogues.** `Toaster` est hors des [dialogues natifs](../../../frontend/src/components/ui/Modal.tsx). Une modale passe au-dessus des notifications et les rend inertes (E-109). Les porter dans la couche supérieure ou dans le dialogue créerait un recouvrement possible à l’intérieur et changerait les annonces (déduit).
- Des pages publiques et toute l’administration partagent ce composant. Contrôler au moins une page de chaque, en thème clair et sombre pour le public.
- Ajouter à `touches`, avec la raison au Journal, tout autre fichier que la solution rend indispensable, par exemple `frontend/src/index.css` ou `ToastStore.ts`. Recalculer alors les conflits avec les tâches actives.
- Hors périmètre : le message de ligne et la session d’E-153, le traitement d’une requête sans réponse HTTP, le texte des notifications et les messages affichés dans les dialogues.

## Journal

- 2026-12-31 : fiche proposée après les mesures décrites ci-dessus. Aucune solution essayée.
