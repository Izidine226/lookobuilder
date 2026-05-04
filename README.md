# LookoBuilder



## Getting started

To make it easy for you to get started with GitLab, here's a list of recommended next steps.

Already a pro? Just edit this README.md and make it your own. Want to make it easy? [Use the template at the bottom](#editing-this-readme)!

## Add your files

* [Create](https://docs.gitlab.com/user/project/repository/web_editor/#create-a-file) or [upload](https://docs.gitlab.com/user/project/repository/web_editor/#upload-a-file) files
* [Add files using the command line](https://docs.gitlab.com/topics/git/add_files/#add-files-to-a-git-repository) or push an existing Git repository with the following command:

```
cd existing_repo
git remote add origin https://gitlab.com/devadory/lookobuilder.git
git branch -M main
git push -uf origin main
```

## Integrate with your tools

* [Set up project integrations](https://gitlab.com/devadory/lookobuilder/-/settings/integrations)

## Collaborate with your team

* [Invite team members and collaborators](https://docs.gitlab.com/user/project/members/)
* [Create a new merge request](https://docs.gitlab.com/user/project/merge_requests/creating_merge_requests/)
* [Automatically close issues from merge requests](https://docs.gitlab.com/user/project/issues/managing_issues/#closing-issues-automatically)
* [Enable merge request approvals](https://docs.gitlab.com/user/project/merge_requests/approvals/)
* [Set auto-merge](https://docs.gitlab.com/user/project/merge_requests/auto_merge/)

## Test and Deploy

Use the built-in continuous integration in GitLab.

* [Get started with GitLab CI/CD](https://docs.gitlab.com/ci/quick_start/)
* [Analyze your code for known vulnerabilities with Static Application Security Testing (SAST)](https://docs.gitlab.com/user/application_security/sast/)
* [Deploy to Kubernetes, Amazon EC2, or Amazon ECS using Auto Deploy](https://docs.gitlab.com/topics/autodevops/requirements/)
* [Use pull-based deployments for improved Kubernetes management](https://docs.gitlab.com/user/clusters/agent/)
* [Set up protected environments](https://docs.gitlab.com/ci/environments/protected_environments/)

***

# Editing this README

When you're ready to make this README your own, just edit this file and use the handy template below (or feel free to structure it however you want - this is just a starting point!). Thanks to [makeareadme.com](https://www.makeareadme.com/) for this template.

## Suggestions for a good README

Every project is different, so consider which of these sections apply to yours. The sections used in the template are suggestions for most open source projects. Also keep in mind that while a README can be too long and detailed, too long is better than too short. If you think your README is too long, consider utilizing another form of documentation rather than cutting out information.

## Name
Choose a self-explaining name for your project.

## Description
Let people know what your project can do specifically. Provide context and add a link to any reference visitors might be unfamiliar with. A list of Features or a Background subsection can also be added here. If there are alternatives to your project, this is a good place to list differentiating factors.

## Badges
On some READMEs, you may see small images that convey metadata, such as whether or not all the tests are passing for the project. You can use Shields to add some to your README. Many services also have instructions for adding a badge.

## Visuals
Depending on what you are making, it can be a good idea to include screenshots or even a video (you'll frequently see GIFs rather than actual videos). Tools like ttygif can help, but check out Asciinema for a more sophisticated method.

## Installation
Within a particular ecosystem, there may be a common way of installing things, such as using Yarn, NuGet, or Homebrew. However, consider the possibility that whoever is reading your README is a novice and would like more guidance. Listing specific steps helps remove ambiguity and gets people to using your project as quickly as possible. If it only runs in a specific context like a particular programming language version or operating system or has dependencies that have to be installed manually, also add a Requirements subsection.

## Usage
Use examples liberally, and show the expected output if you can. It's helpful to have inline the smallest example of usage that you can demonstrate, while providing links to more sophisticated examples if they are too long to reasonably include in the README.

## Support
Tell people where they can go to for help. It can be any combination of an issue tracker, a chat room, an email address, etc.

## Roadmap
If you have ideas for releases in the future, it is a good idea to list them in the README.

## Contributing
State if you are open to contributions and what your requirements are for accepting them.

For people who want to make changes to your project, it's helpful to have some documentation on how to get started. Perhaps there is a script that they should run or some environment variables that they need to set. Make these steps explicit. These instructions could also be useful to your future self.

You can also document commands to lint the code or run tests. These steps help to ensure high code quality and reduce the likelihood that the changes inadvertently break something. Having instructions for running tests is especially helpful if it requires external setup, such as starting a Selenium server for testing in a browser.

## Authors and acknowledgment
Show your appreciation to those who have contributed to the project.

## License
For open source projects, say how it is licensed.

## Project status
If you have run out of energy or time for your project, put a note at the top of the README saying that development has slowed down or stopped completely. Someone may choose to fork your project or volunteer to step in as a maintainer or owner, allowing your project to keep going. You can also make an explicit request for maintainers.

***

# 🚀 Étude de Rentabilité & Architecture Serveur (IA Vidéo)

Pour passer du stade de prototype à une application en ligne rentable, LookoBuilder doit maîtriser ses coûts marginaux. La génération de vidéos IA étant le service cloud le plus cher actuellement, voici une étude comparative détaillée (chiffrée et sourcée) pour la prise de décision.

---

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
| **Kling AI** | Kling Standard | **~0.10$ à 0.15$** | Très cohére nt | [klingai.com](https://klingai.com) |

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
