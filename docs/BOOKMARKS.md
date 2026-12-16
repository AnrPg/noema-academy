# Bookmarks 🔖

A learner keeps what they want to come back to: a **whole thing** of a subject, or a **piece of text** they select. Each
bookmark has a small popover (a note, a highlight colour, take it away, all bookmarks), and one page lists them all.

| Where | What |
|---|---|
| `src/features/bookmarks/domain/bookmarks.ts` (+ tests) | the record, the account's store and its merge, finding a quote again, search and grouping |
| `src/features/study/ui/bookmarks.ts` | the 🔖 buttons in the study pages, the popover, the selection bar, the highlights |
| `src/features/bookmarks/ui/page.ts` | the page `#/bookmarks` |
| `engine/app/study.js` (`accountRecord('bookmarks')`), `engine/cloud.js` (`mergeValue`) | storage and sync |
| `engine/src/38_media.css` | the highlights and the popover |

## 1. What can be kept

| kind | from | opens at |
|---|---|---|
| `text` | a selection inside one theory block: **🔖 Bookmark** on the bar that appears over it (also 💡 Explain) | the section, the text highlighted |
| `block` | 🏷️ on a theory block (paragraph, list, callout, table, code, figure…) | the block |
| `media` | 🏷️ on a video, audio or animation block (docs/MULTIMEDIA.md) | the block |
| `section`, `chapter` | 🏷️ next to their title | the section / the chapter |
| `exercise`, `trap` | 🏷️ on an exercise or a trap card | the exercise / the trap |
| `card`, `drill`, `subject` | kinds the record and the page already know (flashcards, debug drills, a whole subject); the study pages offer no 🏷️ for them yet | their page |

A kept thing shows 🔖 instead of 🏷️; pressing it again opens its popover. One bookmark per thing (its `key`); a text can
be kept several times (by its place).

## 2. The popover

Title (or the quote), a note (saved when you leave the field), for text a colour (yellow, green, blue, pink), **Remove** and **All
bookmarks →**. It closes with Esc, ✕ or a tap outside, and stays beside what it belongs to while the page scrolls. A
highlight (`mark.bm-hl.bm-<colour>`) opens the same popover when tapped (or Enter); its tooltip is the note.

## 3. The page `#/bookmarks`

The 🔖 button of the top bar (and `#/bookmarks`) opens every bookmark of the account, newest first, grouped by subject:
search (titles, quotes, notes; accents ignored), a subject filter, kind chips with counts, and for each one **Open** (the
subject opens at that place), **Add note / edit**, **Remove** (with Undo).

## 4. Storage and sync

The account's record `a:bookmarks` (through `Noema.kv`, synced as a `noema_kv` row): an object keyed by bookmark id. Every
entry carries `upd` (ISO time); a removal is a tombstone `{id, del: true, upd}` so it travels like any change.
`engine/cloud.js` merges two copies **per entry** (the later `upd` wins, tombstones included); old tombstones are compacted.

## 5. Text that moves

A text bookmark stores the quote (≤ 1200 characters), 32 characters before and after it, its block and section. When the
section is drawn, `locate()` finds the quote again in its block (case, accents and spacing ignored; where it occurs more
than once, at the place whose context matches best), so an edit elsewhere in the block does not lose it. If the quote cannot be found, the bookmark still opens its
section.
