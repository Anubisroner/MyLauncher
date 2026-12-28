# MyLauncher

> 🤖 Projet **vibe codé par Claude IA**, l'assistant d'Anthropic.

Tous tes jeux PC dans une seule application Windows, rapide et sans installation.

**[Télécharger la dernière version](https://github.com/Anubisroner/MyLauncher/releases/latest/download/MyLauncher.exe)** · [Site officiel](https://anubisroner.github.io/MyLauncher/)

![Capture de MyLauncher](docs/capture.png)

## Fonctionnalités

- Détection des jeux Steam, Epic Games, Ubisoft Connect, Battle.net et Rockstar Games
- Ajout de dossiers pour les jeux hors plateforme
- Jaquettes automatiques, avec une clé SteamGridDB gratuite pour les jeux hors Steam
- Jeu au hasard, parmi tous tes jeux ou la plateforme affichée
- Recherche, filtres par plateforme et jeux récents
- Navigation à la manette
- Mises à jour intégrées

## Premier lancement

L'application n'est pas signée : Windows SmartScreen peut donc afficher un avertissement.
Clique sur **Informations complémentaires**, puis sur **Exécuter quand même**.

Les données sont enregistrées dans `%APPDATA%\mylauncher`.

## Un bug, une idée ?

Passe par « Support » dans l'application ou par le [formulaire du site](https://anubisroner.github.io/MyLauncher/#support), sans créer de compte.

## Développement

Prérequis : [Node.js](https://nodejs.org), [Rust](https://rustup.rs) et les Build Tools Visual Studio avec la charge C++.

```powershell
npm install
npm run dev     # lancer en mode développement
npm run build   # compiler
```

En mode développement, les données vont dans `%APPDATA%\mylauncher_dev`.

## Organisation du dépôt

| Dossier | Contenu |
|---|---|
| `ui/` | Interface (HTML, CSS, JavaScript) |
| `src-tauri/` | Moteur de l'application (Rust, Tauri 2) |
| `support/` | Script qui transmet par mail les messages du formulaire de support |
| `.github/` | Publication automatique du site |
| `site/` | Site de présentation, publié sur GitHub Pages, et `latest.json` lu par les mises à jour |

## Licence

Code sous [licence MIT](LICENSE). Les logos des plateformes appartiennent à leurs propriétaires respectifs.
MyLauncher n'est affilié à aucune d'elles.

---

PoWeReD bY @NuBi$rONEr
