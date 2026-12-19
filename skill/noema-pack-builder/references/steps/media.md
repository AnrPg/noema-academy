# noema-pack-builder — media

## 4a. Videos and an explained animation in every chapter (mandatory — flow step `media`; `MEDIA_SCOUT.md`)
Follow **`MEDIA_SCOUT.md`** (the skill noema-media-scout, shipped here) for EVERY chapter, before the checks:
1. **Search for videos** that teach the chapter's hardest ideas (YouTube first, then Vimeo, open courseware, open media
   collections), check each candidate with `python3 scripts/media_scout.py oembed <url>`, keep only those that really help
   (watched first, correct, at the chapter's level, `start`/`end` on the part that teaches) with
   `python3 scripts/media_scout.py add work/<id> --id … --url … --title … --alt …`, and place them as
   `{"t": "media", "media": "<id>", "display": "frame" | "inline"}` blocks or an exercise's `"attach": ["<id>"]`.
2. **Always record the search** in `map/chNN.json` `mediaSearch` (`queries`, `verdict` `used` | `none`, `why`, `used`),
   even when nothing fits (rule `pack.mediaSearch`).
3. **At least one animation** where seeing it move teaches (`scripts/svgkit.py` `Anim` or `frames()`), as
   `{"t": "animation", "media": "<id>"}` followed **directly** by a `p` / `list` / `callout` of ≥ 200 characters explaining
   what moves, what to watch and what it shows (rule `pack.animations`).
`python3 scripts/media_scout.py audit work/<id>` must pass (`pipeline.py check work/<id> media` runs it). Format, kinds,
display and privacy: `references/MULTIMEDIA.md`.
