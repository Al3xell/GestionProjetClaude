# Gestion Projet Claude

Application locale qui découvre les projets Claude du PC, trace leur travail en tickets et affiche l'avancement. Les agents Claude mettent les tickets à jour ; tu valides.

Projet en construction : la découverte, les tickets et le serveur MCP fonctionnent, l'interface n'existe pas encore. Voir la [vérité produit](PRODUCT.md), l'[architecture](docs/ARCHITECTURE.md) et la [direction artistique](DESIGN.md).

## Utiliser

Il faut Node 22.6 ou plus.

```bash
npm install
claude mcp add --transport stdio --scope user tickets -- node --experimental-strip-types --disable-warning=ExperimentalWarning <chemin de ce dossier>/src/mcp.ts
```

Le serveur MCP est installé une fois pour tous les projets. Redémarrer les sessions Claude Code ouvertes. À refaire sur chaque PC.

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

Ils se consultent en artefacts Claude ; leurs sources sont dans `docs/`.

- [Maquette de l'accueil](https://claude.ai/artifact/P6VnaLizEAFShYAed8wQmX) : `docs/maquettes/`
- [Cadrage et direction artistique](https://claude.ai/artifact/VakJnn6YkLjYfnCXQZ7rPX) : `docs/restitutions/`
