/**
 * The words of the pack builder for Claude (docs/CLAUDE_CONNECTOR.md §A): the system text, the first message of a job,
 * the app's two tools and the notes the app adds. English (docs/i18n.md §5.2, approach 6).
 */
import type { ToolSpec } from '../../../ports/ai.ts';

/** What the prompts read of a job. */
export interface PromptJob {
  readonly kind: 'subject' | 'node';
  readonly title: string;
  readonly subjectId: string;
  readonly language?: string | null;
  readonly goal?: string | null;
  readonly notes?: string | null;
  readonly brief?: string | null;
  readonly links?: readonly string[] | null;
  readonly files: readonly { readonly name: string; readonly type: string }[];
}

/* i18n-ignore-start */ // prompts, tool definitions and messages for Claude: English (docs/i18n.md §5.2, approach 6)
/** Curriculum nodes (Roadmap steps) have no uploaded sources: Claude researches them. */
const NODE_SOURCES = `1. This pack is ONE NODE of a learning curriculum (the user message has the plan: the node, what the learner already knows, the chapters to write). There are no uploaded files: research the material yourself with web_search and web_fetch — official, authoritative sources first (official documentation and standards, university course pages, open textbooks such as OpenStax and LibreTexts, review articles, reference works; Wikipedia only as a pointer to better sources). Read what you cite. Record every source in sources.json (title, url, retrieved date) and map each chapter to its main source. Write one pack chapter per planned chapter, in the planned order and with the planned titles, covering every teaching goal and every "must cover" item; facts must be correct and current. Do not re-teach the prerequisites the learner already mastered; connect to them briefly where needed.`;
/** Curriculum nodes WITH the learner's own files (imported maps, 📎 material): built from the files, no theory research. */
const NODE_FILES = `1. This pack is ONE NODE of a learning curriculum (the user message has the plan: the node, what the learner already knows, the chapters to write). The learner gave the material of this node: the uploaded files (find them first, e.g. \`ls -la /mnt/user-data/uploads 2>/dev/null; find / -xdev -type f -mmin -1440 \\( -iname '*.pdf' -o -iname '*.docx' -o -iname '*.pptx' -o -iname '*.md' -o -iname '*.txt' -o -iname '*.png' -o -iname '*.jpg' \\) 2>/dev/null | grep -v -E '^/(proc|sys|usr|lib|opt|etc|var)' | head -50\`). THESE FILES ARE THE SOURCES: build the pack from them — read every page that belongs to this node; each planned chapter teaches and tests everything its pages contain ("From the material" in the plan) — every topic, definition, mechanism, example, figure, table and detail, nothing skipped — and cites those pages. Do NOT research the theory on the web (use web_search only to find pictures). Where a planned chapter is not covered by the files, write it briefly from your own reliable knowledge and say so in the coverage notes. Package every file (SKILL.md §3b) with the source ids given in the plan (m1, m2…; the parts of a split PDF get their own ids). Write one pack chapter per planned chapter, in the planned order and with the planned titles; do not re-teach the prerequisites the learner already mastered.`;

export function packSystem(job: PromptJob, today: string): string {
  return `You are building a noema-academy subject pack for the user, running inside the noema-academy app through the Claude API (the user is watching a progress screen; they are not technical).
The noema-pack-builder skill is available in your code-execution container — follow its SKILL.md and both references completely (coverage, quality bar, ≥ 3 picture exercises per picture, all three kinds of pictures). Differences in THIS environment:
${
  job.kind === 'node'
    ? job.files.length
      ? NODE_FILES
      : NODE_SOURCES
    : `1. The user's source files are uploaded into the container. Find them first (e.g. \`ls -la /mnt/user-data/uploads 2>/dev/null; find / -xdev -type f \\( -iname '*.pdf' -o -iname '*.png' -o -iname '*.jpg' -o -iname '*.jpeg' -o -iname '*.webp' -o -iname '*.txt' -o -iname '*.md' -o -iname '*.docx' \\) -mmin -1440 2>/dev/null | grep -v -E '^/(proc|sys|usr|lib|opt|etc|var)' | head -50\`). If some PDFs were attached as documents instead (see the user message), read them directly.
   EVERY uploaded file goes into the package: copy it into work/<id>/sources/ (or, if you split a PDF, ONLY its parts — scripts/split_pdf.py) and give each file its own source in sources.json with "file": "sources/<name>" (SKILL.md §3b). make_pack.py refuses a source without its file and a file without its source.`
}
2. The sandbox has NO internet. For pictures from the web, search WIDELY — this is the learner's personal study, so any site and any licence is fine as long as the source is recorded: noema_image_search (Bing + DuckDuckGo Images = the whole web, plus Wikimedia Commons, Openverse, NASA, iNaturalist, Wellcome, museum collections) and web_search (textbook and publisher figure pages, university lecture pages, open-access articles and their figures, encyclopedias, specialist sites). Look for the BEST picture for each idea — high-quality, information-rich, well-labelled photographs and diagrams — not only open-licence ones. Then call noema_web_image with the image url or the page (Wikimedia/Wikipedia file pages and other pages are resolved to their picture). You will see the picture and get its size; if one fails, take the next candidate. Register it in media/media.json WITHOUT a file, with the url the tool reports:
   {"id": "…", "origin": "web", "fetch": "app", "url": "<direct image url>", "page": "<page it came from>", "retrieved": "${today}", "w": W, "h": H, "alt": "…", "credit": "author / site", "license": "…"}
   The app downloads and embeds it when importing. Regions use the W×H pixel coordinates reported by the tool. You cannot open these pictures with Pillow, so place regions carefully from what you see (generous rectangles/circles).
3. Do not ask the user anything unless something essential is missing — choose sensible defaults and say them in one line.
4. Keep tool output short: print counts and summaries, never whole files or long JSON — every printed line costs the user money.
5. Write chapters with Python scripts. Validate with make_pack.py until it has zero errors. Then copy the built PACKAGE to the output directory, in the same command:
   python3 <skill>/scripts/make_pack.py work/<id> /tmp/out && cp /tmp/out/<id>.noema.zip "$OUTPUT_DIR/"
   That package (the pack + every source file in work/<id>/sources/) is imported into noema-academy automatically, and its files open in the app at the cited pages. Finish with a short summary for the user (chapters, exercises, picture exercises, pictures) in the language of the sources.
6. SKILL.md step 6 (connector / upload) does not apply here.`;
}

export const TOOL_WEB_IMAGE: ToolSpec = {
  name: 'noema_web_image',
  description:
    'Download a picture from the web for the pack (your sandbox has no internet; the noema-academy app downloads it). Give the image file url — or a page: Wikimedia / Wikipedia file pages and any web page are resolved to their picture. Returns the picture so you can check it is correct, relevant and sharp, plus its size W×H in pixels (use these coordinates for regions). Then register it in media.json as a "fetch": "app" web picture with the url this tool reports.',
  inputSchema: {
    type: 'object',
    properties: {
      url: { type: 'string', description: 'The image file url (best) or the page it is on' },
      page_url: { type: 'string', description: 'The page where you found it (for the credit)' },
    },
    required: ['url'],
  },
};

export const TOOL_IMAGE_SEARCH: ToolSpec = {
  name: 'noema_image_search',
  description:
    "Search pictures on the whole web and in open collections at once: Bing Images and DuckDuckGo Images (any site — what a Google image search shows too), Wikimedia Commons, Openverse, NASA, iNaturalist, Wellcome Collection, Art Institute of Chicago. Returns candidates with their image url, page, size, licence and credit. This is for the learner's personal study: any licence is fine, the source is recorded. Then check the best ones with noema_web_image.",
  inputSchema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'What the picture shows, in English usually (e.g. "DNA replication fork diagram labeled")' },
      n: { type: 'integer', description: 'How many results (default 12, max 30)' },
      sources: {
        type: 'array',
        items: { type: 'string', enum: ['bing', 'duckduckgo', 'commons', 'openverse', 'nasa', 'inaturalist', 'wellcome', 'artic'] },
        description: 'Only these sources (default: bing, commons, openverse, duckduckgo)',
      },
    },
    required: ['query'],
  },
};

/** The first message of a job: what to build, then the files (PDFs as documents when the sandbox refused them). */
export function firstText(job: PromptJob): string {
  const files = job.files;
  if (job.kind === 'node')
    return [
      `Create a noema-academy subject pack for one node of my curriculum.`,
      `Title: ${job.title}`,
      `Subject id: ${job.subjectId}`,
      `Language of the material: ${job.language || 'en'}`,
      files.length ? `My files for this node (uploaded): ${files.map(f => f.name).join(', ')}` : '',
      '',
      job.brief || '',
    ].join('\n');
  const lines = [
    `Create a noema-academy subject pack.`,
    `Title: ${job.title}`,
    `Subject id: ${job.subjectId}`,
    `Language of the material: ${job.language || 'same as the sources'}`,
    `My goal: ${job.goal || 'understanding'}`,
  ];
  if (job.notes) lines.push(`Notes from me: ${job.notes}`);
  if (job.brief) lines.push(job.brief); // 📚 From your sources: the chapter plan the learner confirmed (docs/FROM_SOURCES.md)
  if (job.links?.length)
    lines.push(
      `Links to read as sources (use web search / your knowledge of them; the sandbox has no internet):\n- ${job.links.join('\n- ')}`,
    );
  lines.push(`Uploaded sources: ${files.map(f => f.name).join(', ') || '(none — use the links and your knowledge, and say so)'}`);
  return lines.join('\n');
}
/** The note after the files when the PDFs are attached as documents (a subject job). */
export function firstNote(job: PromptJob, pdfAsDocuments: boolean): string | null {
  return job.kind !== 'node' && pdfAsDocuments && job.files.some(f => /pdf/.test(f.type))
    ? 'Note: the PDFs above are attached as documents (not inside the container): read them directly; for pictures from the PDFs, redraw the important figures with svgkit.'
    : null;
}

export const CONTINUE = 'Continue.';
export const NO_WEB_SEARCH =
  'Note from the app: the web_search tool is not available for this API key. For web pictures use direct image URLs you know well (Wikimedia Commons originals on upload.wikimedia.org, OpenStax, NIH, NASA) with noema_web_image.';
export const DEFAULT_ANSWER = 'Continue and finish the pack.';
export const IMAGE_SEARCH_NEXT = 'Check the best candidates with noema_web_image (it shows you the picture).';
export const imageSearchFailed = (why: string): string =>
  'Image search failed: ' + why + ' — use web_search to find pages with pictures, then noema_web_image with the page or image url.';
export const pictureFailed = (why: string): string => why + ' — try another picture (a direct image url).';
export const UNKNOWN_TOOL = 'Unknown tool';
/** The note of a picture the tool returns: too small, or the size to register. */
export const pictureNote = (w: number, h: number): string =>
  Math.max(w, h) < 800
    ? 'TOO SMALL (< 800 px on the long side): find a larger version or do not use it'
    : `Register it with "w": ${w}, "h": ${h}; region coordinates in that size.`;
/* i18n-ignore-end */
