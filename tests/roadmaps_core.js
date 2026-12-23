/* NoemaCore for the node suites that run the older Roadmap files (engine/curriculum.js …) in a vm: the Roadmaps domain, the
   bridges' lookup and the Roadmaps' services (jobs, sharing, import, From your sources — src/features/roadmaps/application)
   from build/roadmaps-node.cjs (npm run build), and the I18n port's locale and chain from the suite's NoemaI18n stub when it
   has one — as the app (window.NoemaCore, window.NoemaCurJobs…) and the connector hand them. */
const path = require('path');
const core = require(path.join(__dirname, '..', 'build', 'roadmaps-node.cjs'));

/** Give a vm context (its window and itself) NoemaCore. */
module.exports = function withCore(ctx) {
  const w = ctx.window || ctx, I = w.NoemaI18n;
  const chain = t => [...new Set([t, ...(t.includes('-') ? [t.split('-')[0]] : []), 'en'])];
  const i18n = I ? { locale: () => (typeof I.locale === 'function' ? I.locale() : I.locale), chain: t => (I.chain ? I.chain(t ?? i18n.locale()) : chain(t ?? i18n.locale())) } : undefined;
  const s = core.servicesFor(w);
  const NoemaCore = { roadmaps: { ...core.roadmaps, jobs: s.jobs, share: s.share, import: s.import, sourcePlan: s.sourcePlan }, bridges: core.bridges, ...(i18n ? { i18n } : {}) };
  const names = { NoemaCore, NoemaCurJobs: s.jobs, NoemaCurShare: s.share, NoemaCurImport: s.import, NoemaSourcePlan: s.sourcePlan };
  Object.assign(w, names);
  if (ctx !== w) Object.assign(ctx, names);
  return ctx;
};
