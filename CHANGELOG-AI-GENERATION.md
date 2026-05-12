# Changelog — AI Image & Video Generation Overhaul

> Branche : `fix/ai-generation-overhaul`
> Date : 11-12 mai 2026

---

## Résumé

Cette branche corrige et améliore l'ensemble du pipeline de génération d'images et de vidéos :

1. **Cohérence image** (GPT + Gemini) — corrections du routage scratch/edit et de l'auto-injection du casting
2. **Plan vidéo structuré** — génération par Gemini d'un brief en 5 sections exploitable par les moteurs vidéo
3. **Fix critique "Unterminated string in JSON"** — le body de requête dépassait 10 MB
4. **Optimisation Grok Imagine** — identifiants visuels uniques par personnage, troncature intelligente
5. **Reformulation de prompt** (baguette magique) — l'IA restructure le prompt utilisateur

---

## 1. Corrections — Génération d'image (Édition libre)

### Problème

En mode "Édition libre" + "Ignorer l'image source", GPT générait des images incohérentes (routé vers DALL-E 3 sans multimodal) tandis que Gemini maintenait la cohérence.

### Cause racine

- Le code routait systématiquement vers `OpenAISceneImageGenerator` (DALL-E 3, texte seul) au lieu de `OpenAIImageEditor` (GPT-Image 2, multimodal avec références).
- Les références visuelles (personnages, lieux) n'étaient pas propagées avec leur `kind`.

### Fichiers modifiés

| Fichier | Modification |
|---------|-------------|
| `apps/web/src/data/user/scenes.ts` | Routage vers GPT-Image 2 quand des références existent ; fallback DALL-E 3 seulement si aucune référence |
| `apps/web/src/app/.../projects/_domain/reposition-compiler.ts` | Ajout de `compileFreeGenerateInstruction()` pour le mode scratch |
| `apps/web/src/app/.../projects/_domain/image-editor.ts` | Ajout du champ `kind` sur `EditImageReference` |
| `apps/web/src/app/.../projects/_domain/providers/openai-scene-generator.ts` | Simplifié en fallback texte-only (DALL-E 3) |

### Détail technique

```typescript
// Nouveau routage dans editSceneImageAction :
// Si références disponibles → GPT-Image 2 (multimodal, voit les photos)
// Si aucune référence → DALL-E 3 (texte seul, fallback)
if (useOpenAIEditor) {
  return OpenAIImageEditor.edit({ instruction, references, ... });
} else {
  return openaiSceneGenerator.generate({ prompt, ... });
}
```

---

## 2. Corrections — Auto-injection du casting

### Problème

Quand l'utilisateur ne cochait pas "ignorer l'image source" et sélectionnait un personnage, l'IA générait d'autres visages non demandés.

### Cause racine

Le serveur auto-injectait comme références d'identité TOUS les personnages mentionnés dans la scène (action + dialogue + plan caméra), même quand l'utilisateur avait explicitement choisi un seul personnage.

### Correction

| Règle | Avant | Après |
|-------|-------|-------|
| Utilisateur sélectionne des personnages | Auto-injection aussi | **Pas d'auto-injection** |
| Utilisateur ne sélectionne rien | Injection de tous ceux mentionnés dans la scène | Injection uniquement de ceux mentionnés dans l'**instruction** |
| Toggle UI | Inexistant | Checkbox "Auto-injecter le casting" |

### Fichiers modifiés

| Fichier | Modification |
|---------|-------------|
| `apps/web/src/data/user/scenes.ts` | Logique d'auto-injection repensée |
| `apps/web/src/app/.../SceneImageEditDialog.tsx` | Toggle UI + propagation `autoInjectCast` |
| `apps/web/src/app/.../nano-banana-image-editor.ts` | Reformulation du `castLockClause` (ancres visuelles ≠ shopping list) |

### Détail technique — Cast Lock Clause (Gemini)

```
"Identity references provided are VISUAL ANCHORS to lock the face/outfit/hair
of those subjects IF AND ONLY IF the instruction names them or they are already
present in Image 1. Do NOT add a listed subject just because their reference
is attached — references are anchors, not a shopping list."
```

---

## 3. Reformulation de prompt (Baguette magique)

### Fonctionnalité

Un bouton "Reformuler" dans l'éditeur d'image qui structure automatiquement le prompt utilisateur en 4 sections :

```
CAMÉRA : position + cadrage + mouvement
SUJETS : qui, où dans le cadre, pose, regard
DÉCOR : éléments visibles, ambiance du lieu
LUMIÈRE : style, intensité, couleur dominante
```

### Fichiers modifiés

| Fichier | Modification |
|---------|-------------|
| `apps/web/src/app/.../providers/gemini-prompt-enhancer.ts` | System instruction restructurée pour output 4 sections |
| `apps/web/src/app/.../SceneImageEditDialog.tsx` | Bouton "Reformuler" + undo + états loading |
| `apps/web/src/data/user/scenes.ts` | Server action `enhanceImagePromptAction` |

---

## 4. Plan vidéo structuré (5 sections)

### Fonctionnalité

La génération automatique du plan d'action produit désormais un brief structuré en 5 sections exploitables par les moteurs vidéo :

```
CAMÉRA : position, cadrage, mouvement, vitesse
SUJETS : qui dans le cadre (@mentions), position, pose, regard
ACTION : découpage temporel (0-2s, 2-5s, ...) — ce qui se passe
DIALOGUE : mise en scène vocale (qui parle, qui écoute) — PAS les répliques
LUMIÈRE : style, intensité, source, ambiance
```

### Fichiers modifiés

| Fichier | Modification |
|---------|-------------|
| `apps/web/src/data/user/scenes.ts` | `generateActionPlanAction` — system instruction 5 sections |
| `apps/web/src/app/.../SceneVideoPanel.tsx` | Placeholder pédagogique + hint structuré |

### Détail technique — Config Gemini

```typescript
const response = await ai.models.generateContent({
  model: "gemini-2.5-flash",
  config: {
    temperature: 0.4,
    maxOutputTokens: 2048,
    thinkingConfig: { thinkingBudget: 0 }, // Désactive le raisonnement interne
    // PAS de responseMimeType → texte brut (évite JSON wrapping)
  },
});
```

---

## 5. Fix critique — "Unterminated string in JSON at position 10481341"

### Symptôme

Cliquer "Régénérer" (plan vidéo) causait systématiquement :
```
Unterminated string in JSON at position 10481341 (line 1 column 10481342)
```

### Causes racines (3 problèmes combinés)

| # | Cause | Impact |
|---|-------|--------|
| 1 | Le client envoyait `imageUrl` dans le `catalog` au server action | Body POST > 10 MB → tronqué par Next.js (`bodySizeLimit: '10mb'`) |
| 2 | `responseMimeType: "application/json"` forçait Gemini à wrapper en JSON | Double la taille via l'échappement des `\n` et `"` |
| 3 | `gemini-2.5-flash` avec thinking activé par défaut | Tokens de raisonnement internes gonflent la réponse à ~10 MB |

### Corrections

| Correction | Fichier |
|-----------|---------|
| Ne plus envoyer `imageUrl` depuis le client | `SceneVideoPanel.tsx` — catalog envoyé avec `name` + `kind` uniquement |
| Supprimer les photos inline dans l'action | `scenes.ts` — plus de `urlToInlineData` dans `generateActionPlanAction` |
| Texte brut au lieu de JSON | `scenes.ts` — suppression de `responseMimeType` |
| Désactiver le thinking | `scenes.ts` — `thinkingConfig: { thinkingBudget: 0 }` |
| Cap de sortie | `scenes.ts` — `maxOutputTokens: 2048` |

### Détail technique

```
Avant : Client (catalog 10MB) → Server → Gemini (JSON + thinking = 10MB) → JSON.parse() 💥
Après : Client (catalog 2KB) → Server → Gemini (texte brut, 0 thinking, cap 2048) → text.trim() ✓
```

---

## 6. Optimisation Grok Imagine — Identifiants uniques

### Problème

Grok confondait les personnages : le chauffeur (Idriss) faisait les actions de Chloe (croisait les bras, tournait la tête) parce que les identifiants étaient génériques ("the man", "the woman" × 4).

### Cause racine

`substituteVisualDescriptors` utilisait "the woman" pour TOUTES les mentions répétées de personnages féminins. Avec 4 femmes dans la scène, Grok ne pouvait pas distinguer qui devait faire quoi.

### Correction — `substituteForGrok()`

Nouvelle fonction spécifique à Grok qui crée un **tag physique unique** par personnage :

| Personnage | Ancien tag (2e+ mention) | Nouveau tag (toutes mentions) |
|-----------|-------------------------|-------------------------------|
| Chloe | "the woman" | "the black woman, high ponytail in blazer fuchsi" |
| Zoe | "the woman" | "the white woman, messy bun in crop top rose" |
| Sam | "the woman" | "the arab woman, bob haircut in chemisier soie" |
| Maya | "the woman" | "the mixed-race woman, curly hair in veste jean" |
| Idriss | "the man" | "the arab man in costume chauffeur bleu" |

### Troncature intelligente

Si le prompt dépasse 3900 chars après substitution :
1. Coupe au dernier retour à la ligne (`\n`) avant la limite
2. Ou au dernier point (`. `) si pas de newline
3. Jamais au milieu d'un mot ou d'une phrase

### Fichier modifié

`apps/web/src/app/(app-pages)/storyboards/_domain/providers/grok-imagine-video-generator.ts`

### Détail technique — Construction du tag

```typescript
function buildGrokTag(descriptor: string | null): string {
  // Extrait : genre + ethnicité + coiffure + vêtement principal
  // → "the black woman, high ponytail in blazer fuchsia"
  // Chaque personnage a un tag unique de 40-50 caractères
}
```

---

## Fichiers modifiés — Récapitulatif complet

| Fichier | Type de changement |
|---------|-------------------|
| `apps/web/src/data/user/scenes.ts` | Fix routage image, auto-injection, plan vidéo structuré, fix JSON |
| `apps/web/src/app/.../SceneImageEditDialog.tsx` | UI toggle casting, reformulation, hints |
| `apps/web/src/app/.../SceneImagePanel.tsx` | Propagation props |
| `apps/web/src/app/.../SceneVideoPanel.tsx` | Placeholder 5 sections, catalog léger |
| `apps/web/src/app/.../image-editor.ts` | Type `kind` ajouté |
| `apps/web/src/app/.../reposition-compiler.ts` | `compileFreeGenerateInstruction` |
| `apps/web/src/app/.../providers/openai-scene-generator.ts` | Fallback DALL-E 3 simplifié |
| `apps/web/src/app/.../providers/nano-banana-image-editor.ts` | Cast lock clause |
| `apps/web/src/app/.../providers/nano-banana-scene-generator.ts` | Ajustements prompt |
| `apps/web/src/app/.../providers/gemini-prompt-enhancer.ts` | Output 4 sections |
| `apps/web/src/app/.../providers/grok-imagine-video-generator.ts` | Tags uniques, troncature intelligente |
| `apps/web/src/app/.../providers/kling/kling-v3-video-generator.ts` | Ajustements descripteurs |
| `apps/web/src/app/.../providers/kling/kling-v3-omni-video-generator.ts` | Ajustements descripteurs |
| `apps/web/src/app/.../visual-descriptor-substitutor.ts` | Short identifier amélioré |
| `apps/web/src/data/user/animate-shot.ts` | Intégration pipeline vidéo |

---

## Architecture simplifiée

```
Utilisateur écrit un prompt
        │
        ▼
┌─────────────────────────────┐
│  Reformulation (optionnel)   │  ← Gemini 2.5 Pro (4 sections)
│  Baguette magique            │
└─────────────────────────────┘
        │
        ▼
┌─────────────────────────────┐
│  Génération plan vidéo       │  ← Gemini 2.5 Flash (5 sections, no thinking)
│  "Régénérer"                 │
└─────────────────────────────┘
        │
        ▼
┌─────────────────────────────┐
│  Compilation Omni            │  ← @noms → <<<element_N>>>
│  + Visual Descriptor Subst.  │  ← @noms → tags physiques uniques
└─────────────────────────────┘
        │
        ▼
┌──────────┬───────────────────┐
│  Grok    │  Kling V3 / Omni  │
│  (4096   │  (Omni grammar    │
│   chars) │   element_list)   │
└──────────┴───────────────────┘
```
