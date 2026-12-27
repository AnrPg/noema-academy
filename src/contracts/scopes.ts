/**
 * The scopes a token carries when it names none (docs/adr/024): a signed-in person's, and a service_role key's. Shared by
 * the API's composition and the worker, which acts as a person for the sweeps it runs (phase-5 review 2 S1-R2-15: the
 * worker no longer loads the API's whole composition for them).
 */
/** What a signed-in person may do when the token names no scopes: their own learning, settings and the registry. */
export const PERSON_SCOPES: readonly string[] = Object.freeze([
  'ops:read',
  'jobs:read',
  // a person cancels their own jobs (jobs.cancel decides whose: S1-06)
  'jobs:write',
  'platform:read',
  'platform:write',
  'learn:*',
  'agents:*',
  'org:read',
  'org:write',
  'iam:read',
  'iam:write',
  'audit:read',
  'audit:write',
  'enrol:read',
  'enrol:write',
  'class:read',
  'class:write',
  'comm:read',
  'comm:write',
  'hooks:read',
  'hooks:write',
  'assign:read',
  'assign:write',
  'tutor:read',
  'tutor:write',
  'grade:read',
  'grade:write',
  // graduation rules, the degree audit and transcripts (docs/adr/101, 102): the operations decide whose
  'cred:read',
  'cred:write',
  'report:read',
  // a learner's own portfolio and the staff's comments on it (docs/adr/091): the operations decide whose
  'report:write',
  // lesson planning: a teacher's own predictions (docs/adr/064), reteaching lessons
  'plan:read',
  'plan:write',
  'library:read',
  // the institution's library: items, versions and their approval, using them in a class (docs/adr/084)
  'library:write',
  // the pedagogy catalogue: read it and propose corrections (importing a release is pedagogy:import, a service's only)
  'pedagogy:read',
  'pedagogy:write',
  // teacher development: a person's own rehearsals, runs, diagnoses and suggestions (docs/adr/062, 063)
  'tdev:read',
  'tdev:write',
  // the server runner: a person's own programs in the languages the browser cannot run (docs/adr/072)
  'code:write',
  // a school's roster sources and imports (docs/adr/079): the operations let only the tenant's managers through
  'integ:read',
  'integ:write',
  // a school's exams (docs/adr/087): the operations let only an exam's staff change them, and people only
  'assess:read',
  'assess:write',
]);
/** a service_role token: everything */
export const SERVICE_SCOPES: readonly string[] = Object.freeze(['*']);
