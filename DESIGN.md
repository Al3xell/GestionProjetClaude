---
name: Gestion Projet Claude
description: Un mur de grands panneaux de couleur où chaque décision se prend sur place.
colors:
  encre: "#16171a"
  papier: "#f2f3f5"
  fond-clair: "#e9eaed"
  fond-sombre: "#141517"
  surface-claire: "#ffffff"
  surface-sombre: "#25272c"
  piste-claire: "#d9dbe0"
  piste-sombre: "#3a3d44"
  bord: "#7b7f87"
  orange: "#ff6b3d"
  jaune: "#ffc91f"
  bleu: "#58b4ff"
  lilas: "#c9a2ff"
  vert: "#5fd08a"
  rose: "#ff8fb8"
  turquoise: "#3fd0c9"
  citron: "#c5dc3c"
typography:
  display:
    fontFamily: "Bricolage Grotesque, system-ui, sans-serif"
    fontSize: "4.25rem"
    fontWeight: 750
    lineHeight: 0.92
    letterSpacing: "-0.02em"
    fontVariation: "'wdth' 80"
  headline:
    fontFamily: "Bricolage Grotesque, system-ui, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 750
    lineHeight: 1.02
    letterSpacing: "-0.02em"
    fontVariation: "'wdth' 80"
  title:
    fontFamily: "Bricolage Grotesque, system-ui, sans-serif"
    fontSize: "1.3125rem"
    fontWeight: 750
  body:
    fontFamily: "Bricolage Grotesque, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.35
rounded:
  piste: "8px"
  champ: "12px"
  panneau: "16px"
  pilule: "99px"
spacing:
  joint: "8px"
  panneau: "20px"
  marge: "24px"
  ouvert: "32px"
components:
  bouton-principal:
    backgroundColor: "{colors.encre}"
    textColor: "{colors.surface-claire}"
    rounded: "{rounded.pilule}"
    padding: "0 24px"
    height: "48px"
  panneau-ferme:
    textColor: "{colors.encre}"
    typography: "{typography.headline}"
    rounded: "{rounded.panneau}"
    padding: "22px 20px"
  panneau-ouvert:
    textColor: "{colors.encre}"
    typography: "{typography.display}"
    rounded: "{rounded.panneau}"
    padding: "28px 32px"
    width: "596px"
---

# Design System: Gestion Projet Claude

Issu de la maquette `docs/artefact/maquette.html`, choisie par l'utilisateur sous le nom « Grands panneaux », et appliqué dans `web/`.

## Overview

**Creative North Star: « Le mur de décisions »**

L'écran est un mur de grands aplats. Chaque ticket qui attend l'utilisateur est un panneau ; celui qu'on choisit s'élargit et la décision se prend dedans, sans fenêtre ni page de détail. La force vient de la taille des aplats et des titres, jamais d'un décor.

L'utilisateur a écarté les univers thématiques (tickets à souche, panneaux routiers, dossards, plateau de jeu) et les outils trop sages. Le style doit rester fort et sans déguisement.

**Key Characteristics:**
- Aplats saturés bord à bord, séparés par des joints de 8px
- Titres très grands, resserrés, en encre sur la couleur
- Une seule action pleine à la fois
- Thème clair et thème sombre, avec les mêmes couleurs de projet

## Colors

Un fond neutre et froid, et une couleur vive par projet.

### Projets
Attribuées dans cet ordre à la découverte, puis conservées pour chaque projet : orange, jaune, bleu, lilas, vert, rose, turquoise, citron. L'encre y atteint au moins 6,3:1. Au-delà de huit projets, les couleurs se répètent : le nom reste donc toujours lisible.

### Neutral
- **Encre** (`encre`) : texte sur couleur et sur fond clair, bouton principal.
- **Papier** (`papier`) : texte sur fond sombre.
- **Fond, surface, piste** : une valeur par thème ; page, fiches de projet, partie vide des barres.

### Named Rules
**La règle du projet.** La couleur d'un panneau désigne un projet, jamais un statut. Le statut s'écrit en toutes lettres.

**La règle de l'encre.** Sur une couleur, le texte est toujours en encre, dans les deux thèmes. Jamais de blanc ni de gris.

## Typography

**Police unique :** Bricolage Grotesque, variable (graisse, largeur, taille optique), embarquée localement avec sa licence OFL.

### Hierarchy
- **Display** : titre du panneau ouvert ; 3.25rem au-delà de 40 caractères, 2.5rem au-delà de 60, 2.75rem sur petit écran.
- **Headline** : titre d'un panneau fermé.
- **Title** : nom de projet.
- **Body** : tout le reste ; 1.125rem dans le panneau ouvert.

Seuls les titres de ticket sont resserrés (largeur 80 %). Titres équilibrés avec `text-wrap: balance`.

## Layout

- Navigation horizontale en haut (64px), sans barre latérale.
- Le mur occupe la hauteur disponible, entre 500 et 720px. Panneau ouvert : 43 % de la largeur, entre 420 et 596px ; les autres se partagent le reste, 176px au minimum, puis la rangée défile.
- Fiches de projet dessous, en grille de colonnes d'au moins 270px.
- Sous 760px, les panneaux s'empilent et prennent leur hauteur naturelle.

## Elevation & Depth

Aucune ombre, aucun dégradé, aucun flou. La profondeur vient de la taille et de la couleur.

## Shapes

Panneaux et fiches à 16px, commandes en pilule, barres d'avancement à 8px. Contours de 2px sur les boutons secondaires et la saisie.

## Components

### Panneau de décision
Fermé : identifiant, ancienneté, titre, statut. Tout le panneau est cliquable, le titre se souligne au survol. Ouvert : le nom du projet, le travail rendu et les actions s'ajoutent. L'ouverture dure 280ms (`cubic-bezier(.2,.8,.2,1)`), sans animation si le système demande de les réduire.

### Boutons
Hauteur 48px. **Plein** : encre et texte blanc, une fois par panneau. **Contour** : devient plein au survol. Focus : anneau de 3px, décalé de 2px.

### Saisie
« Renvoyer » et « Répondre » s'écrivent dans le panneau. Un message vide est refusé, avec l'explication sous le champ.

### Avis
Après chaque décision, le ticket suivant s'ouvre et un avis propose « Annuler » pendant 8 secondes.

### Fiche de projet
Nom, tickets terminés sur total, barre de 44px, ticket en cours, prochain ticket, nombre restant.

### Cartes, lignes et fiches
Tableau : une colonne par statut ; seules les cartes « Bloqué » et « À valider » sont en couleur pleine. Partout ailleurs, une pastille de 14px et le nom désignent le projet. Les listes sont des lignes séparées d'un trait, les fiches et formulaires des surfaces à 16px.

### Page d'un ticket
En tête, le titre et la décision, en couleur pleine si le ticket attend l'utilisateur. Dessous, la demande et le journal, du plus récent au plus ancien.

### État vide
« Plus rien ne t'attend », suivi de ce qui fera réapparaître des tickets.

## Do's and Don'ts

### Do:
- **Do** laisser la couleur occuper toute la surface d'un panneau.
- **Do** écrire le statut et le nom du projet : la couleur seule ne suffit jamais.
- **Do** garder les couleurs de projet identiques en thème clair et sombre.
- **Do** rendre chaque décision annulable.

### Don't:
- **Don't** ouvrir une fenêtre pour valider, renvoyer ou répondre.
- **Don't** ajouter d'ombre, de dégradé ou d'icône décorative.
- **Don't** emprunter d'objet ou de métaphore visuelle.
- **Don't** colorer un panneau de tickets « À faire » : la couleur pleine est réservée à ce qui attend l'utilisateur.
