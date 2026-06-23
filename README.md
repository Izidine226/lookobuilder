# 🎬 LookoBuilder

LookoBuilder est une application web innovante permettant de créer et générer des scènes vidéo et des épisodes scénarisés à l'aide d'Intelligences Artificielles. De la génération du script (LLM) à la génération des images de base et des vidéos finales (Kling, Fal.ai, etc.), LookoBuilder est conçu pour orchestrer la création de contenu vidéo.

---

## 🏗️ Architecture du Projet

LookoBuilder repose sur une architecture moderne, performante et scalable :

* **Frontend** : [Next.js 15](https://nextjs.org/) (App Router) avec React. L'application utilise **Turbopack** pour des temps de compilation ultra-rapides en développement.
* **Stylisation** : [Tailwind CSS](https://tailwindcss.com/) pour un design fluide, complété par les composants accessibles et modulaires de [shadcn/ui](https://ui.shadcn.com/).
* **Backend & Base de données** : [Supabase](https://supabase.com/). La base de données est gérée via PostgreSQL avec une utilisation stricte de *Row Level Security (RLS)* pour garantir que chaque utilisateur accède uniquement à ses propres projets.
* **Authentification** : Gérée nativement par Supabase Auth.
* **Stockage** : Supabase Storage pour sauvegarder de manière sécurisée les images et vidéos générées.
* **Intégrations IA** : L'application communique avec plusieurs APIs d'intelligence artificielle pour la génération de texte (LLMs pour le scénario), d'images (pour les "start frames") et de vidéos (pour l'animation).

### Structure des dossiers
Le projet utilise un système de type "monorepo" :
- `apps/web/` : Contient l'application Next.js principale (frontend et routes d'API).
- `apps/database/` : Contient la configuration locale de Supabase (migrations PostgreSQL, types générés).

---

## 🚀 Comment lancer le projet localement

Pour exécuter LookoBuilder sur votre machine, suivez ces étapes :

### Prérequis
- [Node.js](https://nodejs.org/) (version 22 ou supérieure recommandée)
- [Docker Desktop](https://www.docker.com/products/docker-desktop) (obligatoire pour faire tourner la base de données Supabase en local)
- [pnpm](https://pnpm.io/) (Gestionnaire de paquets utilisé dans ce projet)
- [Supabase CLI](https://supabase.com/docs/guides/cli)

### 1. Installation des dépendances
À la racine du projet, installez toutes les librairies nécessaires :
```bash
pnpm install
```

### 2. Démarrage de la base de données (Supabase)
Assurez-vous que Docker Desktop est lancé. Puis, naviguez dans le dossier de la base de données pour démarrer l'instance locale de Supabase :
```bash
cd apps/database
npx supabase start
```
*Note : Cette commande va télécharger et lancer les conteneurs Docker (Postgres, Auth, Storage, Studio, etc.). Une fois terminé, les URLs locales et les clés d'API (Anon key, Service role key) s'afficheront dans votre terminal.*

### 3. Configuration des variables d'environnement
Dans le dossier `apps/web`, dupliquez le fichier d'exemple et renommez-le :
```bash
cd ../web
cp .env.local.example .env.local
```
Ouvrez ce fichier `.env.local` et remplissez les variables `NEXT_PUBLIC_SUPABASE_URL` et `NEXT_PUBLIC_SUPABASE_ANON_KEY` avec les valeurs fournies à l'étape précédente par Supabase. Renseignez également vos différentes clés d'API (Kling, OpenAI, Fal.ai, etc.) si nécessaire.

### 4. Lancement de l'application Next.js
Toujours depuis le dossier `apps/web` (ou depuis la racine avec pnpm), lancez le serveur de développement :
```bash
pnpm dev
```
L'application sera accessible sur [http://localhost:3000](http://localhost:3000). Vous pouvez vous rendre sur [http://localhost:54323](http://localhost:54323) pour accéder au Supabase Studio local et observer votre base de données.

---

## 📚 Ce qu'il faut savoir (Règles métiers & Astuces)

- **Row Level Security (RLS)** : Toutes les requêtes vers la base de données sont exécutées sous l'identité de l'utilisateur connecté. La politique RLS vérifie si l'utilisateur est le propriétaire (`owner_id`) du projet.
- **Gestion du Tri** : Pour des raisons d'optimisation et pour éviter les timeouts (sur de lourdes jointures avec RLS), le tri de certains éléments comme les "scènes" d'un épisode est fait *côté client / JavaScript* plutôt qu'avec la directive `ORDER BY` de SQL.
- **Scripts Utilitaires** :
  - `start.ps1` et `stop.ps1` sont présents à la racine pour automatiser certaines routines de lancement sous Windows.

---

# 🚀 Étude de Rentabilité & Architecture Serveur (IA Vidéo)

Pour passer du stade de prototype à une application en ligne rentable, LookoBuilder doit maîtriser ses coûts marginaux. La génération de vidéos IA étant le service cloud le plus cher actuellement, voici une étude comparative détaillée (chiffrée et sourcée) pour la prise de décision.

## 1. Comparatif des API (Texte, Image, Vidéo)

L'objectif est de remplacer les modèles coûteux par des modèles aux performances équivalentes mais dont le coût par appel est radicalement inférieur.

### A. Génération de Texte & Découpage de Scènes (LLMs)
L'IA textuelle analyse l'histoire et extrait les scènes. Le coût se mesure en "1 Million de tokens" (environ 750 000 mots).

| Fournisseur | Modèle | Coût (1M Tokens Input/Output) | Vitesse | Lien API |
| :--- | :--- | :--- | :--- | :--- |
| **Google** (Actuel) | Gemini 1.5 Pro | ~3.50$ / 10.50$ | Moyenne | [aistudio.google.com](https://aistudio.google.com/) |
| **Google** | Gemini 1.5 Flash | ~0.075$ / 0.30$ | Très Rapide | [aistudio.google.com](https://aistudio.google.com/) |
| **Groq** | Llama 3 (Meta) | **~0.05$ / 0.08$** | **Instantanée** | [console.groq.com](https://console.groq.com/) |
| **Together AI** | Llama 3.1 70B | ~0.88$ / 0.88$ | Rapide | [together.ai](https://www.together.ai/) |
| **xAI** | Grok-2 | ~5.00$ / 10.00$ | Moyenne | [console.x.ai](https://console.x.ai/) |

**Recommandation :** Migrer le "Story Decomposer" vers **Groq (Llama 3)** ou **Gemini Flash**. Le coût textuel devient presque nul (moins de 0.0001$ par histoire générée).

### B. Génération d'Images de base (Start/End Frames)
L'image de départ donne la direction artistique à la vidéo.

| Fournisseur | Modèle | Coût pour 1000 images | Qualité | Lien API |
| :--- | :--- | :--- | :--- | :--- |
| **OpenAI** | DALL-E 3 | ~40.00$ (0.04$/img) | Excellente | [platform.openai.com](https://platform.openai.com/) |
| **fal.ai** | Flux.1 Pro | ~25.00$ (0.025$/img) | Hyper-réaliste | [fal.ai/models/flux-pro](https://fal.ai/models/flux-pro) |
| **fal.ai** | **Flux.1 Schnell** | **~1.50$ (0.0015$/img)** | Excellente (Rapide) | [fal.ai/models/flux-schnell](https://fal.ai/models/flux/schnell) |

**Recommandation :** Utiliser **fal.ai (Flux.1 Schnell)** via API Serverless. C'est 26x moins cher que DALL-E 3 pour une qualité photographique souvent supérieure.

### C. Génération de Vidéos (Le gouffre financier)
Générer 5 secondes de vidéo IA de haute qualité coûte très cher via les API commerciales.

| Fournisseur | Modèle | Coût par vidéo (5s) | Rendu | Lien API |
| :--- | :--- | :--- | :--- | :--- |
| **Runway** | Gen-3 Alpha | ~0.40$ (40 centimes) | Ultra-réaliste | [runwayml.com/api](https://runwayml.com/api) |
| **Luma** | Dream Machine | ~0.32$ (32 centimes) | Rapide, Fluide | [lumalabs.ai/api](https://lumalabs.ai/api) |
| **Kling AI** | Kling Standard | **~0.10$ à 0.15$** | Très cohérent | [klingai.com](https://klingai.com) |

**Bilan API Vidéo :** L'API Kling est actuellement le meilleur rapport qualité/prix du marché commercial. Cependant, à 0.10$ la vidéo, un projet de 10 scènes coûte 1.00$ de frais directs.

---

## 2. Le passage à la Rentabilité Massive : Le Self-Hosting (GPU dédiés)

Pour briser le plafond de verre des coûts d'API, l'industrie passe au "Self-Hosting" : louer des cartes graphiques au mois et y faire tourner des modèles vidéo **Open Source** gratuits (ex: *CogVideoX-5B*, *LTX-Video*, *Stable Video Diffusion*).

### Coût des serveurs GPU Cloud (Location à l'heure)

| Fournisseur GPU | Carte Graphique | VRAM | Coût Horaire | Lien | Capacité mensuelle estimée* |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **RunPod** | RTX 4090 | 24 GB | **~0.44$ / h** | [runpod.io](https://www.runpod.io/) | ~10 000 vidéos générées |
| **Lambda Labs** | NVIDIA A100 | 40 GB | ~1.10$ / h | [lambdalabs.com](https://lambdalabs.com/) | ~15 000 vidéos générées |
| **AWS (Amazon)** | NVIDIA A100 | 40 GB | ~4.00$ / h | [aws.amazon.com/ec2](https://aws.amazon.com/ec2/instance-types/) | (Idéal pour les très grands comptes) |

*\*Estimation : Un serveur RTX 4090 tournant 24h/24 coûte environ **316$ / mois**. Si un modèle vidéo open source met 3 minutes à générer une vidéo, le serveur peut générer 14 400 vidéos par mois.*

### Le calcul ROI (Retour sur Investissement) :
* **Via API Kling (14 400 vidéos) :** 14 400 x 0.10$ = **1 440$ / mois** de facture d'API.
* **Via Serveur RunPod (14 400 vidéos) :** Location fixe = **316$ / mois**.
* **Gain net :** L'hébergement de votre propre IA sur RunPod vous fait économiser **1 124$ par mois** et fait chuter le coût par vidéo à **0.02$**.

---

## 3. Stratégie Produit & Business Model

Pour éviter la banqueroute, LookoBuilder doit appliquer ces règles strictes avant la mise en production :

### Règle 1 : L'économie de calcul (Architecture UI)
* Maintenir et forcer la fonctionnalité actuelle : **Extraire la dernière frame** de la scène N-1 pour faire la scène N. Cela évite un appel à l'API d'image.
* Forcer l'utilisateur à valider fermement ses "Start Frames" avant d'afficher le bouton "Générer la vidéo". Ne jamais lancer une génération vidéo automatiquement.

### Règle 2 : Vendre des "Crédits", pas des forfaits
* Ne jamais proposer de "Générations illimitées pour 15€/mois". Un seul utilisateur intensif vous fera perdre de l'argent.
* **Exemple de tarification :**
  * Vendre 1000 crédits pour 15€.
  * Une génération Image (fal.ai) = 1 crédit.
  * Une génération Vidéo HD (Kling) = 30 crédits.
  * Le coût réel d'une vidéo HD est de 0.10€. Vous vendez 30 crédits (0.45€). **Marge brute : ~75%.**

### Règle 3 : Le modèle "Freemium" filtré
* Les utilisateurs gratuits ne doivent **pas** consommer vos appels à l'API Kling (0.10$).
* **Solution :** Les utilisateurs gratuits voient leurs requêtes vidéo envoyées vers votre propre serveur RunPod (LTX-Video ou CogVideoX) qui génère des vidéos en 480p avec le logo LookoBuilder incrusté. Le coût unitaire pour vous est de 0.02$.
* Pour passer à la qualité Studio (Kling HD, 1080p, sans logo), l'utilisateur doit payer un abonnement Premium.
