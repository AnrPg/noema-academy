# ADR 100 · CASE 1.1 frameworks into learning outcomes

* **Status:** accepted (2026-12-26); plan task U1-PROG of phase 5 (docs/plan/INSTITUTIONS_PLAN.md, code Β7: "the import
  of CASE 1.1 frameworks into LearningOutcome"); the owner's decisions that hold for every phase (no knowledge graph: an
  imported framework is a list of outcomes with maps, as PD2-PLAN keeps them; an AI's output needs a person's approval:
  nothing here is an AI's).
* **Standard:** 1EdTech Competencies and Academic Standards Exchange (CASE) Service Version 1.1, Final Release; its
  information model (CFPackage = CFDocument, CFItems, CFAssociations; the association types including `isChildOf`,
  `isPeerOf`, `isPartOf`, `exactMatchOf`, `precedes`, `isRelatedTo`, `replacedBy`, `exemplar`, `hasSkillLevel` and,
  new in 1.1, `isTranslationOf`), as published at
  https://www.imsglobal.org/sites/default/files/spec/case/v1p1/information_model/caseservicev1p1_infomodelv1p0.html and
  https://standards.1edtech.org/case/specifications/standards/v1p1/im (read 2026-12-26).
* **See:** ADR 021 (interoperability behind anti-corruption layers), 029 (body limits), 060 (PD2-PLAN: outcomes,
  frameworks and outcome maps), 099 (the rest of U1-PROG).

## Decision

- plan.import_case_framework takes a CFPackage as its JSON binding gives it (`{ CFDocument, CFItems, CFAssociations }`)
  and imports it as plan.import_framework imports a framework (ADR 060): one framework of learning outcomes, once per name
  and version, by a manager of the tenant, behind the switch `plan`. Its input is bulk data (up to 2000 CFItems and
  10 000 CFAssociations): it is in `BULK_BODY_OPERATIONS` and takes the bulk body limits of ADR 029.
- The anti-corruption layer is `src/features/planning/domain/outcomes/case.ts`: it reads the package (the required
  fields of CFDocument, CFItem and CFAssociation; anything else is ignored), and says where a package is wrong
  (`case_invalid` with a JSON path). The framework's name is the document's title; its version the document's `version`
  made one of ours, else the day of its `lastChangeDateTime`; its source the `officialSourceURL`, else the `uri`. Each
  CFItem becomes an outcome: its `fullStatement` the text, its `humanCodingScheme` the code where that fits our codes and
  is once in the package, else its identifier, else a code made from the identifier's hash; its language where it is
  one of the app's.
- The CASE identifiers are kept (`inst.case_links`, `CaseLinkStore`): the document, each item with its outcome and its
  parent (the destination of its `isChildOf`), each association with its type, origin and destination. Kept per
  framework; a framework's outcomes never change.
- Re-import is idempotent, keyed by the CASE identifiers: a package whose document identifier was imported before and
  whose content (the framework, the item and association identifiers, the associations) hashes the same answers
  `unchanged` with the framework it became, and emits nothing new (the same event id). Other content under a version kept
  is refused (`version_taken`); a new version of the document is a new framework, as with plan.import_framework.
- Associations that align two outcomes (`exactMatchOf`, `isRelatedTo`, `isPeerOf`, `isPartOf`, `isTranslationOf`,
  `replacedBy`) become outcome maps of kind `outcome` (ADR 060) where both ends are outcomes: of this package, or an item
  with that identifier in an earlier framework of the tenant (the newest). The hierarchy (`isChildOf`) is kept as the
  item's parent; `precedes`, `exemplar`, `hasSkillLevel` are kept as links only. No graph is built of them.
- The event is FrameworkImported (with `standard: case-1.1` in its data), audited as the import.
- The CASE REST service (the provider's endpoints, OAuth 2) is not implemented: the import takes a package a manager
  fetched or exported. Serving CASE is not asked for.

## Consequences

- PD2-PLAN's outcomes, maps and lesson plans work on a CASE framework as on any other; U1-GRAD and the screens of UI-5 can
  show an outcome's CASE identifier and parent through `CaseLinkStore`.
- A tenant that updates a CASE framework imports its new version; the old one stays, with its maps and plans.
