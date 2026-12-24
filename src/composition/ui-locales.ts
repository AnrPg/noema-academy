/**
 * The interface languages the i18n runtime offers, as the kit's services take them (src/ui/core/services.ts Locales): used by
 * the app's UI root (src/composition/ui-root.ts) and the kit's demo (src/composition/ui-kit-root.ts). Its own module, so the
 * UI root does not bring the demo's code into build/ui.js.
 */
import type { LocaleInfo, Locales } from '../ui/core/services.ts';

/** What the root uses of the i18n runtime (NoemaI18n): its locales and the switch between them. */
export interface I18nRuntimeLocales {
  readonly ready?: Promise<unknown>;
  available(): readonly { readonly tag: string; readonly name: string; readonly dir?: string }[];
  use(tag: string): Promise<string>;
}

/** The interface languages the runtime offers (those switched on), and the switch. */
export function runtimeLocales(rt: () => I18nRuntimeLocales | undefined): Locales {
  return {
    list: (): LocaleInfo[] =>
      (rt()?.available() ?? [{ tag: 'en', name: 'English' }]).map(l => ({
        tag: l.tag,
        name: l.name,
        dir: l.dir === 'rtl' ? 'rtl' : 'ltr',
      })),
    use: tag => rt()?.use(tag) ?? Promise.resolve('en'),
  };
}
