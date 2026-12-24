/* ---------- P5 — the grammar lane (docs/LANGUAGES.md §6.3, §6.4, §7.3, §7.5, §8) — P2: the feasibility light, the 📐 lane (home and
   #/grammar/<lang>), practice blocks and the session's grammar step are src/adapters/lang-legacy/grammar.ts and runs.ts
   (lang-gram.ts, lang-run.ts); the grammar exercises are noema-lang-ex (exercises.ts, lang-ex.ts). What stays here, the old
   files and rt still call it: the lane on the home (10_shell.js) and toast (rt: speech.ts). ---------- */
function toast(msg) { document.querySelector('.lx-toast')?.remove(); const t = h('div', { class: 'lx-toast', role: 'status' }, msg); document.body.append(t); setTimeout(() => t.remove(), 3500); }

/** On the home: per language, what the open lessons teach and what can be practised now (lang-gram.ts noema-lang-glane). */
function grammarLaneHome() { const e = screenEl('noema-lang-glane', { port: langPorts().grammar }); e.classList.add('lx-glane'); return e; }
