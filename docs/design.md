# Board for Orca: design

An Orca plugin that adds a task board to the right sidebar. Cards live in columns; **moving a card into a
column starts that column's rules**, each rule being an agent, a prompt and a place to run.

Status: approved. The worker and the panel are implemented; the open points of section 9 are checked in a
real Orca before the first release.

## 1. Goal and non-goals

Goal: a reactive to-do board for people who run coding agents in Orca. You drop a card into "Review" and the
review agent starts on it, instead of a schedule polling for work.

Non-goals for v1:

- Importing tasks from any tracker but GitLab (not GitHub, Jira, Linear). GitLab issues are imported
  through the GitLab CLI (section 3.5); other cards are typed in by hand.
- Writing anything to a tracker, or refreshing an imported card from its issue. Import reads once.
- Images pasted into card descriptions.
- Orca's browser client and the mobile app. Desktop only.
- A full-page view. Orca plugins contribute sidebar panels only.

## 2. Rules for a public plugin

This repository is public and installable by anyone, so:

- No private data of any project, company or person: no names, hosts, repositories, labels, tokens, e-mail
  addresses or screenshots from real work. Fixtures, tests, docs and screenshots use invented data only
  (columns such as "Todo", "Doing", "Review", "Done"; cards such as "Write the release notes").
- No network access of its own and no telemetry. Orca denies network to panel frames anyway; the worker opens
  no connection itself. The one exception is the GitLab CLI, run on request (`src/worker/system-port.ts` is the
  only file that starts a program, with `execFile` and a list of arguments, never a shell).
- Nothing is read from outside the plugin's own `storage` and the host API methods the manifest declares, apart
  from each bot's `bot.json` (to learn its agent) and what `glab` returns.
- Code comments and docs are in English. The panel's text is in English or Spanish, whichever Orca's
  language (`orca.locale`, read once at start) is; any other language gets English. The text lives in
  `src/shared/messages/`, one file per area and language, and `src/shared/i18n.ts` looks it up. The
  worker has no locale of its own: the panel sends it with `board.load`, and a board that has never been
  changed gets its default column names in that language. What was stored keeps the words it was stored
  with (column names, a run's message). The agent prompt (`launch-text.ts`) and the manifest stay in
  English. A new language is one more `Record<MessageKey, string>`; the compiler lists what is missing.
- The author, repository and license fields in the manifest are public. Git commits use a public identity.

## 3. Behavior

### 3.1 Board

- One board per Orca installation (v1). Columns left to right, each with a name, a card count and a rules
  button. Cards stack vertically.
- Create, rename, reorder and delete columns. Deleting a column asks what to do with its cards (move to
  another column, or delete them). Cards are deleted with their queued runs; a card with a run in flight
  (`launching`, `running`, `needs-you`) is not: the delete is refused until that run is dismissed under
  Runs in the card, as nothing else could dismiss it once the card is gone and it would hold its rule.
- Quick add at the foot of a column: type a title, Enter creates the card. `N` focuses the quick add of the
  first column.
- Drag a card between columns or within one: live gap where it will land, auto-scroll near the edges. Full
  keyboard alternative: space to pick up, arrows to move, space to drop, Escape to cancel, with live
  announcements.
- Search box filters cards by title.

### 3.2 Card drawer

Click a card to open a drawer: editable title, description (Markdown source with a rendered preview),
column picker, the card's run history. The description autosaves; closing the drawer or switching card never
loses text. It is sent a moment (300 ms) after typing stops, when its field loses the focus and when the
drawer closes; the title is renamed on Enter and when its field loses the focus, the panel's whole frame
included. A description holds at most 20,000 characters: past that its counter turns red, and nothing is
sent until the text is shorter (leaving the field says it was not saved), so text over the limit is lost
when the panel is closed.

### 3.3 Rules

A column holds zero or more rules, each with:

- `name`
- `enabled`
- `agent`: an agent id as Orca names it (for example the id `agents.list` reports in `agent`, at most 64
  characters). The editor suggests the ids Orca lists for the focused workspace and also accepts a typed one.
- `prompt`: what to ask the agent to do.
- `target`: where it runs, one of
  - **existing workspace**: the person picks one from `workspace.list`; the agent starts in a new terminal of
    that workspace (`agent.launch`);
  - **new workspace per run**: the person picks a project from `project.list` (git projects only, not hidden
    ones); the rule keeps the project's `hostId`, because the same project can exist on more than one host.
    Every run creates a workspace (new branch and worktree) and starts the agent there (`workspace.create`
    with `agent`). An optional name template accepts `{title}`. A project whose setup script is set to ask
    makes Orca refuse the call; the run then fails with a message that says so.

Titles, names and prompts cannot hold control characters (ESC included) or text-direction marks; prompts and
descriptions may hold newlines and tabs. Orca's own limits on ids apply: 1,024 characters for workspace,
project, host and terminal ids, 64 for an agent id.

The editor keeps what was typed when Escape or a press outside leaves the form; if the rule's name, agent,
prompt or target is changed elsewhere meanwhile (another panel), that draft is dropped with a message
instead of being saved over the newer rule. A list Orca could not give is named as such ("Orca could not
list workspaces"), apart from one that is empty, and an id can be typed in either case.

Moving a card into a column queues one run per enabled rule of that column. Creating a card directly in a
column does the same. Reordering inside a column never does.

### 3.4 Runs

Each queued run goes through: `queued` → `launching` → `running` → `done` | `failed` | `needs-you`, or
`unknown` after a restart that cannot tell. Rules:

- At most one run in flight per rule. Further runs of the same rule wait in `queued`, in order.
- A column chip on each card shows its state (queued, launching, running, needs you, done, failed, unknown).
  The drawer lists history with a retry for `failed` and `unknown`.
- `needs-you` appears when the agent reports it is blocked or waiting for a person.
- A run can be dismissed by hand, and only a run of a rule that is on can be retried. Orca sends no event
  when a terminal closes, so the worker checks the live runs against Orca when it starts and again when the
  panel loads the board (at most every 30 seconds, in the background). A live run whose workspace Orca no
  longer lists is closed as `unknown`. A run in an existing workspace is also closed as `unknown` when Orca's
  agent list leaves out its terminal, but only once Orca has named that terminal at least once (in a status
  event or an earlier list): Orca lists an agent only after it first reports, so before that an absent
  terminal proves nothing, and closing the run would start the rule's next card beside a live agent. A
  run in an existing workspace whose agent Orca lists as finished becomes `unknown` too, as Orca does not
  say how it ended. (A run in a new workspace has no terminal to look up; only its workspace is checked.)
- At most 200 runs wait in `queued` at a time: a move or a retry that would pass that is refused ("Too many
  queued runs; dismiss some or wait").

The prompt the agent receives is the rule's prompt followed by a short card block (title, column, then the
description up to a fixed cap with a truncation note). Card text is data typed by the user; it is not
escaped further. The whole prompt stays within the host's 4,096-character limit: the agent receives the
card title, the card's link when it has one (at most 300 characters) and as much of the description as fits (at
least about 1,300 characters, more when the prompt is short); longer text stays in the card.

### 3.5 Bots and GitLab issues

**Bots.** An Orca bot's home is a folder workspace under `~/.orca/bots/<folder>/` with a `bot.json` (`id`, `name`,
`agent`, `avatar`, `members`). The plugin has no bot concept of its own: `board.pickTargets` lists the workspaces
whose path is such a home, with the agent read from `bot.json`, and the rule editor's **Bot** menu sets the rule's
agent and an `existing` workspace target to that home. The agent then loads the bot's own files natively.

**GitLab issues.** `board.gitlab.search` runs `glab api [--hostname <host>] <endpoint>` (open issues, assigned to
the person or matching a text; a pasted issue address names its own host and project) and keeps what it found in
the worker, keyed by issue address. The panel gets titles, short names and labels only. `board.gitlab.import`
sends the addresses ticked; the worker adds one card per issue at the foot of the column (`link` = address and short
name), skips an address that is already a card, and stores each description, all inside the serial chain, so no
agent can start before its text exists. Importing queues no run, in any column: a card starts rules when it is moved.
Text from GitLab has control and direction characters stripped before it is stored or shown.

## 4. Architecture

```
orca-plugin-board/
  orca-plugin.json        manifest (execution: trusted-worker)
  src/worker/             Node worker: single writer of the board, queue, launcher
  src/panel/              HTML panel (bundled to one page): board UI
  src/shared/             pure TypeScript used by both: types, commands, queue, card state
  src/shared/protocol.ts  typed requests and events between panel and worker
  test/                   unit tests, worker tests with a fake host, panel fixtures
  docs/
```

### 4.1 Manifest

- `manifestVersion: 2`, `execution: "trusted-worker"`, `main` the worker, `pluginApi: 1`.
- `contributes.panels`: one panel `board`, `ui: "html"`, a built-in icon, `whenHidden: "keep"` (Orca 1.4.291 and
  later), so hiding the panel does not reload the page and drop what is being typed (see 4.3).
- `contributes.events`: `agent.status.changed`, `workspace.removed`.
- Capabilities: `storage:own`, `workspace:read` (list workspaces and projects, receive workspace events),
  `workspace:create`, `workspace:write` (only to show a run's terminal or workspace: `terminal.focus`,
  `workspace.open`), `agent:launch`, `agent:read` (status events, agent kinds). Nothing else. No
  `terminal:*`, no `automation:*`, no `secrets:own`.
- `engines.orca` set to the newest `Since` of anything used; confirmed with Orca's plugin validator.
- Orca asks the person to approve a `trusted-worker` on install; the description says what it does with that
  authority.

### 4.2 Worker

The worker owns all state. It is the only writer of `storage`. It applies one command at a time (a serial
chain), validates it, persists, runs the queue pump, and answers the panel. It also subscribes to
`agent.status.changed` and `workspace.removed` to advance runs. Launches run outside the chain, one lane per
rule, so a launch that is slow or never answers holds up its own rule only; each state change they make goes
back through the chain as a compare-and-set. The questions asked of Orca to check live runs have 5 seconds in
all; past that the runs are left as they are, a run that was `launching` becomes `unknown` all the same, and
the person gets a notice.

### 4.3 Panel

A single bundled HTML page rendered in Orca's isolated frame. It holds no authority: it reads state, sends
commands with `plugin.request`, and listens to worker pushes (`orca.panels.post`) and `storage` changes. It
styles itself only with Orca's `--orca-*` variables so it follows light and dark themes. Optimistic UI for
drags, with rollback and reload if the worker refuses a command. The manifest asks Orca to keep the page while
the panel is hidden, but that is a hint: Orca may still close it without notice (to make room for another
page, after a long time hidden, when the plugin changes), and what a closing page sends may never reach the
worker. So the panel saves as it goes (see 3.2), loads its state from the worker on every load, and relies on
nothing transient; `pagehide` only adds a best-effort send. A kept page keeps running while hidden, so its
only background work is the reload that follows the worker's pushes, at most one at a time.

### 4.4 Protocol

Typed in `src/shared/protocol.ts`, shared by both sides. Every input is JSON of at most 64 KiB; the worker
refuses a larger one before it reads it.

Every answer to `board.load` and `board.command`, and every push, carries the worker's `epoch`: a random id
it makes each time it starts. The revision only grows within one epoch (a damaged board replaced at start,
or cleared storage, begins again at a lower one), so the panel compares revisions only within an epoch: a
load from another epoch is taken as it is, a push from another epoch makes it load, and a command answer
from another epoch is not applied but followed by a load.

- `board.load` → `{ data, readOnly, newerVersion, notices, epoch }`: the whole board, whether it is
  read-only, whether it was saved by a newer version (then `data` is an empty board that the panel does not
  show: it shows only the notice to update the plugin), and lines to show the person. While the saved board
  cannot be read, `board.load` fails with the reason (the panel shows "The board could not be loaded" and
  Try again, or keeps a board it already shows); a later load tries again. Orca answers a read of a store
  file it cannot read for a moment as if the store were empty, so a missing board with descriptions or a
  damaged copy still stored counts as unreadable too; when both the board and the key list read as empty,
  the first write reads the board again and, if it is there, refuses every write until the plugin starts
  again. Descriptions are never pruned in a session that found no board.
- `board.command` `{ command }` → `{ ok: true, data, epoch }` or `{ ok: false, error, data, epoch }` with the
  current board. A command names what it changes by id and is applied to the board as it is when it arrives;
  there is no revision check, so the panel must never send a command again on its own (one that timed out may
  have been applied).
- `board.description.get` `{ cardId }` → `{ text }`.
- `board.description.set` `{ cardId, text, session, seq }` → `{ ok: true, applied }` or `{ ok: false, error }`.
  `session` is an id the page makes when it loads and `seq` counts its saves; a save is ignored
  (`applied: false`) only when a save of the same page with the same or a higher `seq` has already been
  applied to that card, so a reloaded page's first save is never lost.
- `board.pickTargets` → workspaces, git projects (with their host), the agent ids Orca lists and the bots (name, home workspace id,
  agent), for the rule editor, and `failed`: the sources that could not be read. A source that fails is empty and named there;
  the others still answer.
- `board.gitlab.settings` → `{ host }`: the host of the last search that worked. `board.gitlab.search` `{ host, query,
  mine }` → `{ items, truncated }` (at most 20 issues) or a failure with `glab`'s own reason. `board.gitlab.import`
  `{ columnId, urls }` → `{ added, skipped, notice }`; it refuses an address the last search did not list.
- `board.notices.dismiss` `{ notice }` → `null`: the person dismissed that notice, so later loads leave it
  out (until the worker starts again). The reason a board is read-only is never dropped. The panel sends it
  once and ignores a failure: the notice then shows again on the next load.
- Pushes: `board.changed` `{ epoch, revision }`, after every stored change (at most about ten a second; the
  newest revision always goes out). The panel reloads when it is behind, or when the epoch is not its own.
  While a card is carried, the board a reload brings waits for the drop, and during a pointer drag so does
  the banner above the board (a failed reload included), so nothing moves under the pointer.

Commands are the pure functions of `src/shared`: add/rename/move/delete card, column commands, rule
commands, retry, dismiss. They are validated for sizes, ids and characters and refuse unknown fields.

## 5. Data

`storage` keys:

- `board`: `{ version, revision, columns, cards, runs }`. Columns hold their rules; a rule that creates
  workspaces holds the project's `hostId`. Cards hold title, column, `moveSeq` (incremented on every move into
  a column, part of the run key), timestamps and, for an imported issue, `link` (`url`, `ref`). Their order in the list is their order in the column.
- `settings`: `{ host }`, the GitLab host of the last search that worked.
- `desc:<cardId>`: `{ text }`, kept out of `board` so a drag never rewrites text.
- `board.corrupt-<time>`: at most one, the last damaged board, kept aside.

Limits: title 300 characters, description 20,000 characters, rule prompt 2,000 characters, at most 300 cards,
50 columns, 10 rules per column, 200 queued runs. Run history keeps the latest 10 per card; a run message is
cut to 200 characters. The version number is bumped whenever the stored shape changes, with a migration;
unknown future versions are left untouched, nothing is written, and the panel shows no board, only a notice
to update the plugin (an empty board would look like lost cards).
(`hostId` in a rule target, `link` in a card and `reported` in a run, the mark that Orca has named the run's terminal, were
added to version 1 before any release; boards without them still load.)

### 5.1 Storage budget

Orca lets a plugin store at most 256 KiB in one value (compact JSON, UTF-8 bytes), 1,024 keys, and 5 MiB for
the whole store, counted as the file Orca writes, pretty-printed. So the plugin keeps well inside:

- `board`: a soft budget of 200 KiB and a hard one of 250 KiB. Past the soft budget the oldest finished runs
  (done, failed, unknown, dismissed) are dropped, never a queued or running one. What would add something
  (a card, a column, a rule, a run queued by a move or a retry) is refused when the result would still be
  over the soft budget, with "The board is full". An edit (a rename, a move, a delete) may use up to the hard
  budget. A run changing state is never refused, since its agent has started: it may use up to Orca's own
  cap. A full board can therefore always be cleaned up by deleting cards, and its runs keep their state.
- Descriptions: at most 4 MiB of stored text in all. The sizes are read when the worker starts and kept up to
  date. A save that makes them bigger than that is refused ("no room left for descriptions"); one that makes
  them smaller never is, and deleting a card deletes its description.
- A damaged `board` is moved to `board.corrupt-<time>` before a fresh board is started, so nothing is silently
  lost. An older copy is deleted once the new one is stored, and a damaged value there is no room to keep
  (too large for one value, or the store is full) is replaced with a notice that says so.

## 6. Launch and tracking

Run key: `cardId:moveSeq:ruleId:attempt` (attempt grows on retry). The worker records a run as `launching`
**before** calling the host and as `running` with the returned `terminalId` (or workspace id) after. Orca has
no idempotency key for these calls, so the guarantee is at most once: after a crash a `launching` run is
shown as `unknown` with a retry button, never relaunched on its own.

State comes from `agent.status.changed`, matched by terminal id (existing-workspace rules) or workspace id
(new-workspace rules): `working` → `running`, `blocked`/`waiting` → `needs-you`, `done` with
`outcome: success` → `done`, any other outcome → `failed`, no outcome → `unknown`. The main agent's state counts,
not the sub-agents'. On startup, and when the panel loads (see 3.4), the worker reconciles live runs against
`agents.list` and `workspace.list`: a workspace Orca no longer lists ends the run as `unknown`; so do a
terminal it no longer lists (once it has named that terminal; the mark is stored on the run, so it
survives a worker restart) and an agent it lists as finished, for existing-workspace runs. `agents.list`
returns at most 50 rows and does not say when it cut the list, so a full answer proves nothing about a
terminal it leaves out; neither does a list with a row Orca cannot tie to a terminal. The answer is applied
only to runs nothing changed while Orca was answering, so an event that came meanwhile is not undone.

Errors the person can read: workspace or project gone, agent not installed, Orca refusing the call
(rate limit, not permitted), worker restarted. Each ends in `failed` or `unknown` with the message, and the
rule keeps working.

## 7. Quality bar

- Looks native: Orca's tokens only, spacing and radii matching Orca's own panels, no hard-coded colors, no
  layout shift on drag, `prefers-reduced-motion` respected.
- Accessible: labelled controls, focus return when the drawer closes, live region for drag and run
  announcements, drag fully usable by keyboard.
- Works in a narrow sidebar and scales when the person widens it; columns scroll horizontally.

## 8. Testing

- Unit tests for the pure logic: commands, limits, queue order, one-in-flight per rule, run keys, state
  mapping, migrations.
- Worker tests against a fake host that records every call and can fail, delay or reorder replies and
  events: at-most-once launching, restart reconciliation, stuck runs, serial command handling.
- Panel fixtures rendered in headless Chrome in light and dark, with screenshots of invented data, checking
  drag, keyboard drag, drawer autosave and the empty, error and loading states.
- `orca plugin` validation of the manifest before every release.
- Manual checklist run by the maintainer in a real Orca (install from folder, approve capabilities, move a
  card, watch a real agent start, restart Orca mid-run; type in a description or a title and hide the panel
  at once with the keyboard, then show it again: the text is still there and stored).

## 9. Open points to settle against a real Orca

1. Does `agent.status.changed` carry the `terminalId` of a terminal started with `agent.launch`, and the
   workspace id of one started by `workspace.create`? If not, an existing-workspace run follows only what
   Orca's agent list says at start and on panel loads, and stays `running` until dismissed when that list
   never names its terminal; a new-workspace run stays `running` until its workspace goes away. How soon
   after a launch the terminal first gets a status is not known either.
2. Exact `agent` ids accepted by `agent.launch` and `workspace.create`, and whether the host lists them.
3. Whether the panel frame receives `paste` and drag events normally (expected: yes).
4. (Settled from Orca's source: 256 KiB per value, 1,024 keys, 5 MiB in all; see 5.1.)
5. Lowest `engines.orca` that has every method used.
6. Whether a project whose setup script is set to ask refuses `workspace.create` the way the source says,
   and what the person sees; the run then fails with a readable message.

## 10. Publishing

- Own public repository, MIT license, plugin id `board`, installed as `<owner>.board`.
- Listed in a catalog of the maintainer's own, and offered to the community catalog.
- Releases are tagged; the catalog entry lists each with its `minimumOrca`.
- README with install steps, what the capabilities are used for, and screenshots made from invented data.
