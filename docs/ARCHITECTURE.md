# Architecture

État : la découverte et les règles de coexistence sont codées. Le reste est une proposition.

```
Agent Claude <-- MCP (stdio) --+
                               +--> cœur (règles) --> TicketStore --> fichiers du projet
Navigateur <-- HTTP local -----+                                 `--> serveur central (plus tard)
```

## Stockage des tickets

Un fichier Markdown par ticket, dans le projet concerné :

```
<projet>/.tickets/
  project.json        clé (DND), nom, identifiant stable
  DND-7K2F.md         en-tête YAML, description, journal
```

- **Identifiant aléatoire court**, pas un compteur : deux PC hors ligne créeraient sinon le même numéro.
- **Aucun chemin absolu** : un projet est reconnu par l'identifiant de `project.json`, son emplacement diffère d'un PC à l'autre.
- **Reprise sur un autre PC** : `git clone` ou `git pull` du projet. Un projet sans dépôt distant ne suit pas ; l'application doit le signaler.
- **Branches** : un ticket modifié sur une branche n'est visible qu'avec elle. L'application affiche la branche lue. À réévaluer si cela gêne.
- L'application ne fait ni commit ni push sans demande.

## Préparer le serveur central

Le cœur ne connaît que l'interface `TicketStore` ; HTTP, MCP et interface web passent par lui.

```ts
interface TicketStore {
  listTickets(projectId: string, filter?: TicketFilter): Promise<Ticket[]>
  getTicket(id: string): Promise<Ticket | null>
  createTicket(projectId: string, draft: TicketDraft): Promise<Ticket>
  updateTicket(id: string, patch: TicketPatch, expectedRevision: string): Promise<Ticket>
  watch(onChange: (event: TicketEvent) => void): () => void
}
```

`FileTicketStore` d'abord, `RemoteTicketStore` ensuite. Trois choix rendent la bascule possible dès maintenant : appels asynchrones, identifiants uniques partout, et `expectedRevision` pour refuser d'écraser une modification concurrente.

## Règles du cœur

- Statuts : `todo`, `doing`, `blocked`, `review`, `done`.
- Chaque changement porte un auteur : `human` ou `agent`.
- `done` est refusé à un agent. Le serveur MCP n'expose pas cette transition et le cœur la refuse aussi. C'est un garde-fou de flux, pas une sécurité : un agent peut éditer le fichier directement.

## Découverte des projets

Codée dans `src/discovery.ts`.

1. Lire les chemins de `~/.claude.json` et le champ `cwd` des sessions de `~/.claude/projects`.
2. Ramener un sous-dossier ou un worktree à son dépôt, et fusionner les doublons (Windows laisse `C:` et `c:`).
3. Écarter le dossier personnel, les dossiers temporaires, les chemins disparus et les dossiers qui ne font que contenir d'autres projets.
4. Chercher à côté des projets connus ceux qui portent `.tickets`, `.claude`, `CLAUDE.md` ou `AGENTS.md` : un dépôt cloné sur un nouveau PC est trouvé avant sa première session.
5. Relever l'état git, les consignes présentes et le suivi déjà en place (`PLAN.md`, `TODO.md`, `ROADMAP.md`, `BACKLOG.md`, à la racine ou dans `docs/`, et `.scratch`).

Ces fichiers sont internes à Claude Code et peuvent changer de format : lecture seule, tolérante aux erreurs, isolée dans ce module. Du contenu des conversations, seul `cwd` est extrait.

## Coexistence avec un projet existant

Codée dans `src/rules.ts`. Adopter un projet y ajoute deux fichiers, et rien d'autre :

| Fichier | Rôle |
|---|---|
| `.tickets/project.json` | identité, clé, règles choisies, qui fait foi |
| `.claude/rules/gestion-projet.md` | consignes données aux agents, chargées seules par Claude Code |

- **Ne jamais créer ni modifier `CLAUDE.md` ou `AGENTS.md`.** Claude Code ne lit `AGENTS.md` que s'il n'y a pas de `CLAUDE.md` : en créer un ferait taire les consignes de DnDApp.
- **Portée limitée.** La règle ne régit que les tickets ; les consignes du projet priment pour le reste. C'est écrit dans la règle, car Claude Code ne départage pas deux consignes contradictoires.
- **Une seule source de vérité.** Si un suivi existe déjà, `coexistence` vaut `existing` (il fait foi, les tickets le reflètent, valeur par défaut) ou `tickets` (les tickets font foi).
- **Règles au choix** : `commit-id` (par défaut avec git), `ticket-first`, `small-tickets`.
- **Aperçu avant écriture**, et aucune écriture si la règle a été modifiée à la main, vient d'ailleurs, ou passe par un lien symbolique. Une empreinte dans l'en-tête le détecte.
- **Réversible** : retirer la règle garde les tickets.
- L'application ne fait aucun commit dans les projets. Elle avertit si git ignore ces fichiers.

Ne pas appliquer les règles à un vrai projet avant que le serveur MCP existe : elles demandent d'utiliser ses outils.

## Étapes

1. Découverte des projets et règles de coexistence (fait)
2. Cœur et `FileTicketStore`
3. Serveur MCP, puis adoption des projets un par un
4. Interface : accueil, projet, ticket
5. Synchronisation git assistée, puis serveur central si besoin
