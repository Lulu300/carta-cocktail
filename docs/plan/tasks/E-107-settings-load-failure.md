---
id: E-107
title: "Empêcher une lecture ratée des réglages de vider la configuration"
phase: E
lane: frontend
criticite: haute
effort: S
status: todo
owner: agent
depends_on: []
touches: [frontend/src/pages/admin/SettingsPage.tsx, frontend/src/pages/admin/SettingsPage.test.tsx, frontend/src/components/admin/EmbedMenuSettings.tsx, frontend/src/components/admin/CodeModeSettings.tsx, frontend/src/components/admin/LoadError.tsx, frontend/src/queries/settings.ts, frontend/src/queries/keys.ts, frontend/src/services/api.ts, e2e/tests/settings.spec.ts]
sources: ["14-audit.md §V1", "14-audit.md §S2", "14-audit.md §S7", "14-audit.md §V9"]
branch:
pr:
---

## Contexte

Dans Paramètres, nom, icône, sites autorisés et Code Mode viennent de `GET /api/settings`. Une mise à jour des sites remplace toute la liste.

## Problème constaté

Après un échec, la page propose les valeurs initiales. Dans Chromium avec API simulée, ajouter un site aux deux existants en envoie un seul. Sans saisie, la liste envoyée est vide. L’effacement en base est déduit.

## Ce qu'il faut faire

Isoler la lecture des réglages administratifs avec les outils de requête existants. Ne monter les contrôles concernés qu’après une lecture réussie. Rendre l’erreur perceptible via `LoadError` et proposer une nouvelle lecture en réutilisant `common.error` et `common.retry`, déjà traduits. Adapter le test qui se contente de constater que la page reste montée.

## Critères d'acceptation

- [ ] Aucune écriture des quatre réglages n’est possible pendant le chargement ou après un échec initial. Profil et sauvegarde restent utilisables.
- [ ] Après « Réessayer », les deux origines, le nom, l’icône et le vrai état de Code Mode reviennent. L’ajout envoie trois origines et renommer conserve l’icône.
- [ ] Une réponse tardive ne remplace ni une saisie en cours ni les réglages d’une autre session.

## Tests à ajouter ou adapter

Simuler 429, 500 persistants et coupures, puis succès. Vérifier l’alerte, l’absence de PUT et les corps envoyés après reprise, y compris avec une liste initialement vide. Rejouer le refus puis la reprise avec Playwright sur la pile isolée.

## Points d'attention

Ne pas confondre la requête privée avec `SiteSettingsContext` (E-41). Ne pas afficher un interrupteur faussement éteint. Limiter l’extraction au domaine site.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (V1, S2, S7, V9).
- 2026-12-25 — Extension à `frontend/src/services/api.ts` pour transmettre le signal d’annulation de la requête privée à `fetch`. Une lecture en cours doit être abandonnée quand la page est démontée, notamment à la déconnexion. Les contrats d’écriture et la lecture publique restent inchangés. Extension coordonnée avec E-108.
