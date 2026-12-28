# Where everything went: the new frame, control by control

The redesign (the frame (src/composition/shell/host.ts, src/ui/screens/shell), src/ui/screens/shell/css, the study area's pages in src/features/study/ui) keeps every function of the
older screens. The ones you use every day stay on the page. The rest move into a **⋮** menu (top right), a **▾** menu next
to the button they belong to, or appear only where they are needed. This file maps each of the 528 controls of the older
screens (the survey ids in the left column: T = top bar, H = subject home, C = chapter, S = section, …) to its new home.
Dialogs whose inside did not change are one row ("unchanged; opened from …").

With `shell: false` in `config.js` the older screens are still there (classic top bar, subject picker at start) until a subject
or a language course opens, which always opens in the frame; the older test suites run that way. `tests/shell.js` checks the new homes.

## The frame
| Place | What is there |
|---|---|
| **Tabs** (bottom on phones, a rail on the left from 760 px) | Today · Knowledge · Languages (only if chosen) · Discover · Progress |
| **Tabs, all of them** (src/composition/shell/host.ts `tabsList`, in this order) | Today · Knowledge (not for a learner of languages only) · Languages (only if chosen) · Discover · Vault · People (a cloud account with the community) · Workshop (only for the learners it makes sense for: "Code workshop" below) · Institutions (only where the site switches the area on, docs/adr/054) · Progress. With every one on there are nine: on a 320 px phone each tab is then about 35 px wide |
| **Top bar** | ← back · crumbs (where you are; tap a crumb to go there) · the page's own buttons · **⋮** · 🔎 search (also `/`, Ctrl K; the page `#/search`, docs/SEARCH.md) · 🔖 bookmarks (the page `#/bookmarks`, docs/BOOKMARKS.md) · 🔔 · **Me** (your emoji, with the sync dot) |
| **The character** (bottom right) | Ask the tutor. Full body on navigation pages, a small face while you read or practise |
| **Share bar** (under the top bar) | Pending shares, invitations and updates: Accept / Join / Reject / Update / Keep mine / Later |
| Phones | The top bar and the bottom tabs slide away while you scroll down and come back on any small scroll up (the tutor follows them down) |

## 1. Top bar of a subject (T1–T14), banners (B1–B11), 🔔 (N1–N7)
| Old | New home |
|---|---|
| T1 brand | Today tab; on wide screens the character at the top of the rail |
| T2 subject chip ▾ (switch subject) | ⋮ › Choose a subject (on Today, a subject, the Shelf: "All subjects"); Today › Continue elsewhere |
| T3 🧭 Map | Crumbs (Roadmap › subject) and ←; the subject page's "Station of …" line; subject ⋮ › Open the map |
| T4 🧭 Curricula | Knowledge tab |
| T5 🌍 Explore | Discover › What others share; Shelf ⋮ |
| T6 ⏱️ Focus sprint (was hidden on phones) | ⋮ › Focus sprint on Today, the subject, a chapter, a section; while it runs, a small clock next to ⋮ (tap to stop) |
| T7 ⭐ XP, T8 🔥 streak | Today (goal ring, streak line) and the Progress tab (level, XP, the week) |
| T9 📚 Sources | ⋮ › Sources (subject, chapter, section) |
| T10 🌓 theme (was hidden on phones) | Me › Language & appearance › Light / dark |
| T11 🔔 | 🔔 in the top bar (a sheet instead of a modal) |
| T12 🦉 Tutor | The character button |
| T13 account chip, T14 sync dot | Me (top right on phones, foot of the rail on wide screens, with the account's name under it), with the sync dot. It opens a menu: **Me** (the page others see) · **Settings** · **Help** · **My subjects** — Switch account · Log out |
| B1–B5 share / update banners | The share bar under the top bar (same buttons) and 🔔 |
| B6–B8 setup banner | Unchanged, on the subject page during the first sessions |
| B9–B10 source filter banner | Unchanged, on every page while a filter is on |
| B11 step banner (🗺️ Map) | The subject page's one header: a small "Station of …" line above the title (opens the map), the bar counts the station's mastery |
| N1–N7 🔔 contents | Unchanged rows, in a sheet |
| N8 🔔 news | What arrives (a step ready, a subject attached, a new part, links added, inbox results: `Noema.notice`) is a short toast while at most 2 are on screen; a 3rd moves them all, and the rest of that burst, into 🔔 as rows with ✕ and **Clear all** (kept on this device, the UI root (src/composition/ui-root.ts) and the areas (src/composition/*-area.ts, src/composition/shell/languages.ts) Notices; tests/notices.js) |

## 2. A subject (`#/subject`, was `#/`)
| Old | New home |
|---|---|
| H1 ▶ Continue / Start chapter 1 | The primary button on the subject page; also Today's big Continue card (across subjects) |
| H2 ✨ What's new | Button on the subject page when there is something new; subject ⋮ › What's new |
| H3 daily-goal ring | Today (gold past the goal: a glint, sparks and twinkles within 10 px of the ring and an inner lap for the extra XP, while it holds; still under reduced motion) |
| H4 🔎 jump to a concept | ⋮ › Search this subject (subject, chapter, section) |
| H5 ⚡ Lightning, H6 🔧 Debug drills, H7 🃏 Flashcards, H8 🔁 Mistakes gym, H9 🎲 Mixed, H10 🦉 tutor tile | **Practice ▾** next to Continue (with the "due" counts); Today › Review / Mistakes gym across subjects |
| H11 chapter cards | Chapters as **cards** (default) or as a **list**: the Cards / List switch, remembered |
| — (was in ⚙️ › Subjects or the picker) | Subject ⋮: Put it on a map / Another station, Edit, **Create an activity**, Share or make public, Export the package, **Export learning record (xAPI)**, **Course package for an LMS (cmi5)**, Choose a subject, Reset my progress |
| — (new 2026-11-04) | **Subject ⋮ › Create an activity** (line icon, its one-line explanation under it): the activity author `#/author` (crumbs Shelf › subject › Activity author) — a sim-spec@1 activity built with a form, the real runtime as its preview, downloaded as the folder `make_pack.py` takes; the open subject is not changed. The only way in (authoring lives with Edit). docs/INTERACTIVE_AUTHORING.md |

## 3. A chapter (`#/ch/<id>`): Theory · Practice · Traps
| Old | New home |
|---|---|
| C1 ← All chapters | ← and the crumbs; ⋮ › All chapters |
| C2 source chips, C3 ring, C4 mantra + 💡 | Unchanged |
| C5 📖 Learn tab | Theory tab |
| C6 🎯 Practice tab (filters) | Practice tab › Choose what to practise (`#/ch/<id>/filters`, same filters) |
| C7 🔧 Debug-drills tab | Practice tab › Debug drills (`#/ch/<id>/debug` still works) |
| C8 🃏 Cards tab | Practice tab › Flashcards (`#/ch/<id>/cards` still works) |
| C9 ⚠️ Traps tab | Traps tab (kept as its own tab) |
| C10 objectives, C11 sections | Theory tab, unchanged |
| C12 🎯 Practice this chapter | Theory tab: Start reading / Continue (the next unread section), then Practise the chapter; Practice tab › A round of 10 |
| C13 👾 Boss battle | Practice tab › The chapter's boss |
| C14 🦉 Socratic review | Theory tab (quiet button), Practice tab, chapter ⋮ |
| C15–C20 filters and Start round | Practice › Choose what to practise (unchanged) |
| C21–C22 drills | Practice › Debug drills (unchanged) |
| C23 ⚠️ Start trap drill | Traps tab › Traps, no timer; new: ⚡ True or false against the clock (`#/lightning/<chapter>`) |
| C24 pitfalls + 💡 | Traps tab, unchanged |
| — | New in Practice: Mistakes of this chapter (when there are some) |
| — | New in Practice › Choose what to practise and in the mixed round: 🎚️ Only my level (a chip; only when the subject has a level ladder with exercises at several levels) |

## 4. A section (`#/s/<id>`), reading mode
| Old | New home |
|---|---|
| S1 ← chapter | ← and the crumbs; ⋮ › All sections of the chapter |
| S2–S12 reading, 💡, copy, reveal, recall, figures | Unchanged (the top bar hides while you read on phones). 🔖 and 💡 of a part: in the margin on hover or focus with a mouse; on touch screens a tap on the part opens a bar at the foot of the screen (docs/BOOKMARKS.md §2a). A lesson opens at its top. 💡 never covers a block's own buttons: on a picture it sits next to ⤢, on a question set next to its switch. A picture whose parts have labels starts with them **hidden**; "👀 Show labels" sits on top of it |
| S13 🦉 Socratic dialogue, S14 🔧 Debug simulation, S15 🎤 Interview me | The tutor's mode list (Socratic, Explain, Quiz, Interview, Case simulation); section ⋮ › Socratic dialogue on this |
| S16 ⚡ Quick check, S17 section drill | Unchanged, after the section |
| S18 🎯 All N exercises | A quiet button after the section |
| S19 ✨ Fresh AI question | Section ⋮ › A new question (the card appears at the end of the section) |
| S20 ← previous, S21 next → | One big **Next section →** (with the next title; across chapters too), Practise the chapter next to it when the chapter ends, ← Previous section small below; after the very last section: Practise the chapter → |

## 5. Exercises, pictures, runs, flashcards, drills, what's new, sources, viewer (E, V, P, F, D, W, SD, FV)
Unchanged, except "Ask <character>": on every kind of exercise (a question, a flashcard — a hint before you turn it, an explanation after — and a lightning round) only the character's face, faint, in the card's top corner while you are on the card; its name appears when you point at it (always faint on touch screens). Their pages get crumbs and ← in the top bar instead of a "← Home" button (P6, P13, P15, F1, D1, W1), and runs,
drills and the Lightning round are in reading mode. The run summary, the daily goal, a new level, a beaten boss, a
mastered station and the last 5 seconds of a timed round can bring a big reaction of the character (at most one every
3 minutes, milestones always; Me › Language & appearance › How much game: playful / calm / off).
The reactions are `src/features/shell/domain/reactions.ts` (their rules) and `src/features/shell/ui/reactions.ts` (Lit, the
same stage and props; window.NoemaReact), since engine/react.js was deleted (2026-12-23).
In a run (#/run), ‹ and › beside the counter look back at the exercises already met in that round, view only: each
as it was left (the answer given, its feedback), tagged “View only”, nothing in it can be changed; “Back to exercise N”
(or ›) returns to the one in play, as it was (tests/run_preview.js).
In a run, each exercise also has 💡 Hint beside Check: one level at a time (look again, what matters, the idea behind
it, a worked example like it, then the solution), the first only after a few seconds of thought, every level's words
from the pack itself (the section, its hook or first paragraph, a flashcard or another exercise of that section); the
solution is the card's own reveal and counts as not known, offered only where the reveal shows the whole answer (one
choice, true or false; elsewhere the ladder ends at the worked example). A hint that arrives after the answer changes
nothing, and the hint and "what happened?" buttons keep Enter to themselves (no Check, no Next). After a wrong answer, "What happened?" offers six one-tap
reasons (I didn't know it, I mixed it up, I missed a detail, I read it differently, I tapped the wrong thing, something
else); the tap weighs on the diagnosis, never decides it. The Mistakes gym adds "By pattern" above "By trap": the
patterns the diagnosis sees (not learnt yet, a mistaken idea, mixed up, a missing basis, slips), the strongest first,
each a round of its own mistakes (src/features/study/ui/exercise/helps.ts, screens/mistakes.ts; NoemaCore.learner.study).
Today's next step may be a short lesson on learning how to learn (twelve, from "Confidence is not knowledge" to
"Reflect to improve"): its button opens that lesson, a chapter of the library subject "How learning works" (en, el,
ru, de, fr; a subject the app opens itself, `"system": true`: open to every account, in no picker, Shelf or list), and one tap
below it ("Read it? How useful was it?") marks it done, without closing a reflection on the session (src/composition/shell/learner-ui.ts,
src/ui/screens/shell/learning.ts; library/subjects/learn-how-to-learn).

## 6. The tutor (TU1–TU20, CV1–CV9)
| Old | New home |
|---|---|
| The tutor button | The character itself, whole, animated and with its name, bottom right on every page (also before any subject is open: the last subject studied loads quietly behind it) |
| TU1 🕘 history, TU2 ⬇️ export, TU3 ↺ new conversation, 🗣 conversation language | The tutor's ⋮ (Export once there is a conversation). The history (Me › Conversations, or the tutor's ⋮ › Conversation history) is a window in the middle of the screen, not a side panel: every subject's conversations grouped by Roadmap › step (subjects on no Roadmap in their own group), a search once there are more than three, ✏️ rename · ⬇️ export · 🗑️ delete on each, ⬇️ export all. A conversation opens inside the window with ↩️ back to the list and "Continue this conversation" |
| Mode chips | One list under "How <character> helps you": each mode with its line ("Socratic · I ask you until you find it yourself") |
| Context chip, "use whole course" | A "For: …" chip; its ✕ goes back to the whole subject |
| Model label | Me › <character> and AI |
| Starter buttons | A greeting from the character for the mode and the topic |
| everything else | Unchanged (the threads tracker and "Saved to your lessons" show only when there are some); the sheet rises from the bottom on phones |

## 7. Account menu (A, AP, AS, ASu, AB, AC, AH) → **Me ▾** (since 2026-10-11 a menu: Me · Settings · Help · My subjects — Switch account · Log out)
| Old | New home |
|---|---|
| A1 header (XP, streak) | Settings (name, kind) and Progress |
| A3 tabs | Settings (`#/me`): Character · Profile · AI · Language & appearance · Conversations · Data and sync, then Switch profile · Log out (one row when both fit, else one under the other). Help (`#/help`) and My subjects (`#/subjects`) are their own items of Me ▾; `#/me/help` and `#/me/subjects` lead there |
| AP1–AP9 Profile | Me › Profile (unchanged form, incl. "show the subject picker every time", PIN, delete profile) |
| AS1–AS16 Gemini, Claude, AI conversations' language | Me › AI |
| AS17 theme, AS18 daily goal, AS19 menus' language, AS20 sound, AS21 bite-size reading | Me › Language & appearance (+ How much game) |
| AS22 backup of this subject | Me › Data and sync |
| AS23 Reset this subject's progress | Subject ⋮ › Reset my progress |
| ASu1–ASu8 Subjects | Me ▾ › My subjects (`#/subjects`): folded groups, one per Roadmap (its stations, each with its subject and that subject's chapters; a chapter opens there), then the Shelf and Languages. Each subject: Open, and ⋮ › Study · Put it on a Roadmap · Edit · Share · **Export the package** (with its source files; was the loose “⬇️ Export “…” (package with its source files)” button, which exported the subject open at the time) · **Export learning record (xAPI)** · **Course package for an LMS (cmi5)** (the same two items and files as in the subject's own ⋮, docs/INTERACTIVE_XAPI.md) · Hide from / Show in the subject list (was the switch). Below: Create with Claude · Shelf · Import — short, one row when they fit, else one under the other, each explained on hover |
| AB1–AB10 Backup & restore, AC1–AC13 Cloud | Me › Data and sync (cloud first, then backup and restore) |
| — (new 2026-11-04) | Me › Data and sync: one quiet line **External activities: ask again** — “Outside activities that open without asking: PhET …” with its ⓘ and **Ask again** (forgets the choice; shown only while an outside provider is remembered; `external-embed@1`, off unless the site switches it on, docs/INTERACTIVE_EMBED.md) |
| — (new 2026-12-24) | Me › Data and sync: one row **Linked tools** — “Your own AWS, Databricks, Fabric and Foundry accounts for tool tasks, kept on this device” → `#/me/tools` (Settings › Data and sync › Linked tools: the four tools; `#/me/tools/<tool>`: the masked key, address, folder, tenant, expiry, last use, used by, Test again · Replace key · Unlink (asked first); AWS also: the LocalStack address and where each course’s AWS tasks run). Shown only where `tool-task@1` is switched on; docs/TOOL_TASKS.md §16 |
| — (new 2026-12-24) | Settings › **Advanced** (`#/me/advanced`, crumbs Settings › Advanced): the last item of Settings, after the others, shown only where streamed programs are on (`tool-task@1` switched on and `NOEMA_CONFIG.tools.streams`). One group, **Streamed programs**: three radio cards Auto (Recommended) · Selkies · KasmVNC, each with a line and an ⓘ, saved when picked (the setting `streamMode`; Auto is the setting left out), and **Test my connection** (which stream works here and what Auto will use). Owner's pick 5 A; docs/TOOL_TASKS.md §20 |
| AH1–AH11 Help | Me ▾ › Help (`#/help`, unchanged guides) |
| — | Me › Character: the gallery of 29 characters in three folded groups (pet friends and fruits · fairy tales · serious; the same groups at first start), "Try for 5 minutes" (everything — the tutor's name and face, the ask buttons, the reactions — follows the character on trial: `NoemaThemes.current()` is the one way to read it), change it as often as you like for the first 15 days, then once every 5 days (or fixed by an organisation: `config.js` `character`, `lockCharacter`). Characters from fairy tales keep their tale's name in every language. The Serious group holds the nine professions of 2026-10-09 (two philologists, two tech nerds, two maths-and-physics scientists, two biochemists, the polyglot Hydra), each with its props beside it and its own collection item |
| — | Settings › What I learn: Knowledge / Languages / Both (shows or hides the Languages tab) |
| — | **Me ▾ › Me** (`#/profile`): the page others see — picture, a few words, then only the parts you switch on (progress · achievements · languages I study · topics I study · what I share). Private until you publish it (cloud accounts); Copy the link gives `#/u/<id>`. Others reach it from that link and from the person button next to each row of Discover › What others share / Roadmaps others share. docs/PROFILE.md |
| — | **Log out** (Me ▾, and next to Switch profile in Settings): a cloud account sends what waits and signs out; the list of profiles opens, even with only one profile |
| — | Me › Report a problem (on wide screens the button at the foot of the rail); admins: Me › Problem reports (`#/admin/reports`). See docs/REPORTS.md |

## 8. Before a subject: accounts, picker, Shelf, Explore, sharing, Claude (PA, SP, SH, SC, ES, SS, EX, CG, CS)
| Old | New home |
|---|---|
| PA1–PA13 profiles, PIN, cloud sign-in, in-use card, Connect Claude | Unchanged; Switch account is in Me ▾, Switch profile in Settings and in Today ⋮ |
| — first start | Two questions once: what you learn (Knowledge / Languages / Both) and who comes with you (the character) |
| SP subject picker at start | Today opens instead; the picker stays one tap away (⋮ › Choose a subject) and can come back at every start (Me › Profile) |
| SP1, SP3–SP6 curricula in the picker | Knowledge tab (Roadmaps, + New Roadmap, ⋮ › Import a map / Roadmaps others share) |
| SP2 shared-with-you rows | The share bar and 🔔 |
| SP7–SP9, SH1–SH4, SC1 the Shelf and its chips | Knowledge › 📚 Shelf (a quiet link under the Roadmaps): a list with search; tap to study |
| SC2 ✏️, SC3 🔗, SC4 🧭 | Each subject's ⋮ on the Shelf: Study · Put it on a map · Edit · Share · Export the package |
| SP10 ✨ Create with Claude | Discover; Shelf ⋮ |
| SP11 🌍 Explore | Discover; Shelf ⋮. A page (`#/explore/subjects`), in folded sections by domain like the Roadmaps |
| SP12 📥 Import subject pack | Discover › Import a file; Shelf ⋮ (now .zip too) |
| SP13 👤 Switch profile | Me ▾ › Switch account; Settings; Today ⋮ |
| ES, SS, EX, CG, CS dialogs | Unchanged; opened from the places above, Discover › Your Claude app, Me › AI |

## 9. Roadmaps (curricula) (CL, XC, SCu, NC, BP, IM, MP, MB, ST, AT, RC, MS, AP-, NU, PT, SU)
| Old | New home |
|---|---|
| CL1 ➕ New curriculum | Knowledge › + New Roadmap; Knowledge ⋮; Discover; Today ⋮ |
| CL2 📥 Import a map | Knowledge ⋮; Discover |
| — | **From your sources** (new 2026-10-20): Discover; Shelf ⋮; 🧭 Roadmaps (classic). One subject or a Roadmap, proposed from your files. docs/FROM_SOURCES.md |
| — | **Bookmarks** (new 2026-12-16): the top bar's 🔖 (#/bookmarks). Everything kept, grouped by subject: search, kind chips, a subject; a row: Open (the subject at that place, a kept text highlighted), Add / Edit note, Remove (Undo). Kept in a lesson by the 🔖 of a block, a video or animation, a section, a chapter, an exercise or a trap, or by selecting text (a popover: 🔖 Bookmark · 💡 Explain); a kept text is a highlight whose tap opens its popover (note, colour, remove, all bookmarks). docs/BOOKMARKS.md |
| — | **Vault** (new 2026-10-20): Discover › Vault (#/vault). Shared study files: Files or Folders, Filters, Upload; a file's sheet: Download, Preview, Make a course from it, rate, Report; ⋮ My uploads, How the vault works. docs/VAULT.md |
| — | **People** (new 2026-10-20): the top bar's 💬 (a count: unread messages, invitations, buddy requests) and Discover › People (#/people). Find by name; tabs Chats · Buddies · Groups; ⋮ Privacy, Blocked people, How it works. A conversation #/chat/<id> (⋮ the person or the group, mute, its files; + attach a file, subject, Roadmap, vault file; ⋮ on a message: edit, delete, copy, report). A group #/group/<id> (members and roles, invite, invitation link, Roadmaps, files, edit, leave); an invitation link #/join/<code>. Someone's page #/u/<id> has Message and Ask to be buddies. docs/SOCIAL.md |
| CL3 🌍 Explore curricula | Knowledge ⋮ › Roadmaps others share; Discover. A page (`#/explore`): the public Roadmaps in folded sections by domain; typing in the search shows only the results |
| CL4 invitations | Top of the Knowledge tab, and the share bar |
| CL5 curriculum card | Roadmap card on Knowledge (progress bar); tap opens the map, or the build progress |
| CL6 👥 on the card | The card's ⋮ › Share (also: Open the map, Settings, Export .json) |
| CL7 📚 Shelf | Knowledge › 📚 Shelf |
| MP map overlay | **A page** (`#/map/<id>`): stations grow upwards to the treasure, your character waits at the next one; Map / List switch (remembered) |
| MP1 ← Curricula, MP9 ✕ | ← and the crumbs |
| MP3 −, + and MP4 ⤢ Fit | Wide screens: unchanged. Phones: the map fits the screen width |
| MP5 ▶ Next up | Unchanged |
| MP6 ➕ Step, MP7 👥, MP8 ⚙️ | The map's ⋮: Add a step · Share · Settings (also Your Claude app, Export .json) |
| MP12 legend | The map's ⋮ › What the signs mean (a sheet) |
| MB1–MB6 bars | Unchanged, above the map |
| MB "for your Claude app" bar | Gone from the map: a dot on the map's ⋮ while steps wait for material and you have never sent them to the Claude app; ⋮ › Copy the message for Claude |
| ST1–ST24 station panel | A bottom sheet on phones. 📎 next to the title opens your material (its line is the tooltip); the path (Path C › Foundations) is a quiet subtitle next to the kind of step; the file name and pages are no longer under the title. "I already know this" first explains the test (Proceed / Go back). "Use a subject I have" and "Detach" are in ✏️ (Edit this step), which shows only fields you can change. The step's description is not repeated (its chapters and "After this step you can" say it). 📚 lists the step's sources (your material and the prepared subject's PDFs) and opens them. A locked step that is already prepared has "Read the theory": the subject opens read-only, with a 🔒 line on top, and its exercises, flashcards, drills and runs wait until the step opens |
| — | **Levels** (a Roadmap with a ladder): the level bar above the map (the ladder, the current level and its progress, *take the level test*, 🪜 *Claude proposes a new arrangement* › Review); the map drawn in **level bands** (one per level, lowest first) instead of the three parts; *A new level* when one is reached. docs/CURRICULUM.md §11 |
| everything else in §6 (NC, BP, IM, SCu, AT, RC, MS, AP-, NU, PT, SU) | Unchanged dialogs, opened from the places above |

The screens of this section in Lit (`src/features/roadmaps/ui/`, phase 3): `noema-roadmap-library` (CL4–CL7),
`noema-roadmap-map` (MP, MB, the level bands) with `noema-roadmap-step` (ST: study, prepare here or in the Claude app, look
over the plan, wait for another member, the placement test, locked), `noema-roadmap-share` (sharing), `noema-roadmap-inbox`
(Your Claude app: the message, ⟳, by hand), `noema-roadmap-prepare-ahead` (Settings › Prepare many steps ahead),
`noema-roadmap-from-sources`, and the levels' (`noema-roadmap-levels`, `-level-test`, `-level-reached`, `-restructure`,
`-step-test`). They keep the `cm-` classes the browser suites read.

## 10. Keyboard and gestures
Unchanged, plus: Esc closes a ⋮ menu or a sheet; ↑ / ↓ move inside a ⋮ menu.

## Wording and icons
The interface says **Roadmap** (el Οδικός χάρτης, ru дорожная карта, fr parcours) wherever it meant a curriculum or its map; "Map" stays only for the picture of a Roadmap (the Map / List switch). The new frame shows line icons, not emoji: dialogs of the older screens, the Roadmap page and the toasts drop their pictographs when shown inside it (`Noema.plain`). Subjects and chapters keep the icon their pack gives them. Progress counts one item per completed chapter (every section read), drawn so that no two overlap.

## Small screens
Every screen fits its width down to 320px phones, and nothing scrolls sideways (src/ui/styles/fit.css): strips of chips and tabs wrap
onto a second line, code, diagrams and tables wrap inside the width, long formulas break at their operators. Below 400px with six
tabs only the open tab shows its name (the others keep it as their tip); below 420px the tutor is its face only. The Roadmap map and
the PDF viewer are the only things that pan, as pictures do.
In the tutor's chat a display formula is drawn as a \displaystyle formula in the line, so it breaks after its = and + ; one that is
still too wide (one huge fraction) is drawn smaller until it fits — never a sideways scroll — and the tutor is told to write long
formulas as short steps or aligned lines (src/features/tutor/domain/prompts.ts). Formulas are taken out of the text before the
Markdown runs (src/features/study/ui/text.ts protectMath), so its _ * \\ | never break them.

### Popups fit the part of the screen that shows
On a phone the browser's address bar, its bottom toolbar, the system's navigation bar and the keyboard take part of the window, so
`100vh` (and often `innerHeight`) is taller than what shows. src/ui/core/viewport.ts measures what shows (visualViewport, less the
safe areas) and keeps it in `--vvh` / `--vvt` on `<html>`; fit.css builds `--fit-h` from them. The rules, on every screen and on a
computer too:
- every dialog, sheet, window and side panel is at most `--fit-h` tall, sits in the part that shows (above the keyboard, under a
  bar over the page) and scrolls inside; its row of buttons (`.row`, `.ns-fitrow`, `.actions`, `.acts`, `.foot` as the last child of
  `.modal .box`, `.noema-ovbox`, `.ns-modal`, `.ns-mdbody`) stays pinned at its foot; the kit's `<noema-dialog>` keeps its actions
  outside the scrolling text. A height for something that floats uses `var(--fit-h)`, never `vh`;
- a menu, list, tip or popover that opens next to a control is moved inside the part that shows when any of it falls outside:
  above its control when there is more room there, else shorter with its own scroll (viewport.ts `watchFloating`: the selectors
  in `FLOATING`, any `[role=menu]`, `[role=listbox]` or `[data-fit]`). The kit's `<noema-menu>` and `<noema-tip>` place
  themselves with place() inside `visibleArea()`. A new kind of popover uses the kit, or carries `data-fit`;
- a bar with an open ⋮ list rises above the companion's layer, which would cover the list.
tests/overlay_fit.js checks it on a 320 px phone, a phone whose browser bars take 104 px, a phone held sideways and a desktop.

### The tutor's chat
The reader stays where they read: a new turn brings the learner's message to the top and the answer grows below it without
moving the page; ↓ (round, over the end of the talk) brings back the latest; ■ replaces ➤ while it writes. Under each message,
faint line-icon tools with their words in the tooltip: ✎ edit (the learner's), ⧉ copy and ↻ answer again (the tutor's), ‹ 2/3 ›
when a message has versions (docs/CONVERSATIONS.md "Branches"); 📎 left of the box adds files ("Attachments"). The bar over
the talk (the question worked on, 💡 Tell me, 🎓 Wrap up) folds to one thin line with ⌃ (kept on this device) and opens with ⌄;
folded, it shows by itself for 4 s after each of the tutor's answers (longer while the pointer is on it).

## Spaces (docs/adr/073)
An account has **My learning** (everything above) and, with the institutions on, one space per institution it belongs to:
a **workspace** for its staff (owner, admin, teacher, staff; a tutor's practice gets the **light workspace**), the
**school space** for its learners and **Family** for its guardians. Each space has its own sections in the frame (the rail
on a computer, the bar at the foot on a phone), its Today and its words; the screens keep their addresses under `#/inst/…`.
| Place | What is there |
|---|---|
| **The space's name** (start of the top bar; on a phone in place of the page's title) | Only with two spaces or more: the space's name and, on a computer, the role there; it opens **Your spaces**: My learning, each institution with its kind of space, Ask at start, Your data in the institution |
| **Where to?** (`#/spaces`) | At a start on `#/` signed in with two spaces or more: a card per space and Remember my choice (kept on this device per account; Ask at start clears it) |
| **Workspace** sections | Today (the overview) · Classes · Work & exams · Grades · Teaching (plans, the pedagogy catalogue, teacher training) · Messages · Organisation · Compliance — only those the person's roles open; a section with several screens shows them as sub-tabs at the top of the page |
| **Light workspace** (a tutor's practice) | Today · Clients · Calendar · Teaching · Messages · My practice |
| **School space** (a learner) | Today · Classes · Work · Grades · Lessons · Messages |
| **Family** (a guardian) | Children · Lessons · Grades · Messages |
| **Words** | A section's name follows the kind of institution (a school's Classes, a centre's Groups, a university's Courses, a tutor's Clients); the institution changes them in Organisation › Settings › **Edit Ontology terms** (`#/inst/admin/terms`) |
The rows of "Institutions area" below that name the tab Institutions and the area's own bar describe phase 2's frame,
which the spaces replace: the tab and the bar are gone, the sections are the frame's own.

## Institutions area (`#/inst`, docs/adr/054)
Only when the site switches it on (config.js `institutions: true`, with `apiUrl` the address of noema-api; noema-web sets
both from `NOEMA_INSTITUTIONS` and `NOEMA_API_URL`); otherwise nothing of it shows and its code is never loaded.
| Place | What is there |
|---|---|
| **Tab** Institutions (line icon, before Progress) | `#/inst`: the area of schools, centres and tutoring practices the person belongs to (a cloud account) |
| **Bar** at the top of the area | The institution: its name, or a switcher when the person is in several (the choice is kept on this device per account); then the sections the person's roles see, one row that wraps |
| **Overview** (`#/inst`) | The institution's name, its kind and the person's roles; the sections there are for them, each with one line; until a section exists, what each role will find |
| **Sections** (`#/inst/<area>/…`) | Tutoring (`tutor`), a class (`class`), assignments (`assign`), grades (`grades`), running the institution (`admin`): each area's screens, registered in its own module (docs/handoff/ui2-screens.md) |
| **Notifications** (`#/inst/notify`, every role) | The person's notifications from the server, newest first (unread marked; what became of their e-mail or push), Unread only, Mark read / Mark all read; the number unread beside the section's name in the bar; Settings (`#/inst/notify/settings`): per kind e-mail and push, quiet hours with the time zone, the language of e-mails, push on this device |
| **Webhooks** (`#/inst/notify/hooks`, owner and admin) | The institution's endpoints with their events, status and latest deliveries (folded); New webhook (address, note, events with a filter; the signing secret shown once, Copy), Send failed again, New secret, Stop (each asked once more) |
| States | Loading; an error in the interface language with Try again; nothing yet; signed out (Sign in); not in any institution yet; an address that is no page or not for the role (Back to the overview) |
`tests/inst_shell.js` checks the area at 320 px and on desktop (no sideways scroll, axe), the switch and its memory, and the words in en, el, ru, de and fr.

The sub-lists below name each area's screens and their paths (relative to `#/inst/`); each area's gate checks them at
320 px and on desktop (no sideways scroll, axe), their main actions once, and the words in five languages.

### Tutoring (`#/inst/tutor…`, docs/adr/042–044; the tutor: owner, admin, teacher; "Private lessons" for a learner or guardian)
| Screen | What it does |
|---|---|
| **Your clients** (`tutor`) | The tutor's clients; a new client |
| **Lessons** (`tutor/calendar`) | The calendar of lessons: book, move, cancel |
| **Weekly hours** (`tutor/hours`) | The hours the tutor is free each week, on the tutor's clock |
| **Client** (`tutor/client/:clientId`) | One client: lessons, notes, balance, packages of lessons |
| **Ledger** (`tutor/client/:clientId/ledger`) | Charges, payments received and refunds |
| **Progress report** (`tutor/client/:clientId/report/:reportId?`) | Write a report and send it |
| **Private lessons** (`tutor/mine`, `tutor/lessons/:clientId`, `…/report/:reportId`) | The learner's or guardian's side: their lessons and the reports sent to them |

`tests/inst_tutor.js` is this area's gate.

### Classes (`#/inst/class…`, docs/adr/018, 047)
| Screen | What it does |
|---|---|
| **My classes** (`class`) | The classes the person is in; New class (owner, admin, teacher: `class/new`) |
| **Class** (`class/:classId`) | The class's space and its stream |
| **Invite people** (`class/:classId/invite`) | Invitations to the class: a code and a link, revoke |
| **Join** (`class/join/:code`) | Joining a class from an invitation |
| **Class picture** (`class/:classId/picture`) | What a class knows, where it gets stuck, the wrong answers it picks (owner, admin, teacher) |
| **What I share** (`class/sharing`, `class/sharing/:contractId`) | A learner's sharing agreements: what each class sees of their learning |

`tests/inst_class.js` is this area's gate.

### Assignments (`#/inst/assign…`, docs/adr/035–041)
| Screen | What it does |
|---|---|
| **Assignments** (`assign`) | The teacher's classes and their assignments; New assignment (`assign/new/:classId`) |
| **Assignment** (`assign/c/:classId/:assignmentId`) | One assignment: rubric, late work, groups, peer review, Claude's draft to publish |
| **Hand-ins** (`…/work`) | Who handed in, who did not, who is late |
| **Grading** (`…/work/:learnerId`) | Grade with the rubric, comments, ask for it again, an extension, earlier versions |
| **My assignments** (`assign/mine`, `assign/mine/:assignmentId`) | A learner's work: hand in (kept on the device until it is sent), feedback |
| **Peer review** (`assign/mine/:assignmentId/review/:reviewId`) | A learner reviews a classmate's work |

`tests/inst_assign.js` is this area's gate.

### Grades (`#/inst/grades…`, docs/adr/045, 046, 048, 051)
| Screen | What it does |
|---|---|
| **Grades overview** (`grades`) | The dashboard of the person's role, each tile naming its source |
| **Work to do** (`grades/board`) | What waits to be graded, handed in, or is late |
| **Gradebook** (`grades/class/:classId`) | A class's grades; Record a grade (`…/record`), Set up the gradebook (`…/setup`), Lock a period (`…/lock`) |
| **Outcomes** (`grades/class/:classId/outcomes`) | Progress per outcome |
| **A learner's grades** (`grades/class/:classId/learner/:learnerId`) | One learner's grades in a class |
| **Content quality** (`grades/quality`) | Item statistics, flags and voided evidence (owner, admin, teacher) |

`tests/inst_grades.js` is this area's gate.

#### Phase 4 screens: Grades & reports (docs/adr/091, 095, 096, 097)
Grades (staff, in the Grades section):

| Screen | What it does |
|---|---|
| **Gradebook** (`grades/class/:classId`) | A Warning column (B): a suggestion per learner opens its reasons, and the teacher acts, marks it seen or not a concern; ⋮ opens Progress reports, Normalise and Warnings |
| **Warnings** (`grades/warnings`) | The digest (C): suggestions per class, no names, never ranked |
| **Progress reports** (`grades/class/:classId/reports`) | Class list with each report's state (B, default); One at a time (A) and What the family sees (C) as views; write, approve, publish the approved |
| **Normalise** (`grades/class/:classId/normalise`) | A category, a method (T, z, percentile, curves, IRT), Preview raw beside adjusted, Apply, and Undo with a reason in the history |
| **Portfolio** (`grades/portfolio/:learnerId`) | The timeline (B) with filters by kind and starred (A), a By goal view; the staff comment on a piece |

The learner: **My portfolio** (`grades/portfolio`, Grades section) adds, stars and shares pieces (only me, the school, my family), and exports them; **Evaluations** (`reports/evaluate/:evaluationId?`, Classes section) answers a course evaluation anonymously. The family: **a sent report** (`grades/report/:reportId`, opened from its notification) and the learner's portfolio pieces shared with them.

The Reports section (staff; sub-tabs in this order):

| Screen | What it does |
|---|---|
| **Reports** (`reports`) | Tabs of the school's reports (B): attendance, results, homework load, exam calendar, staff workload, learning by outcome; a unit and a term; ⋮ Refresh and Export CSV; groups under five hidden |
| **Learning** (`reports/learning`) | Goal coverage (A, default), Heat map (B) and Over the term (C); only for whom the school lets read it |
| **Evaluations** (`reports/evaluations`) | The evaluations with their answers count (results only once closed and five or more), Open an evaluation and the questionnaire; one evaluation's Results, Comments and As the learner sees it (`reports/evaluations/:evaluationId`); Review comments (`reports/evaluations/review`) |
| **Exports** (`reports/exports`) | Two cards (A): a new export and the learning record store; Past exports and Set up the LRS as views |
| **Wellbeing** (`wellbeing`) | Review cards (A) for the school counsellor and the wellbeing alert reviewers only: acknowledge, note, hand to the counsellor, invite to a talk, dismiss; one alert at `wellbeing/alert/:alertId` |

Early warnings and wellbeing alerts are never shown to a learner or a family. `tests/inst_reports.js` is the gate of these screens; `tests/inst_grades.js` checks the warnings column.

### Teaching (`#/inst/teaching…`, docs/adr/054 §Phase 3, 060, 061, 064; owner, admin, teacher)
The workspace's **Teaching** section (docs/adr/073): its sub-tabs are Overview (the Teaching page), Lesson plans, Pedagogy
catalogue and Training; every screen below keeps the section selected and its sub-tabs on top.
| Screen | What it does |
|---|---|
| **Teaching** (`teaching`) | Tiles of what waits: lesson plans, Claude's drafts to review, outcomes not covered; the catalogue and training add theirs |
| **Lesson plans** (`teaching/plans`) | Every plan with its status, filters, New plan |
| **Lesson plan** (`teaching/plans/:planId`) | Tabs Phases, Outcomes, Pedagogy, Check (each finding with its fix); Publish |
| **Choosing the pedagogy** (`…/pedagogy`) | Three steps: a template, what it fixes (a variant with a reason), your terms |
| **Claude's draft** (`…/draft`) | Your plan beside Claude's draft, Take or Keep mine per part, Save into the draft |
| **Predict and compare** (`…/predict`) | Your share per exercise before the lesson, the class's after it; one at a time in sets of three or five |
| **Pedagogy policy** (`…/policy`) | What the plan's pedagogy makes the app do, "Why this?" per move, what each term does |
| **Outcomes and coverage** (`teaching/outcomes`) | A framework's outcomes, covered or not, with a fix; import a framework |
| **Observations** (`teaching/training/observe`) | Peer observations (docs/adr/100): to observe, received, asked; only the two people of each read it |
| **Ask for an observation** (`teaching/training/observe/ask`) | Who, a lesson or plan, up to three criteria; or start from your lessons (a second view) |
| **Observation** (`teaching/training/observe/:observationId`) | The observer's form (whole, or notes first) or the answer received: levels in words, Thank, Reply, Make it a goal |
| **Practice groups** (`teaching/training/groups`) | Your groups, then others to join; start one for a subject |

Lesson plans open on the person's own (Mine), as the Overview's tiles count them; owners and admins can show All in the
school, and a plan by someone else names its author (phase-3 review S3-08).

The dead ends of a plan (phase-3 review S3-05, docs/adr/060): on a draft, the lesson plan's head changes its title and
minutes in place. Its ⋮ menu offers Duplicate (a new draft titled "… (copy)", for a class you teach), Archive or
Unarchive (a draft or a published plan), and Delete draft (only a draft never published, after a question in place that
names what is lost). The lesson plans list has an Archived filter: archived plans are out of every other filter, the
counts and the coverage. Once Claude's draft review is saved, it offers to archive the plan it was compared with.

`tests/inst_phase3_plan.js` is the gate of the lesson-planning screens.

### Notifications (`#/inst/notify…`, docs/adr/033, 034)
The rows **Notifications** and **Webhooks** of the table above; `tests/inst_notify.js` is this area's gate.

### Admin (`#/inst/admin…`, the owner and admins; "My data" for everyone)
| Screen | What it does |
|---|---|
| **Setup** (`#/inst/admin`) | The four steps (settings, the DPA, an invitation, learners in), each done or not and a link to where it is done; learners in and seats left |
| **Settings** (`admin/settings`) | Time zone, language of messages, currency, lesson length, free cancellation, week start, subjects; saved from the revision read |
| **People** (`admin/members`) | An invitation by role (code and link, copy, revoke) and what each role may do |
| **Consent & DPA** (`admin/consent`) | The DPA's version, signer and date; its points and the owner's signature; a learner's consents per purpose and a guardian asked |
| **Data** (`admin/data`) | How long each kind of record is kept (within its bounds); a member's erasure and its receipt |
| **Audit log** (`admin/audit`) | Entries filtered by person, operation and outcome, a page at a time; the integrity check of the chain |
| **Oversight** (`admin/oversight`) | What an assistant waits for a person to approve: approve or reject |
| **My data** (`admin/me`) | A learner's consents (each text with its version: give, withdraw), a guardian's for their child; download my data; erase my data |

`tests/inst_admin.js` checks every admin screen at 320 px (no sideways scroll, axe), their main actions, a learner's view and the words in five languages.

The owner's chosen layouts (ADR 054): Settings are read-only rows with Edit per row; Consent & DPA has the tabs Agreement and Learners, the learners in a table with a mark per purpose; Data is one retention table with one Save and the erasure folded with a typed word; the Audit log is a timeline by day with outcome chips; Oversight is a review card per item.

### Phase 4 screens: school setup and enrolment (`#/inst/school…`, `#/inst/enrol…`; docs/adr/075–077, 079)
The Organisation section (docs/adr/073) holds these with the admin screens; its sub-tabs come in two groups picked from a list
beside them: **Setup** (Get started, Settings, Webhooks, Structure, Calendar, Branding, Rooms, Sign-in) and **People**
(People, Applications, Learners, Import). The owner's picks of the phase-4 mockups ("School setup", "Enrolment & records"):

| Screen | What it does |
|---|---|
| **Structure** (`school/structure/:unitId?`) | One unit at a time with its breadcrumb (B): the units below it, tabs Units and Roles (own and inherited); add a unit here, give a role, archive; the whole tree in a side panel that folds |
| **Calendar** (`school/calendar`) | The periods as one table (colour, name, kind, from, to; open or close a term) saved whole; a preview of a month or a week, each period in its colour, overlaps as blocks side by side (C) |
| **Branding** (`school/branding`) | Three steps (C): the logo and accent (with its contrast), the school's own address (optional; the record to add, checked; ask IT or the Noema team), the preview; everyone's own theme stays |
| **Rooms** (`school/rooms`) | One room's week with its bookings and a Book in each day (B), the room picked from a list or from the plan; Find a free room by day, hours and seats (A); managers add rooms |
| **Sign-in** (`school/sign-in`) | Tabs Single sign-on (connections, their domains and test) and Children's cards (a class's cards with name, pictures and QR; print, reset, issue) |
| **Import** (`school/import`) | The sources that keep in sync (C) with their state, sync or upload; the preview of an import (B) filtered by add, update, remove, problems; Apply |
| **Applications** (`enrol/applications`) | One table of applications filtered by state and intake (B); an application opened with its decision and reason; the intakes folded |
| **Learners** (`enrol/learners`) and a learner's record (`enrol/learner/:personId`) | A list to search; the record in tabs Details, Guardians, Support (sealed), History (A) |
| **Change enrolment** (`enrol/learner/:personId/change`) | Three steps (C): what changes, its reason and details, what follows; then the record again |

`tests/inst_school.js` checks every one of these screens and views at 320 px, 390×844 and 1280×800 (no sideways scroll, axe), their main actions over the fake server and the words in five languages.

### Phase 4 screens: courses and timetable (`#/inst/course…` and a class's own, docs/adr/078, 080, 081, 085)
| Screen | Where | What it does |
|---|---|---|
| **School library** (`course/library`) | the Teaching page's tile, in the Teaching section (owner, admin, teacher, staff) | A list with each item's status (draft, waiting, sent back with its note, approved, published) and filters; Approve and Send back for whoever decides, Publish, Send for approval for its maker; ⋮ Use in a class, New version, Archive; Add (a lesson plan, an assignment, a Roadmap or a class's whole course) in an overlay |
| **Copy to a new term** (`class/:classId/copy`) | the class page's ⋮ | A checklist: into which class and term, the dates moved from which term, the parts to bring (plans, Roadmaps, assignments with their rubrics, each with its count) and what is never copied (locked); the due dates that move, each in ⓘ; Copy, then a link to the class |
| **Syllabus** (`class/:classId/syllabus`) | the class page's links | The steps by date, each with open, opens (day and time) or not open yet; ✎ an overlay for the step's date and when it opens (or open now) for the teacher; ⋮ spread over the term from today, attach a Roadmap |
| **Timetable** (`course/timetable`) | the workspace's Timetable section; Classes in the school's learner space; Calendar in the tutor's; Children in the Family space | Week (a grid; days stacked on a phone) and Day, by toggle; for owners and admins also the class timetable (the default): a class's weekly meetings in a table (day, start, end, room, teacher) with from and until; the calendar link card (connect, copy, open in my calendar; ⋮ make a new link, disconnect) — a guardian sees only the card |
| **Groups** (`class/:classId/groups`) | the class page's links (the teacher) | Two tabs: the groups now (each with ✎: an overlay with its name and two columns, in the group and not in it) and Make groups for me (how and the size, Propose with each group's reason, Shuffle again, Use these) |
| **Live lesson** (`class/:classId/live`) | the class page's links | The teacher's control view (join code, who joined, the question with answers as bars or who answered, Show answers, Close, Next question, End; the start form with a video link), the learner's view (Join, the options or an answer, my answer, the bars once shown) |
| **Board** (`class/:classId/live/board`) | the live lesson's chip | The projector view: the QR and the join code, the question, the answers as bars once shown |
| **Attendance** (`class/:classId/attendance`) | the class page's links | Roll call (a tap list: present, late, absent; Save), Check-in QR (a QR and its code for 10 minutes, who has not checked in with Present), Week (learners by lessons with the rate; Record an excuse in an overlay); a learner sees their own totals and the check-in when it is open |
| **Check in** (`class/:classId/checkin`) | the QR, or the learner's attendance | The code (filled in from the QR) and I'm here |

`tests/inst_course.js` checks each of these screens and the views they toggle at 320, 390 and 1280 px (no sideways scroll, axe), their main actions over noema-api in memory and the words in five languages.

### Phase 4 screens: communication and homework load (`#/inst/comm…`, `#/inst/load…`, docs/adr/082, 086, 088)
Communication sits in the **Messages** section, the homework load in **Work & exams** (docs/adr/073); a learner and a
family find theirs in their own spaces. The owner's choices (phase-4 mockups, CHOICES.md) are the default view; the
other options are views of the same screen (`?view=b`, `?view=c`).
| Screen | What it does |
|---|---|
| **Announcements** (`comm/announce`) | A: write, choose who (school, a unit, a class; learners, families, staff), send now or at a time, listed below; B: a list with filters and New folded; C: a feed of cards, each with whom it reached; ⋮ edits, cancels or sends again. Learners and families read theirs |
| **Conversations** (`comm/messages`) | A: one list; B: learners, families and staff apart. A new message shows its rule (who else reads it) before the first word |
| **A conversation** (`comm/messages/:conversationId`) | The rule on top, the messages oldest first, older pages, an answer, or why it is read-only |
| **Office hours** (`comm/office`) | B: a week grid. Staff: their slots and bookings, the editor of windows, notice and horizon; learners and families: choose a teacher, press a free slot to book (a guardian for their child), press their own to cancel |
| **Public profile** (`comm/profile`, staff) | A: the preview with a switch per part for each audience, share by link (⋮ a new link); B: the form, then the preview |
| **A teacher's profile** (`comm/staff/:personId`) and **the link page** (`comm/p/:token`) | The parts shown to that reader |
| **Homework load** (`load`) | B: the class's week, a day over a limit marked; C: one learner's meters per day; a class or a learner to choose |
| **Heat map** (`load/units`) | A unit's classes by day, counts only; a class under 5 learners is hidden; for whoever oversees the unit |
| **Oral checks** (`load/oral`) | C: a card per check: schedule the talk, notes and the judgement with its reason only after it; B: the open ones in a list |
| **A writing history** (`load/history/:submissionId`) | The facts of how a hand-in came together; Ask for a talk |
| **My load** (`load/mine`, learner) | My meters, what is due and my talks |

Publishing an assignment over a homework limit warns inside its publish flow (A): the days, the class's other work,
a shorter estimate, Publish anyway (recorded) or Not now; the Details tab keeps the expected minutes and the kind.
`tests/inst_comm.js` is the gate of these screens, `tests/inst_assign.js` of the warning.

### Phase 4 screens: Exams (`#/inst/exams…`, docs/adr/087, 089, 090)
In the workspace's **Work** section (the mockups' "Work & exams", beside Assignments) for owners, admins and teachers; a learner's own exams in
**My work**, and their released results in **Grades** (a guardian's too, for their ward). Each screen opens on the
owner's chosen view; the other views are links in one row (`?view=`).
| Screen | Views |
|---|---|
| **Exams** (`exams`) | A list with kind and date (kind chips, New exam) · Days of the exam period with clashes |
| **Exam** (`exams/:examId`) | Its pages and its day and start |
| **Blueprint** (`…/blueprint`) | The grid of outcomes × levels, needed / in the bank, gaps marked; an item added for a gap |
| **Variants** (`…/variants`) | Two side by side · The proof (delivery, make again, report) · A learner's paper |
| **Accommodations** (`…/accommodations`) | Learners with theirs (apply or not a pending one) · By kind · As the learner sees them |
| **Oral or practical sheet** (`…/sheet`) | The rubric table · One criterion at a time with a timer |
| **Marking** (`…/marking`) | A queue by question (names hidden) · Two markers' disagreements · Lock, reveal, release |
| **Appeals** (`exams/appeals`, `exams/appeals/:appealId`) | A list by status · Decide · Its history |
| **Item analysis** (`…/analysis`) | A table with flags · Cards to accept or dismiss · The choices' shares |
| **Diagnosis** (`…/diagnosis`) | A report in two columns · Step by step · As in progress; a draft until approved |
| **My exams** (`exams/mine`), **Exam results** (`exams/results`, `exams/:examId/result/:learnerId`) | The learner's exams with what applies to them; a result, the request for a second look, the approved diagnosis only |

`tests/inst_exam.js` is this area's gate; `src/composition/inst-exam-seed.ts` its demo.

### Phase 4 review round 1: what the screens keep (added 2026-12-27)
- **One kit for every area.** `src/ui/screens/inst/kit.ts` holds the screens' shared parts (InstScreen, InstLoad, the
  views row `instViews`, the ⋮ menu `instMenu`, the tip `instTip`, `instCrumb`) and speaks in the institution's own words
  (`instWord`: "class" or "group", "learner" or "student"…). An area adds only what is its own.
- **The section lit is the screen's.** The area tells the frame the section of the open screen (`data-space`,
  `data-section` on `noema-inst-area`); a section's long name has a short one for the 320 px foot bar ("Work & exams" →
  "Work"), the full name stays the accessible one.
- **The crumb names the thing.** A screen of an exam names the exam in the crumbs (`instCrumb`), not "Exam".
- **School-wide learning** (Grades & reports, `reports/learning`): Coverage (the table of outcomes, default) · Misconceptions
  that persist (cards: what learners still mistake, in how many groups and terms, a link to the library on it) · Policies
  that worked (cards: a teaching policy and how far the groups that used it moved); the heat map and the trend stay as
  "Show as" of the coverage. Groups under 5 learners are left out and no teacher is ranked (docs/adr/096).
- **Wellbeing cards**: one main action (acknowledge, or contact the family, which opens its form); note, escalate and dismiss
  in ⋮; the note box opens when asked.
- **The school's logo**: a URL or an upload (`platform.upload_logo`, the `branding` bucket; docs/adr/076).
- **Staff reach the school library** from Teaching (Library tab).
- **The gates check** (`tests/inst_harness.js`): at every width nothing scrolls sideways, no select's words are clipped,
  no word breaks although it fits, no control is cut, the screen's section is lit (`fits`, `probe`); a keyboard path in each
  area (Tab reaches the screen, Enter opens ⋮ or a tip, Escape gives the focus back: `keyboardPath`); screenshots once the
  animations settle and without leftover toasts (`shot`).

## Code workshop (`#/playground`, docs/INTERACTIVE_CODE.md "The code workshop")
| Place | What is there |
|---|---|
| **Tab** Workshop (line icon ‹ ›, before Progress) | Only for the learners it makes sense for: Settings › What I learn › Code workshop (Automatic · Show · Hide); Automatic = a coding activity met, a subject of a programming, computer-science or data field, or projects already made |
| **The bar** | ‹ Back to exercise (a project opened from an activity) · the projects-and-files button (under 840 px of the page) · the language · Run · Debug (Python) · Stop while it runs |
| **Side list** (beside the editor from 840 px, else behind its button) | Projects (+, ⋮ Rename · Duplicate · History · Take the exercise's code again · Delete), Files (+, ⋮ Rename · Duplicate · Run this file first · Delete; ▸ marks the file Run starts), Examples (folded) |
| **Editor · output** | Side by side from 640 px of the page, the output under the editor below it. The output side: Input for Run (not for SQL), then Output (SQL: Result · Plan · Schema) · Debug (after Debug) · History (the last 20 runs, Bring back) |
| From an activity | code@1's Open in workshop opens the activity's own project (the same one every time); Delete offers Undo for 8 s |
| **The bar under 480 px** | Two rows: ‹ (Back, an icon) and the projects-and-files button; then the language, Run, the bug icon (Debug) and the square (Stop). The icons' words are their accessible names and tooltips |
| **The language** | With a project open, another language asks: New project in that language · Convert this project · Cancel. With no project, it picks the language of New |
| **Under the editor** | The status line, and "Run <file>" when the open file is code that Run would not start (it runs once; the ▸ entry stays) |
| **No project yet** | A card: New project (in the chosen language) and the Examples of every language, grouped |
| **The language: where it runs** (added 2026-12-24) | The list has two groups, In your browser (Python · JavaScript · TypeScript · SQL) and ☁ On our server (Go · Rust · Java · C · C++ · Ruby · PHP · R · Bash); a server language keeps ☁ and an ⓘ with its limits beside the list |
| **The console's status line** (server languages) | One line over the output: Running on our server… · Done · exit 0 · run 0.4 s (ⓘ: queued, compiled, ran) · Compile error · line N with Go to line N · Stopped at the 10 s limit · Stopped · memory limit · Done · output cut at 64 KB · Too many runs: wait N min · offline: <Language> runs on our server: connect to run it. In code@1 the same line, and "☁ <Language> runs on our server." over the editor (docs/INTERACTIVE_CODE.md "The server runner: the screens") |

`tests/workshop.js` checks it at 320 px and on desktop.

## Tool tasks (`tool-task@1`, docs/TOOL_TASKS.md §16; added 2026-12-24)
| Control | Where |
|---|---|
| The card in the lesson | The tool's line icon, the title, “Tool task · n steps”, the place chip, the last result; **Start task** / **Continue the task** |
| Full-screen task | Opens over the app (a dialog): top bar with ‹ **Back to the lesson**, the title, the place chip, ⋮ (Where I do the tasks… · Linked tools · Start over), ✕; the rail of steps (across the top on phones, on the left from 700 px) ending with **Check**; one step at a time with **Hint** (×0.85, the count in its tooltip) and **Done, next** |
| Where the tasks run | Asked once per course at its first AWS task: LocalStack (recommended, “n of m tasks fully”) or my AWS account (the authors’ cost notes); changed from ⋮ or Settings › Data and sync › Linked tools › AWS |
| Watched step | On LocalStack, a step that needs a real account: “Shown, not done”, its expected result, not graded; “Do it in my AWS instead” |
| First link | Inside the task: 1 Get the key · 2 Paste and test, “Use LocalStack instead” for AWS |
| Result | Each condition ✓/✗ with “found … · want …” (the API call in ⓘ), the score bar (the sum in its tooltip), a dot per attempt, **Check again** |

`tests/tool_tasks.js` checks it at 320 px and on desktop.

**Settings › Accounts (owner's pick, 2026-12-24):** the learner's own accounts for tool tasks have their own item in Settings, "Accounts" (#/me/tools, crumbs Settings › Accounts › the tool), shown when tool tasks are on. It is no longer a row under Data and sync, since these keys never sync. So the rows above that name "Data and sync › Linked tools" now mean Settings › Accounts: the place of a course's AWS tasks is changed from ⋮ or from Settings › Accounts › AWS (review 2, U12). The page's code is in build/tools.js, loaded the first time a tool task or `#/me/tools` needs it. Whether the item, the page's title and the ⋮ entry should all read "Accounts", "Linked tools" or "Tool accounts" is the owner's question (review 2, U4).
**The terminal task (`terminal@1`, owner's pick 3 C, added 2026-12-24):**

| Control | Where |
|---|---|
| Top bar | The title, the state chip (Starting workspace… · Connected · Closes in n min · Disconnected · Closed), ⋮ (Restart workspace…), ✕ |
| The step | One line over the terminal: "Step i of n", the step's title, **Show** / **Hide**; shown, it unfolds the step's text, its goal, Hint, its command with **Paste** (types it, no Enter), Back and Next |
| Terminal | The rest of the screen; Tab goes to the shell, Shift+Tab leaves it for Show |
| Closing soon | A bar "No typing for n min: this workspace closes in n min." with **Stay** |
| Overlays | Connection lost with **Reconnect**; Open in another window with **Use it here**; This workspace closed, and why, with **Start a new workspace**; could not start with **Try again** |
| Restart | A dialog "Restart the workspace?" (everything made in it is deleted; ticked steps and score stay): **Restart** or **Cancel** |
| Check | **Check my work** in the footer: each condition ✓/✗, **Back to the terminal** |

`tests/terminal_tasks.js` checks it at 320 px and on desktop.

**The streamed program (`desktop@1`, owner's pick 4 B, added 2026-12-24):**

| Control | Where |
|---|---|
| Top bar | The tile, the title, ✕ (back to the lesson; the workspace stays) |
| The step | One line over the picture: "Step i of n", the step's title, **Show** / **Hide**; shown, it unfolds the step's text, Hint, Back and Next |
| Picture | The rest of the screen: the program's desktop, streamed (Selkies over WebRTC, or KasmVNC); mouse and keys go to the program, Esc included |
| The pill | Floats over the picture's top right: a dot and the state (Connecting… · Connected · Slow · Connection lost), the delay in ms with signal bars (KasmVNC: not measured); on hover or focus it shows the stream's kind, **Full screen** and ⋮ (Reconnect · Restart workspace… · Stream settings) |
| Fallback toast | "Switched to a compatible stream" with an ⓘ (Selkies did not get through, KasmVNC took over) and ✕; it goes by itself after 15 s |
| Full screen | The picture alone, with **Exit full screen** |
| Overlays | Starting the workspace; Trying a compatible stream…; Connection lost (it reconnects by itself, or **Reconnect now**); closed, and why, with **Start a new workspace**; could not connect with **Try again** and **Stream settings** |
| Phone (under 700 px) | View only: a banner "View only on a phone…" and a **View only** chip on the picture; no input reaches the program |
| Tablet (a touch screen from 700 px; review R21) | View only at first: a banner "View only on a touch screen…" and the chip; ⋮ › **Use anyway** lets the keyboard and taps through, ⋮ › **Back to view only** stops them. A phone is a touch screen (no hover, a coarse pointer) under 700 px; a computer's window of any width is not view only |
| Check | **Check my work** in the footer: each condition ✓/✗, **Back to the program** |

`tests/stream_frame.js` checks it at 320 px and on desktop, and Settings › Advanced.

**A program on the learner's computer (Fusion, Blender through the Noema Helper; owner's picks of the phase-6 mockups M1 A, M2 C, M3 A, M4 B, M5 A, M7 B; added 2026-12-26; docs/adr/084):**

| Control | Where |
|---|---|
| The card in the lesson | As every tool task, with the place chip **This computer** (ⓘ “Fusion on this computer, through the Noema Helper”) |
| Top bar | The tile, the title, ⋮ (Pop out beside Fusion, where the browser has it · Where I do the Blender tasks…, for a course that asks · Devices), ✕ |
| First time (M1 A) | A card in the task, no rail: 1 **Download for <system>** (the system found; Other systems · I have it already) · 2 open it and **Connect** (the browser asks to allow it) · 3 the 6-digit code and **Pair**; then a green bar “This computer is paired. You can see it in Settings › Devices.” |
| The task (M2 C) | The rail and the folded step as the streamed program; where the picture would be, a strip “Fusion on this computer · connected · <design> open” (a dot, ⓘ) and a panel “Work in Fusion on this computer…”; Blender tasks add “Save <files> in <folder>” |
| Pop out (M2 C) | On narrow screens a **Pop out** button in the strip (always in ⋮): the step, Back, Next and **Check my work** in a small window that stays on top of the program (Document Picture-in-Picture: Chrome, Edge); the page says so with **Back to this page** |
| When something is missing (M4 B) | One card in place of the panel, one fix and **Try again**: Start the Noema Helper (Open the Noema Helper) · Allow this site to reach the Noema Helper (a drawing of the address bar's switch; I turned it on) · Update the Noema Helper (Download the update) · Install Autodesk Fusion / Install Blender (Get Fusion / Get Blender) · Install / Update the Noema add-in for Fusion · Open Fusion · Choose a folder for Noema tasks; below it, “or” and the way out: **Do it on our server** (a published Blender course) or **Skip this task** (Fusion; “You skipped this task…” with **Do it now**) |
| Where the tasks run (M5 A) | Asked once per course at its first Blender task, as the AWS place: **On this computer** (recommended; off until the Helper is paired) or **On our server** (published courses); changed from ⋮ or in Settings › Devices |
| Result (M7 B) | The first line “Checked the design open in Fusion, <name>, at 14:02”, with a chip **has unsaved changes** when the design had them; then each condition ✓/✗ as every tool task |
| Settings › **Devices** (M3 A) | An item of Settings after Accounts (`#/me/devices`, crumbs Settings › Devices), shown where tool tasks are on: this computer (system, Noema Helper version, programs found and the Fusion add-in's state, the site), **Unpair…** (asked first); not paired: **Add this computer** (the same three steps); How it works and what it reads; where each course does its Blender tasks |

`tests/companion_screens.js` checks it at 320 px and on desktop, with the fake Noema Helper.

### Pedagogy catalogue (`#/inst/teaching/catalog…`, every member; docs/adr/055)
Opened from its tile on the Teaching page (under More); no nav entry of its own. It is also the Teaching section's
sub-tab Pedagogy catalogue (docs/adr/073); "under More" holds only on a phone whose space has more than five sections.
| Screen | What it does |
|---|---|
| **Catalogue** (`teaching/catalog`) | The release and its number of terms (ⓘ: a release never changes); a heading per family of axes, each axis a row with its number, name and terms; Search |
| **Axis** (`teaching/catalog/axis/<axis>`) | Its question (summary in ⓘ); chips All · each sub-axis · Needs item data; each term a card with its evidence and the first sentence of its summary |
| **Term** (`teaching/catalog/term/<term>`) | Its axis, sub-axis and evidence; tabs Summary · Needs · Used by · Names (`?tab=`); ⋮ Suggest a correction, Copy link; Suggest a correction folds open below (`?fix=1`: what, language, your text, why) and My proposals lists each with where it stands |
| **Search** (`teaching/catalog/search`) | One box with the best matches as you type (↑ ↓ Enter), Show all (or Enter) grouped by axis with the count, the terms opened lately on this tab; Filters fold below: family, axis, evidence (or not rated), field — alone they list every term they let through |

`tests/inst_catalog.js` is this area's gate (320 and 1280 px, axe, the main actions, five languages).

### Learning platforms (`#/inst/lms…`, owner and admin; docs/adr/092, 103)
Organisation › Setup › LMS.
| Screen | What it does |
|---|---|
| **Platforms** (`lms`) | A card per platform (its kind and host, deployments in ⓘ): launches, class lists, deep linking and grades back, each with a line, amber or red when it needs a look; Edit; Connect a platform |
| **Connect** (`lms/connect`, `?platform=` to change one) | Four steps in the platform's own words: which platform, copy to it, paste back (the usual addresses from the issuer), check and save; any step at any time |
| **Class list** (`lms/class/<class>`, teachers and managers; from the class's menu) | Compare, then Apply (default) · Automatic with its log · People with their source |
| **Launch** (`lms/launch`, after `#/lti`) | The welcome the first time; open in a new tab when asked; a teacher's pick with its preview, then Add |
| **Gradebook marks** (Grades › gradebook of a linked class) | Each grade sent, waiting or refused beside the final grade; Send again |

`tests/inst_phase5_lms.js` is this area's gate (320 and 1280 px, axe, five languages).

### Programmes and registration (`#/inst/prog…`, a university; docs/adr/093, 094, 103)
Organisation › Academic for the office; a learner's pages are under Grades.
| Screen | What it does |
|---|---|
| **Programmes** (`prog`) | A card per programme with its courses and electives |
| **Programme** (`prog/programme/<id>`; a learner's **My programme** `prog/mine`) | Outline (default) · Semester board · Table; a course opens over the page with its sections and what it needs and opens; a learner sees what they earned and where they stand |
| **Course catalogue** (`prog/catalogue`) | Searchable list (default) · Week of sections · By year and kind; group, sort and filters |
| **Registration window** (`prog/window`) | One form (default) · Rules as sentences; exceptions as sentences |
| **Registrations** (`prog/registrations`) | Fill per section (default) · Students with problems · Requests |
| **Import learning outcomes** (`prog/outcomes`, owner and admin) | A CASE 1.1 file or paste: side by side (default) · Three steps; Import |
| **Register for courses** (`prog/register`, a learner) | Basket with checks (default) · Build your week · Guided steps; my courses this term with Drop |

`tests/inst_phase5_prog.js` is this area's gate (320 and 1280 px, axe, five languages).

### Graduation and transcripts (`#/inst/grad…`, a university; docs/adr/101, 103)
Organisation › Academic for the office; a learner's pages are under Grades.
| Screen | What it does |
|---|---|
| **Graduation rules** (`grad`) | Nested blocks (default) · Table with versions |
| **Transcripts** (`grad/transcripts`, owner and admin) | Preview and sign (default) · Batch, a row opens its preview |
| **Degree audit** (`grad/audit`, a learner) | Progress per requirement (default) · Map |
| **What if** (`grad/whatif`, a learner) | Change and compare (default) · Scenarios |
| **My transcript** (`grad/transcript`, a learner) | The document |

`tests/inst_phase5_grad.js` is this area's gate (320 and 1280 px, axe, five languages).

### Certificates and credentials (`#/inst/cred…`; docs/adr/104, 105, 103)
Organisation › Academic for the office; a learner's credential is under Grades, every credential for life in My learning.
| Screen | What it does |
|---|---|
| **Micro-credentials** (`cred`; badges at a school or a centre) | A card per micro-credential with how many were issued and wait for review; New |
| **Definition** (`cred/micro/<id>`) | Form from outcomes (default) · Badge preview beside · From a module or Roadmap |
| **Award** (`cred/micro/<id>/award`) | Automatic, with review (default; the switch) · Who meets it · One student's evidence |
| **Certificates** (`cred/certificates`) | Preview, then issue (default) · Template and batch · PDF and digital together |
| **Issued** (`cred/issued`) | By learner or by micro-credential; each opens its page |
| **Credential** (`cred/credential/<id>`) | Its facts, the PDF, the check link; Revoke with a reason |
| **My credential** (`grades/credentials/<id>`, a learner) | The credential, Add to wallet (QR, link, code), Share |
| **My credentials** (`#/credentials`, from My learning) | Every credential, for life |
| **Public check** (`#/check/<code>`, signed out) | The answer first · Check any credential |

`tests/inst_phase5_cred.js` is this area's gate (320 and 1280 px, axe, five languages).

### Quality assurance (`#/inst/qa…`, a university, owner and admin; docs/adr/106, 103)
Organisation › Academic.
| Screen | What it does |
|---|---|
| **QA exports** (`qa`, `?template=` to start with one) | Steps with a gap check (default) · Run with a preview · History with checksums, made again |
| **QA templates** (`qa/templates`) | A plugin catalogue; a tile opens its sections and fields, then exports with it |

`tests/inst_phase5_qa.js` is this area's gate (320 and 1280 px, axe, five languages).
