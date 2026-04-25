# LOOKO Storyboard ↔ Kling AI agent workflow

> Bridge documentation. Maps what our app produces (Omni prompt, characters
> with photos, director-mode beats, style preset) onto the [`klingai-dev/klingai`
> ClawHub skill](https://clawhub.ai/klingai-dev/klingai) so an agent (or you)
> can submit jobs to Kling without guessing flags.

---

## 1. Mental model

LOOKO produces **descriptive scene state**:

| LOOKO concept | What it carries |
| --- | --- |
| **Project** | A mini-series. Holds the global *style* (cinema 35mm, vlog TikTok…). |
| **Character** | Reusable identity with a name, description, and reference photo. |
| **Location** | Reusable place with a name, description, and reference photo. |
| **Scene** | `action` + `dialogue`, attached to an episode. |
| **Beat** (director mode) | One framed plan inside a scene: shot type, subjects, action, dialogue. |
| **Omni prompt** | The compiled output: `<<<element_N>>>`, `<<<image_N>>>`, expanded shot tags, style header. |

The Kling skill consumes one of four subcommands:

| User intent | Subcommand |
| --- | --- |
| Generate a video clip | `video` |
| Generate a still image | `image` |
| Manage reusable subjects | `element` |
| Read quota / bind credentials | `account` |

The mapping below is one-way: LOOKO state → Kling CLI flags.
We do **not** invent flags. When in doubt, the agent must call
`node {baseDir}/scripts/kling.mjs <subcommand> --help`.

---

## 2. End-to-end happy path

```
LOOKO scene editor
   │
   │ 1. Compose action + dialogue, mention assets via `@`.
   │ 2. (Optional) Mode réalisateur → beats[] with shotPlan + subjects.
   │ 3. (Optional) Apply beats → tags [GP] [OTS] inline.
   │ 4. Live "Prompt Kling Omni" panel renders the final prompt.
   ▼
Copy "Prompt Kling Omni"
   │
   ▼
Agent equipped with klingai-dev/klingai skill
   │
   │ Routing decision (see §4):
   │   - element --action create  (once per project character, see §3)
   │   - video / image / video --multi_shot ...
   ▼
Final media downloaded to ./output (or returned URL)
```

---

## 3. Step 0 — Register characters as Kling elements (recommended, do once)

If your scene mentions reusable characters, register them as Kling **elements** before running any video job. The element_id stays valid across all future jobs and gives you the strongest visual consistency.

For each character with a reference photo on the LOOKO hub:

```bash
node {baseDir}/scripts/kling.mjs element --action create \
  --name "Marie" \
  --description "Femme 30 ans, rousse, veste jean, regard déterminé" \
  --ref_type image_refer \
  --frontal_image /local/path/to/marie-front.jpg
```

> Constraints (from the skill):
> - `--name` ≤ 20 chars
> - `--description` ≤ 100 chars
> - `--ref_type image_refer` requires `--frontal_image`
> - `--ref_type video_refer` requires `--video`

The command prints a **task_id** then an **element_id** when done. Note the element_id for each character — you'll feed them via `--element_ids` later.

```bash
# poll a creation task
node {baseDir}/scripts/kling.mjs element --action query --task_id <id>

# list all custom subjects already created on your account
node {baseDir}/scripts/kling.mjs element --action list
```

> ⚠️ **Not yet wired in LOOKO.** Today we don't store the element_id back on
> the character row. Either keep a manual mapping next to the scene, or
> wait for the integration (see §8).

---

## 4. Routing — pick the right subcommand from the LOOKO output

### 4.1 Just text, no character photos
**LOOKO signal:** scene has `action` only, no `@perso` mentions, or characters have no reference photos.

```bash
node {baseDir}/scripts/kling.mjs video \
  --prompt "$(cat scene-prompt.txt)" \
  --duration 5 \
  --aspect_ratio 9:16 \
  --output_dir ./output
```

Default `--model kling-v3` applies. Sound `off` by default.

### 4.2 Single character or single image reference
**LOOKO signal:** one character mentioned via `@`, with a photo.

```bash
node {baseDir}/scripts/kling.mjs video \
  --prompt "$(cat scene-prompt.txt)" \
  --image /local/path/marie-front.jpg \
  --duration 5 \
  --aspect_ratio 9:16
```

This stays on the **basic I2V route** (single image, no comma). Default model `kling-v3`.

### 4.3 Multi-character scene with reusable subjects
**LOOKO signal:** several `@perso` mentions, you've registered them via §3.

```bash
node {baseDir}/scripts/kling.mjs video \
  --prompt "$(cat scene-prompt.txt)" \
  --element_ids 12345,67890 \
  --aspect_ratio 9:16 \
  --duration 5
```

`--element_ids` triggers the **Omni route** automatically. Default model: `kling-v3-omni`.
Match the order of `--element_ids` to the order of `<<<element_N>>>` in your prompt — the Omni compiler in LOOKO already orders by first appearance.

### 4.4 Multi-character scene without registered subjects
**LOOKO signal:** several characters with photos, but you haven't created Kling elements yet.

```bash
node {baseDir}/scripts/kling.mjs video \
  --prompt "$(cat scene-prompt.txt)" \
  --image marie.jpg,paul.jpg \
  --aspect_ratio 9:16 \
  --duration 5
```

Comma in `--image` triggers Omni. Up to **7 images without `--video`** (4 with `--video`).
Match prompt placeholders: `<<<image_1>>>` = `marie.jpg`, `<<<image_2>>>` = `paul.jpg`.

### 4.5 Multi-shot (director mode → multi_prompt)
**LOOKO signal:** user has clicked "Mode réalisateur" and got a `beats[]` array.

Convert each beat into one entry of `--multi_prompt`. Total durations must sum to `--duration`:

```bash
node {baseDir}/scripts/kling.mjs video \
  --multi_shot --shot_type customize \
  --duration 10 \
  --multi_prompt '[
    {"index":1, "prompt":"[PL] Marie entre dans le café", "duration":"3"},
    {"index":2, "prompt":"[OTS] Paul lève les yeux", "duration":"3"},
    {"index":3, "prompt":"[GP] Réaction surprise de Marie", "duration":"4"}
  ]' \
  --aspect_ratio 9:16
```

Rules from the skill:
- `--multi_shot` + `--shot_type customize` ⇒ `--multi_prompt` required (1–6 shots).
- `--shot_type intelligence` ⇒ pass plain `--prompt`, no `--multi_prompt`.
- `--multi_shot` cannot combine with `--image_tail`.

### 4.6 Generate a still preview of a scene (image, not video)
**LOOKO signal:** user wants to validate the visual before paying a video credit.

```bash
node {baseDir}/scripts/kling.mjs image \
  --prompt "$(cat scene-prompt.txt)" \
  --aspect_ratio 9:16 \
  --resolution 1k \
  --n 1
```

For Omni image with multiple references:

```bash
node {baseDir}/scripts/kling.mjs image \
  --prompt "<<<element_1>>> dans <<<image_1>>>" \
  --element_ids 12345 \
  --image cafe-interior.jpg \
  --resolution 4k        # 4k forces Omni route
```

### 4.7 Quota / cost check before any submit
```bash
node {baseDir}/scripts/kling.mjs account --costs
node {baseDir}/scripts/kling.mjs account --days 90
```

---

## 5. Model selection cheatsheet

The skill is strict on canonical names. Pass **only** these to `--model`:

| Model | Use for |
| --- | --- |
| `kling-v3` | Default basic T2V / I2V / image. |
| `kling-v3-omni` | Default for multi-image / multi-element / 4K / series. |
| `kling-video-o1` | Omni video only, no sound. Use when explicitly asked. |
| `kling-image-o1` | Omni image only. Optional alternative to v3-omni. |
| `kling-v2-6` | Legacy basic T2V/I2V. Don't use unless you know why. |

Common alias mistakes (don't pass these):
- `omni3`, `o3`, `视频O3`, `图片O3` → use `kling-v3-omni`
- `o1`, `omni1` → map to `kling-video-o1` *or* `kling-image-o1` based on intent

> If the agent has any uncertainty between v3-omni and o1, **ask the user
> before submitting**. Don't trial-and-submit.

---

## 6. Mapping the LOOKO Omni prompt to CLI flags

LOOKO's compiler outputs sections like:

```
## Cast
<<<element_1>>> = Marie — Femme 30 ans, rousse...
<<<element_2>>> = Paul — Homme 40 ans, lunettes...

## Style
Style cinéma 35mm: cadres composés, anamorphique 2.39:1...

## Action
<<<element_1>>> entre dans le café (close-up on the face, intimate).

## Dialogue
Marie — Tu es là ?
Paul — Depuis 20 minutes.

## References
<<<image_1>>> = Marie (réf. visuelle)
<<<image_2>>> = Paul (réf. visuelle)
```

Agent parsing recipe:

| Section | Used for |
| --- | --- |
| `## Cast` | Build `--element_ids` list (one per `<<<element_N>>>`) **OR** `--image` list (one photo per character). The agent picks based on whether elements have been registered (§3). |
| `## Style` | Goes into `--prompt` body verbatim — Kling reads it as cinematography hints. |
| `## Action` | Forms the visual core of `--prompt`. |
| `## Dialogue` | Append at the end of `--prompt`. Sound recommendations: `--sound on` only with `kling-v3` / `kling-v3-omni`. |
| `## References` | Maps `<<<image_N>>>` to the correct file path / URL when building `--image`. |

The whole compiled string can be passed as a single `--prompt` value. Kling
treats `<<<element_N>>>` / `<<<image_N>>>` as binding placeholders.

---

## 7. Preflight checklist for the agent (mandatory)

Run mentally — or have the agent assert — before any billable submit:

- [ ] Subcommand chosen (`video` / `image` / `element` / `account`).
- [ ] Route determined (basic vs Omni) from LOOKO signals.
- [ ] `--model` is canonical or omitted (route default applies).
- [ ] All flags come from the skill's docs / `--help` — no improvisation.
- [ ] No forbidden combinations:
  - `--multi_shot` + `--image_tail`
  - `--video` + `--sound on`
  - `--video_refer_type base` + first/end_frame
  - `--task_id` + any submit-only flag (`--prompt`, `--image`…)
- [ ] Quota OK (`account --costs`).
- [ ] User confirmed cost when intent was ambiguous.

---

## 8. Gaps in the LOOKO ↔ Kling integration (today)

The current LOOKO build is **read-only** for Kling: it composes prompts and
references but does not invoke the CLI. To go end-to-end via an agent today,
you copy the Omni prompt + the local paths of reference photos, then run the
CLI yourself (or via your agent harness).

### What's missing for full automation
1. **Element registry sync.** Add a `kling_element_id text` column on
   `characters` and a button "Synchroniser avec Kling" on the character
   card that runs `element --action create` and stores the returned id.
2. **Beats → multi_prompt converter.** A button next to the beats list:
   "Copier comme commande Kling multi-shot" that builds the
   `--multi_prompt` JSON automatically.
3. **Reference asset URL or local path resolution.** Today characters'
   photos live as Supabase storage paths (or data URLs). The agent needs
   either signed public URLs or local files. Decision: expose signed
   URLs via a server action `getCharacterRefUrls(projectId)`.
4. **Receive the final video.** Either (a) poll the task_id periodically
   and write the resulting URL into `scenes.video_url` (the column
   exists, see migration `20260424133500_add_shot_video.sql`), or (b)
   accept a webhook from the agent that uploads to Supabase storage.

### Once those land
The Kling provider class already exists at
`apps/web/src/app/(app-pages)/storyboards/_domain/providers/kling-video-generator.ts`
and implements the `VideoGenerator` interface. It currently calls the Kling
HTTP API directly (JWT signed). Two options:

- **Direct HTTP path** (current code): when `KLING_ACCESS_KEY` /
  `KLING_SECRET_KEY` are set, LOOKO can submit jobs itself, no agent needed.
- **CLI-via-agent path** (what this doc describes): keep an agent in the
  loop for billable submits — useful when you want a human/agent to vet
  every job, run a quota check first, or handle multi-shot composition.

Both paths can coexist. Pick per scene.

---

## 9. Ready-to-paste agent prompts

### Prompt A — Single scene, simple I2V
> I have a LOOKO scene I want to animate with Kling. Use the
> `klingai-dev/klingai` skill. Submit a basic image-to-video job:
>
> **Prompt** (paste the LOOKO Omni output):
> ```
> <full Omni prompt here>
> ```
>
> **Reference image:** `/local/path/marie-front.jpg`
> **Aspect ratio:** 9:16
> **Duration:** 5
> **Sound:** off
>
> Use route default model. Wait for completion and save to `./output`.
> Before submitting, check my Kling quota and report it.

### Prompt B — Multi-shot from director mode
> Build a multi-shot Kling video from these beats. Use the
> `klingai-dev/klingai` skill, `video --multi_shot --shot_type customize`.
>
> **Beats** (from LOOKO Mode réalisateur):
> ```json
> [
>   {"index":1,"prompt":"[PL] Marie entre dans le café","duration":"3"},
>   {"index":2,"prompt":"[OTS] Paul lève les yeux","duration":"3"},
>   {"index":3,"prompt":"[GP] Réaction surprise","duration":"4"}
> ]
> ```
>
> **Duration:** 10 (sum of beat durations)
> **Aspect ratio:** 9:16
> **Element IDs:** 12345 (Marie), 67890 (Paul)
>
> Confirm cost first, then submit and save the result to `./output`.

### Prompt C — Register a new character once
> I want to register this LOOKO character as a reusable Kling element so
> I can reference it in future jobs.
>
> **Name:** Marie
> **Description:** Femme 30 ans, rousse, veste jean, regard déterminé
> **Ref type:** image_refer
> **Frontal image:** /local/path/marie-front.jpg
>
> Run the create command, poll the task until done, and report the final
> element_id so I can store it.

---

## 10. Reference

- ClawHub skill page: <https://clawhub.ai/klingai-dev/klingai>
- Kling API docs (global): <https://kling.ai/document-api/quickStart/productIntroduction/overview>
- LOOKO Omni compiler source: `apps/web/src/app/(app-pages)/projects/_domain/omni-compiler.ts`
- LOOKO Kling provider stub (direct HTTP): `apps/web/src/app/(app-pages)/storyboards/_domain/providers/kling-video-generator.ts`
- Shot tag dictionary: `apps/web/src/app/(app-pages)/projects/_domain/shot-plan-presets.ts`
- Style preset dictionary: `apps/web/src/app/(app-pages)/projects/_domain/style-presets.ts`
