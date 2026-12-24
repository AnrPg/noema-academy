/**
 * The language the AI writes to the learner in (docs/i18n.md §1 and approach 6). One rule for every AI feature: the
 * learner's choice for the AI conversations (a:settings.chatLang) when set, else the UI language. Course and Roadmap
 * content keep their own language; only what the AI says TO the learner follows this. The words are for the prompts.
 */
/* i18n-ignore-start */ // English words for the prompts
const baseOf = (code: string | null | undefined): string => ((code || 'en').split('-')[0] ?? 'en').toLowerCase();

/** How to address the learner (docs/i18n.md §2 Address). */
const ADDRESS: Readonly<Record<string, string>> = {
  el: 'the informal singular (εσύ)',
  ru: 'the informal singular (ты)',
  fr: 'the informal singular (tu)',
  de: 'the informal singular (du)',
  it: 'the informal singular (tu)',
  es: 'the informal singular (tú)',
  pt: 'the informal singular (tu, European Portuguese)',
  sq: 'the informal singular (ti)',
  tr: 'the informal singular (sen)',
  hi: 'the respectful आप',
  ja: 'the polite です/ます style',
  zh: '你',
  ar: 'Modern Standard Arabic and the second person (أنت), with gender-neutral phrasing where possible',
};

const displayName = (inLang: string, tag: string): string => {
  try {
    return new Intl.DisplayNames([inLang], { type: 'language' }).of(tag) ?? '';
  } catch {
    return ''; // a tag Intl does not know: the caller keeps the code
  }
};

/** A language as a prompt names it: its English name with its endonym, e.g. "Greek (Ελληνικά)"; "English". */
export function langLabel(code: string | null | undefined): string {
  const c = code || 'en',
    b = baseOf(c);
  if (b === 'en') return 'English';
  const tag = b === 'ar' ? 'ar' : c; // ar-EG: the UI speaks Modern Standard Arabic, not "Egyptian Arabic"
  const en = displayName('en', tag) || c,
    endo = displayName(tag, tag);
  return endo && endo !== en ? `${en} (${endo})` : en;
}

export interface ReplyLang {
  readonly code: string;
  /** true: no choice was made (the UI language) */
  readonly auto: boolean;
  readonly name: string;
  readonly address: string;
}

/** The reply language from the learner's choice ('' = automatic) and the UI language. */
export function replyLanguage(pref: string | null | undefined, uiLocale: string | null | undefined): ReplyLang {
  const set = pref || '',
    ui = uiLocale || 'en',
    code = set || (/^(en-XA|ar-XB)$/.test(ui) ? 'en' : ui);
  return { code, auto: !set, name: langLabel(code), address: ADDRESS[baseOf(code)] ?? '' };
}

export const sameLang = (a: string | null | undefined, b: string | null | undefined): boolean => baseOf(a) === baseOf(b);
const addressText = (r: ReplyLang): string => (r.address ? ` Address the learner with ${r.address}.` : '');

/** The LANGUAGE rule of a conversation's instructions ('' for an English learner of English material: the default). */
export function chatRule(r: ReplyLang, content = 'en'): string {
  const heads =
    baseOf(r.code) === 'en'
      ? ''
      : ` Write the bold headings your instructions ask for (✅ Answer, 📌 Lesson, 🎓 What you learned, Score …) in ${r.name} too, keeping their emoji.`;
  if (sameLang(r.code, content))
    return baseOf(content) !== 'en' || !r.auto
      ? `LANGUAGE: reply in ${langLabel(content)} (the language of the course material) unless the learner writes in another language.${heads}${addressText(r)}`
      : '';
  return `LANGUAGE: always write to the learner in ${r.name}, although the course material and the notes below are in ${langLabel(content)}. Explain in ${r.name}; when you quote the material, keep the quotation in its own language and add a translation; keep code, formulas and proper names as they are, and give a key technical term in its original form in parentheses the first time it appears (the learner meets it that way in the material).${heads}${addressText(r)} ${r.auto ? 'If the learner writes in another language or asks for one, use that one.' : 'If the learner explicitly asks for another language, use that one.'}`;
}

/** For JSON answers shown to the learner (grading, feedback, questions): " Write <what> in <language>." ('' for English material and an English learner). */
export function fieldsRule(r: ReplyLang, content = 'en', what = 'every text for the learner'): string {
  if (baseOf(r.code) === 'en' && baseOf(content) === 'en') return '';
  return ` Write ${what} in ${r.name}${sameLang(r.code, content) ? '' : `; give the material's key terms in their original ${langLabel(content)} form in parentheses where it helps`}.${addressText(r)}`;
}
/* i18n-ignore-end */
