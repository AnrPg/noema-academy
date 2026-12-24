/* ---------- the runs (P2: src/adapters/lang-legacy/runs.ts, src/ui/screens/languages/lang-run.ts): what the old files still call ---------- */
/** The ports of the open course's views (the legacy adapter, src/adapters/lang-legacy): the course runtime waits for the piece
    before it draws, so they are there whenever a view or a button asks. The run on screen is runs.ts's (the view "run"). */
const langPorts = () => window.NoemaShell.area5.now().langPorts();
/** Today's session (§7.5) or a node's batch (only): 10_shell.js, 14_screens.js, 20_cards.js, 80_poly.js. */
function runSession(plan, o = {}) { langPorts().runs.session(plan, o); }
/** The word profiles arrive after the start: a word card on screen is drawn again with them. */
function addProfiles(map) { UI.profMap = map; const n = N.addProfiles(UI.C, facadeProfMap(map)); UI.profiles = true; if (n && ['c', 'w', 'node', 'field'].includes(UI.view) && !$('.lx-session')) render(); return n; }
window.NoemaLangUI = { titleOf: id => (UI.id === id && UI.C ? courseTitle() : null), start, render, go, toHash, innerHash, FR, UI, addProfiles, save, foldRemote };
