---
id: E-129
title: "Empêcher le double envoi du brouillon de création d’une section"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [E-128]
touches: [frontend/src/components/admin/menus/MenuSectionsManager.tsx, frontend/src/components/admin/menus/MenuSectionsManager.test.tsx, frontend/src/hooks/unsavedDialogs.test.tsx, e2e/tests/section-create.spec.ts]
sources: []
branch:
pr:
---

## Contexte

[E-128](E-128-section-create-submissions.md) a confirmé deux créations pour un double clic ou deux appuis sur Entrée très rapprochés. Le 28 décembre 2026, le propriétaire a validé une correction séparée en précisant « Oui, protéger uniquement le brouillon en cours ».

## Problème constaté

Deux événements `submit` peuvent atteindre le formulaire avant que le bouton Créer ne soit désactivé. Chaque événement valide déclenche une mutation. La file de la carte exécute les deux écritures successivement et la relecture retrouve deux identifiants distincts.

## Ce qu'il faut faire

Dans le formulaire de création partagé par les éditeurs de carte, protéger le brouillon dès la première soumission valide, avant tout traitement asynchrone ou nouveau rendu. Ignorer un nouvel envoi de ce brouillon tant que le premier est en cours. Un nom vide après suppression des espaces ne doit ni lancer une mutation ni bloquer la prochaine saisie valide.

Associer le suivi de l’envoi au brouillon qui l’a lancé. Après refus, laisser la personne réessayer explicitement. Après abandon ou succès, une nouvelle ouverture crée un brouillon indépendant, même si le nom est identique. Un nouvel envoi valide peut rejoindre la file pendant que la réponse précédente est encore attendue.

## Critères d'acceptation

- [ ] Pour deux `submit` valides du même brouillon dans le même tour, une seule mutation, un seul POST et, après succès, un seul identifiant relu. Le clic simple, le double clic et les deux Entrée rapprochées aboutissent chacun à une seule création.
- [ ] Une saisie invalide ne bloque pas la suivante. Après refus, la saisie et le focus restent dans le dialogue, une seule erreur accessible apparaît et son acquittement ne ferme rien. Seul un nouvel envoi explicite crée une autre tentative, même sans changer le nom.
- [ ] Deux créations volontaires, même homonymes, donnent deux identifiants distincts. L’abandon et la réouverture ne renvoient rien spontanément.
- [ ] Un succès ou un refus tardif de l’ancien envoi ne ferme pas le nouveau dialogue, ne déplace pas son focus et ne remplace ni sa saisie ni son erreur. Si le nouveau brouillon a déjà été soumis, il reste protégé jusqu’à sa propre réponse.
- [ ] Les confirmations d’abandon, le retour du focus, les invalidations et l’ordre des écritures restent conformes à [E-109](E-109-modal-save-errors.md) et [E-114](E-114-unsaved-dialogs.md).

## Tests à ajouter ou adapter

1. **Régression déterministe, rouge puis verte.** Avec Vitest, le vrai client TanStack et MSW, retenir la première réponse. Déclencher deux `submit` dans le même `act` avant rendu. Compter séparément événements, mutations, POST et identifiants relus après libération et fin de la file. Avant correction, montrer que l’attente d’un seul envoi échoue avec deux mutations et deux POST successifs. Après correction, rejouer le même test et vérifier l’unique écriture. Un seul POST avant libération ne suffit pas.
2. **Gestes réels avant et après correction.** Sur pile isolée avec Playwright, tester séparément clic simple, double clic à coordonnées fixes et deux Entrée sans injection de `submit`. Relever cadence, cible réelle du second geste, focus et désactivation, même si la fenêtre a déjà fermé. Rapprocher les POST et les 201 livrés de la relecture automatique et d’un GET admin indépendant sans cache sur carte neuve. Vérifier la liste complète par identifiant, nom, position et carte. Conserver les échecs initiaux et les résultats après correction. Si la cadence ne reproduit pas le doublon initial, le signaler sans confondre ce cas avec le témoin synchrone.
3. **Contrôles.** Tester le nom blanc puis valide, le refus actif puis la nouvelle tentative avec et sans modification, deux cycles volontaires avec noms identiques ou différents et la confirmation au clavier. Vérifier une seule alerte et le retour du focus après acquittement ou Rester dans les deux langues.
4. **Réponses tardives.** Retenir la réponse du brouillon A, abandonner, rouvrir et saisir le brouillon B. Libérer le 201 de A ou un 409 explicitement simulé. Contrôler la relecture, la saisie de B, l’absence d’ancienne erreur, Échap puis Rester et l’envoi explicite de B.

   Refaire le scénario avec deux brouillons homonymes en soumettant B avant de libérer A. Constater dès lors une seule mutation de B en attente dans la file, sans attendre son POST. Libérer la réponse de A, puis observer le POST de B et retenir sa réponse. Dans le témoin déterministe, déclencher un nouvel événement `submit` sur le formulaire de B pour solliciter son gestionnaire même si le bouton est désactivé. Vérifier que B reste protégé jusqu’à sa propre réponse. Libérer celle-ci et vérifier, une fois la file vide, une seule mutation et un seul POST pour B au total. La relecture automatique finale peut être commune à A et B. Les deux créations volontaires successives du point 3 ont chacune leur propre cycle de relecture.

## Points d'attention

Aucun délai arbitraire, verrou par nom, carte ou session, changement du serveur, du contrat ou de la file partagée. Conserver les règles de fermeture et les retours des autres opérations. Respecter les [conventions Playwright](../../agents/frontend.md#playwright) et mesurer la marge du profil complet avant d’ajouter un parcours. Un 409 injecté ne constitue pas un refus réel du serveur de création.

## Journal

- 2026-12-28 — Fiche ouverte à la suite de la décision consignée dans E-128. Correction à confier à un autre auteur après fusion du diagnostic, avec sa propre branche et sa propre PR.
