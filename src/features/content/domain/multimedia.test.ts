/* noema-academy — the multimedia of a pack (docs/MULTIMEDIA.md): the providers' addresses, the registry's items, their uses, and the
   rules pack.animations (an explained animation in every chapter) and pack.mediaSearch (the search for videos recorded). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  animationUses,
  attachments,
  checkMultimediaItem,
  mediaSearchIssues,
  multimediaRefs,
  parseLink,
  seconds,
  vimeoId,
  watchUrl,
  youtubeEmbed,
  youtubeId,
} from './multimedia.ts';
import { checkPack } from './pack.ts';
import { QUALITY } from './rules.ts';

const noActivities = () => ({ errors: [], warnings: [] });
const SVG = 'data:image/svg+xml;base64,PHN2Zy8+';

test('YouTube and Vimeo addresses, times', () => {
  for (const u of [
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://youtu.be/dQw4w9WgXcQ?t=42',
    'https://www.youtube.com/shorts/dQw4w9WgXcQ',
    'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
    'https://m.youtube.com/watch?feature=share&v=dQw4w9WgXcQ',
  ])
    assert.equal(youtubeId(u), 'dQw4w9WgXcQ', u);
  assert.equal(youtubeId('https://example.com/watch?v=x'), null);
  assert.equal(vimeoId('https://vimeo.com/76979871'), '76979871');
  assert.equal(seconds('1:30'), 90);
  assert.equal(seconds('1h2m3s'), 3723);
  assert.equal(seconds('t=42s'), 42);
  assert.equal(seconds('soon'), null);
  assert.deepEqual(parseLink('https://youtu.be/dQw4w9WgXcQ?t=1m5s'), { kind: 'youtube', yt: 'dQw4w9WgXcQ', start: 65 });
  assert.deepEqual(parseLink('https://upload.wikimedia.org/a/b/Heart.webm'), {
    kind: 'video',
    stream: 'https://upload.wikimedia.org/a/b/Heart.webm',
  });
  assert.equal(parseLink('http://insecure.org/a.mp4'), null);
  assert.equal(parseLink('https://example.com/page'), null);
  assert.match(
    youtubeEmbed('dQw4w9WgXcQ', { start: 10, end: 70 }),
    /^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?.*start=10.*end=70/,
  );
  assert.equal(watchUrl({ yt: 'dQw4w9WgXcQ', start: 5 }), 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5s');
});

const yt = {
  kind: 'youtube',
  title: 'How the heart pumps',
  alt: 'An animated cut-away of the heart: the valves open and close as blood flows through the four chambers.',
  credit: 'Someone on YouTube',
  license: 'YouTube standard licence (embedded)',
  url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  yt: 'dQw4w9WgXcQ',
  start: 30,
  end: 95,
};
const anim = {
  kind: 'animation',
  title: 'Diffusion',
  alt: 'Dots spread from the left half of a box until they fill it evenly.',
  credit: 'Drawn by noema-academy',
  license: 'own',
  frames: [
    { data: SVG, caption: 'All the dots start on the left.', ms: 900 },
    { data: SVG, caption: 'They spread at random.' },
  ],
};

test('the items of the registry', () => {
  assert.deepEqual(checkMultimediaItem('heart', yt).errors, []);
  assert.deepEqual(checkMultimediaItem('diffusion', anim).errors, []);
  assert.ok(checkMultimediaItem('x', { ...yt, yt: 'bad' }).errors.some(e => e.includes('YouTube')));
  assert.ok(checkMultimediaItem('x', { ...yt, end: 10 }).errors.some(e => e.includes('end must come after start')));
  assert.ok(checkMultimediaItem('x', { ...anim, frames: [] }).errors.some(e => e.includes('needs its file')));
  assert.ok(checkMultimediaItem('x', { ...anim, frames: [{ data: SVG }] }).errors.some(e => e.includes('at least 2')));
  assert.ok(checkMultimediaItem('Bad Id', anim).errors.some(e => e.includes('id')));
  assert.ok(checkMultimediaItem('x', { ...anim, kind: 'gif' }).errors.some(e => e.includes('kind')));
  // the embedded files are measured by their decoded bytes (as tools/noema_lib.py MM_SIZE)
  const big = (mb: number): string => 'data:video/mp4;base64,' + 'A'.repeat(Math.ceil((mb * 1048576 * 4) / 3));
  const vid = { kind: 'video', title: 't', alt: 'a long enough description', credit: 'c', license: 'l' };
  assert.ok(checkMultimediaItem('v', { ...vid, data: big(13) }).errors.some(e => e.includes('MB')));
  assert.ok(!checkMultimediaItem('v', { ...vid, data: big(5) }).errors.some(e => e.includes('MB')));
  assert.ok(checkMultimediaItem('v', { ...vid, data: big(5) }).warnings.some(e => e.includes('heavier')));
  const fr = (): { data: string } => ({ data: 'data:image/png;base64,' + 'A'.repeat(Math.ceil((1.5 * 1048576 * 4) / 3)) });
  assert.ok(checkMultimediaItem('x', { ...anim, frames: [fr(), fr(), fr()] }).errors.some(e => e.includes('its frames are')));
  assert.ok(
    checkMultimediaItem('a', {
      kind: 'audio',
      title: 't',
      alt: 'a long enough description',
      credit: 'c',
      license: 'l',
      data: SVG,
    }).errors.some(e => e.includes('not audio')),
  );
  assert.deepEqual(attachments({ attach: ['a', { media: 'b', display: 'inline' }, { nope: 1 }] }), [
    { media: 'a' },
    { media: 'b', display: 'inline' },
  ]);
});

const explain =
  'Watch the dots: at first every one is on the left, then each moves at random. Nothing pushes them to the right; there are simply more ways to be spread out than bunched up, so the spread wins. That is diffusion, and the same reasoning explains why a drop of ink colours a whole glass.';
const chapter = (blocks: unknown[], map?: unknown, attach?: unknown) => ({
  id: 'ch01',
  num: 1,
  title: 'Diffusion',
  sections: [{ id: 'ch01-s01', title: 'Spreading', blocks }],
  exercises: [
    {
      id: 'ch01-e001',
      type: 'tf',
      section: 'ch01-s01',
      q: 'Do the dots spread?',
      answer: true,
      explain: 'Yes.',
      ...(attach ? { attach } : {}),
    },
  ],
  debug: [],
  pitfalls: [],
  flashcards: [],
  ...(map ? { map } : {}),
});

test('uses: unknown ids, an animation block on a video', () => {
  const p = {
    multimedia: { heart: yt, diffusion: anim },
    chapters: [
      chapter([
        { t: 'animation', media: 'heart' },
        { t: 'media', media: 'nope' },
      ]),
    ],
  };
  const r = multimediaRefs(p);
  assert.equal(r.errors.length, 2);
  assert.ok(r.errors[0]?.includes('kind animation'));
  assert.ok(r.warnings.some(w => w.includes('diffusion is not used')));
  assert.deepEqual(multimediaRefs({ multimedia: {}, chapters: [chapter([], undefined, ['gone'])] }).errors, [
    'ch01-e001: attach "gone" not in pack.multimedia (media/multimedia.json)',
  ]);
});

test('pack.animations: an animation in every chapter, explained right after it', () => {
  const min = QUALITY.animations.minChars;
  const ok = {
    multimedia: { diffusion: anim },
    chapters: [
      chapter([
        { t: 'animation', media: 'diffusion' },
        { t: 'p', text: explain },
      ]),
    ],
  };
  assert.deepEqual(animationUses(ok, min), [{ id: 'ch01', animations: 1, explained: 1, bare: [] }]);
  const bare = {
    multimedia: { diffusion: anim },
    chapters: [
      chapter([
        { t: 'animation', media: 'diffusion' },
        { t: 'p', text: 'Look.' },
      ]),
    ],
  };
  assert.deepEqual(animationUses(bare, min)[0]?.bare, ['ch01-s01: diffusion']);
});

test('pack.mediaSearch: the search recorded, what was kept is shown', () => {
  const o = { reason: QUALITY.mediaSearch.reason, queries: QUALITY.mediaSearch.queries };
  const reg = { heart: yt };
  assert.deepEqual(mediaSearchIssues(chapter([]), reg, o), [
    'no map.mediaSearch (the search for videos and other media: queries, verdict, why)',
  ]);
  const none = {
    mediaSearch: { queries: ['diffusion animation'], verdict: 'none', why: 'The videos found were all far too long or wrong.' },
  };
  assert.deepEqual(mediaSearchIssues(chapter([], none), reg, o), []);
  const used = {
    mediaSearch: { queries: ['heart valves'], verdict: 'used', why: 'Shows the valves moving, which the text cannot.', used: ['heart'] },
  };
  assert.deepEqual(mediaSearchIssues(chapter([], used), reg, o), [
    'map.mediaSearch.used: "heart" is not shown in the chapter (a media block or an exercise\'s attach)',
  ]);
  assert.deepEqual(mediaSearchIssues(chapter([], used, ['heart']), reg, o), []);
});

test('checkPack: new Claude-made packs need both rules; older packs get warnings', () => {
  const pack = (builtAt: string) => ({
    format: 'noema-pack',
    v: 3,
    builtAt,
    subject: { id: 'bio', title: 'Biology', authoring: { rules: 3, by: 'claude' } },
    multimedia: { diffusion: anim },
    chapters: [chapter([{ t: 'p', text: 'Dots.' }])],
  });
  const fresh = checkPack(pack('2026-12-17T00:00:00Z'), 'bio', {}, noActivities);
  assert.ok(fresh.errors.some(e => e.startsWith('[pack.animations] no animation in ch01')));
  assert.ok(fresh.errors.some(e => e.startsWith('[pack.mediaSearch]')));
  const old = checkPack(pack('2026-12-01T00:00:00Z'), 'bio', {}, noActivities);
  assert.ok(!old.errors.some(e => e.includes('[pack.animations]') || e.includes('[pack.mediaSearch]')));
  assert.ok(old.warnings.some(e => e.startsWith('[pack.animations]')));
});
