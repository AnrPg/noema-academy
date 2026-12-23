/**
 * A language course as a folder (docs/LANGUAGES.md §4.1: course.json, core/…, lang/<code>/…), read-only, as the
 * validator reads it. The caller hands one in: the Node tools read the disk (src/composition/noema-tools.ts), a test or a
 * server can hand files it holds. Paths are joined with "/"; a path may lead out of the course (../_phenomena,
 * ../<peer course>), as the folders next to a course hold the shared typology, the catalogues and the other courses.
 */
export interface CourseTree {
  /** the text of a file (UTF-8); null when nothing is there; throws when it cannot be read */
  read(path: string): string | null;
  isFile(path: string): boolean;
  isDir(path: string): boolean;
  /** the names in a directory (any order), [] when it is not one */
  list(path: string): string[];
  /** the absolute, normalized path (to compare two paths and to name a folder's parent) */
  abs(path: string): string;
}

export const join = (...parts: string[]): string =>
  parts
    .filter(p => p !== '')
    .map((p, i) => (i === 0 ? p.replace(/\/+$/, '') : p.replace(/^\/+|\/+$/g, '')))
    .join('/');
export const dirname = (p: string): string => {
  const q = p.replace(/\/+$/, '');
  const i = q.lastIndexOf('/');
  return i > 0 ? q.slice(0, i) : i === 0 ? '/' : '.';
};
export const basename = (p: string): string => {
  const q = p.replace(/\/+$/, '');
  return q.slice(q.lastIndexOf('/') + 1);
};
export const exists = (t: CourseTree, p: string): boolean => t.isFile(p) || t.isDir(p);
/** JSON of a file, or null when it is missing (a broken file throws) */
export function readJson(t: CourseTree, p: string): unknown {
  const raw = t.read(p);
  return raw === null ? null : (JSON.parse(raw) as unknown);
}
