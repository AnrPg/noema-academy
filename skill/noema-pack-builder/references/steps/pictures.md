# noema-pack-builder — pictures

## 3. Pictures — only those that teach (VISUAL.md §5–6)
**A picture earns its place only if it teaches something the text alone cannot** (where things are, what they look like,
how they connect, how a quantity behaves). No picture is better than a decorative or weak one; never add one to meet a
count. Look in all three places below, keep only the valuable ones:
1. **From the sources**: `python3 scripts/extract_images.py scan SOURCE.pdf work/_scan` → open
   `work/_scan/index.html` / the images and keep **only the figures, photos, charts and diagrams with teaching value**
   (not every one: skip logos, decoration, duplicates and figures the text already says fully).
   Vector diagrams appear only in the page renders: crop them with
   `python3 scripts/extract_images.py crop SOURCE.pdf PAGE X Y W H work/<id>/media/<name>.png` (percent of the page).
   Register them in `media/media.json` with `"origin": "source"`.
2. **From the web — even if the sources have pictures**: search WIDELY for the best, information-rich **photographs
   and diagrams** that add what the text lacks (anatomy plates, micrographs, real apparatus, labelled diagrams, maps,
   real software screens…). The packs are for the learner's **personal study**: any site and any licence is fine as long
   as the source is recorded (page url, credit, licence if known); non-open ones are flagged "restricted" and the app
   warns before sharing. Do not limit yourself to open collections — pick the clearest, best-labelled picture.
   * Search: `python3 scripts/find_images.py "what it shows" [--sources bing,duckduckgo,commons,openverse,nasa,inaturalist,wellcome,artic]`
     (Bing + DuckDuckGo Images = the whole web, what a Google image search shows too) — or, with the connector,
     `noema_image_search`; plus web search for textbook / publisher figure pages, university lecture pages, open-access
     articles (their figures), encyclopedias and specialist sites.
   * Download: `python3 scripts/fetch_image.py work/<id> <media-id> <image url OR the page> --alt "…" [--license … --author … --page …] [--crop X,Y,W,H]`
     — pages are resolved to their main picture; Wikimedia/Wikipedia file pages (any language, `#/media/File:…`, thumbnails)
     to the file, with author + licence filled in. **Never web-fetch a Commons/Wikipedia file page to get the picture.**
   * If your sandbox cannot reach a site (the script says so), call the connector's `noema_image_fetch` with the url: it
     shows you the picture, gives its size and a ready `"fetch": "app"` media.json entry (no file — the app downloads it).
   **Open every picture and check it**: correct, relevant, sharp (≥ 800 px), labels agree with the sources, and it
   teaches something. Only if no way works, say so and continue with kinds 1 and 3.
3. **Drawings and function graphs**: redraw the sources' diagrams and flows, and plot functions
   (rates, kinetics, distributions, any f(x)) with `scripts/svgkit.py` (`Diagram`, `Plot`); it writes
   the SVG **and** its regions, so clickable parts always line up. Save with `d.save(media_dir, id, alt=…)`
   and `svgkit.write_registry(media_dir, [items])`.
4. For every raster picture add `regions` (the named parts, in pixel coordinates) — draw them over
   the picture with Pillow and look at the result before using them.

**Every picture gets ≥ 3 exercises of ≥ 2 visual types** + a `figure` block, explained in detail right after it (Q7b), in the section that teaches it; a chapter
with pictures has every picture exercise type that fits it ≥ 3 times (step 4). A chapter without a picture that teaches has none.

**Pictures for exercises decide the answer** (Q5d, VISUAL.md §5 rule 9). Give every picture with placement exercises its
`layout` (`d.save(..., layout='meaningful', layout_why='…')` or `'arbitrary'` for boxes placed to fit); a graph its units
(`Plot(..., xunit='s', yunit='m/s', xlog=False)`: svgkit writes `axes`). The quotas above stay: when a picture cannot
carry ≥ 3 exercises whose answers it decides, **draw more pictures**: a new diagram or graph made to test one point of the
knowledge map (an axis where the place is a value, a Venn diagram of overlapping groups, the structures drawn), or a
**variant**: `item = svgkit.derive(media_dir, 'aa-grid', 'aa-members', why='the titles stay, the members are placed')`
copies the picture to its own file and item (`derivedFrom`, `derivedWhy`, the original's credit and licence); change the
copy (redraw it with svgkit under the new id, or edit the raster with Pillow) and its regions, then
`svgkit.write_registry(media_dir, [item])`. Never change the original: it stays in the theory and its own exercises.
