/** The app's design tokens as an activity gets them in init and theme (docs/INTERACTIVE.md §8.2): the page's CSS custom
    properties now, light or dark, reduced motion, the text's scale and direction. */
/* i18n-ignore-start */ // token names, not text
const TOKENS = [
  'bg',
  'bg2',
  'card',
  'ink',
  'ink2',
  'ink3',
  'line',
  'ok',
  'ok-bg',
  'bad',
  'bad-bg',
  'warn',
  'warn-bg',
  'info',
  'info-bg',
  'c',
  'c-bg',
  'font',
  'mono',
  'r',
  'r-sm',
];

export function pageTheme(): Readonly<Record<string, unknown>> {
  const cs = getComputedStyle(document.documentElement),
    tokens: Record<string, string> = {};
  for (const k of TOKENS) {
    const v = cs.getPropertyValue('--' + k).trim();
    if (v && v.length < 200) tokens[k] = v;
  }
  const m = (cs.backgroundColor || '').match(/\d+(\.\d+)?/g);
  const lum = m ? (0.2126 * Number(m[0]) + 0.7152 * Number(m[1]) + 0.0722 * Number(m[2])) / 255 : 1;
  return {
    tokens,
    scheme: lum < 0.5 ? 'dark' : 'light',
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    textScale: parseFloat(cs.fontSize) / 16 || 1,
    dir: document.documentElement.dir || 'ltr',
  };
}
/* i18n-ignore-end */
