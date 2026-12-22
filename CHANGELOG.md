# Changelog

## Unreleased

- Added: an "Open in Orca" button on every run in the card drawer that has an agent. It shows the
  run's terminal (its conversation) in Orca, or its workspace when the run has no terminal. It
  changes nothing on the board, so it also works on a read-only board. This needs one new
  capability, `workspace:write` (Orca's `terminal.focus` and `workspace.open`); Orca asks to
  approve the plugin again after the update.
- Changed: the state of a run that ended without Orca saying how is now "No result" (it was
  "Unknown"), since it also covers a terminal that was closed or a plugin that was stopped.
- Fixed: a run no longer ends as "finished, outcome unknown" when Orca reports the new agent as
  `done` with no outcome in its first 30 seconds. A fresh agent sits idle at its prompt until the
  launch prompt goes in (seen in a real Orca: `done` at 3 s, `working` at 5 s). A real end carries
  an outcome and still ends the run at once.

## 0.1.0 (2026-12-22)

First release. Installed in a real Orca, where the panel and its language were checked; the rest of
`docs/manual-test.md` (agent runs, bots, GitLab import) is still to be run there.

- A board of columns and cards in Orca's right sidebar: add, rename, reorder and delete columns;
  add, rename, move and delete cards, with the pointer or the keyboard; search by title.
- A card drawer with the title, the column, a Markdown description saved as you type, and the
  card's runs.
- Column rules: moving a card into a column starts an agent with the rule's prompt, in an existing
  workspace or in a new workspace for the card. One run per rule at a time, at most once per move,
  with retry and dismiss.
- Run states: queued, launching, running, needs you, done, failed and unknown, following Orca's
  agent status. Live runs are checked against Orca's lists when the plugin starts and when the
  panel loads; a missing terminal closes its run only once Orca has named that terminal.
- A card whose run is launching, running or needs you cannot be deleted, alone or with its column,
  until that run is dismissed under Runs in the card.
- A saved board that cannot be read shows as an error with Try again, not as an empty board, and
  a board that looked empty at start is read again before the first write.
- Rules can run as an Orca bot: the rule editor lists the bots, and picking one sets the bot's agent
  and its home workspace.
- Import open GitLab issues as cards through the GitLab CLI (`glab`): search or paste an address, tick
  what to add and the column. The issue's text becomes the description and its short name shows
  under the title. Importing starts no rules. Read-only: nothing is written to GitLab.
- Follows Orca's light and dark themes. Needs Orca 1.4.291 or later.
- English and Spanish, chosen from Orca's language (anything else shows English): the panel, the
  errors the worker sends and the default column names of a new board. Saved column names, card
  titles and the messages of past runs keep the language they were saved in.
