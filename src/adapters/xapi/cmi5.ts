/**
 * cmi5.xml (cmi5 spec §13, the course structure) of a subject: cmi5Package(course, opts) → { files: { 'cmi5.xml': xml }, aus }.
 * course: a pack ({ id, subject: {title, description, language}, chapters: [{id, title, subtitle, exercises}] } or a built pack.json);
 * opts: { activityBase, launchBase ('https://noema-academy.com/'), granularity ('chapter': one AU per chapter; 'activity': one block
 * per chapter, an AU per sim exercise, one AU for the rest of the chapter), moveOn ('CompletedOrPassed'), masteryScore (0–1), locale }
 */
/* i18n-ignore-start */ // XML and protocol words, not text for learners
import { enc, lang, list, num, or, plain, rec, SITE, str, type Loose } from './common.ts';

export interface Cmi5Options {
  readonly activityBase?: string | undefined;
  readonly launchBase?: string | undefined;
  readonly granularity?: 'chapter' | 'activity' | undefined;
  readonly moveOn?: string | undefined;
  readonly masteryScore?: number | undefined;
  readonly locale?: string | undefined;
}
export interface Cmi5Au {
  readonly id: string;
  readonly chapter: string;
  readonly exercise?: string;
}
export interface Cmi5Package {
  readonly files: { readonly 'cmi5.xml': string };
  readonly aus: Cmi5Au[];
}

const MOVEON = ['Passed', 'Completed', 'CompletedAndPassed', 'CompletedOrPassed', 'NotApplicable'];
// eslint-disable-next-line no-control-regex -- the characters XML 1.0 does not allow are removed
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g;
const xesc = (s: string): string =>
  s.replace(CONTROL, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const ls = (tag: string, l: string, s: string, pad: string): string =>
  `${pad}<${tag}>\n${pad}  <langstring lang="${xesc(l)}">${xesc(s)}</langstring>\n${pad}</${tag}>\n`;

export function cmi5Package(course: unknown, opts: Cmi5Options | null | undefined): Cmi5Package {
  const o = opts ?? {};
  const c0 = rec(course),
    subj = rec(c0?.['subject']) ?? {},
    id = or(c0?.['id'], or(subj['id'], 'pack'));
  const l = lang(o.locale || subj['language']),
    title = or(subj['title'], or(c0?.['title'], id)),
    desc = or(subj['description'], title);
  let base = or(o.activityBase, SITE + '/xapi/' + enc(id) + '/');
  if (!base.endsWith('/')) base += '/';
  const launch = or(o.launchBase, SITE + '/');
  const moveOn = o.moveOn !== undefined && MOVEON.includes(o.moveOn) ? o.moveOn : 'CompletedOrPassed';
  const mastery = num(o.masteryScore) && o.masteryScore >= 0 && o.masteryScore <= 1 ? ` masteryScore="${String(o.masteryScore)}"` : '';
  const url = (ch: string): string => xesc(launch + (launch.includes('?') ? '&' : '?') + 'subject=' + enc(id) + '#/ch/' + enc(ch));
  const chapters = list(c0?.['chapters'])
    .map(rec)
    .filter((c): c is Loose => !!c && typeof c['id'] === 'string');
  const aus: Cmi5Au[] = [];
  const au = (auid: string, t: string, d: string, ch: string, pad: string, ex?: string): string => {
    aus.push({ id: auid, chapter: ch, ...(ex ? { exercise: ex } : {}) });
    return (
      `${pad}<au id="${xesc(auid)}" moveOn="${moveOn}"${mastery} launchMethod="AnyWindow">\n` +
      ls('title', l, t, pad + '  ') +
      ls('description', l, d, pad + '  ') +
      `${pad}  <url>${url(ch)}</url>\n${pad}</au>\n`
    );
  };
  let body = '';
  for (const c of chapters) {
    const cid = c['id'] as string;
    const ct = or(c['title'], cid),
      cd = or(c['subtitle'], or(c['mantra'], ct));
    if (o.granularity !== 'activity') {
      body += au(base + 'au/' + enc(cid), ct, cd, cid, '  ');
      continue;
    }
    const exercises = list(c['exercises']);
    const sims = exercises.map(rec).filter((e): e is Loose => !!e && e['type'] === 'sim' && typeof e['id'] === 'string'),
      rest = exercises.length - sims.length;
    let inner = '';
    for (const e of sims) {
      const eid = str(e['id']) ?? '';
      inner += au(base + 'au/' + enc(eid), plain(e['q']) || eid, plain(e['q']) || eid, cid, '    ', eid);
    }
    if (rest > 0 || !sims.length) inner += au(base + 'au/' + enc(cid), ct, cd, cid, '    ');
    body +=
      `  <block id="${xesc(base + 'block/' + enc(cid))}">\n` +
      ls('title', l, ct, '    ') +
      ls('description', l, cd, '    ') +
      inner +
      '  </block>\n';
  }
  const xml =
    '<?xml version="1.0" encoding="utf-8"?>\n<courseStructure xmlns="https://w3id.org/xapi/profiles/cmi5/v1/CourseStructure.xsd">\n' +
    `  <course id="${xesc(base)}">\n` +
    ls('title', l, title, '    ') +
    ls('description', l, desc, '    ') +
    '  </course>\n' +
    body +
    '</courseStructure>\n';
  return { files: { 'cmi5.xml': xml }, aus };
}
/* i18n-ignore-end */
