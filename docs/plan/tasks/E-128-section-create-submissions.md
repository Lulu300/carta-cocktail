---
id: E-128
title: "Diagnostiquer deux soumissions rapprochées lors de la création d’une section"
phase: E
lane: frontend
criticite: moyenne
effort: S
status: todo
owner: agent
depends_on: [E-114]
touches: [frontend/src/components/admin/menus/MenuSectionsManager.tsx, frontend/src/components/admin/menus/MenuSectionsManager.test.tsx, frontend/src/components/admin/menus/useMenuSections.ts, frontend/src/components/admin/menus/useMenuMutation.ts, frontend/src/hooks/unsavedDialogs.test.tsx, e2e/tests/modal-errors.spec.ts]
sources: []
branch:
pr:
---

## Contexte

Lors de la relecture de [E-114](E-114-unsaved-dialogs.md), un témoin jsdom sur `09f1221a` a déclenché deux événements `submit` synchrones sur la création d’une section, dans un même `act`, avant le rendu du bouton désactivé. Les deux événements précédaient toute demande d’abandon.

## Problème constaté

Le double HTTP a intercepté deux POST. Il renvoyait deux fois le même identifiant, ce qui explique aussi l’avertissement React de clé dupliquée. Cette expérience ne permet pas de conclure qu’un double clic ou deux appuis sur Entrée produisent ce résultat en navigateur, ni que le serveur accepte deux créations.

La lecture du code de `7cb974a6` indique que chaque événement avec un nom non vide appelait déjà une mutation. La file par carte sérialise les demandes. La préexistence est déduite du code et reste à vérifier par exécution comparative. Avec une soumission unique suivie d’un abandon et d’une réouverture, les tests E-114 ne constatent aucun renvoi automatique.

## Ce qu'il faut faire

Comparer la base antérieure à E-114 et la version intégrée avec un scénario identique. Distinguer les événements, les appels de mutation, les requêtes effectivement émises, les réponses et le contenu de la carte relue. Identifier les gestes qui permettent éventuellement de doubler une intention et conclure sur la nécessité d’une correction distincte.

## Critères d'acceptation

- [ ] Le témoin à deux événements sans abandon est comparé sur les deux versions identifiées par SHA.
- [ ] Le double clic, les appuis rapprochés sur Entrée et les deux créations volontaires sont documentés séparément avec leurs décomptes.
- [ ] Les réponses HTTP et les sections réellement présentes après relecture sont distinguées des résultats simulés.
- [ ] Le bilan précise le rôle de la file, les limites des mesures et les suites justifiées.

## Tests à ajouter ou adapter

Dans jsdom, retenir la première réponse et injecter deux événements de soumission dans le même tour, sans fermer la fenêtre. Utiliser des identifiants distincts pour deux succès simulés. Comparer à une soumission unique et à un second envoi volontaire après un refus. Sur une pile isolée autorisée, vérifier séparément le double clic et Entrée rapprochée. Relever les corps envoyés, les statuts, les identifiants retournés et l’état relu.

Conserver le témoin avec abandon, réouverture et nouveau nom. Après le 201 de la première création, refuser la fermeture du second brouillon puis le soumettre explicitement. Vérifier les deux noms et les deux identifiants. Contrôler aussi le 409 tardif.

## Points d'attention

Préserver les garanties de [E-109](E-109-modal-save-errors.md) et d’E-114. Ce diagnostic ne modifie ni les règles d’écriture, ni la file partagée, ni les contrats. Une éventuelle décision produit revient au propriétaire.

## Journal

- 2026-12-27 — Constat autonome de la relecture E-114. Deux requêtes interceptées dans jsdom, sans mesure comparative exécutée sur la base, sans geste réel ni vérification des données du serveur.
