# Mettre SafeRoute en ligne

Une seule image Docker contient l'appli web et l'API : l'appli est servie à la
racine, l'API sous `/api`. Une fois hébergée, SafeRoute a une vraie adresse
`https://…` : elle s'ouvre sur n'importe quel téléphone (iPhone compris), en 4G
ou en Wi-Fi, le GPS fonctionne, et on peut l'ajouter à l'écran d'accueil.

## Essayer l'image sur son PC

```powershell
docker build -t saferoute .
docker run --rm -p 8000:8000 -v saferoute-data:/data saferoute
```

Puis ouvrir http://localhost:8000.

## Héberger gratuitement sur Render

1. Créer un compte sur https://render.com (connexion avec GitHub possible).
2. **New + → Blueprint**, choisir le dépôt `safe-route` : Render lit
   `render.yaml` et construit l'image (5 à 10 minutes la première fois).
3. L'appli est en ligne sur `https://saferoute-xxxx.onrender.com`.

Limites de l'offre gratuite, à connaître :

- le service s'endort après 15 minutes sans visite ; le premier chargement
  suivant prend environ une minute ;
- **pas de disque permanent** : les comptes et les partages sont effacés à
  chaque redémarrage ou redéploiement. C'est suffisant pour une démonstration.
  Pour garder les comptes, prendre une offre avec disque (« Disk » monté sur
  `/data`, puis `SAFEROUTE_DB=/data/saferoute.db`) ou un autre hébergeur avec
  volume (Fly.io, Railway, un VPS…).

## Variables d'environnement

| Variable | Rôle | Par défaut |
| --- | --- | --- |
| `PORT` | Port d'écoute | `8000` |
| `SAFEROUTE_DB` | Fichier SQLite des comptes et partages | `/data/saferoute.db` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | Envoi des codes « mot de passe oublié » par e-mail | non configuré : le code s'affiche dans les journaux du serveur |

## L'application Android avec la version en ligne

Dans `frontend/.env.local` :

```
VITE_API_URL=https://saferoute-xxxx.onrender.com/api
VITE_PUBLIC_URL=https://saferoute-xxxx.onrender.com
```

`VITE_PUBLIC_URL` sert aux liens de suivi envoyés aux proches. Puis
`npm run build`, `npx cap sync android` et reconstruire l'APK.

## Données de sûreté

Le score utilise `backend/app/data/osm_lille.json.gz` (métropole lilloise).
Pour le mettre à jour (une fois par mois suffit), ou pour couvrir une autre
ville à la place de Lille (un seul fichier, une seule zone) :

```powershell
cd backend
.\venv\Scripts\python.exe -m app.osm_snapshot
.\venv\Scripts\python.exe -m app.osm_snapshot --bbox 48.80,2.25,48.92,2.42
```

Hors de la zone enregistrée, le serveur interroge Overpass en direct.
