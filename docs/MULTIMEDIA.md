# Videos, audio and animations in lessons (noema.multimedia/v1)

A pack's videos, audio and animations are **canonical entities** of the pack, like its pictures (docs/VISUAL.md): each has
an id, a kind, words (title, alt, caption) in every language of the pack, its credit, licence and source. The theory shows
them with a `media` or an `animation` block, inline in the text or in a frame; an exercise shows them with `attach`. Every
lesson (chapter) has at least one animation explained right after it, and every lesson records its search for videos.
A learner can add videos and files of their own to any lesson or exercise (§6).

| Where | What |
|---|---|
| `src/features/content/domain/multimedia.ts` | the kinds, the link parsing (YouTube, Vimeo, web files), the players' addresses, the check of an item and of its uses, the rules of §4–§5 |
| `src/features/study/ui/media.ts` | `study-media` (frame / inline, click-to-load players), `study-animation` (the animation player) |
| `src/features/study/domain/learner-media.ts`, `src/features/study/ui/learner-media.ts` | what a learner adds (§6) |
| `src/features/study/ui/css/media.css` | their styles |
| `tools/noema_lib.py` `load_multimedia` | `media/multimedia.json` → `pack.multimedia` (files embedded as data: URIs) |
| `tools/svgkit.py` `Anim`, `frames()`, `write_multimedia()` | drawn animations (§4) |
| `tools/media_scout.py`, `skill/noema-media-scout/SKILL.md` | the search for videos and the audit of every chapter (§5) |

## 1. Kinds

| kind | what | source |
|---|---|---|
| `youtube` | a YouTube video | `url` (any of its addresses: watch, youtu.be, shorts, embed, live) → `yt` (its 11-character id) |
| `vimeo` | a Vimeo video | `url` → `vimeo` (its number) |
| `video` | a video file | `file` in the pack (`.mp4`, `.webm`; ≤ 12 MB, a warning past 4 MB) or `stream`: an `https://` address of the file |
| `audio` | a recording | `file` (`.mp3`, `.m4a`, `.ogg`, `.wav`; ≤ 8 MB) or `stream` |
| `animation` | something that moves to teach | `file` (an animated `.svg`, `.gif`, `.webp`, APNG `.png`, a short silent `.mp4`/`.webm`; ≤ 4 MB) or `frames` (2–40 pictures, each with its caption) |

A still picture is a `figure` (docs/VISUAL.md); an interactive page (PhET, GeoGebra) is an activity (`external-embed@1`,
docs/INTERACTIVE_EMBED.md), not a video.

## 2. Format: `media/multimedia.json` → `pack.multimedia`

```json
{ "format": "noema.multimedia/v1", "items": [
  { "id": "ch03-lagging", "kind": "youtube", "url": "https://www.youtube.com/watch?v=…", "start": 45, "end": 170,
    "title": "The lagging strand, step by step", "alt": "An animation of Okazaki fragments joined on the lagging strand",
    "credit": "A channel (YouTube)", "license": "YouTube Standard License", "origin": "web", "retrieved": "2026-12-16",
    "display": "frame", "caption": "Watch the gaps close", "i18n": { "el": { "title": "…", "alt": "…" } } },
  { "id": "ch02-fork", "kind": "animation", "file": "ch02-fork.svg", "title": "…", "alt": "…", "credit": "Drawn by noema-academy (original animation)", "license": "own", "loop": true },
  { "id": "ch05-steps", "kind": "animation", "frames": [ { "file": "ch05-steps/frame-1.svg", "caption": "First …", "ms": 2500 }, … ], … }
] }
```

* Every item: `id` (lower-case letters, digits, hyphens; unique across `media.json` and `multimedia.json`), `kind`, `title`,
  `alt` (≥ 20 characters: what the learner sees and hears), `credit`, `license`. A file from the web also `url` (the page
  it comes from) and `retrieved` (the day it was watched).
* `start` / `end`: seconds, `"1:30"` or `"1m30s"` (a YouTube address's `t=` is read too); only that part plays.
* `display`: `frame` (the default: a box with the title, credit, source and "Open on …") or `inline` (in the flow
  of the text, no box).
* `i18n.<locale>`: the title, alt and caption in the pack's other languages (the app shows the learner's).
* At build time files become data: URIs with their sha256 (`make_pack.py`); `unpack.py` writes them back to `media/`.

## 3. Showing them: blocks and attachments

* Theory: `{"t": "media", "media": "<id>", "display": "inline" | "frame", "caption": "…"}` — a video or audio item;
  `{"t": "animation", "media": "<id>", "caption": "…"}` — an item of kind `animation`, followed by its explanation (§4).
* Exercise: `"attach": ["<id>", {"media": "<id>", "display": "inline"}]` (≤ 4), shown under the question. Never one that
  gives the answer away.
* YouTube and Vimeo load **only when the learner presses play** (a poster with ▶ until then): `youtube-nocookie.com` with
  `rel=0`, Vimeo with `dnt=1`. Nothing of theirs loads with the page.
* Every block can be bookmarked (🔖, docs/BOOKMARKS.md) and explained by the tutor (💡).

## 4. Animations: at least one per lesson, explained (rule `pack.animations`)

Every chapter has at least one `animation` block where seeing it move teaches what a still picture cannot — a process
unfolding step by step, a quantity changing, a mechanism at work, an algorithm running, a before/after — followed
**directly** by a `p`, `list` or `callout` of ≥ 200 characters: what moves and why, what to watch at each stage, how to
read it, what it shows about the idea and what it does not.

**Drawing one** — `tools/svgkit.py` (the skill ships it as `scripts/svgkit.py`):

```python
from svgkit import Anim, Diagram, frames, write_multimedia
a = Anim(800, 420, dur=8, title='A write to a Delta table')        # one loop of 8 s
a.cyl('files', 520, 260, 200, 110, 'Parquet files', color='teal')  # drawn the whole time
with a.step(0.10, 0.45): a.box('w', 60, 120, 180, 60, '1. write new files')   # shown from 10 % to 45 % of the loop
with a.step(0.45):       a.box('c', 60, 220, 180, 60, '2. commit to the log')  # from 45 % to the end
with a.moving([(150, 180), (620, 300)], 0.15, 0.45): a.raw('<circle cx="150" cy="180" r="9" fill="#3b82f6"/>')
write_multimedia(media_dir, [a.save(media_dir, 'delta-write', title='…', alt='…')])
```

The motion is CSS `@keyframes` inside the SVG, so the player can pause it, restart it and change its speed. A sequence of
pictures: `frames(media_dir, 'ch05-steps', [(diagram1, 'caption 1'), (diagram2, 'caption 2')], title=…, alt=…)` writes
`media/<id>/frame-N.svg`. `python3 tools/svgkit.py anim <media dir>` writes a sample of each.

**The player** (`study-animation`): ⏯ play/pause, ⟲ restart, speed (0.5×, 1×, 2×), and for frames ◀ ▶ with "Step n of
m" and each frame's caption. SVG runs in a sandboxed `srcdoc` iframe (`sandbox="allow-scripts"`, no same-origin access)
driven by `postMessage`; video animations are muted. It starts on its own once it scrolls into view, except when the
system asks for reduced motion (`prefers-reduced-motion`): then it waits for ▶.

## 5. The search for videos in every lesson (rule `pack.mediaSearch`, skill noema-media-scout)

Every chapter **considers** videos and other media and records the search in its knowledge map:

```json
"mediaSearch": { "queries": ["…", "…"], "verdict": "used" | "none", "why": "≥ 30 characters", "used": ["<id>"],
                 "considered": [{ "url": "…", "title": "…", "kept": false, "why": "…" }] }
```

A video is kept only where it teaches something the text, pictures and activities do not: watched first (its description
and transcript read), correct, at the chapter's level, on the point (`start`/`end`), with credit, licence and address.
"None" with a real reason is a valid verdict. Kept ids must be shown in the chapter (a `media` block or an `attach`).

The skill `noema-media-scout` (skill/noema-media-scout/SKILL.md; in the pack builder as `MEDIA_SCOUT.md`; in the plugins as
its own skill) is the procedure: search (YouTube first, then Vimeo, open courseware, open media collections), check each
candidate (`media_scout.py oembed <url>`: exists, public, embeddable; its title and channel), add it
(`media_scout.py add …`), place it, record the search, draw the chapter's animation, then `media_scout.py audit work/<id>`.
In the content flows it is the step **`media`** (tools/pipelines/steps.json, right after `write`), checked by that audit.

## 6. What a learner adds

In a section's ⋮ menu **Add a video or media**, and 🎬 on an exercise: a link (YouTube, Vimeo, an `https://` video or
audio file) or a file of their own (a video, a recording, a picture, an animated GIF or SVG; ≤ 250 MB), its title, a note
(what to watch for), where it goes (after a block of the section, or at its end) and how (in a frame or inline). The item
is shown with the pack's own media, marked **Added by you**, with ✕ to remove it.

Since 2026-12-20 (owner) the exercise card no longer shows its 🎬 button: what a learner already added to an exercise
still shows with it, and `addMediaDialog(app, { ex })` (src/features/study/ui/learner-media.ts) is kept for when it comes back.

* The list is the account's `a:usermedia:<subject>` on the device; in the cloud each item is its own row of
  `noema_user_media` (subject × item, cloud/supabase.sql §17c, owner only), synced per entry like the bookmarks
  (docs/BOOKMARKS.md §4): removals are stamped tombstones and the later change of an item wins. Files go with the subject's files (`NoemaSrcFiles`, key `um-<id>`: this device, then the private cloud
  folder) and are **never** part of a shared or exported copy of the subject.
* Items at the end of a section show once the whole section is shown (after "Show all" in chunked reading).

## 7. Privacy

No third-party player loads until the learner presses play; YouTube plays from `youtube-nocookie.com`, Vimeo with
do-not-track. A learner's own files stay in their account. The skill never sends the learner's details to search or
oEmbed services (`media_scout.py` sends only the video's address).

## 8. The checks

| Check | Where | Level |
|---|---|---|
| each item: id, kind, title, alt ≥ 20, credit, licence, kind's source, sizes, 2–40 frames each with a caption | `checkMultimediaItem` (app, connector, `make_pack.py`), `load_multimedia` | error |
| every block / attach names an item of the right kind | `multimediaRefs`, `chapter.ts` | error |
| `pack.animations`: ≥ 1 explained animation per chapter | `QUALITY.animations` (rules.ts), `pack.ts` | error for packs built since 2026-12-16T14:00Z by Claude, Gemini or through the connector; a warning for older and learner-made packs |
| `pack.mediaSearch`: a complete `map.mediaSearch` per chapter | `QUALITY.mediaSearch`, `pack.ts` | the same |
| the flow step `media` | `tools/media_scout.py audit` | strict |
