# Architecture

État : proposition de cadrage, rien n'est encore codé.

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

1. Lire les chemins de `~/.claude.json`, en ignorant la casse (Windows y laisse des doublons `C:` et `c:`).
2. Compléter avec le champ `cwd` des sessions de `~/.claude/projects`.
3. Écarter les dossiers parents (`~`, `Documents`) et les chemins disparus.
4. Lire git : branche, dernier commit, présence d'un dépôt distant.

Ces fichiers sont internes à Claude Code et peuvent changer de format : lecture seule, tolérante aux erreurs, isolée dans un seul module. Le contenu des conversations n'est pas lu.

## Étapes

1. Cœur, `FileTicketStore`, découverte des projets
2. Serveur MCP
3. Interface : accueil, projet, ticket
4. Synchronisation git assistée, puis serveur central si besoin
