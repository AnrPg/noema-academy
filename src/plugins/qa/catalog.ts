/**
 * The catalogue of quality-assurance templates (plan U1-QA, docs/adr/106): each template is a plugin of kind `export` in
 * a registry of the microkernel (src/plugins/registry.ts) — first-party, providing `qa-template:<id>`, asking for
 * `read:report`, with the locales of its own words — loaded when first needed and checked when loaded
 * (checkQaTemplate). A template that fails its manifest's check, is registered twice, does not load, or fails its own
 * check is not offered; `failures` says which and why. The first-party templates: ESG 2015 (the generic one) and HAHE's
 * for an undergraduate programme in operation; a deployment adds its own by passing more plugins.
 */
import { checkQaTemplate, type QaTemplate } from '../../contracts/qa-exports.ts';
import type { QaTemplateCatalog, QaTemplateFailure } from '../../ports/qa-templates.ts';
import type { Plugin, PluginId, PluginManifest } from '../manifest.ts';
import { createPluginRegistry } from '../registry.ts';

/** the locales the first-party templates bring their words in */
const LOCALES = ['en', 'el', 'ru', 'de', 'fr'];

/** A template's plugin: its manifest (kind export, provides qa-template:<id>, read:report) and its lazy code. */
export function qaTemplatePlugin(
  id: PluginId,
  version: string,
  entry: () => Promise<QaTemplate>,
  locales: readonly string[] = LOCALES,
): Plugin<QaTemplate> {
  const manifest: PluginManifest = {
    id,
    kind: 'export',
    version,
    needs: [],
    provides: [`qa-template:${id}`],
    locales,
    permissions: ['read:report'],
    origin: 'first-party',
    sandbox: 'none',
  };
  return { manifest, entry };
}

/** The first-party templates. */
export const QA_TEMPLATE_PLUGINS: readonly Plugin<QaTemplate>[] = [
  qaTemplatePlugin('esg-2015@1', '1.0.0', async () => (await import('./esg-2015.ts')).ESG_2015),
  qaTemplatePlugin('hahe-programme@1', '1.0.0', async () => (await import('./hahe-programme.ts')).HAHE_PROGRAMME),
];

/** The catalogue over the first-party templates and `extra` ones (registered after them: an id is taken once). */
export function qaTemplateCatalog(extra: readonly Plugin<QaTemplate>[] = []): QaTemplateCatalog {
  const registry = createPluginRegistry<QaTemplate>();
  const failed: QaTemplateFailure[] = [];
  for (const p of [...QA_TEMPLATE_PLUGINS, ...extra]) {
    const r = registry.register(p);
    if (!r.ok) failed.push({ id: r.error.id, code: r.error.code, problems: [] });
  }
  const checked = new Map<string, QaTemplate | null>();
  const load = async (id: string): Promise<QaTemplate | null> => {
    if (checked.has(id)) return checked.get(id) ?? null;
    const m = registry.manifest(id);
    if (!m || m.kind !== 'export' || !m.provides.includes(`qa-template:${id}`)) return null;
    const r = await registry.load(id);
    let out: QaTemplate | null = null;
    if (!r.ok) failed.push({ id, code: r.error.code, problems: [] });
    else {
      const problems = checkQaTemplate(r.value);
      // the template is the plugin it comes in: the same id and version
      if (r.value.id !== id) problems.push({ path: 'id', problem: 'id' });
      if (r.value.version !== m.version) problems.push({ path: 'version', problem: 'version' });
      if (problems.length) failed.push({ id, code: 'invalid-template', problems });
      else out = r.value;
    }
    checked.set(id, out);
    return out;
  };
  const ids = (): string[] =>
    registry
      .manifests('export')
      .filter(m => m.provides.includes(`qa-template:${m.id}`))
      .map(m => m.id)
      .sort();
  return {
    async list() {
      const all = await Promise.all(ids().map(load));
      return all.filter((t): t is QaTemplate => t !== null);
    },
    get: async id => (ids().includes(id) ? load(id) : null),
    async failures() {
      await Promise.all(ids().map(load));
      return [...failed].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    },
  };
}
