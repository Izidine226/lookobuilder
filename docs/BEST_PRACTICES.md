# LOOKO — Bonnes pratiques

Guide pratique pour produire vite des mini-séries TikTok cohérentes avec
l'outil. Tiré des retours d'usage et des limites observées chez Nano Banana
Pro / Kling-v3.

---

## 1. Setup projet

### Cast et lieux : minimalistes
- **2-4 personnages max** par projet. Au-delà, Nano Banana et Kling
  confondent les visages, surtout quand plusieurs persos partagent un
  cadre (frère / sœur, parents, etc.).
- **2-3 lieux récurrents** suffisent. Plus de variété = besoin de plus
  de photos de référence = plus de risque d'incohérence.

### Style : un par projet, jamais deux
- Choisis le style **avant** de générer la première scène.
- Changer en cours = chaque scène garde son style d'origine →
  incohérence visuelle d'un clip à l'autre.

---

## 2. Photos de référence (le plus important)

C'est **le facteur n°1** de cohérence visuelle. Une mauvaise photo de
référence cause 80 % des problèmes de rendu.

### Photos qui marchent
- ✅ Portrait poitrine + visage centré, fond uni (gris / blanc / studio)
- ✅ 1024 px minimum sur le côté le plus long (le resizer s'occupe du reste)
- ✅ Lumière douce et frontale, pas d'ombre dure sur le visage
- ✅ **Un seul perso** par photo
- ✅ Expression neutre ou sourire léger
- ✅ Yeux ouverts, regard caméra ou 3/4

### Photos à éviter
- ❌ Photo de groupe (l'IA prend un mélange des visages)
- ❌ Lunettes de soleil, masque, capuche cachant le visage
- ❌ Profil pur de côté (l'IA n'a pas assez d'infos)
- ❌ Filtres TikTok/Instagram type "embellir" (déforme la structure du visage)
- ❌ Fond très chargé (l'IA peut prendre des éléments du décor pour des traits)

### Pas de photo ? Génère-la
- Clic sur la tuile `!` jaune dans la Bibliothèque → **Générer avec IA**
- Description précise = portrait précis. Exemples :
  - ❌ "homme jeune"
  - ✅ "homme 28 ans, cheveux bruns courts, barbe de 3 jours, lunettes rondes, sourire en coin, peau mate"

---

## 3. Écriture des scènes

### Action (champ gauche)
**Réservé au visuel.** Ce que la caméra voit.

```
@Marie entre dans le @Café.
Elle s'assoit face à @Paul.
Paul lève les yeux de son livre.
```

- Une ligne = un beat
- Tape `@` pour mentionner — n'écris **jamais** un nom à la main (typos cassent le compilateur Omni)
- Si tu as des `@Marie` mais que ton catalogue est `@Éliott / @Maman / @Papa`, le compilateur ne reconnaît pas → réécris avec les vrais noms

### Dialogue (champ droit)
**Réservé aux paroles.** Format strict :

```
Marie — Tu es là ?
Paul — Depuis 20 minutes.
```

- Le tiret peut être `—` (em-dash), `–` (en-dash) ou `-` simple
- **Pas de narration** (ex: "L'avion décolle.") — ça doit aller dans Action
- Si tu mets de la narration ici, elle sera lue en voice-over par Kling

### Budget syllabes par scène
- **5s** = 22 syllabes max
- **10s** = 46 syllabes max
- **15s** = 70 syllabes max

Le bandeau d'audit te dit en live combien tu fais. Au-delà, le bouton
**"Découper la scène"** apparaît automatiquement.

### Vérifier avec ta voix
Bouton **"Tester la lecture"** dans le panneau Vidéo → ton navigateur
lit le dialogue en français et mesure la vraie durée. Compare avec
l'estimation : si l'écart > 15 %, raccourcis.

---

## 4. Génération : ordre et stratégie

### Toujours dans cet ordre
1. **Personnages + lieux avec photos** (Hub projet)
2. **Action + dialogue de chaque scène**
3. **Image-clé Phase 1** (Nano Banana, ~0.01 €/variante)
4. **Validation visuelle** par sélection de variante
5. **Vidéo Phase 2** (Kling, ~0.5-1 €/clip selon durée)

### Pourquoi cet ordre
- L'image-clé est **100 fois moins chère** qu'une vidéo Kling. Tu valides
  visuellement avant de payer la vidéo.
- Si l'image-clé n'est pas bonne → tu corriges l'action / les photos
  → tu re-génères → tu re-valides. Boucle pas chère.
- Une fois l'image OK, la vidéo suit naturellement la composition.

### Combien de variantes Phase 1
- **2 variantes** par défaut → bon compromis
- 3-4 variantes seulement si la première itération est mauvaise
- 1 variante si tu es sûr de ton coup (rapide, économique)

---

## 5. Workflow Mode réalisateur

Le bouton **"Mode réalisateur (découper en plans)"** est utile :
- Quand tu as 8+ syllabes par ligne et 3+ lignes
- Quand tu veux un rythme cinéma (alternance OTS / gros plan)
- **Pas** quand tu fais 1-2 répliques courtes (overkill)

Après avoir cliqué :
1. Vérifie le découpage proposé
2. Si OK → "Appliquer à la scène" (les tags `[GP]` `[OTS]` s'injectent
   dans Action)
3. Si pas OK → ne clique pas Appliquer, modifie ton action à la main

---

## 6. Cohérence narrative entre épisodes

### Ajout d'épisode
- Onglet **"Continuer l'histoire"** dans le hub projet
- Mode **Auto** = vibe rapide, l'IA écrit aussi les dialogues
- Mode **Expert** = tu écris les dialogues toi-même

### Garder le fil
L'IA reçoit en contexte :
- L'histoire originale (`series.story`)
- Toutes les scènes existantes (titre + script)
- Le catalogue personnages + lieux

Donc plus ton projet a de scènes solides, plus la suite reste
cohérente. Garde des descriptions de personnages **fournies** dans le
hub — ça aide énormément.

---

## 7. Quand découper une scène

### Découpe quand
- Le dialogue dépasse 70 syllabes (impossible en 15s)
- Tu veux un changement de cadrage net (ex: plan large → gros plan
  réaction)
- L'action mélange deux moments distincts (ex: arrivée puis discussion)

### Ne découpe pas quand
- 2 lignes courtes qui s'enchaînent naturellement → reste en 5s ou 10s
- Le dialogue est en surplus mais < 70 syll → bump à la durée supérieure

### Découper proprement
- Le bouton **"Découper la scène"** crée une nouvelle scène **dans le
  même épisode**, juste après. Title = "X — suite".
- Tu refais Phase 1 + Phase 2 sur la nouvelle scène avec un cadrage
  potentiellement différent (gros plan sur le personnage qui parle, par
  exemple).

---

## 8. Erreurs courantes

| Symptôme | Cause probable | Fix |
|---|---|---|
| Bulles de BD dans l'image | Texte de dialogue interprété comme texte à rendre | Déjà patché — re-génère |
| Personnage différent à chaque scène | Pas de photo de référence | Va dans Hub > Personnages, upload ou génère |
| Persos `<<<element_X>>>` jamais résolus | Nom mentionné en action ne match aucun perso du catalogue | Re-tape le nom avec `@` (autocomplete) |
| Dialogue coupé à la fin | > 70 syllabes pour 15s | Découpe la scène |
| `Body exceeded 1 MB` | Photo trop grosse | Le resizer prend le relais — relance |
| `model is not supported` (Kling) | Mauvais nom de modèle | `kling-v3` est le bon, `kling-v3-omni` est invalide |
| Pas de son dans la vidéo | `kling-v1` (vieux modèle, muet) | Déjà patché — `kling-v3` + `sound:on` |
| Voix de la femme tronquée | Dialogue trop long | Bouton "Découper la scène" |

---

## 9. Coûts à connaître

### Nano Banana Pro (image-clé)
- Très peu cher : ~0.01-0.02 € la variante
- Itère sans culpabilité

### Kling-v3 (vidéo)
- 5s ≈ 0.30-0.50 €
- 10s ≈ 0.60-1 €
- 15s ≈ 0.90-1.50 €
- Avec `sound:on` : pas de surcoût, l'audio est inclus

### Total typique pour 1 épisode TikTok (~30s)
- 3 scènes × 2 variantes Phase 1 = 0.06 €
- 3 vidéos Phase 2 (10s chacune) = ~2.50 €
- **Total ≈ 2.50-3 €** par épisode

Découper une scène en deux ne double pas le coût Phase 1 (l'image-clé
existante reste valable côté légal, mais en pratique tu re-génèreras
les deux séparément). Compte **+ 0.03 € par scène ajoutée**.

---

## 10. Workflow optimal récapitulé

```
1. Crée projet → titre + histoire + style
2. Auto-décompose (mode Auto pour MVP)
3. Hub > Personnages : photo OK pour chaque cast (upload ou IA)
4. Hub > Lieux : photo OK pour chaque décor récurrent
5. Pour chaque scène (boucle) :
   a. Lis l'action + dialogue, corrige les noms si placeholders
   b. (Optionnel) Mode réalisateur si découpage cinéma souhaité
   c. Phase 1 : génère 2 variantes → choisis
   d. Vérifie le bandeau d'audit (syllabes / secondes / overflow)
   e. Si overflow > 70 syll → "Découper la scène"
   f. Phase 2 : anime → attends 1-2 min → valide audio
6. Export :
   - Récupère chaque vidéo (clic droit > save dans le player)
   - Monte dans CapCut / TikTok directement (concaténation simple)
```

---

## 11. Quand contacter l'outil ne suffit plus

Si après tout ça le rendu n'est pas TikTok-ready :

- **Lip-sync approximatif** → la couche TTS ElevenLabs + Sync.so
  (Phase 3 dormante) est la prochaine pièce. Demander quand on en a
  vraiment besoin.
- **Voix moche / pas la bonne** → idem, ElevenLabs avec voice cloning
  par perso règle ça.
- **Multi-shot dans une seule vidéo** → le `--multi_shot` de Kling
  permet de mettre plusieurs cadrages dans un même clip. À brancher si
  on veut éviter le post-montage.
