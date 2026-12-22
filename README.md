# Board for Orca

A task board for [Orca](https://github.com/stablyai/orca)'s right sidebar. Cards live in columns.
Moving a card into a column starts that column's rules: each rule starts an agent with a prompt, in
a workspace you pick or in a new workspace for the card.

**Early release (0.1.0).** The board, the rules and the run tracking are tested against a fake Orca
host and in headless Chrome, but this version has not yet been run in a real Orca. Expect rough
edges, and keep the agents' work under review.

![The board in a light theme: Todo, Doing and Review columns of cards, with run states such as Running, Queued, Needs you, Done and Failed.](images/board.png)

![A card open in a dark theme: its title, its Markdown description shown as a preview, and its runs, one done and one running.](images/card.png)

The pictures come from the project's test harness, with invented data and Orca-like colors, not
from a real Orca.

## Install

Needs Orca 1.4.291 or later, desktop app.

### From Git

1. In Orca, open **Settings → Plugins** and choose **Add plugin → From a Git URL…**.
2. Paste `https://github.com/ale1603/orca-plugin-board#v0.1.0`. Without `#v0.1.0`, Orca takes the
   newest version tag, or the default branch when there is no tag.
3. Choose **Continue**, check the version and commit, then **Install**. Orca shows what the plugin
   asks for (see [What it can do](#what-it-can-do-and-why)); approve it and turn the plugin on
   under **Installed**.
4. Open the **Board** panel from the right sidebar.

Or from a terminal: `orca plugin install ale1603/orca-plugin-board@v0.1.0`. The first run stops
and prints the same command with `--approve <fingerprint>`; run that to approve.

Orca marks a plugin installed from a Git URL as **Unverified**. It installs as `ale1603.board`.

### From a folder

Clone the repository and choose **Add plugin → From a folder…** with the clone's path. The built
files are in `dist/`, so no build is needed. Use a fresh clone without `node_modules`: Orca copies
every file of the folder (except `.git/`), and a plugin may hold at most 2,000 files. A folder
install is named `local.board` and has its own board, separate from a Git install's.

### From a catalog

Not listed in a catalog yet. [docs/catalog-entry.example.json](docs/catalog-entry.example.json) is
the entry a catalog would use; its commit and content hash are placeholders until a release is
tagged (`orca plugin release-entry .` prints the real ones).

## How it works

- **Board.** One board per Orca installation, shared by all workspaces. Add, rename, reorder and
  delete columns; add cards at the foot of a column (`N` goes to the first column's); drag cards
  with the pointer or the keyboard (Space to pick up, arrows to move, Space to drop, Escape to
  cancel). The search box filters cards by title.
- **GitLab issues.** **Import issues** finds open issues with the GitLab CLI (`glab`, which you
  sign in to yourself) and adds the ones you tick as cards at the foot of a column, with the issue's
  text as the card's description and its short name (such as `group/project#12`) under the title.
  Search by words, or paste an issue address; tick **Only issues assigned to me** to list your own.
  Importing starts no rules: moving a card into a column does. The board only reads from GitLab;
  it never writes to it.
- **Card.** Click a card to open it: title, column, a Markdown description (saved as you type)
  and the card's runs.
- **Rules.** A column can have up to 10 rules. A rule has a name, an on/off switch, an agent (an
  agent id such as Orca lists it; the editor suggests the ones it sees), a prompt, and where to
  run:
  - **an existing workspace**: the agent starts in a new terminal of that workspace;
  - **a new workspace for each card**: Orca creates a workspace (a new branch and worktree) in the
    project you pick and starts the agent there. The workspace is named after the card title, or
    after a name template with `{title}`.
  - **a bot**: if you have Orca bots, the rule editor offers them under **Bot**. Picking one fills in
    the bot's agent and its home workspace, so the agent starts with the bot's own files
    (`AGENTS.md`, `SOUL.md`, memory).
- **Runs.** Moving a card into a column, or creating it there, queues one run per rule that is on.
  Reordering cards inside a column starts nothing. A rule runs one card at a time; the others wait
  in order. The card shows the run's state: queued, launching (Orca is being asked to start the
  agent), running, needs you (the agent is blocked or waiting for you), done, failed, or unknown
  (the board could not tell how it ended, for example after a restart). A failed or unknown run can
  be retried while its rule is on, and any run can be dismissed.
- **What the agent gets.** The rule's prompt, then the card's title, the issue address if it came from GitLab, its
  column and as much of its description as fits in Orca's 4,096-character limit for a prompt: at
  least about 1,300 characters, more when the prompt is short. Longer text stays in the card.
- A run is started at most once. If Orca or the plugin restarts in the middle of a start, the run
  shows as unknown with a retry button; it is never started again on its own.

## Language

The panel is in English or Spanish, following Orca's language; any other language shows English. A
new board's default columns are named in that language. What you saved (column and card names, past
runs' messages) stays as you wrote it.

## What it can do, and why

The plugin has a worker (`execution: "trusted-worker"`): Node.js code that Orca runs outside the
panel, with what Orca calls full access to your computer. Install it only if you trust the source.
It asks for these capabilities and uses each one only as described:

| Capability         | Used for                                                                                                                                                |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `storage:own`      | Keeping the board and the card descriptions in the plugin's own storage in Orca.                                                                        |
| `workspace:read`   | Listing workspaces and projects for the rule editor, checking that a run's workspace still exists, and hearing when a workspace is removed.             |
| `workspace:create` | Creating a workspace for each card, for rules set to "a new workspace for each card".                                                                   |
| `workspace:write`  | Showing a run's agent in Orca (the "Open in Orca" button): focusing its terminal, or opening its workspace. It never renames or changes a workspace.    |
| `agent:launch`     | Starting a rule's agent in a workspace.                                                                                                                 |
| `agent:read`       | Following each run's agent status (working, blocked, waiting, done), suggesting agent ids, and checking which agents are still running after a restart. |

It asks for nothing else: no terminal input or output, no automations, no secrets, no settings.

Being a trusted worker, it also does two things that need no capability:

- It runs `glab api …` (the GitLab CLI, with arguments passed as a list, never through a shell) when
  you search or import GitLab issues, and nothing else.
- It reads `bot.json` in each Orca bot's home folder (`~/.orca/bots/<name>/`), only to learn which
  agent that bot uses.

## Limits

- At most 300 cards, 50 columns, 10 rules per column and 200 queued runs. A card title holds 300
  characters, a column or rule name 80, a rule prompt 2,000 and a description 20,000. Each card
  keeps its last 10 runs.
- Orca caps what a plugin may store, so the board refuses new cards, columns or rules when it is
  close to full (about 200 KB), and all descriptions together may take at most 4 MiB.
- The agent sees only the first part of a long description (see above).
- **Closed terminals.** Orca sends nothing when a terminal closes, so the plugin checks the live
  runs against Orca's lists when it starts and when the panel loads the board, at most every 30
  seconds. A panel that Orca kept while hidden may not load again when you show it.
- **Runs in an existing workspace** are matched to Orca's status reports by their terminal id. A
  run is closed as unknown when its terminal is missing from Orca's agent list only if Orca has
  named that terminal before: an agent shows up there only once it reports. So a run whose
  terminal Orca never names (an agent that does not report its status, or reports that leave out
  the terminal) stays "running", even after its terminal is closed, and holds its rule until you
  dismiss it under **Runs** in its card. A run in a new workspace stays "running" until its
  workspace is removed if Orca's reports do not name that workspace.
- **Deleting.** A card with a run that is launching, running or needs you cannot be deleted, nor
  can a column be deleted with such a card in it unless its cards move to another column: dismiss
  the run under **Runs** in the card first. A deleted card's queued runs go with it.
- One board per installation. A folder install and a Git install of the plugin have separate
  boards.
- Orca 1.4.291 or later. Desktop only.

## Privacy

- The plugin sends no telemetry and opens no connection of its own. The only thing it runs is the
  GitLab CLI, and only when you search or import; `glab` talks to the GitLab host you give it with
  your own sign-in. Otherwise the worker talks only to Orca's plugin API; the panel runs in Orca's
  plugin frame, which has no network.
- The board, the descriptions and the run history stay in the plugin's storage in Orca, on your
  machine. The plugin reads nothing else, apart from the workspace, project and agent lists Orca
  gives it, each bot's `bot.json`, and the issues you ask `glab` for.
- When a rule runs, its prompt and the card's title, column and description are sent to the agent
  as its prompt, and the agent may send them to its own provider. For an imported card that text
  comes from GitLab, so anyone who can edit the issue can write instructions your agent will read:
  review imported cards before moving them into a column whose rules act on their own. A new workspace is named after
  the card title.

## Turn it off or remove it

- **Disable**: Settings → Plugins → **Installed**, then the plugin's switch. The plugin stops; the
  board is kept.
- **Remove**: the plugin card's **⋯** menu → **Remove…**. Orca's documentation does not say what
  happens to a plugin's stored data; in Orca's current source, removing a plugin also deletes its
  data folder, so the board and its descriptions are gone. There is no export.

Agents and workspaces the rules started are ordinary Orca terminals and workspaces. The plugin
never closes or deletes them, and in Orca's current source removing the plugin does not either.

## Development

Requires Node 24 and pnpm.

```sh
pnpm install
pnpm check      # typecheck, lint, format check, tests, build, manifest validation
pnpm fixtures   # the panel in headless Chrome (needs Google Chrome)
pnpm images     # regenerates images/ (screenshots and icon)
```

`pnpm build` writes the worker and the panel to `dist/`, which is committed because Orca installs
the files as they are. See [docs/development.md](docs/development.md) and the design in
[docs/design.md](docs/design.md). Changes are listed in [CHANGELOG.md](CHANGELOG.md). What the tests
cannot cover is checked by hand with [docs/manual-test.md](docs/manual-test.md).

## License

MIT, see [LICENSE](LICENSE). The panel bundles React, React DOM, scheduler, markdown-it and the
packages markdown-it uses; their licenses are in
[dist/THIRD_PARTY_NOTICES.txt](dist/THIRD_PARTY_NOTICES.txt).
