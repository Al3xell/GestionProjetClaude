# Gestion Projet Claude

Application locale qui découvre les projets Claude du PC, trace leur travail en tickets et affiche l'avancement. Les agents Claude mettent les tickets à jour ; tu valides.

Projet en construction : la découverte des projets et les règles de coexistence fonctionnent en ligne de commande, l'interface n'existe pas encore. Voir la [vérité produit](PRODUCT.md), l'[architecture](docs/ARCHITECTURE.md) et la [direction artistique](DESIGN.md).

## Utiliser

Il faut Node 22.6 ou plus. Aucune dépendance à l'exécution.

```bash
npm run gpc -- decouvrir           # liste les projets Claude du PC
npm run gpc -- regles FicsitOs     # aperçu des règles, n'écrit rien
npm run gpc -- --aide              # toutes les options
```

## Vérifier

```bash
npm install
npm run typecheck
npm test
```

## Designs et restitutions

Ils se consultent en artefacts Claude ; leurs sources sont dans `docs/`.

- [Maquette de l'accueil](https://claude.ai/artifact/P6VnaLizEAFShYAed8wQmX) : `docs/maquettes/`
- [Cadrage et direction artistique](https://claude.ai/artifact/VakJnn6YkLjYfnCXQZ7rPX) : `docs/restitutions/`
