/**
 * The anti-corruption layer of CASE 1.1 (1EdTech Competencies and Academic Standards Exchange, Service Version 1.1,
 * Final Release; docs/adr/094, docs/adr/021): a CFPackage — its CFDocument, CFItems and CFAssociations, as the JSON
 * binding gives them — read and checked, and translated into a framework of learning outcomes (docs/adr/060). Pure.
 *
 *  · CFDocument → the framework: its title is the name, its `version` the version (else the day of its
 *    lastChangeDateTime), its officialSourceURL (else its uri) the source.
 *  · CFItem → an outcome: fullStatement is the text, humanCodingScheme the code when it is a code of ours and unique in
 *    the package (else the item's identifier), its language when the app has it.
 *  · CFAssociation → kept with its type; `isChildOf` gives an item its parent; the types that align two statements
 *    (exactMatchOf, isRelatedTo, isPeerOf, isPartOf, isTranslationOf, replacedBy) become outcome-to-outcome maps where
 *    both ends are outcomes of the tenant (docs/adr/060 plan.map_outcome); the others (precedes, exemplar,
 *    hasSkillLevel, extensions) are kept only.
 *  · Everything is keyed by the CASE identifiers, so the same package again is recognised (its content hash), and the
 *    items of a newer version are the same items as before (their identifiers).
 */
import { sha256Hex } from '../../../../kernel/bytes.ts';
import {
  FRAMEWORK_VERSION_PATTERN,
  MAX_FRAMEWORK_NAME,
  MAX_FRAMEWORK_OUTCOMES,
  MAX_OUTCOME_TEXT,
  OUTCOME_CODE_PATTERN,
} from '../../../../contracts/planning.ts';
import { PEDAGOGY_LANGS } from '../../../../contracts/pedagogy.ts';
import { canonicalJson } from '../../../pedagogy/domain/catalog.ts';
import { frameworkHash, type FrameworkInput, type FrameworkOutcomeInput } from '../lesson/outcomes.ts';

/** the association types that say two statements mean the same, or one part of, or a translation of the other */
export const ALIGNING_TYPES: readonly string[] = ['exactMatchOf', 'isRelatedTo', 'isPeerOf', 'isPartOf', 'isTranslationOf', 'replacedBy'];
export const MAX_CASE_ASSOCIATIONS = 10_000;
const MAX_ID = 200;

export interface CaseDocument {
  readonly identifier: string;
  readonly title: string;
  readonly lastChangeDateTime: string;
}
export interface CaseItem {
  readonly identifier: string;
  readonly code: string;
  readonly type: string | null;
  readonly lastChangeDateTime: string;
}
export interface CaseAssociation {
  readonly identifier: string;
  readonly type: string;
  readonly origin: string;
  readonly destination: string;
  readonly lastChangeDateTime: string;
}
export interface CaseImport {
  readonly document: CaseDocument;
  readonly items: readonly CaseItem[];
  readonly associations: readonly CaseAssociation[];
  /** the framework the package becomes */
  readonly framework: FrameworkInput;
  /** sha256 of the framework and its associations: the same package again changes nothing */
  readonly hash: string;
}

export type CaseRead =
  { readonly ok: true; readonly value: CaseImport } | { readonly ok: false; readonly path: string; readonly message: string };

class Bad extends Error {
  readonly path: string;
  constructor(path: string, message: string) {
    super(message);
    this.path = path;
  }
}
const obj = (v: unknown, path: string): Record<string, unknown> => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Bad(path, 'an object');
  return v as Record<string, unknown>;
};
const str = (o: Record<string, unknown>, k: string, path: string, max: number): string => {
  const v = o[k];
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new Bad(`${path}/${k}`, `a text of 1 to ${String(max)} characters`);
  return v.trim();
};
const optStr = (o: Record<string, unknown>, k: string): string | null => {
  const v = o[k];
  return typeof v === 'string' && v.trim() ? v.trim() : null;
};
/** a LinkGenURI's identifier (originNodeURI, destinationNodeURI) */
const linkId = (o: Record<string, unknown>, k: string, path: string): string =>
  str(obj(o[k], `${path}/${k}`), 'identifier', `${path}/${k}`, MAX_ID);

/** the framework's version: the document's own when it is one of ours, else made one of ours, else the day it changed */
export function versionOf(version: string | null, lastChange: string): string {
  const re = new RegExp(FRAMEWORK_VERSION_PATTERN);
  if (version !== null) {
    if (re.test(version)) return version;
    const made = version
      .replace(/[^A-Za-z0-9_.-]+/g, '-')
      .replace(/^[^A-Za-z0-9]+/, '')
      .slice(0, 32);
    if (re.test(made)) return made;
  }
  const day = /^\d{4}-\d{2}-\d{2}/.exec(lastChange)?.[0];
  return day ?? 'case';
}

/** Read a CFPackage (as the JSON binding of CASE 1.1 gives it) into a framework of outcomes, or say what is wrong where. */
export function readCasePackage(input: unknown): CaseRead {
  try {
    const pkg = obj(input, '');
    const doc = obj(pkg['CFDocument'], '/CFDocument');
    const document: CaseDocument = {
      identifier: str(doc, 'identifier', '/CFDocument', MAX_ID),
      title: str(doc, 'title', '/CFDocument', 10_000).slice(0, MAX_FRAMEWORK_NAME).trim(),
      lastChangeDateTime: str(doc, 'lastChangeDateTime', '/CFDocument', 40),
    };
    const rawItems = pkg['CFItems'] ?? [];
    if (!Array.isArray(rawItems) || !rawItems.length) throw new Bad('/CFItems', 'at least one CFItem');
    if (rawItems.length > MAX_FRAMEWORK_OUTCOMES) throw new Bad('/CFItems', `at most ${String(MAX_FRAMEWORK_OUTCOMES)} CFItems`);
    const codeRe = new RegExp(OUTCOME_CODE_PATTERN);
    const parsed = rawItems.map((x, i) => {
      const p = `/CFItems/${String(i)}`;
      const o = obj(x, p);
      return {
        identifier: str(o, 'identifier', p, MAX_ID),
        text: str(o, 'fullStatement', p, MAX_OUTCOME_TEXT),
        human: optStr(o, 'humanCodingScheme'),
        type: optStr(o, 'CFItemType'),
        lang: optStr(o, 'language'),
        lastChangeDateTime: str(o, 'lastChangeDateTime', p, 40),
      };
    });
    const ids = new Set<string>();
    for (const [i, it] of parsed.entries()) {
      if (ids.has(it.identifier) || it.identifier === document.identifier)
        throw new Bad(`/CFItems/${String(i)}/identifier`, 'an identifier once in the package');
      ids.add(it.identifier);
    }
    // a human code is ours when it fits our codes and no other item of the package has it; else the identifier
    const humans = new Map<string, number>();
    for (const it of parsed) if (it.human !== null) humans.set(it.human, (humans.get(it.human) ?? 0) + 1);
    const items: CaseItem[] = [];
    const outcomes: FrameworkOutcomeInput[] = [];
    const taken = new Set<string>();
    for (const it of parsed) {
      let code = it.human !== null && codeRe.test(it.human) && humans.get(it.human) === 1 ? it.human : it.identifier;
      if (!codeRe.test(code) || taken.has(code)) code = `case-${sha256Hex(it.identifier).slice(0, 24)}`;
      taken.add(code);
      const lang = it.lang?.toLowerCase().split(/[-_]/)[0] ?? null;
      items.push({ identifier: it.identifier, code, type: it.type, lastChangeDateTime: it.lastChangeDateTime });
      outcomes.push({ code, text: it.text, ...(lang && (PEDAGOGY_LANGS as readonly string[]).includes(lang) ? { lang } : {}) });
    }
    const rawAssoc = pkg['CFAssociations'] ?? [];
    if (!Array.isArray(rawAssoc)) throw new Bad('/CFAssociations', 'a list');
    if (rawAssoc.length > MAX_CASE_ASSOCIATIONS)
      throw new Bad('/CFAssociations', `at most ${String(MAX_CASE_ASSOCIATIONS)} CFAssociations`);
    const associations: CaseAssociation[] = rawAssoc.map((x, i) => {
      const p = `/CFAssociations/${String(i)}`;
      const o = obj(x, p);
      return {
        identifier: str(o, 'identifier', p, MAX_ID),
        type: str(o, 'associationType', p, MAX_ID),
        origin: linkId(o, 'originNodeURI', p),
        destination: linkId(o, 'destinationNodeURI', p),
        lastChangeDateTime: str(o, 'lastChangeDateTime', p, 40),
      };
    });
    const seen = new Set<string>([document.identifier, ...ids]);
    for (const [i, a] of associations.entries()) {
      if (seen.has(a.identifier)) throw new Bad(`/CFAssociations/${String(i)}/identifier`, 'an identifier once in the package');
      seen.add(a.identifier);
    }
    const source = optStr(doc, 'officialSourceURL') ?? optStr(doc, 'uri');
    const framework: FrameworkInput = {
      name: document.title,
      version: versionOf(optStr(doc, 'version'), document.lastChangeDateTime),
      ...(source !== null ? { source: source.slice(0, 500) } : {}),
      outcomes,
    };
    const hash = sha256Hex(
      canonicalJson({
        framework: frameworkHash(framework),
        document: document.identifier,
        items: [...items].sort((a, b) => (a.identifier < b.identifier ? -1 : 1)),
        associations: [...associations].sort((a, b) => (a.identifier < b.identifier ? -1 : 1)),
      }),
    );
    return { ok: true, value: { document, items, associations, framework, hash } };
  } catch (e) {
    if (e instanceof Bad) return { ok: false, path: e.path || '/', message: `${e.path || '/'}: ${e.message}` };
    throw e;
  }
}

/** Each item's parent in the package (isChildOf: the origin is the child, the destination its parent). */
export function parentsOf(c: CaseImport): Map<string, string> {
  const items = new Set(c.items.map(i => i.identifier));
  const out = new Map<string, string>();
  for (const a of c.associations) if (a.type === 'isChildOf' && items.has(a.origin) && !out.has(a.origin)) out.set(a.origin, a.destination);
  return out;
}
