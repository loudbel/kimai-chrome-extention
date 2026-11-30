# Kimai ↔ Trello

[![Manifest V3](https://img.shields.io/badge/manifest-v3-4285F4?logo=googlechrome&logoColor=white)](https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3)
[![Version](https://img.shields.io/badge/version-1.0.1-brightgreen)](extension/manifest.json)

Extension Chrome (Manifest V3) pour démarrer et arrêter un timer [Kimai](https://www.kimai.org/) directement depuis une carte Trello — sans changer d'onglet, sans recopier d'URL à la main.

## Le problème

Suivre son temps sur un board Trello oblige à ouvrir Kimai, retrouver le projet et l'activité, puis recoller le titre de la carte et son lien. Cette extension réduit ça à un clic sur un bouton `K`.

## Fonctionnalités

| Fonction | Détail |
|---|---|
| **Bouton `K` sur chaque carte** | Injecté devant les avatars assignés, dans les listes du board. |
| **Projet + activité** | Sélection obligatoire, dernier choix mémorisé pour les fois suivantes. |
| **Description pré-remplie** | `<titre de la carte>` + URL de la carte, éditable avant démarrage. |
| **Un seul timer actif** | Si un timer tourne déjà : confirmation, arrêt, puis démarrage du nouveau. |
| **Popup** | Démarrage / arrêt rapide depuis l'icône de la barre d'outils. |
| **Page Options** | URL de l'API + token, avec bouton **Tester la connexion**. |

## Stack

- **Manifest V3**, service worker en module ES
- **Vanilla JS**, aucun build, aucune dépendance
- `chrome.storage.local` pour la configuration et le dernier projet / activité
- API Kimai via `fetch` : `/api/projects`, `/api/activities`, `/api/timesheets`

## Installation (mode développeur)

1. Ouvrir `chrome://extensions`
2. Activer **Mode développeur**
3. **Charger l'extension non empaquetée** → sélectionner le dossier `extension/`
4. Ouvrir **Options** de l'extension et renseigner :
   - `BASE_URL` : `https://votre-kimai.example/api`
   - `API_KEY` : token généré dans Kimai (profil utilisateur → API)
   - `USER_NAME` : optionnel, pour les installations qui utilisent encore les entêtes legacy
5. Cliquer sur **Tester la connexion**

## Utilisation

1. Ouvrir un board Trello.
2. Cliquer sur le bouton vert `K` d'une carte.
3. Choisir projet et activité, ajuster la description, puis **Démarrer**.
4. **Arrêter** depuis le panneau ou depuis le popup.

## Authentification

```http
Authorization: Bearer <API_KEY>
```

Si `USER_NAME` est renseigné, les entêtes legacy `X-AUTH-USER` / `X-AUTH-TOKEN` sont envoyés en plus (utile pour les anciennes installations Kimai). Les URL `http://` sont automatiquement réécrites en `https://`, car certaines instances perdent l'entête `Authorization` lors de la redirection.

Le token est stocké localement dans le navigateur (`chrome.storage.local`) : jamais dans le code, jamais dans le dépôt.

## Structure du dépôt

```text
.
├── .env.example        # modèle de configuration pour le dev local
└── extension/
    ├── manifest.json   # Manifest V3
    ├── background.js   # service worker, proxy API
    ├── lib/            # kimai-api.js, storage.js
    ├── content/        # bouton + panneau injectés dans Trello
    ├── options/        # configuration + test de connexion
    └── popup/          # démarrage / arrêt rapide
```

## Permissions & vie privée

- `storage` et `activeTab`
- accès à `trello.com` pour injecter le bouton sur les cartes
- accès à `http(s)://*/*` : une instance Kimai est auto-hébergée, son adresse n'est connue qu'à la configuration

Aucune requête vers un service tiers, aucune télémétrie, aucune collecte de données.

## Limites connues

- Dépend du DOM de Trello : une refonte côté Trello peut casser le bouton.
- Kimai doit être joignable depuis le navigateur (HTTPS recommandé, certificat valide).

## Pistes d'amélioration

- [ ] Publication sur le Chrome Web Store (release `.zip`)
- [ ] Captures d'écran et GIF de démonstration
- [x] Licence MIT
- [ ] Raccourci clavier pour relancer le dernier projet / activité

## Sécurité

Ne committez jamais `.env` (déjà dans `.gitignore`) ni de token. En cas d'exposition accidentelle : révoquez immédiatement le token dans Kimai.

## Licence

[MIT](LICENSE).
