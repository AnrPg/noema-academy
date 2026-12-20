# Visual exercises — canonical schema `noema.visual/v1`

Images, diagrams and interactive "do it on the picture" exercises, for **any** subject:
anatomy and medicine (label the heart, find the lesion), biology (cell parts), chemistry
(lab set-ups), geography (maps), languages (label the picture), engineering (architecture
diagrams), and so on.

This file is the **contract**. Content authors (Claude, when ingesting sources) follow it,
`tools/validate.py` enforces it, `tools/build.py` packs it and the engine renders it.
The machine-readable version is `src/contracts/schemas/noema.visual.v1.schema.json`.

---

## 1. Media registry — `media/media.json` (one per subject)

```
library/subjects/<subject-id>/media/
├── media.json            the registry (below)
├── heart-frontal.svg     the files: .svg (preferred for diagrams), .png, .jpg/.jpeg, .webp
└── …
```

```json
{
  "format": "noema.media/v1",
  "items": [
    {
      "id": "heart-frontal",                   // [a-z0-9-]+, unique in the subject
      "file": "heart-frontal.svg",
      "origin": "drawn",                       // drawn | plot | source | web  (§5)
      "url": "https://…", "retrieved": "2026-10-06",   // REQUIRED for origin "web": the page it came from
      "lowResOk": "reason",                    // optional: allow a raster < 800 px (small flat diagram)
      "alt": "Frontal section of the heart with the four chambers and the great vessels",   // REQUIRED, describes the picture
      "i18n": { "el": { "alt": "Μετωπιαία τομή της καρδιάς με τις τέσσερις κοιλότητες και τα μεγάλα αγγεία", "file": "heart.el.svg" } },   // optional: alt / caption per language of the pack (shown with that translation); file: the picture with its words drawn in that language (labels, legends; the same shape, so the regions fit)
      "caption": "Blood enters the right atrium…",  // optional, shown under figures
      "credit": "Drawn by noema-lite",            // REQUIRED: who made it
      "license": "own",                          // REQUIRED: own | CC0 | CC BY 4.0 | … (only reuse what the license allows)
      "src": "part1",                            // optional: the source (sources.json id) the content comes from
      "w": 800, "h": 520,                        // optional: auto-detected for svg/png/jpeg/webp
      "layout": "meaningful",                    // REQUIRED with placement exercises (rule 9): meaningful | arbitrary
      "layoutWhy": "frontal section: every chamber is where it is in the body",   // with layout meaningful: what the place, order, connection or shape tells
      "derivedFrom": "heart-photo", "derivedWhy": "the valves drawn in, to ask where each sits",   // a variant made for exercises (rule 9); the original stays unchanged
      "axes": { "x": { "title": "time", "unit": "s" }, "y": { "title": "pressure", "unit": "mmHg", "log": false } },   // REQUIRED for origin "plot" (svgkit Plot writes it)
      "regions": [ Region, … ]                   // optional: the named parts of the picture, defined ONCE here
    }
  ]
}
```

* **Coordinates are image units**: the SVG `viewBox` (or the pixel size of a raster image),
  origin top-left. The engine scales them with the picture, so they stay correct on any screen.
* The build embeds every file into the pack (data URI), so packs stay one self-contained file
  (website, bundle, export/import, cloud). Keep rasters ≤ 400 KB (the validator warns).
* Diagrams that Claude draws: generate them with `tools/svgkit.py`, which writes the SVG **and**
  the matching regions, so the clickable areas always line up with the drawing.

## 2. Region

A named, clickable / coverable part of a picture.

```json
{ "id": "lv",                         // [a-z0-9_-]+, unique within the picture/exercise
  "shape": "rect", "x": 410, "y": 250, "w": 120, "h": 90, "rx": 8,   // rect (rx optional)
  // or  "shape": "circle", "cx": 300, "cy": 200, "r": 40
  // or  "shape": "poly",   "points": [[10,10],[60,15],[40,70]]       // ≥ 3 points
  "label": "Left ventricle",          // canonical name: the answer of drag / label / select
  "accept": ["LV", "left ventricle of the heart"],    // more accepted typed answers (img_label)
  "options": ["Left ventricle", "Right ventricle", "Left atrium"],   // img_select: this dropdown only
  "anchor": [470, 295],               // where the pin / input / drop zone sits (default: centre)
  "q": "Which chamber pumps into the aorta?",          // img_occlusion: question for this mask
  "note": "Thickest wall: it pumps into the systemic circulation."   // teaching note after answering
}
```

## 3. Exercise types

All the common exercise fields apply (`id`, `type`, `section`, `difficulty`, `tags`, `quick`,
`q`, `explain`, `src`). Visual exercises add:

| field | meaning |
|---|---|
| `media` | **required** — id in `media.json` |
| `regions` | the regions to use; **omit** to use the picture's own `regions` from `media.json` |
| `targets` | ids of the regions that are asked (default: all regions) |

| type | label in the app | what the learner does | extra fields |
|---|---|---|---|
| `img_hotspot` | 📍 Find it on the image | taps the place(s) on the picture | `answer: [regionId,…]` (≥1; more = tap all of them), `any: true` (one tap in any answer region is enough, e.g. “tap a vertebra”), `maskLabels: bool` (cover all regions so their labels can't be read), `why: {regionId: "why this tempting place is wrong"}` |
| `img_sequence` | 🧭 Trace the path | taps parts in the right order (flow of blood, a route on a map, steps on a photo…) — **rarely on a diagram whose arrows already show the order** (rule 6) | `answer: [regionId,…]` in order (2–9); the map's `sequenceWhy[<media id>]` says why tracing teaches here |
| `img_reveal` | 🧩 Reveal & answer | uncovers tiles one by one and answers as early as possible (fewer tiles = more XP) | `options: [str]`, `answer: int` or `[int]` + `"multi": true`, either `grid: [cols, rows]` (auto tiles) or tile `regions`, `start: [regionId]` (tiles open at the start) |
| `img_drag` | 🏷️ Drag the labels | drags label chips onto the covered parts (or taps chip → taps place) | `distractors: [str]` (extra wrong labels), `mask: bool` (default true: cover the targets) |
| `img_label` | ✏️ Label the image | types the name of each covered part | `fuzzy: bool` (default true: tolerate a small typo, the correct spelling is shown), `mask` |
| `img_select` | 🔽 Pick the labels | chooses from a dropdown at each part | `distractors: [str]` (added to the shared list), per-region `options` override, `mask` |
| `img_occlusion` | 🙈 Cover & recall | sees one covered part at a time (optionally its `q`), recalls, reveals, marks ✓ / ✗ | `pass: 0–1` (share of ✓ needed, default 0.8), `order: "listed" \| "random"` |

Every exercise of these types except `img_reveal` also carries **`cues`** (rule 9, CONTENT_SPEC Q5d): for each answer (each
target, each answer region) the visible thing that leads to it and to no other —
`"cues": {"lv": {"see": "the thickest wall, opening into the aorta", "at": ["aorta"]}}` (`at`: the visible regions that
show it; a plain string is `{"see": …}`). Learners never see it; the checks and the review read it.

Rules:
* `answer`, `targets`, `start` refer to existing region ids.
* drag / label / select / occlusion targets need a `label`; labels within one exercise should be distinct.
* Every region lies inside the picture (`0 ≤ x ≤ w`, `0 ≤ y ≤ h`).
* `explain` teaches the whole picture (why each part is where it is, and the tempting mix-ups).

### Example
```json
{ "id": "ch02-e801", "type": "img_drag", "section": "ch02-s04", "difficulty": 2, "tags": ["concept"],
  "media": "heart-frontal", "targets": ["ra", "rv", "la", "lv"], "distractors": ["Pericardium"],
  "q": "Drag the four chambers onto the heart.",
  "explain": "Right side = deoxygenated blood (to the lungs), left side = oxygenated blood (to the body)…" }
```

## 4. Theory block `figure`

```json
{ "t": "figure", "media": "heart-frontal", "caption": "optional (default: the media caption)",
  "regions": "optional — default: the picture's regions", "explore": true }
```
Renders the picture inside a section. With regions it is **explorable**: hover / tap a part to
see its label and note; **🙈 Hide labels** covers every part for an instant self-test.

## 5. Authoring rules (every ingestion) — mandatory

**Only pictures with high teaching value** (user rule, 2026-10-21): a picture is used only when it teaches something
the text alone cannot; **no picture is better than a decorative or weak one**, and pictures are never added to meet a
count. Every time sources are turned into a subject pack (or added to one), look for such pictures in **three places**:

| kind | what | how | `origin` |
|---|---|---|---|
| **Pictures from the sources** | the figures, photos, scans, charts and vector diagrams inside the PDFs / files **that teach** — not every one: skip logos, decoration, stock photos, duplicates and figures the text already says fully | `tools/extract_images.py scan SOURCE.pdf OUT/` (embedded images + page renders, contact sheet) → `crop` the useful ones at 200 dpi | `source` |
| **Pictures from the web** | photographs **and** diagrams that add information the sources lack (anatomy plates, micrographs, real apparatus, maps, real software screenshots…) — even when the sources have no pictures at all; any licence, source always recorded (§6) | `tools/find_images.py` / connector `noema_image_search` (Bing + DuckDuckGo Images = the whole web, Wikimedia Commons, Openverse, NASA, iNaturalist, Wellcome, museums) → `tools/fetch_image.py` / `noema_image_fetch` (pages and Wikimedia file pages resolved to the picture) | `web` |
| **Drawings & graphs we make** | clean redraws of the sources’ diagrams, process flows, timelines; **function graphs** (γραφικές παραστάσεις) whenever the subject has functions, rates, distributions, kinetics… | `tools/svgkit.py` — `Diagram` and `Plot` (curves, points, intervals → regions) | `drawn` / `plot` |

Rules:
1. **Every picture carries several exercises** — ≥ 3, of ≥ 2 different visual types (e.g. drag the
   names + hotspot a reasoning question + occlusion), plus a `figure` in the section that teaches it.
   Enforced by `"authoring": {"minVisualPerChapter": 3, "minExercisesPerPicture": 3}`.
2. A chapter **with** pictures: ≥ 1 `figure`, ≥ 3 visual exercises of ≥ 2 visual types, and every picture exercise
   type that fits ≥ 3 times (the pack rules, `src/features/content/domain/rules.ts`; the chapter's map declares what fits). A chapter with no picture that teaches has none —
   that is fine and is not an error.
3. **Information value first.** A picture earns its place only if it teaches something the text
   alone does not (where things are, what they look like, how they connect, how a quantity behaves).
   No decorative stock photos.
4. **High quality.** Rasters ≥ 800 px on the long side (prefer ≥ 1200), sharp, readable labels, no
   watermarks, no heavy JPEG artefacts; crop to the informative part. (`lowResOk: "reason"` only for
   small flat diagrams that stay crisp.) Keep each file ≤ 600 KB (crop; PNG-256 for screenshots, JPEG q85 for photos).
5. **Correct and relevant — verify before use.** Look at every picture yourself (open it), check
   that it shows what the alt text says, that labels/numbers agree with the sources and with
   authoritative references, and that it is about *this* topic at *this* level. Reject anything
   doubtful. Region coordinates are checked by drawing them over the picture before publishing.
6. Pick the exercise type by the skill: **where is it** → hotspot · **what is it** → drag / select /
   label (easy → hard) · **in what order** → sequence (only where the picture does not already draw the order, below) ·
   **infer from partial evidence** → reveal · **long-term recall of many parts** → occlusion.
   **Ordering on graph diagrams seldom has value** (user rule, 2026-10-23): a flowchart, pipeline, DAG, state or cycle
   diagram already shows the order with its arrows, so tapping its parts in order copies the arrows. Use `img_sequence`
   on such a diagram only rarely, when tracing really teaches something (arrows or labels hidden, a path to choose among
   branches, the path a given input takes) and give the reason in the map's `sequenceWhy`; otherwise ask about the
   diagram (what breaks if a step goes, which step a symptom points to, where a new step belongs). The checker warns
   on an `img_sequence` without `sequenceWhy` (`sequence.arrows`, CONTENT_SPEC Q5c). Hotspots should need reasoning (“where is the data
   read from?”), not label-reading; use `maskLabels` when labels would give the answer away.
7. **Explain every picture in detail** (user rule, 2026-10-23; CONTENT_SPEC Q7b): right after each `figure` (and each
   `diagram` block), a `p`, `list` or `callout` says what the picture shows (its parts, axes, symbols, arrows, colours
   and labels), how to read it, and what it teaches, the point to take away and why it matters. A caption is never
   enough. The checker warns when a figure is not followed by its explanation (`figure.explained`).
8. Accessibility: meaningful `alt`, readable label sizes (≥ 14 image units at 800 wide), colour is
   never the only cue.
9. **The picture decides the answer** (user rule 2026-12-20; CONTENT_SPEC Q5d, the checks of
   `src/features/content/domain/visual.ts`). A picture exercise exists only if what stays visible once its mask is on
   shows what is asked and leaves one answer, found from the picture and what was taught. A grid of boxes placed to fit,
   each covered whole while the learner drags names onto them, decides nothing; nor do numbered steps whose flow is not
   drawn. Every answer names its **cue** (`cues`, above); every picture with placement exercises says its **`layout`**
   (on an `arbitrary` one, ask what the parts contain, never where they are); two answers never share a cue (the swap
   test); a graph states its **`axes`**. The quotas of rules 1–2 stay and are met only with such exercises: when a
   picture cannot carry them, **draw a new picture** for one point of the knowledge map (svgkit.py) or make a
   **variant**: `svgkit.derive(media_dir, "heart-photo", "heart-valves", why)` copies the picture to its own file and
   item (`derivedFrom`, `derivedWhy`, the original's credit and licence); change the copy, never the original, which
   stays in the theory and its own exercises. Before the review, every picture exercise is solved from its picture as
   the learner sees it (`node scripts/visual_render.js work/<id> build/visual`, the masks on, nothing of the key) and
   recorded in `review/chNN.json` `visual` (`visual.blind`).

## 6. Where web pictures may come from (licences)

noema-lite is a **personal study app**: you may use **any** picture you find — openly licensed or not —
**as long as its source is recorded**: `url` (the page it came from), `credit` (author / owner) and
`license` (what the page says, e.g. "CC BY-SA 4.0", "CC BY-NC 4.0", "All rights reserved"). The app shows
this under every picture with a link back.

* **Open** licences (`tools/noema_lib.OPEN_LICENSES`: own, CC0, public domain, CC BY, CC BY-SA, Apache-2.0,
  MIT, BSD, OGL, U.S. Government works) can be shared and published freely.
* Everything else (NC, ND, all rights reserved, unknown) is marked **`restricted`** by the build: fine for
  your own study; the app **warns** before you make such a pack public or share it with someone, because
  redistributing it may need the owner’s permission (not legal advice).
* Quality and information value still come first (§5): sharp, correct, relevant, ≥ 800 px.

How to search (engine/imglib.js — one library for the app, the picture service and the connector):
* **The whole web first**: Bing Images and DuckDuckGo Images (what a Google image search shows too) via `find_images.py`,
  the connector's `noema_image_search`, the picture service `/api/imgsearch`, or Claude's own web search for pages with
  figures. Then the open collections below when they fit.
* A **page** is enough: `/api/img`, `noema_image_fetch` and `fetch_image.py` take its main picture (og:image…);
  Wikimedia / Wikipedia file pages (any language, `#/media/File:…`, small thumbnails) become the file itself
  (Special:FilePath / a 1600–2400 px rendering) — fetching the file page as HTML is what used to fail.
* Personal study: any licence; the source is always recorded and non-open pictures are flagged before sharing.

Good places to look:

| subject area | sources |
|---|---|
| anatomy, medicine, biology | Wikimedia Commons (Gray’s Anatomy plates, many CC BY-SA diagrams), OpenStax (CC BY 4.0), Servier Medical Art (CC BY 4.0), NIH / NCI / CDC libraries, Open-i, textbook publishers’ figure pages (restricted) |
| physics, chemistry, earth & space | Wikimedia Commons, NASA, NOAA, USGS, OpenStax, university lecture pages (often restricted) |
| geography, history, art | Wikimedia Commons, Library of Congress, Smithsonian Open Access, museum collections |
| software & data engineering | official docs and blogs (screenshots: usually restricted), open-source project docs (Apache-2.0 / MIT) |

`media.json` for a web picture:
```json
{ "id": "heart-gray", "file": "heart-gray.jpg", "origin": "web", "alt": "…", "credit": "Henry Gray (Gray’s Anatomy, 1918)",
  "license": "Public domain", "url": "https://commons.wikimedia.org/wiki/File:Gray490.png", "retrieved": "2026-10-06", "regions": [ … ] }
```

**Web pictures the app downloads (`"fetch": "app"`).** When the builder's sandbox has no internet (✨ Create
with Claude → *Here in noema-lite*, or a claude.ai plan without network access), the picture is not stored
as a file: the entry has no `file` but the **direct image url** and its **pixel size**; noema-lite downloads
and embeds it when the pack is imported (through `/api/img` if the host blocks browsers), and shows it from
the web until then. Regions use the `w × h` coordinates.
```json
{ "id": "heart-front", "origin": "web", "fetch": "app", "url": "https://upload.wikimedia.org/…/Heart_anterior.jpg",
  "page": "https://commons.wikimedia.org/wiki/File:Heart_anterior.jpg", "retrieved": "2026-10-07", "w": 1600, "h": 1200,
  "alt": "…", "credit": "…", "license": "CC BY-SA 4.0", "regions": [ … ] }
```
