# Support par mail

`Code.gs` reçoit les messages du site et de l'application, puis les envoie par mail au compte Google sur lequel il est installé.

## Installation (une seule fois)

1. Ouvre [script.google.com](https://script.google.com) avec le compte Google qui doit recevoir les mails, puis **Nouveau projet**.
2. Efface le contenu de `Code.gs`, colle celui de ce dossier et enregistre.
3. Choisis la fonction `testerEnvoi` en haut, clique sur **Exécuter** et accepte les autorisations.
   Google prévient que l'application n'est pas vérifiée : c'est ton propre script, passe par **Paramètres avancés**.
   Tu dois recevoir un mail d'essai.
4. **Déployer › Nouveau déploiement**, type **Application Web** :
   - Exécuter en tant que : **Moi**
   - Qui a accès : **Tout le monde**
5. Copie l'adresse qui finit par `/exec` dans `ENDPOINT`, au début de `ui/support.js` **et** de `site/support.js`.

## Modifier le script plus tard

**Déployer › Gérer les déploiements › Modifier › Nouvelle version**. L'adresse reste la même.
Un « Nouveau déploiement » créerait une autre adresse, inconnue des applications déjà installées.

Si un envoi échoue, exécute la fonction `derniereErreur` dans l'éditeur : la cause s'affiche dans le journal.

Pour tout couper en cas d'abus : **Gérer les déploiements › Archiver**.
