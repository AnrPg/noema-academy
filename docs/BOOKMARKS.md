# Bookmarks 🔖

A learner keeps what they want to come back to: a **whole thing** of a subject, or a **piece of text** they select. Each
bookmark has a small popover (a note, a highlight colour, take it away, all bookmarks), and one page lists them all.

| Where | What |
|---|---|
| `src/features/bookmarks/domain/bookmarks.ts` (+ tests) | the record, the account's store and its merge, finding a quote again, search and grouping |
| `src/features/study/ui/bookmarks.ts` | the 🔖 buttons in the study pages, the popover, the selection bar, the highlights |
| `src/features/bookmarks/ui/page.ts` | the page `#/bookmarks` |
| `engine/app/study.js` (`accountRecord('bookmarks')`), `src/features/sync/domain/kv-merge.ts` (`mergeValue`) | storage and sync |
| `src/composition/study-area.ts` (`accountRecord('bookmarks')`, since TD-13 A/B: `engine/app/study.js` is deleted) | the study area's storage of them, synced by `src/features/sync/domain/kv-merge.ts` (`mergeValue`) |
| `src/features/study/ui/css/media.css` | the highlights and the popover |

## 1. What can be kept

| kind | from | opens at |
|---|---|---|
| `text` | a selection inside one theory block: **🔖 Bookmark** on the bar that appears over it, docked at the foot of a touch screen (also 💡 Explain) | the section, the text highlighted |
| `block` | 🏷️ on a theory block (paragraph, list, callout, table, code, figure…) | the block |
| `media` | 🏷️ on a video, audio or animation block (docs/MULTIMEDIA.md) | the block |
| `section`, `chapter` | 🏷️ next to their title | the section / the chapter |
| `exercise`, `trap` | 🏷️ on an exercise or a trap card | the exercise / the trap |
| `card`, `drill`, `subject` | kinds the record and the page already know (flashcards, debug drills, a whole subject); the study pages offer no 🏷️ for them yet | their page |

The button is a line icon (an empty bookmark; filled once kept); pressing it again opens its popover. One bookmark per
thing (its `key`); a text can be kept several times (by its place).

A text can also be kept **in an exercise** (since 2026-12-20): a selection inside one of its fields with the pack's own words
(`[data-nf]`, not inside a button: the question, its code, the explanation, the fix of a find-the-bug or a flaw) shows the
same bar. Its `bid` is `ex:<exercise id>/<field>`, it has no `sec` (a section's highlights never take it), it opens at
`#/ex/<id>`, and the card draws its highlight again each time it is drawn (`watchExerciseText`).

**In the tutor's chat** (since 2026-12-20): each reply of the character has 🔖 in its bar (beside copy and regenerate),
kind `reply`, key `reply:<conversation id>/<turn id>`; a text selected in a reply shows the same bar (🔖 · 💡) and is kept
with `bid` `chat:<conversation id>/<turn id>`, no `sec`. Both open at `#/talk/<conversation id>/<turn id>`: the subject's
page with the drawer on that conversation, scrolled to that reply (outlined a moment), its highlights drawn. The study
area hands the tutor these bookmarks (`TutorPort.useBookmarks`, `chatBookmarks` in `src/features/study/ui/bookmarks.ts`).
Escape on a bookmark's popover closes the popover only, not the drawer. Tested by `tests/tutor_chat.js` (§8).

## 2a. Where the buttons are (🔖 and 💡 on every part of a lesson)

Chosen 2026-12-18 (option D of the design comparison): the buttons never sit on the text and never all show at once.

* **A mouse on a wide screen** (`hover:hover`, `pointer:fine`, ≥ 1024 px): 🔖 and 💡 sit in a rail in the margin, beside
  the part the pointer is on or the keyboard is in (`:hover`, `:focus-within`). Narrower, they show in the part's top corner
  on hover. Items inside a part (a list item, a term, a table row) keep their own 💡 on hover.
* **A touch screen** (`hover:none`; `html.lb-tap`, `src/features/study/ui/lessonbar.ts`): no part shows them. A tap on a
  part (a paragraph, a picture, a note, an exercise's question; not a link, a term, a word with language help, a control or
  a flashcard) outlines it and opens a bar at the foot of the screen, above the tabs: **Bookmark** (Bookmarked) ·
  **Explain** · **Ask <character>** · **Media** (an exercise) · **Close**. The bar presses the part's own buttons, which stay
  in the page, hidden but reachable by the keyboard and screen readers. Escape, Close, a tap elsewhere, scrolling about a
  screen away or another page closes it. Only a plain single tap counts (`gestureOf`): a double or triple tap, a
  drag or scroll (the finger moves > 10 px, or the browser takes the gesture over), a long press (≥ 0.5 s), two fingers or
  a click with a modifier key stay the system's (select a word, zoom, scroll, the system menu); a single tap waits 0.3 s
  for a second one before the bar opens. The first lesson shows a hint once ("Tap any part of the lesson…").
* **A kept bookmark** always shows: filled, in the character's colour, in the rail; a small ribbon at the part's edge on
  a touch screen.
* **Settings › Studying › "Always show the bookmark and explain buttons…"** (`settings.lessonButtons`, `html.lb-always`):
  the buttons faintly on every part, as before, touch screens included.
* **A text selection on a touch screen:** its bar (🔖 Bookmark · 💡 Explain) docks at the foot of the screen, so the
  system's own menu by the selection (Copy, Look Up…) never covers it, and comes 1.5 s after the selection last changed
  (`SETTLE_MS`), when the handles are no longer being dragged. With a mouse it appears over the selection as before.

Styles: `engine/src/96_lessonbtns.css`.
That sheet is now `src/features/study/ui/css/lessonbtns.css` (P4, 2026-12-24), at the same place in `engine/engine.css`.

## 2. The popover

Title (or the quote), a note (saved when you leave the field), for text a colour (yellow, green, blue, pink), **Remove** and **All
bookmarks →**. It closes with Esc, ✕ or a tap outside, and stays beside what it belongs to while the page scrolls. A
highlight (`mark.bm-hl.bm-<colour>`) opens the same popover when tapped (or Enter); its tooltip is the note.

## 3. The page `#/bookmarks`

The 🔖 button of the top bar (and `#/bookmarks`) opens every bookmark of the account, newest first, grouped by subject:
search (titles, quotes, notes; accents ignored), a subject filter, kind chips with counts, and for each one **Open** (the
subject opens at that place), **Add note / edit**, **Remove** (with Undo).

## 4. Storage and sync

On the device the bookmarks are one object keyed by bookmark id, `a:bookmarks` (through `Noema.kv`): the study pages and
the page read and write it whole. Every entry carries `upd` (ISO time); a removal is a tombstone `{id, del: true, upd}` so
it travels like any change; tombstones older than 120 days are compacted away.

In the cloud every bookmark is **its own row** of `noema_bookmarks` (cloud/supabase.sql §17c, an entry table like the source
files and the bridges, docs/CLAUDE_CONNECTOR.md §Tables), owner only (row-level security):

* `src/features/sync` compares each write of `a:bookmarks` with the copy before it and queues only the entries that changed
  (a tombstone compacted away removes its row); a push sends them, a pull rebuilds the device's object from the rows plus
  what it has not sent yet. A note edited on a phone sends one small row, not the whole list.
* The server keeps the **later change of each entry**: an update whose `meta.upd` is earlier than the row's is ignored, so
  a device that was offline cannot bring back a bookmark removed since, nor undo a later note.
* §17c moves a list written before the table (a `noema_kv` row `a:bookmarks`) into rows; the first pull of each table on a
  device also sends up entries only that device had.
* Tested by `tests/bookmarks_sync.js` (two devices against the mock Supabase) and `tests/sql_policies.py`.

## 5. Text that moves

A text bookmark stores the quote (≤ 1200 characters), 32 characters before and after it, its block and section. When the
section is drawn, `locate()` finds the quote again in its block (case, accents and spacing ignored; where it occurs more
than once, at the place whose context matches best), so an edit elsewhere in the block does not lose it. If the quote cannot be found, the bookmark still opens its
section.
