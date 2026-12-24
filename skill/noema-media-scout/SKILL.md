---
name: noema-media-scout
description: Find and place videos (YouTube first), other media and one explained animation in EVERY chapter of a noema-academy subject pack, and record the search in map.mediaSearch. Use whenever a noema-academy pack or Roadmap step is built, extended or upgraded (the pipeline step "media"), or the learner asks for videos, animations or multimedia in their lessons.
---

# noema-media-scout — videos and animations in every lesson

Every chapter of a noema-academy pack (a "lesson") **considers** videos and other media, and **always** has at least one
animation, explained right after it. Two quality rules enforce it (tools/CONTENT_SPEC.md, docs/MULTIMEDIA.md §4–§5):

* **pack.animations** — ≥ 1 `animation` block per chapter, showing an item of kind `animation`, followed **directly** by a
  `p`, `list` or `callout` of ≥ 200 characters that explains it.
* **pack.mediaSearch** — every chapter's knowledge map records the search in `map.mediaSearch`: the queries, the verdict
  (`used` or `none`), why (≥ 30 characters), and the ids kept (shown in the chapter).

Both are errors for packs built since 2026-12-16 by Claude or through the connector; `make_pack.py` prints them as
`UPLOAD WILL REFUSE` and the pipeline step `media` (`python3 scripts/media_scout.py audit work/<id>`) must pass.

The search is mandatory; **using** a video is not. A video goes in only where it teaches something the text, pictures and
activities do not (a real lab, a process filmed, an expert explaining a hard step, a historical recording). "None fits"
with a real reason is a good answer.

## 1. For every chapter: search

1. From the chapter's map (`learnables`, the hard `points`) pick the 2–4 ideas a moving picture would help most with.
2. Search the web for each, **YouTube first** (`<idea> explained`, `<idea> animation`, `<idea> lecture`, in the pack's
   language and in English), then Vimeo, open courseware (MIT OCW, Khan Academy, university channels), open media
   collections (Wikimedia Commons video/audio), and simulations (PhET) — a simulation goes in as an activity
   (`external-embed@1`, references/INTERACTIVE_EMBED.md), not as a video.
3. Write every query into `map.mediaSearch.queries`, and the candidates you looked at into `considered`
   (`{url, title, kept, why}`).

## 2. Check each candidate before keeping it

* **It exists and embeds:** `python3 scripts/media_scout.py oembed <url> …` (YouTube/Vimeo oEmbed). A private, removed or
  non-embeddable video fails here — drop it. If the sandbox has no network, say so in `considered` and let the learner
  check it; never claim a check you did not make.
* **It is right:** read its description and, where you can, its transcript; it must be correct, at the chapter's level,
  in a language the learner reads (or with subtitles), not an advert, and not longer than the idea needs.
* **Only the part that teaches:** choose `start` and `end` (seconds or `"1:30"`), usually 30 s – 5 min.
* Prefer a channel with a clear licence (Creative Commons is best) and a stable source (a university, a known educator).

## 3. Keep it: media/multimedia.json + a block

```bash
python3 scripts/media_scout.py add work/<id> --id ch03-lagging-strand --url "https://www.youtube.com/watch?v=…" \
  --title "The lagging strand, step by step" --alt "An animation of Okazaki fragments being joined on the lagging strand" \
  --start 45 --end 170 --display frame
```

It writes the item (kind from the address; `credit` from oEmbed when you give none; `retrieved` today; `license` defaults
to "YouTube Standard License" — set the real one). Every item has `title`, `alt` (≥ 20 characters: what it shows),
`credit`, `license`, `url`; a web file also `retrieved`. Then place it where it teaches:

* in the theory: `{"t": "media", "media": "<id>", "display": "frame" | "inline", "caption": "what to watch for"}` — a
  `frame` shows it boxed with its title, `inline` in the flow of the text; YouTube/Vimeo load only when the learner
  presses play (privacy-friendly players);
* on an exercise: `"attach": ["<id>"]` (or `[{"media": "<id>", "display": "inline"}]`) — never a video that gives the
  answer away.

After a kept video, say in the text what to watch for. Add its id to `map.mediaSearch.used`.

## 4. The animation of every chapter (mandatory)

Pick the idea where **seeing it move** teaches what a still picture cannot: a process unfolding step by step, a quantity
changing, a mechanism at work, an algorithm running, a before/after. Draw it yourself with `scripts/svgkit.py`:

```python
import sys; sys.path.insert(0, 'scripts'); from svgkit import Anim, Diagram, frames, write_multimedia
a = Anim(800, 420, dur=8, title='Helicase opens the fork')
a.box('h', 330, 170, 140, 60, 'Helicase', color='violet')
with a.step(0.0, 0.5): a.text(400, 330, '1. the strands are paired', size=18, anchor='middle')
with a.step(0.5):      a.text(400, 330, '2. the fork opens as helicase moves', size=18, anchor='middle')
with a.moving([(400, 200), (640, 200)], 0.5, 0.95): a.raw('<circle cx="400" cy="200" r="10" fill="#e5484d"/>')
write_multimedia('work/<id>/media', [a.save('work/<id>/media', 'ch02-fork', title='The fork opens', alt='Helicase moves to the right and the two strands separate behind it')])
```

or a step-by-step sequence (each frame a `Diagram` with its caption): `frames(media_dir, 'ch02-steps', [(d1, 'First …'),
(d2, 'Then …')], title=…, alt=…)` → `media/<id>/frame-N.svg`. `python3 scripts/svgkit.py anim /tmp/sample` writes one of
each to copy from. A short silent MP4/WebM or an animated GIF/WebP you are allowed to use works too (credit, licence).

Then the block and its explanation, **in this order**:

```json
{"t": "animation", "media": "ch02-fork", "caption": "Watch the red dot: the fork"},
{"t": "p", "text": "What moves and why: … What to watch at each stage: … What it shows about the idea, and what it does not: …"}
```

The explanation is ≥ 200 characters. Keep the animation to one idea, 4–12 s a loop, ≤ 6 steps, readable text (≥ 14 px).
The app plays it with play/pause, restart, speed and ◀ ▶ steps, and starts it paused for learners who ask for less motion.

## 5. Record the search — always

In `map/chNN.json`:

```json
"mediaSearch": {
  "queries": ["okazaki fragments animation", "lagging strand DNA replication explained"],
  "verdict": "used",
  "why": "The kept clip shows the joining of fragments in real time, which the static diagram of §2 cannot; the others were 20-minute lectures repeating the text.",
  "used": ["ch03-lagging-strand"],
  "considered": [{"url": "https://www.youtube.com/watch?v=…", "title": "…", "kept": false, "why": "too long, off-level"}]
}
```

`verdict: "none"` needs no `used`, but still the queries and a real reason (too long, wrong level, wrong language, poor
quality, nothing beyond the text). Translations of the chapter translate the caption and the explanation, not the ids.

## 6. Check

```bash
python3 scripts/media_scout.py audit work/<id>    # every chapter: explained animation + complete mediaSearch
python3 scripts/pipeline.py check work/<id> media # the same, recorded in the flow
python3 scripts/make_pack.py work/<id>            # the app's own rules (pack.animations, pack.mediaSearch) and the items' checks
```

Never put a learner's own uploads into a pack: what a learner adds through "Add a video or media" stays in their account.
