# Gestion Projet Claude

Application locale qui découvre les projets Claude du PC, trace leur travail en tickets et affiche l'avancement. Les agents Claude mettent les tickets à jour ; tu valides.

Ce dépôt ne contient que le code source : les tickets du projet n'y sont pas. Voir la [vérité produit](PRODUCT.md), l'[architecture](docs/ARCHITECTURE.md) et la [direction artistique](DESIGN.md).

## Utiliser

Il faut Node 22.6 ou plus.

```bash
npm install
claude mcp add --transport stdio --scope user tickets -- node --experimental-strip-types --disable-warning=ExperimentalWarning <chemin de ce dossier>/src/mcp.ts
```

Ensuite, double-cliquer sur `Lancer.cmd` (ou `npm start`) : l'interface s'ouvre sur http://127.0.0.1:4680. Elle s'arrête quand on ferme la fenêtre de commande. `GPC_PORT` change le port.

Le serveur MCP est installé une fois pour tous les projets. Redémarrer les sessions Claude Code ouvertes. À refaire sur chaque PC.

Les nouveaux projets apparaissent seuls. Un projet de test se masque depuis la page Projets, sans rien changer dans son dossier.

Tout se fait aussi en ligne de commande :

```bash
npm run gpc -- decouvrir                       # liste les projets Claude du PC
npm run gpc -- adopter --tous                  # aperçu ; ajouter --appliquer pour écrire
npm run gpc -- tickets                         # tickets ouverts de tous les projets
npm run gpc -- valider DND-7K2F
npm run gpc -- renvoyer DND-7K2F "À corriger"
npm run gpc -- --aide
```

## Vérifier

```bash
npm run typecheck
npm test
```

## Designs et restitutions

Tout est dans un seul artefact Claude, public : [Gestion Projet Claude](https://claude.ai/artifact/VakJnn6YkLjYfnCXQZ7rPX). Ses sources sont dans `docs/artefact/`, publiées telles quelles.

## Licence

[MIT](LICENSE). La police Bricolage Grotesque reste sous [SIL Open Font License](web/fonts/OFL.txt).
