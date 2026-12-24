/* The activity protocol's checks (ACTP: check, out, size, LIM) of the app's activity core, src/features/activities/domain/protocol.ts,
   for the suites: page() is a script that defines `var ACTP` in a stub host page (the skill's harness gets it from noema-core.js,
   NoemaCore.activityProtocol); load() is the object itself for a Node suite. Built from the TypeScript with esbuild. */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..');
let src = null;
function page() {
  if (src == null) {
    const esbuild = require('esbuild');
    src = esbuild.buildSync({ entryPoints: [path.join(ROOT, 'src', 'features', 'activities', 'domain', 'protocol.ts')], bundle: true, format: 'iife', globalName: '__noemaActp', write: false, target: 'es2020' })
      .outputFiles[0].text + '\nvar ACTP = __noemaActp.ACTIVITY_PROTOCOL;\n';
  }
  return src;
}
const load = () => require('vm').runInNewContext(page() + '; ACTP', { JSON, Object, Array, Number, String, Math });
/** the app's stylesheet of an activity (the activity core and the runtimes it hosts) */
const css = () => require('fs').readFileSync(path.join(ROOT, 'src', 'features', 'activities', 'ui', 'activities.css'), 'utf8');
module.exports = { page, load, css };
