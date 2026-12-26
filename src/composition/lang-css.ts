/**
 * The language courses' sheet (formerly engine/langui.css, which tools/build.py concatenated from engine/lang/*.css and
 * src/ui/screens/languages/css/*.css): the sheets of src/ui/screens/languages/css as text, in the order of their file names
 * (one cascade: lang-css.test.ts checks that every sheet of the folder is here, in that order). build/lang-activities.js puts
 * it into the page once, when a course runtime starts (lang-activities-root.ts langUI), as the old sheet was loaded then.
 */
import css_14_screens from '../ui/screens/languages/css/14_screens.css' with { type: 'text' };
import css_20_cards from '../ui/screens/languages/css/20_cards.css' with { type: 'text' };
import css_36_lanes from '../ui/screens/languages/css/36_lanes.css' with { type: 'text' };
import css_46_notes from '../ui/screens/languages/css/46_notes.css' with { type: 'text' };
import css_70_grammar2 from '../ui/screens/languages/css/70_grammar2.css' with { type: 'text' };
import css_75_vocab2 from '../ui/screens/languages/css/75_vocab2.css' with { type: 'text' };
import css_80_poly from '../ui/screens/languages/css/80_poly.css' with { type: 'text' };
import css_85_prod from '../ui/screens/languages/css/85_prod.css' with { type: 'text' };
import css_90_script from '../ui/screens/languages/css/90_script.css' with { type: 'text' };
import css_95_claude from '../ui/screens/languages/css/95_claude.css' with { type: 'text' };
import css_96_rtl from '../ui/screens/languages/css/96_rtl.css' with { type: 'text' };
import css_97_frame from '../ui/screens/languages/css/97_frame.css' with { type: 'text' };
import css_98_speech from '../ui/screens/languages/css/98_speech.css' with { type: 'text' };
import css_99_qa from '../ui/screens/languages/css/99_qa.css' with { type: 'text' };
import css_lang from '../ui/screens/languages/css/lang.css' with { type: 'text' };

export const LANG_CSS: string = [
  css_14_screens,
  css_20_cards,
  css_36_lanes,
  css_46_notes,
  css_70_grammar2,
  css_75_vocab2,
  css_80_poly,
  css_85_prod,
  css_90_script,
  css_95_claude,
  css_96_rtl,
  css_97_frame,
  css_98_speech,
  css_99_qa,
  css_lang,
].join('');
