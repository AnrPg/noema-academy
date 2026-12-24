/* noema-academy — switches of two pack rules (owner's request, 2026-12-17: "deactivate the rule of mini-games and
   glossary temporarily, just for now … do not delete any code … add guard variables that switch these rules on and off").

   Each rule keeps all its code; its switch only decides whether its errors are errors. Off → every error of that rule is
   reported as a warning, prefixed "[paused]", for every pack: no upload, check, lesson update, make_pack.py or pipeline step is
   refused for it, and the author still sees every issue. The two switches are independent; every other rule stays fully active.

     RULE_SWITCHES.glossary   rule pack.glossary (Q11): glossary.json + ontology.json — a researched card for every term, acronym
                              and symbol with its own drills, the ontology of the field (glossary.ts checkGlossary, the leak
                              checks of the cards' drills, the translated cards, pipeline.py's "glossary" step)
     RULE_SWITCHES.minigames  rules pack.games (a minigame and enough activities in every chapter) and pack.engines (>= 5 kinds of
                              engine, none over 35 %, >= 4 in effect), pipeline.py's "activities" step without activities/

   Both are ON again since 2026-12-20 (owner's request: "toggle-on the rules for ontologies and glossary and any other off
   rule"). To pause one again, set its value below to false and update switches.test.ts, which asserts they are on.
   Docs: CONTENT_SPEC.md Q11, docs/GLOSSARY.md, docs/INTERACTIVE_AUTHORING.md. */

export interface RuleSwitches {
  /** rule pack.glossary (Q11) */
  readonly glossary: boolean;
  /** rules pack.games and pack.engines */
  readonly minigames: boolean;
}

/** THE TWO VALUES TO FLIP: true = the rule is enforced (its errors refuse a pack), false = paused (its errors are warnings) */
export const RULE_SWITCHES: RuleSwitches = {
  // on again since 2026-12-20 at the owner's request (paused 2026-12-17 to 2026-12-20)
  glossary: true,
  // on again since 2026-12-20 at the owner's request (paused 2026-12-17 to 2026-12-20)
  minigames: true,
};

/** The switches as the checks read them: RULE_SWITCHES (the rules' own unit tests turn them on for themselves; the Node tools
    take an override from NOEMA_RULE_SWITCHES, for the Python tests). */
export const ruleGate: { glossary: boolean; minigames: boolean } = { ...RULE_SWITCHES };

/** the mark of an error of a paused rule, reported as a warning */
export const PAUSED = '[paused] ';

/** where an error of a rule goes: E when its switch is on, else W with the [paused] mark */
export function pausable(on: boolean, E: string[], W: string[]): (msg: string, hard: boolean) => void {
  return (msg, hard) => {
    if (hard && on) E.push(msg);
    else W.push(hard ? PAUSED + msg : msg);
  };
}
