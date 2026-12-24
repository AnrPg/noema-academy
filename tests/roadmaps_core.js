/* NoemaCore for the node suites that run Roadmap code in a vm: the Roadmaps domain, the bridges' lookup, the Roadmap builder
   (window.NoemaCurriculum) and the Roadmaps' services (jobs, sharing, import, From your sources — typed code in
   src/features/roadmaps/application) from build/roadmaps-node.cjs (npm run build), and the I18n port's locale and chain from
   the suite's NoemaI18n stub when it has one (also NoemaCore.i18nRuntime, as the app hands it) — as the app (window.NoemaCore, window.NoemaCurJobs…) and the connector hand them. */
const path = require('path');
const core = require(path.join(__dirname, '..', 'build', 'roadmaps-node.cjs'));

/** Give a vm context (its window and itself) NoemaCore, NoemaCurriculum and the services' names. */
module.exports = function withCore(ctx) {
  const w = ctx.window || ctx, I = w.NoemaI18n;
  const chain = t => [...new Set([t, ...(t.includes('-') ? [t.split('-')[0]] : []), 'en'])];
  const i18n = I ? { locale: () => (typeof I.locale === 'function' ? I.locale() : I.locale), chain: t => (I.chain ? I.chain(t ?? i18n.locale()) : chain(t ?? i18n.locale())) } : undefined;
  const curriculum = core.curriculumFor(w), s = core.servicesFor(w, curriculum);
  const NoemaCore = { roadmaps: { ...core.roadmaps, curriculum, jobs: s.jobs, share: s.share, import: s.import, sourcePlan: s.sourcePlan }, bridges: core.bridges, ...(i18n ? { i18n, i18nRuntime: I } : {}) };
  const names = { NoemaCore, NoemaCurriculum: curriculum, NoemaCurJobs: s.jobs, NoemaCurShare: s.share, NoemaCurImport: s.import, NoemaSourcePlan: s.sourcePlan };
  Object.assign(w, names);
  if (ctx !== w) Object.assign(ctx, names);
  return ctx;
};
