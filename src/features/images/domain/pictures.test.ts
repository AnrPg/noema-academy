/// <reference types="node" />
/** Pictures from the web, the pure part: Wikimedia links → the file, a page → its main picture, sizes, blocked addresses, hits. */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { blockedHost, imageSize, isWikimediaFile, pageImage, previewUrl, resolvePictureUrl } from './pictures.ts';
import { bingHits, commonsHits, interleave, type ImageHit } from './hits.ts';

describe('resolvePictureUrl: Wikimedia links → the picture file', () => {
  const R = resolvePictureUrl;
  test('a Commons file page → Special:FilePath', () => {
    assert.equal(
      R('https://commons.wikimedia.org/wiki/File:DNA_Structure%2BKey%2BLabelled.pn_NoBB.png'),
      'https://commons.wikimedia.org/wiki/Special:FilePath/DNA_Structure%2BKey%2BLabelled.pn_NoBB.png?width=2400',
    );
  });
  test('a Wikipedia article “#/media/File:…” link → the file on Commons', () => {
    assert.ok(
      R('https://en.wikipedia.org/wiki/DNA#/media/File:DNA_Structure%2BKey%2BLabelled.pn_NoBB.png').startsWith(
        'https://commons.wikimedia.org/wiki/Special:FilePath/DNA_Structure',
      ),
    );
  });
  test('a Greek Wikipedia “Αρχείο:” page → the file on that wiki', () => {
    assert.equal(
      R('https://el.wikipedia.org/wiki/%CE%91%CF%81%CF%87%CE%B5%CE%AF%CE%BF:Heart_diagram.svg'),
      'https://el.wikipedia.org/wiki/Special:FilePath/Heart_diagram.svg?width=2400',
    );
  });
  test('a small thumbnail → a 1600 px rendering', () => {
    assert.equal(
      R('https://upload.wikimedia.org/wikipedia/commons/thumb/4/4c/X.png/220px-X.png'),
      'https://upload.wikimedia.org/wikipedia/commons/thumb/4/4c/X.png/1600px-X.png',
    );
  });
  test('an article, other sites and non-urls stay as they are', () => {
    for (const u of ['https://en.wikipedia.org/wiki/DNA', 'https://example.org/a.png', 'not a url']) assert.equal(R(u), u);
  });
  test('Wikimedia files and their previews', () => {
    assert.ok(
      isWikimediaFile('https://commons.wikimedia.org/wiki/Special:FilePath/X.png') && !isWikimediaFile('https://example.org/x.png'),
    );
    assert.equal(
      previewUrl('https://upload.wikimedia.org/wikipedia/commons/4/4c/X.svg'),
      'https://upload.wikimedia.org/wikipedia/commons/thumb/4/4c/X.svg/1280px-X.svg.png',
    );
    assert.equal(previewUrl('https://upload.wikimedia.org/wikipedia/commons/thumb/4/4c/X.png/220px-X.png'), null);
  });
});

describe('pageImage: a page → its main picture', () => {
  test('og:image, relative → absolute', () => {
    assert.equal(pageImage('<meta property="og:image" content="/img/fork.png">', 'https://site.org/a/b'), 'https://site.org/img/fork.png');
  });
  test('a logo in og:image is skipped → the largest picture of the page', () => {
    assert.equal(
      pageImage(
        '<meta property="og:image" content="https://s.org/stumbleupon.png"><img src="/f/diagram.jpg" width="900" height="600"><img src="/f/small.jpg" width="90" height="60">',
        'https://s.org/',
      ),
      'https://s.org/f/diagram.jpg',
    );
  });
  test('twitter:image; image_src; no picture → null', () => {
    assert.equal(pageImage('<meta name="twitter:image" content="https://x.org/t.jpg">', 'https://x.org'), 'https://x.org/t.jpg');
    assert.equal(pageImage('<link rel="image_src" href="/i.png">', 'https://x.org'), 'https://x.org/i.png');
    assert.equal(pageImage('<p>no pictures</p>', 'https://x.org'), null);
  });
});

describe('imageSize: a picture’s size from its first bytes', () => {
  const W = 321,
    H = 123;
  const png = new Uint8Array(32);
  png.set([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    0,
    0,
    0,
    13,
    0x49,
    0x48,
    0x44,
    0x52,
    0,
    0,
    W >> 8,
    W & 255,
    0,
    0,
    H >> 8,
    H & 255,
  ]);
  const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, W & 255, W >> 8, H & 255, H >> 8, 0, 0, 0]);
  const jpeg = new Uint8Array(40);
  jpeg.set([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, H >> 8, H & 255, W >> 8, W & 255]);
  const webp = new Uint8Array(32);
  webp.set([
    0x52,
    0x49,
    0x46,
    0x46,
    0,
    0,
    0,
    0,
    0x57,
    0x45,
    0x42,
    0x50,
    0x56,
    0x50,
    0x38,
    0x58,
    10,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    (W - 1) & 255,
    (W - 1) >> 8,
    0,
    (H - 1) & 255,
    0,
    0,
  ]);
  test('PNG, GIF, JPEG, WebP', () => {
    assert.deepEqual(imageSize(png), { w: W, h: H, mime: 'image/png' });
    assert.deepEqual(imageSize(gif), { w: W, h: H, mime: 'image/gif' });
    assert.deepEqual(imageSize(jpeg), { w: W, h: H, mime: 'image/jpeg' });
    assert.deepEqual(imageSize(webp.buffer), { w: W, h: H, mime: 'image/webp' });
  });
  test('SVG from its viewBox; HTML is not a picture', () => {
    const enc = new TextEncoder();
    assert.deepEqual(imageSize(enc.encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 450"></svg>')), {
      w: 800,
      h: 450,
      mime: 'image/svg+xml',
    });
    assert.equal(imageSize(enc.encode('<html>')), null);
  });
});

test('blockedHost: private and local addresses are never fetched', () => {
  for (const h of [
    'localhost',
    '127.0.0.1',
    '10.0.0.5',
    '192.168.1.1',
    '169.254.169.254',
    '172.16.0.1',
    '100.64.0.1',
    '2130706433',
    '::1',
    '[fd00::1]',
    'intranet',
    'x.internal',
  ])
    assert.ok(blockedHost(h), h);
  for (const h of ['upload.wikimedia.org', '8.8.8.8', 'example.org']) assert.ok(!blockedHost(h), h);
});

describe('the hits of the sources', () => {
  test('Bing tiles: the file, the page, the title as text, the host as credit', () => {
    const html =
      '<a m="{&quot;murl&quot;:&quot;https://pubs.example.edu/f.png&quot;,&quot;purl&quot;:&quot;https://pubs.example.edu/ch5&quot;,&quot;t&quot;:&quot;Fork &lt;b&gt;diagram&lt;/b&gt;&quot;}"></a><a m="{broken}"></a>';
    assert.deepEqual(bingHits(html, 5), [
      {
        url: 'https://pubs.example.edu/f.png',
        page: 'https://pubs.example.edu/ch5',
        title: 'Fork diagram',
        thumb: null,
        source: 'bing',
        license: 'unknown — see the page',
        credit: 'pubs.example.edu',
      },
    ]);
  });
  test('Commons: in search order, licence and artist as text', () => {
    const j = {
      query: {
        pages: {
          b: { index: 2, title: 'File:B.svg', imageinfo: [{ url: 'https://u/b.svg', width: 9, height: 6, extmetadata: {} }] },
          a: {
            index: 1,
            title: 'File:A.png',
            imageinfo: [
              {
                url: 'https://u/a.png',
                thumburl: 'https://u/a-t.png',
                extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' }, Artist: { value: '<a>Someone</a>' } },
              },
            ],
          },
        },
      },
    };
    const hits = commonsHits(j, 5);
    assert.deepEqual(
      hits.map(h => [h.url, h.title, h.license, h.credit]),
      [
        ['https://u/a-t.png', 'A.png', 'CC BY-SA 4.0', 'Someone'],
        ['https://u/b.svg', 'B.svg', 'see the page', ''],
      ],
    );
  });
  test('interleave: best of each first, the same file once, at most n', () => {
    const h = (url: string, source: string): ImageHit => ({ url, source });
    const out = interleave(
      [
        [h('https://a/1.png', 'x'), h('https://a/2.png', 'x')],
        [h('https://a/1.png?w=2', 'y'), h('https://b/2.png', 'y')],
      ],
      3,
    );
    assert.deepEqual(
      out.map(r => r.url),
      ['https://a/1.png', 'https://a/2.png', 'https://b/2.png'],
    );
  });
});
