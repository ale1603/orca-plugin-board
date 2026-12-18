# Development

Requires Node 24 and pnpm. The panel fixtures also need Google Chrome installed (they drive the
system Chrome headless; nothing is downloaded).

```sh
pnpm install
pnpm check      # typecheck, lint, format check, unit tests, build, manifest validation
pnpm fixtures   # the panel in headless Chrome, with screenshots in .fixture-out/
pnpm fixtures --release   # the same against the panel as shipped (no React development checks)
pnpm fixtures keyboard drag   # only the fixtures whose name holds one of the words
```

`pnpm fixtures` is not part of `pnpm check` because it needs Chrome. Run it after any change to
`src/panel/` and look at the screenshots.

## Layout

- `src/shared/`: pure TypeScript used by both sides (board types, commands, queue, limits) and
  `protocol.ts`, the panel <-> worker contract.
- `src/worker/`: the worker, the only writer of the board.
- `src/panel/`: the panel, a React page bundled into `dist/panel.html`, `panel.js` and
  `panel.css`.
  - `orca-bridge.ts`: the frame API (`window.orca`) as the panel uses it, and error texts.
  - `use-board.ts`: the board from the worker. `board-model.ts` is its pure state (revisions
    within the worker's epoch, optimistic previews, refusals) and `single-flight.ts` coalesces
    reloads.
  - `session.ts`: the page's random id for description saves.
  - Dragging cards (no library): `use-card-drag.ts` is the React side; `drag-controller.ts`
    holds a drag from pick-up to drop or cancel, with its window listeners in
    `drag-listeners.ts` and its DOM reads in `drag-dom.ts`. The pure parts have unit tests:
    `drag-slots.ts` (where the pointer would drop a card), `drop-target.ts` (the `card.move`
    to send, anchored to the cards around the drop so a held push or a filtered list cannot
    shift it, and its preview), `drag-keys.ts` (keys, roving focus, keyboard moves),
    `auto-scroll.ts` (speed near an edge) and `drag-text.ts` (what the live region says).
    While a card is carried the board on screen is frozen; changes pushed meanwhile show after
    the drop, and a drag whose card or column goes away ends. A drag starts only once the
    previous change has been answered.
  - Components: `board-view.tsx`, `column-view.tsx`, `card-view.tsx`, `notice-banner.tsx`,
    `panel-states.tsx` (loading and first-load error).
  - Changing the board: every change goes through `send` with a preview computed as the worker
    will (`previewOf` in `drop-target.ts`; `actions.ts` holds what the controls get). A refusal
    shows in the toast; nothing is sent twice.
    - `quick-add.tsx` ("Add card" at a column's foot), `add-column.tsx` (the ghost column),
      `inline-edit.tsx` (renames in place), `column-menu.tsx` and `delete-column-dialog.tsx`,
      `card-editing.tsx` (card rename and delete: menu, F2, Delete, Shift+F10).
    - `search-bar.tsx` filters cards by title; `use-shortcuts.ts` holds Ctrl/Cmd+F and `N`.
    - Pure, with unit tests: `text-entry.ts` (quick add and rename: Enter, Escape, leaving the
      field, limits), `search.ts` (case- and accent-insensitive matching, the cards shown),
      `delete-column.ts` (what deleting a column offers and drops), `shortcuts.ts` (when a key
      is ours).
  - Rules and runs:
    - `rules-dialog.tsx` is a column's rules: the list (`rule-list.tsx`: on/off switch, edit,
      delete asked in the row) and the form that adds or edits one (`rule-fields.tsx`). It opens
      from the column menu's Rules… and from the rules badge in the column header.
      `use-pick-targets.ts` asks the worker for Orca's workspaces, projects and agents each time
      it opens. Without them, or with an empty list, ids are typed.
    - `run-history.tsx` is a card's runs, newest first, with retry and dismiss, shown in the
      card drawer. The run chip on each card is drawn by `CardBody`.
    - Pure, with unit tests: `rule-draft.ts` (the form's draft, its problems found with the
      worker's own field parsers, and the command it sends) and `run-view.ts` (chip labels and
      explanations, history rows, when retry is offered and why it is off, and what the live
      region says when runs change).
    - A modal dialog covers the toast, which is then also not read out. So a dialog shows the
      newest message itself (`useNewMessage` in `actions.ts`).
  - The card drawer (`card-drawer.tsx`) opens on a click or Enter on a card: the title (Enter or
    leaving the field renames, Escape puts it back), a column picker (a menu, so arrow keys
    move nothing until a column is picked), the description and the card's runs. It is not
    modal: Tab stays inside, Escape closes it and the focus goes back to the card (to its
    column's Tab stop, or the search field, when a search hides the card or it was deleted).
    In a sidebar 440 px wide or less it covers the board, which is then `inert`. A drag
    released over it drops nothing.
    - `description-editor.tsx` (Write / Preview, the save line) and `use-description.ts` (reads
      the text once the card's earlier saves have landed).
    - `description-saver.ts`, with unit tests: one saver per card for the page's life. Saves of a
      card never overlap and end with the newest text; refused text is kept and sent again only
      by the next edit or Retry; text over 20,000 characters waits until it is shorter (no send on a
      pause); `leave()` sends everything at once on `pagehide`, as a best effort only.
    - `descriptions.ts` sends a save with the page's `session` and a growing `seq`.
    - `markdown.ts`, with unit tests: the preview (markdown-it, raw HTML shown as text, links and
      images drawn as inert text with their address; only http, https and mailto count as links).
  - `ui/`: small primitives for the later tasks too. `menu.tsx` (WAI-ARIA menu button, placed
    inside the panel by `place.ts`), `dialog.tsx` (modal `<dialog>`: focus kept inside and given
    back), `toast.tsx` (one polite message at a time; `toast-state.ts` decides when it goes).
  - Styles: `base.css`, `board.css`, `edit.css`, `rules.css`, `drawer.css`, `states.css`,
    `ui/ui.css`. Colors come only
    from Orca's `--orca-*` frame variables, mixed with `color-mix()` for tints;
    `panel-css.test.ts` fails on a hard-coded color or a variable Orca does not set.
- `test/`: the fake host, fake storage and fake worker `orca` used by the worker tests, and
  `test/fixtures/`, the panel harness.

The panel holds no state of its own across loads. The manifest asks Orca to keep the page while the
panel is hidden (`whenHidden: "keep"`), but Orca may still close it without notice, so every mount
loads the board from the worker and text is saved as it is typed. Commands are never sent twice by
the panel (one that timed out may have been applied); a refusal shows the board the worker sent
back, and a failure reloads it.

## Panel fixtures

`scripts/fixtures.mjs` builds the panel with React's development checks into
`.fixture-out/panel/`, bundles `test/fixtures/run.ts` with esbuild (the harness imports the worker
sources) and runs it. Each fixture page:

- runs over the real worker: `wire()` from `src/worker/wire.ts`, so `BoardService` with the same
  request parsing and size checks, on `FakeStorage` and the fake host;
- is served from a made-up origin with the CSP Orca sends with frame documents; every other
  request is refused, so a panel that tries the network fails the run;
- gets a `window.orca` from `frame-shim.ts` whose `plugin.request` reaches the worker through a
  Playwright binding (errors keep their `code`, `timeoutMs` is honored) and whose `plugin.on`
  hears the worker's `board.changed` posts;
- gets the `light` or `dark` class and every `--orca-*` variable from `tokens.ts` on `<html>`, as
  Orca does, before the panel's script runs;
- fails the run on any console error or warning and any uncaught page error.

All data is invented (`seed.ts`). The panel renders in `StrictMode` in this build, so every mount
loads the board twice; do not count `board.load` requests to the exact number.

### Writing a fixture

A fixture is `{ name, run(context) }`; add it to the list in `test/fixtures/run.ts`.

```ts
export const myFixture: Fixture = {
  name: 'Something the person does',
  async run({ check, open }) {
    const scenario = await open({ width: 320, theme: 'dark', setUp: seedBoard }, (opening) => {
      // Before the page loads: hold or fail requests here.
      opening.hold('board.load')
    })
    await check('what must be true', async () => {
      // assert with node:assert/strict; Playwright locators on scenario.page
    })
    await scenario.shot('my-fixture-dark-320')
  }
}
```

`open(options, prepare)` options: `theme` (`light` or `dark`), `width` and `height` of the viewport,
`reducedMotion`, and `setUp({ storage, host })` to fill storage and the fake host before the
worker starts. The runner closes every page it opened and checks its console.

A scenario has:

| Member                             | What it is                                                                                        |
| ---------------------------------- | ------------------------------------------------------------------------------------------------- |
| `page`                             | The Playwright page.                                                                              |
| `storage`, `host`                  | The fake storage and fake host under the worker.                                                  |
| `requests`                         | Every request the page sent, `{ name, input }`, in order; commands are `board.command`.           |
| `errors`                           | Console errors and warnings and page errors so far.                                               |
| `hold(name)`                       | The next request `name` waits; `release()` lets it through, `fail(code, message)` rejects it.     |
| `fail(name, code, message)`        | Every request `name` fails until `stop()`.                                                        |
| `push(event, payload)`             | Delivers a post to the page as if the worker had made it.                                         |
| `request(name, input)`             | Asks the worker directly, as another panel would (its changes reach the page by `board.changed`). |
| `board()`                          | The board as the worker stored it.                                                                |
| `setTheme(theme)`, `resize(width)` | Change the theme in place (as Orca does) or the viewport.                                         |
| `shot(name)`                       | Saves `.fixture-out/<name>.png`.                                                                  |

`page-helpers.ts` finds things by role and name (`column(page, 'Review')`, `card(page, title)`,
`notices(page)`, `toast(page)`), the way a screen reader does. `drag-helpers.ts` drags as a
person does (`grab`, `moveTo`, `dragTo`, then `settled`), reads back the commands sent and the
drag's live region, and seeds a plain board with given titles. `edit-helpers.ts` finds the quick
add, menus and dialogs, says what has the focus (`focusedName`) and waits for the worker
(`answered`). `rule-helpers.ts` finds the rules dialog's fields by label and the text under each.
Its `seedAgents(host)` gives the agents Orca lists, and keeps the worker's check of live runs
(at most every 30 s) from ending the runs a long fixture starts in `ws-main`. Run states come
from the fake host: `holdNext('agentLaunch')` keeps a run launching, and `emitStatus` sends the
agent's reports. `reply(name, value)` on a scenario answers a request in place of the worker until
stopped. Playwright will not click a control marked `aria-disabled`; a person can, so fixtures
that check what such a control says use `click({ force: true })`. `drawer-helpers.ts` finds the
card drawer's fields, says what it shows and what has the focus in it, picks a column, and reads
the descriptions the page saved and the worker stored.

Playwright drops a binding call made while the page unloads. `frame-shim.ts` keeps a request made
during a real `pagehide` in the tab's `sessionStorage` and sends it from the next page of the tab
before the panel starts, as if Orca relayed it. Orca's source suggests it does not (its frame host
stops listening before the page goes), so the fixture that relies on this says so in its name, and
it covers only the panel's best effort; the saves that count are made while the page lives.

A scenario opened with `clock: true` runs its page's timers on Playwright's clock. `stopClock(page)`
(edit-helpers.ts) stops them, and `page.clock.runFor(ms)` moves them on, so a check that something
was sent at once, not after the save pause, does not depend on the machine's speed.

Screenshots and the built files go to `.fixture-out/`, which Git ignores. Screenshots for the
README are made from the same invented data.

## Release

- `pnpm images` builds the panel as shipped and runs `test/fixtures/images.ts`, which writes
  `images/board.png` and `images/card.png` (2080x1300, dates in en-US and UTC) and `images/icon.png` (128x128, drawn with
  boxes in Chrome), and prints each one's size and SHA-256. Look at them, then copy the hashes
  into `docs/catalog-entry.example.json`: `pnpm validate` fails while they differ.
- `pnpm build` also writes `dist/THIRD_PARTY_NOTICES.txt`, the license of every package bundled
  into `dist/`.
- `pnpm validate` checks the manifest's images against Orca's limits (PNG, size, bytes) and
  `docs/catalog-entry.example.json` against Orca's catalog schema
  (`scripts/orca-catalog.v2.schema.json`, a copy of upstream's) and the manifest. Its `commit` and
  `contentHash` are placeholders; after the release commit, `orca plugin release-entry .` prints
  the real entry.
- To release: raise `version` in `orca-plugin.json`, the catalog entry and `CHANGELOG.md`, run
  `pnpm check`, commit (with `dist/`), tag the commit `vX.Y.Z` (`git tag -a`) and push the tag.
  Orca's Git URL install picks the newest version tag.
