# Architecture

Ce dépôt ne contient que le code source : ses propres tickets sont ignorés par git.

```
Agent Claude <-- MCP (stdio) --+
Ligne de commande -------------+--> Tickets (règles) --> TicketStore --> fichiers du projet
Navigateur <-- HTTP local -----+                                   `--> serveur central (plus tard)
```

| Module | Rôle |
|---|---|
| `src/discovery.ts` | trouve les projets |
| `src/rules.ts` | la règle commune et l'adoption d'un projet |
| `src/tickets.ts` | le cœur : statuts, transitions, contrat `TicketStore` |
| `src/ticket-format.ts` | lecture et écriture d'un ticket en Markdown |
| `src/file-store.ts` | stockage dans les fichiers du projet |
| `src/mcp.ts` | outils des agents |
| `src/cli.ts` | commandes de l'utilisateur |
| `src/hidden.ts` | projets masqués sur ce PC |
| `src/server.ts`, `src/web.ts` | serveur local de l'interface, et son lancement |
| `web/` | l'interface, servie telle quelle |

## Stockage des tickets

Un fichier Markdown par ticket, dans le projet concerné :

```
<projet>/.tickets/
  project.json        clé (DND), nom, identifiant stable
  DND-7K2F.md         en-tête YAML, description, journal
```

- **Identifiant aléatoire court**, pas un compteur : deux PC hors ligne créeraient sinon le même numéro. Ni 0, O, 1, I, L ou U.
- **Aucun chemin absolu** : un projet est reconnu par l'identifiant de `project.json`.
- **Journal** : chaque création, changement de statut ou message y est daté et attribué à `human` ou `agent`.
- **Écritures simultanées** : verrou par ticket (hors du projet), remplacement du fichier en une fois, et révision. Une écriture sur une version périmée est refusée, puis rejouée sur la version à jour.
- **Fichier abîmé ou en conflit git** : signalé à part, jamais réécrit, les autres tickets restent lisibles.
- **Reprise sur un autre PC** : les tickets sont inclus dans les commits du projet. Un projet sans dépôt distant ne suit pas.
- **Branches** : un ticket modifié sur une branche n'est visible qu'avec elle. Depuis un worktree, le serveur MCP utilise les tickets du dépôt principal, pour garder un seul état.
- L'application ne fait ni commit ni push.

## Serveur central, plus tard

Le cœur ne connaît que l'interface `TicketStore` (`src/tickets.ts`) : `list`, `get`, `create`, `update` avec la révision attendue. Un `RemoteTicketStore` pourra remplacer `FileTicketStore` sans toucher aux règles, au serveur MCP ni à l'interface.

## Statuts

`todo` À faire, `doing` En cours, `blocked` Bloqué, `review` À valider, `done` Terminé.

- Un agent démarre, soumet ou bloque. Il ne peut soumettre qu'un ticket en cours, avec un compte rendu et ce qu'il faut contrôler.
- Seul l'utilisateur termine un ticket, le renvoie, répond à une question ou le clôt sans suite. Un ticket renvoyé repasse « À faire » avec son message. Cela libère aussi un ticket laissé « En cours » par une session fermée.
- Une décision s'annule pendant deux minutes, si rien n'a suivi : elle disparaît du journal. Ensuite, un ticket terminé ne se rouvre pas : on en crée un autre.

Le serveur MCP n'offre pas d'outil pour terminer, et le cœur le refuse à un agent. C'est un garde-fou de flux, pas une sécurité : un agent qui a accès au terminal pourrait modifier le fichier ou lancer la commande de validation. La règle commune le lui interdit.

## Découverte des projets

1. Lire les chemins de `~/.claude.json` et le champ `cwd` des sessions de `~/.claude/projects`.
2. Ramener un sous-dossier ou un worktree à son dépôt, et fusionner les doublons (Windows laisse `C:\` et `c:\`).
3. Écarter le dossier personnel, les dossiers temporaires, les chemins disparus et les dossiers qui ne font que contenir d'autres projets.
4. Chercher à côté des projets connus ceux qui portent `.tickets`, `.claude`, `CLAUDE.md` ou `AGENTS.md` : un dépôt cloné sur un nouveau PC est trouvé avant sa première session.
5. Relever l'état git, les consignes présentes et l'ancien suivi (`PLAN.md`, `TODO.md`, `ROADMAP.md`, `BACKLOG.md`, à la racine ou dans `docs/`, `.claude/RESUME.md` et `.scratch`).

Ces fichiers sont internes à Claude Code et peuvent changer de format : lecture seule, tolérante aux erreurs, isolée dans ce module. Du contenu des conversations, seul `cwd` est extrait.

## Règle commune

Une seule règle, mot pour mot identique dans tous les projets (`npm run gpc -- regle`). Les tickets y sont le seul suivi du travail : le projet s'adapte, sans option ni exception. Pour le reste, ses consignes s'appliquent toujours.

Adopter un projet ajoute deux fichiers :

| Fichier | Rôle |
|---|---|
| `.tickets/project.json` | identité et clé |
| `.claude/rules/gestion-projet.md` | la règle, chargée seule par Claude Code |

- **Un ancien suivi devient un ticket de reprise**, prioritaire. Un agent du projet y convertit le travail restant en tickets, retire les états d'avancement des documents et corrige les phrases contraires de `CLAUDE.md` ou `AGENTS.md`. L'utilisateur valide. C'est nécessaire : Claude Code ne départage pas deux consignes contradictoires.
- **L'adoption ne crée pas de `CLAUDE.md`** : Claude Code cesserait de lire `AGENTS.md`, seul fichier de consignes de DnDApp.
- Aperçu par défaut. Rien n'est écrit si la règle a été modifiée à la main, vient d'ailleurs, ou passe par un lien symbolique.
- Retirer la règle garde les tickets.

## Interface

- **Temps réel** : le serveur relit la date des fichiers `.tickets/` toutes les 1,2 s, seulement quand une page est ouverte, et prévient la page. Pas de surveillance de dossier : sous Windows, elle gênerait git.
- **Décision sur la version affichée** : chaque action envoie la révision vue. Si un agent a écrit entre-temps, elle est refusée et la page montre la nouvelle version.
- **Réservée à ce PC** : écoute sur 127.0.0.1, adresse et origine vérifiées, JSON exigé, politique de contenu stricte. Le texte des tickets est toujours échappé.
- **Adoption** : seulement pour un projet trouvé par la découverte, après un aperçu.
- **Nouveaux projets** : la découverte est refaite toutes les 15 s quand une page est ouverte. Une page ouverte se recharge aussi quand ses propres fichiers changent, sauf saisie en cours.
- **Projets masqués** : absents des pages et de `adopter --tous`. Leur dossier, leur règle et leurs tickets ne changent pas, et leurs agents continuent.
- Couleurs et projets masqués sont propres au PC, dans `data/`, hors de git.

## Serveur MCP

Installé une fois au niveau de l'utilisateur, il sert tous les projets : Claude Code lui donne le projet ouvert par `CLAUDE_PROJECT_DIR`. Dans un projet non adopté, il répond de continuer sans ticket.

Outils : `list_tickets`, `get_ticket`, `create_ticket`, `edit_ticket`, `start_ticket`, `submit_ticket`, `block_ticket`, `comment_ticket`.
