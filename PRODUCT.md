# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Web local, choisi par l'utilisateur, extensible plus tard. Délégué : Node 22, TypeScript, interface en JavaScript sans bibliothèque ni étape de construction, servie sur ce PC, serveur MCP pour les agents.

## Users

Une seule personne, qui développe plusieurs projets avec Claude Code sur son PC et veut pouvoir les reprendre depuis un autre ordinateur. Utilisateurs secondaires : les agents Claude de chaque projet, qui lisent et mettent à jour les tickets par des outils, pas par l'interface.

## Product Purpose

Découvrir les projets Claude présents sur le PC, tracer leur travail en tickets et afficher l'avancement. C'est réussi quand on sait en ouvrant l'application ce qui attend une décision, sans rouvrir chaque projet.

## Positioning

Les agents font avancer les tickets eux-mêmes depuis leur session ; la personne valide.

## Operating Context

- Plusieurs projets hétérogènes, avec ou sans git, avec ou sans dépôt distant.
- Claude Code garde l'historique des sessions dans `~/.claude/projects` et la liste des projets dans `~/.claude.json`.
- Jira sert de référence fonctionnelle : tickets, statuts, tableau, priorités.

## Capabilities and Constraints

- Découverte automatique et continue des projets Claude du PC. L'utilisateur peut masquer ceux qui ne sont que des tests.
- Une règle unique, identique dans tous les projets, sans option ni exception : les tickets sont le seul suivi du travail, et chaque projet s'y adapte même si cela change ses habitudes. Un ancien suivi est repris en tickets.
- Tickets stockés dans chaque projet, versionnés avec son code. Le passage à un serveur central doit rester possible sans réécrire l'application.
- Les agents créent des tickets et les avancent jusqu'à « À valider ». Seul l'utilisateur les passe en « Terminé », ou les clôt sans suite.
- Premier écran : ce qui attend l'utilisateur (tickets à valider, agents bloqués) tous projets confondus, puis l'avancement par projet.
- Statuts : À faire, En cours, Bloqué, À valider, Terminé.
- Interface en français, en thème clair et sombre selon le réglage du système, modifiable à la main.
- À décider : nom du produit (« Gestion Projet Claude » est provisoire), date et forme du serveur central.

## Evidence on Hand

Projets réels du PC : DnDApp, FicsitOs, MCPSatisfactoryComputerNetwork, AfficheMartine. Leurs vrais tickets sont dans leurs dossiers `.tickets/` ; ceux montrés dans la maquette sont fictifs.

## Product Principles

1. Ce qui attend une décision passe avant tout le reste.
2. Un agent ne valide jamais son propre travail.
3. Les données restent lisibles et récupérables sans l'application.
4. Aucun chemin absolu ni donnée propre à une machine dans les tickets.
