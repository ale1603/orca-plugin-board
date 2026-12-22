// src/worker/host-port.ts
var HOST_PROMPT_MAX = 4096;
var checkPrompt = (prompt2) => {
  if (prompt2.length > HOST_PROMPT_MAX) {
    throw new HostError(
      "invalid_params",
      `The prompt has ${prompt2.length} characters; Orca accepts at most ${HOST_PROMPT_MAX}.`
    );
  }
};
var HostError = class extends Error {
  code;
  retryAfterMs;
  constructor(code, message, retryAfterMs) {
    super(message);
    this.code = code;
    this.retryAfterMs = retryAfterMs;
  }
};
function toHostError(error) {
  if (error instanceof HostError) {
    return error;
  }
  if (typeof error !== "object" || error === null) {
    return new HostError("action_failed", String(error));
  }
  const code = Reflect.get(error, "code");
  const message = Reflect.get(error, "message");
  const retryAfterMs = Reflect.get(error, "retryAfterMs");
  return new HostError(
    typeof code === "string" ? code : "action_failed",
    typeof message === "string" ? message : "Orca gave no reason.",
    typeof retryAfterMs === "number" ? retryAfterMs : void 0
  );
}
var withSignal = (options) => options?.signal === void 0 ? void 0 : { signal: options.signal };
var malformed = (what) => {
  throw new HostError("invalid_reply", `Orca's reply has no valid ${what}.`);
};
var record = (value, what) => typeof value === "object" && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : malformed(what);
var text = (value, what) => typeof value === "string" && value !== "" ? value : malformed(what);
var label = (value, what) => typeof value === "string" ? value : malformed(what);
var textOrNull = (value, what) => value === null || value === void 0 ? null : label(value, what);
var items = (value, what) => Array.isArray(value) ? value : malformed(what);
async function ask(request, method) {
  try {
    return record(await request(), `${method} result`);
  } catch (error) {
    throw toHostError(error);
  }
}
function createHostPort(host) {
  return {
    async agentLaunch({ workspaceId: workspaceId2, agent: agent2, prompt: prompt2 }) {
      checkPrompt(prompt2);
      const reply = await ask(
        () => host.call("agent.launch", { workspaceId: workspaceId2, agent: agent2, prompt: prompt2 }),
        "agent.launch"
      );
      return { terminalId: text(reply.terminalId, "terminalId") };
    },
    async workspaceCreate({ projectId: projectId2, hostId: hostId2, name, agent: agent2, prompt: prompt2 }) {
      checkPrompt(prompt2);
      const reply = await ask(
        () => host.call("workspace.create", {
          projectId: projectId2,
          ...hostId2 === void 0 ? {} : { hostId: hostId2 },
          ...name === void 0 ? {} : { name },
          agent: agent2,
          prompt: prompt2
        }),
        "workspace.create"
      );
      return { workspaceId: text(reply.workspaceId, "workspaceId") };
    },
    async workspaceList(options) {
      const reply = await ask(
        () => host.call("workspace.list", {}, withSignal(options)),
        "workspace.list"
      );
      const workspaces = items(reply.workspaces, "workspaces").map((entry) => {
        const row = record(entry, "workspace");
        return {
          id: text(row.id, "workspace id"),
          name: label(row.name, "workspace name"),
          projectId: textOrNull(row.projectId, "workspace projectId"),
          hostId: textOrNull(row.hostId, "workspace hostId"),
          ...typeof row.path === "string" ? { path: row.path } : {}
        };
      });
      return { workspaces, truncated: reply.truncated !== false };
    },
    async projectList(options) {
      const reply = await ask(
        () => host.call("project.list", {}, withSignal(options)),
        "project.list"
      );
      const projects = items(reply.projects, "projects").map((entry) => {
        const row = record(entry, "project");
        return {
          id: text(row.id, "project id"),
          name: label(row.name, "project name"),
          kind: text(row.kind, "project kind"),
          hostId: textOrNull(row.hostId, "project hostId"),
          hidden: row.hidden === true
        };
      });
      return { projects, truncated: reply.truncated !== false };
    },
    async terminalFocus({ terminalId }) {
      const reply = await ask(() => host.call("terminal.focus", { terminalId }), "terminal.focus");
      return { focused: reply.focused !== false };
    },
    async workspaceOpen({ workspaceId: workspaceId2 }) {
      await ask(() => host.call("workspace.open", { workspaceId: workspaceId2 }), "workspace.open");
    },
    async agentsList(params, options) {
      const reply = await ask(
        () => host.call(
          "agents.list",
          params?.workspaceId ? { workspaceId: params.workspaceId } : {},
          withSignal(options)
        ),
        "agents.list"
      );
      return items(reply.agents, "agents").map((entry) => {
        const row = record(entry, "agent");
        return {
          terminalId: textOrNull(row.terminalId, "agent terminalId"),
          agent: textOrNull(row.agent, "agent kind"),
          state: text(row.state, "agent state")
        };
      });
    }
  };
}

// src/worker/system-port.ts
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";

// src/shared/messages/en-core.ts
var enCore = {
  // the default columns of a new board
  "default.todo": "Todo",
  "default.doing": "Doing",
  "default.review": "Review",
  "default.done": "Done",
  // refusals of a command
  "refuse.cardsFull": "The board is full (at most {max} cards).",
  "refuse.noSlotInColumn": "That position does not exist in the column.",
  "refuse.cardThere": "The card is already there.",
  "refuse.cardBusy": "This card has a run in progress. Dismiss it under Runs in the card first.",
  "refuse.columnExists": "A column with that name already exists.",
  "refuse.columnsFull": "The board is full (at most {max} columns).",
  "refuse.noSlotOnBoard": "That position does not exist on the board.",
  "refuse.columnThere": "The column is already there.",
  "refuse.lastColumn": "The last column cannot be deleted.",
  "refuse.moveIntoDeleted": "The cards cannot be moved into the column being deleted.",
  "refuse.ruleExists": "This column already has a rule with that name.",
  "rules.full": "A column holds at most {max} rules.",
  "refuse.nothingToUpdate": "There is nothing to update.",
  "refuse.runNotFound": "Run not found.",
  "refuse.retryState": "Only failed or unknown runs can be retried.",
  "refuse.retryRuleOff": "The rule is off; turn it on to retry.",
  "refuse.alreadyRetried": "This run was already retried.",
  "refuse.alreadyDismissed": "This run is already dismissed.",
  "refuse.cardNotFound": "Card not found.",
  "refuse.columnNotFound": "Column not found.",
  "refuse.ruleNotFound": "Rule not found.",
  "refuse.queueFull": "Too many queued runs; dismiss some or wait.",
  "refuse.importRoom": "The board has room for {n} more cards (at most {max}).",
  // checks of a field; {what} is one of the subjects below
  "field.object": "{what} must be an object.",
  "field.notAllowed": "The command has a field that is not allowed.",
  "field.badId": "{what} is not a valid id.",
  "field.text": "{what} must be text.",
  "field.empty": "{what} cannot be empty.",
  "field.control": "{what} cannot contain control characters or text-direction marks.",
  "field.tooLong": "{what} is too long (at most {max} characters).",
  "field.position": "The position must be a whole number, zero or more.",
  "field.flag": "{what} must be true or false.",
  "field.webAddress": "{what} must be a web address of at most {max} characters.",
  "field.httpAddress": "{what} must be an http or https address.",
  "subject.cardLink": "The card link",
  "subject.cardLinkName": "The card link name",
  "subject.column": "The column",
  "subject.card": "The card",
  "subject.rule": "The rule",
  "subject.cardTitle": "The card title",
  "subject.columnName": "The column name",
  "subject.ruleName": "The rule name",
  "subject.agent": "The agent",
  "subject.prompt": "The prompt",
  "subject.enabled": "The enabled setting",
  "subject.nameTemplate": "The name template",
  "subject.workspace": "The workspace",
  "subject.project": "The project",
  "subject.host": "The host",
  "subject.ruleTarget": "The rule target",
  "subject.command": "The command",
  "subject.run": "The run",
  "subject.description": "The description",
  "template.onlyTitle": "The name template only supports {title}.",
  "target.mustBe": "The rule target must run in an existing workspace or a new one.",
  "command.unknown": "Unknown command.",
  // worker: the board's notices, reasons and failures
  "notice.newerVersion": "This board was saved by a newer version of the plugin. Update the plugin to open it; until then it is not shown and nothing is changed.",
  "notice.recoveredNoCopy": "The saved board was damaged ({reason}) and there was no room to keep a copy. A new board was started.",
  "notice.recovered": 'The saved board was damaged ({reason}). A copy is kept under "{key}" and a new board was started.',
  "notice.runsDroppedOne": "A queued run was dropped because its card or column no longer exists.",
  "notice.runsDroppedMany": "{n} queued runs were dropped because their card or column no longer exists.",
  "notice.unverifiedRuns": "Orca did not give the full list of its workspaces, so runs that were running keep that state. Dismiss the ones that have ended.",
  "notice.stopping": "The plugin is shutting down.",
  "notice.unexpected": "The board hit an unexpected error. Try again.",
  "store.notLoaded": "The board has not been loaded yet.",
  "store.appeared": "The saved board could not be read when the plugin started, so nothing was changed. Turn the plugin off and on under Settings \u2192 Plugins to open it.",
  "store.invalid": "The board was not saved because it is not valid: {reason}",
  "service.readOnly": "The board is read-only.",
  "budget.fullAdd": "The board is full. Delete cards or rules you no longer need, then try again.",
  "budget.fullEdit": "The board is too large to save this change. Delete cards you no longer need, then try again.",
  "descStore.noRoom": "There is no room left for descriptions. Shorten or delete some, then try again.",
  "descStore.damaged": "The saved description is damaged.",
  "descStore.badSeq": "The description save number is not valid.",
  "storage.failed": "Could not {what}. Try again.",
  "storage.readBoard": "read the saved board",
  "storage.keepCopy": "keep a copy of the damaged board",
  "storage.listKeys": "list the saved keys",
  "storage.deleteCopy": "delete an old copy",
  "storage.saveBoard": "save the board",
  "storage.readDescription": "read the description",
  "storage.saveDescription": "save the description",
  "storage.deleteDescription": "delete the description",
  "storage.deleteOld": "delete an old description",
  "storage.readOne": "read a description",
  // worker: runs
  "run.outcomeUnknown": "The agent finished, but Orca did not say whether it succeeded.",
  "run.outcome": 'The agent ended with outcome "{outcome}".',
  "run.workspaceRemoved": "The workspace was removed.",
  "run.pluginStopped": "The plugin stopped while this run was starting; the agent may or may not have started. Retry if it did not.",
  "run.terminalGone": "The terminal or workspace of this run no longer exists.",
  "run.openNone": "This run has no agent to show in Orca.",
  "run.openFailed": "Orca could not show this agent. Its terminal may have been closed.",
  "run.ruleDisabled": "Rule disabled",
  "run.cardRemoved": "Card removed",
  "launch.retryLater": "Retry in a moment.",
  "launch.retryIn": "Retry in {s} s.",
  "launch.unknown": "Orca did not confirm whether the agent started ({code}). Check Orca, then retry if it did not.",
  "launch.notPermitted": "Orca did not allow this plugin to start agents. Check the plugin's permissions in Orca, then retry.",
  "launch.rateLimited": "Orca is limiting how fast the plugin may call it. {retry}",
  "launch.unknownAgent": 'Orca does not know the agent "{agent}". Fix the agent in the rule, then retry.',
  "launch.setupScript": "This project's setup script needs a decision in Orca. Create a workspace in that project from Orca once and choose what to do with the script, then retry.",
  "launch.noWorkspace": "The workspace of this rule no longer exists. Pick another one in the rule, then retry.",
  "launch.noProject": "The project of this rule no longer exists. Pick another one in the rule, then retry.",
  "launch.failed": "Orca could not start the agent: {reason}",
  // worker: GitLab
  "glab.notFound": "glab was not found. Install the GitLab CLI and sign in with it, then try again.",
  "glab.timeout": "GitLab did not answer within {s} seconds. Check the connection and try again.",
  "glab.refused": "GitLab refused the request: {line}",
  "glab.failed": "glab failed. Try again.",
  "gitlab.badHost": "The GitLab host is not a valid host name.",
  "gitlab.needSearch": "Type a search, paste an issue address, or tick \u201COnly issues assigned to me\u201D.",
  "gitlab.notJson": "GitLab answered with something that is not JSON.",
  "gitlab.gone": "Those issues are no longer listed. Search again.",
  "import.noText": "{n} of the cards were added without their text. {reason}"
  // @end
};

// src/shared/messages/en-panel.ts
var enPanel = {
  // board, columns, cards
  "board.label": "Board",
  "board.columns": "Columns",
  "board.readOnly": "The board is read-only: changes are turned off.",
  "common.cancel": "Cancel",
  "limit.columnName": "The column name is too long (at most {max} characters).",
  "limit.cardTitle": "The card title is too long (at most {max} characters).",
  "limit.description": "The description is too long (at most {max} characters).",
  "addColumn.nameLabel": "New column name",
  "addColumn.placeholder": "Column name",
  "addColumn.hint": "Enter to add, Esc to cancel",
  "addColumn.add": "Add column",
  "menu.rename": "Rename",
  "menu.moveLeft": "Move left",
  "menu.moveRight": "Move right",
  "menu.rules": "Rules\u2026",
  "menu.deleteColumn": "Delete column\u2026",
  "menu.firstColumn": "It is the first column.",
  "menu.lastColumn": "It is the last column.",
  "menu.keepOneColumn": "A board keeps at least one column.",
  "menu.columnActions": "{name} column actions",
  "menu.cardActions": "Actions for {title}",
  "menu.deleteCard": "Delete card\u2026",
  "deleteCard.title": "Delete the card?",
  "deleteCard.body": "Its description and run history go with it.",
  "deleteCard.queuedOne": "Its queued run is dropped.",
  "deleteCard.queuedMany": "Its {n} queued runs are dropped.",
  "deleteCard.confirm": "Delete card",
  "column.cardsOne": "{n} card",
  "column.cardsMany": "{n} cards",
  "column.countOf": "{n} of {total}",
  "column.shownOf": "{n} of {total} cards shown",
  "column.nameLabel": "Column name",
  "column.rulesOf": "Rules of {name}",
  "column.noCards": "No cards",
  "column.noMatch": "No cards match",
  "column.cardsLabel": "{name} cards",
  "rules.countOne": "{n} rule",
  "rules.countMany": "{n} rules",
  "rules.offOne": "{n} off",
  "rules.offMany": "{n} off",
  "card.draggable": "draggable card",
  "card.titleLabel": "Card title",
  "search.placeholder": "Search cards",
  "search.clear": "Clear search",
  "search.import": "Import issues",
  "search.nothing": "No cards match",
  "drag.position": "Column {column}, position {position} of {count}.",
  "drag.positionShown": "Column {column}, position {position} of {count} shown.",
  "drag.theCard": "The card",
  "drag.pickedUp": "Picked up {title}. {where}",
  "drag.dropped": "Dropped {title}. {where}",
  "drag.cancelled": "Move cancelled. {title} is back. {where}",
  "drag.gone": "Move cancelled: {title} changed on the board meanwhile.",
  "drag.readOnly": "The board is read-only, so cards cannot be moved.",
  "drag.busy": "The last change is still being saved. Try again in a moment.",
  "drag.instructions": "To move the card, press Space, then the arrow keys. Press Space to drop it or Escape to cancel. F2 renames it, Delete deletes it, Shift+F10 opens its menu, Enter opens its details.",
  // drawer, description, runs
  "common.tryAgain": "Try again",
  "common.retry": "Retry",
  "common.dismiss": "Dismiss",
  "drawer.inThisColumn": "The card is in this column.",
  "drawer.column": "Column",
  "drawer.columnMenu": "Column: {name}",
  "drawer.close": "Close card",
  "drawer.closeTitle": "Close (Escape)",
  "drawer.runs": "Runs",
  "desc.saving": "Saving\u2026",
  "desc.saved": "Saved",
  "desc.failed": "Could not save",
  "desc.heading": "Description",
  "desc.loading": "Loading the description\u2026",
  "desc.loadFailed": "The description could not be loaded. {reason}",
  "desc.view": "Description view",
  "desc.write": "Write",
  "desc.preview": "Preview",
  "desc.placeholder": "Notes, steps, links. Markdown works.",
  "desc.empty": "Nothing written yet.",
  "desc.previewLabel": "Description preview",
  "runs.none": "No runs yet.",
  "runs.open": "Open in Orca",
  "runs.openHelp": "Show this run\u2019s agent and its conversation in Orca",
  "runs.retryN": "retry {n}",
  "run.label.queued": "Queued",
  "run.label.launching": "Launching",
  "run.label.running": "Running",
  "run.label.needs-you": "Needs you",
  "run.label.done": "Done",
  "run.label.failed": "Failed",
  "run.label.unknown": "No result",
  "run.label.dismissed": "Dismissed",
  "run.help.queued": "Waiting for its turn: a rule runs one card at a time.",
  "run.help.launching": "Asking Orca to start the agent.",
  "run.help.running": "The agent was started. This changes when Orca reports on it; if it stays after the agent is done, dismiss it.",
  "run.help.needs-you": "The agent is blocked or waiting for you.",
  "run.help.done": "The agent finished and reported success.",
  "run.help.failed": "The run did not succeed.",
  "run.help.unknown": "The board cannot tell how this run ended.",
  "run.help.dismissed": "The board no longer follows this run.",
  "run.dismiss.queued": "Takes it out of the queue.",
  "run.dismiss.in-flight": "The board stops following it; the agent keeps going in Orca, and the rule's next queued card can start.",
  "run.dismiss.finished": "Hides it from the card.",
  "run.deletedRule": "A deleted rule",
  "run.deletedColumn": "A deleted column",
  "run.deletedCard": "A deleted card",
  "notice.dismissError": "Dismiss error",
  "notice.dismiss": "Dismiss notice",
  "notice.label": "Notices",
  "notice.readOnly": "Read-only: changes are turned off.",
  "state.loading": "Loading the board\u2026",
  "state.loadFailed": "The board could not be loaded",
  "state.newerVersion": "Update the plugin to open this board",
  "quickAdd.addTo": "Add card to {name}",
  "quickAdd.add": "Add card",
  "quickAdd.newIn": "New card in {name}",
  "quickAdd.hint": "Enter to add, Esc to close",
  // the panel's own messages
  "bridge.notInOrca": "The board runs only inside Orca.",
  "bridge.timeout": "The board did not answer in time.",
  "bridge.unavailable": "The board could not start. Reopen the panel to try again.",
  "bridge.generic": "Something went wrong. Try again.",
  "board.timedOut": "The change may have been made; the board was reloaded.",
  "board.reloadFailed": "The board could not be reloaded. {reason}",
  "search.matchNone": "No cards match.",
  "search.matchOne": "{n} card matches.",
  "search.matchMany": "{n} cards match.",
  "desc.notSaved": "The description was not saved. {reason}",
  "toast.label": "Messages",
  "toast.dismiss": "Dismiss message",
  "delColumn.title": "Delete the column \u201C{name}\u201D?",
  "delColumn.empty": "It has no cards.",
  "delColumn.holdsOne": "It holds {n} card. Choose what happens to it.",
  "delColumn.holdsMany": "It holds {n} cards. Choose what happens to them.",
  "delColumn.confirm": "Delete column",
  "delColumn.choice": "What happens to the cards",
  "delColumn.moveOne": "Move the card to",
  "delColumn.moveMany": "Move the {n} cards to",
  "delColumn.target": "Column to move the cards to",
  "delColumn.deleteOne": "Delete the card too",
  "delColumn.deleteMany": "Delete the {n} cards too",
  "delColumn.rulesOne": "Its {n} rule goes with it.",
  "delColumn.rulesMany": "Its {n} rules go with it.",
  "delColumn.droppedOne": "{n} queued run is dropped.",
  "delColumn.droppedMany": "{n} queued runs are dropped.",
  "delColumn.queuesOne": "Moving the cards into {to} queues {n} run of its rules.",
  "delColumn.queuesMany": "Moving the cards into {to} queues {n} runs of its rules.",
  // shared buttons
  "common.close": "Close",
  "common.save": "Save",
  "common.delete": "Delete"
  // @end
};

// src/shared/messages/en-rules.ts
var enRules = {
  // import dialog
  "import.addedOne": "Added {n} card.",
  "import.addedMany": "Added {n} cards.",
  "import.skipped": "{n} already on the board.",
  "import.title": "Import GitLab issues",
  "import.description": "Finds open issues with the GitLab CLI (glab). The cards you pick are added at the foot of a column and start none of its rules: move a card to start them.",
  "import.importN": "Import {n}",
  "import.import": "Import",
  "import.host": "GitLab host (optional)",
  "import.query": "Search, or paste an issue address",
  "import.mine": "Only issues assigned to me",
  "import.searching": "Searching\u2026",
  "import.search": "Search",
  "import.none": "No open issues found.",
  "import.found": "Issues found",
  "import.onBoard": "On the board",
  "import.truncated": "Only the first 20 are shown. Narrow the search to see others.",
  "import.column": "Add to column",
  // rules dialog and list
  "rules.stale": "This rule was changed elsewhere, so your unsaved edit was dropped. The form shows the rule as it is now.",
  "rules.intro": "Each rule that is on starts its agent on every card moved into {name}, one card at a time. A rule turned off starts nothing, and its queued runs are skipped.",
  "rules.add": "Add rule",
  "rules.edit": "Edit {name}",
  "rules.newIn": "New rule in {name}",
  "rules.none": "No rules yet.",
  "rules.on": "On",
  "rules.off": "Off",
  "rules.editNamed": "Edit {name}",
  "rules.deleteNamed": "Delete {name}",
  "rules.deleteAsk": "Delete {name}?",
  "rules.deleteThis": "Delete this rule?",
  "rules.queuedOne": "Its queued run is dropped.",
  "rules.queuedMany": "Its {n} queued runs are dropped.",
  // rule form
  "ruleForm.workspaceId": "The workspace id",
  "ruleForm.projectId": "The project id",
  "ruleForm.loading": "Loading\u2026",
  "ruleForm.chooseWorkspace": "Choose a workspace",
  "ruleForm.chooseProject": "Choose a project",
  "ruleForm.notListed": "{id} (not listed by Orca)",
  "ruleForm.workspacesFailed": "Orca could not list workspaces; type the id.",
  "ruleForm.projectsFailed": "Orca could not list git projects; type the id.",
  "ruleForm.noWorkspaces": "Orca lists no workspaces; type the id.",
  "ruleForm.noProjects": "Orca lists no git projects; type the id.",
  "ruleForm.agentHint": "The agent id, as Orca names it.",
  "ruleForm.agentsFailed": "Orca could not list its agents; type the agent id as Orca names it.",
  "ruleForm.agentsListed": "Suggested: the agents Orca lists in the focused workspace. Any agent id can be typed.",
  "ruleForm.listsFailed": "Orca\u2019s workspaces, projects and agents could not be listed: {reason} Type the ids instead.",
  "ruleForm.name": "Name",
  "ruleForm.bot": "Bot (optional)",
  "ruleForm.botHint": "The rule runs in the bot\u2019s own folder, so it works from its own files. Picking a bot sets the agent and the workspace below.",
  "ruleForm.noBot": "No bot",
  "ruleForm.agent": "Agent",
  "ruleForm.prompt": "Prompt",
  "ruleForm.promptHint": "What the agent should do. The card\u2019s title and description follow it.",
  "ruleForm.runsIn": "Runs in",
  "ruleForm.existing": "An existing workspace, in a new terminal",
  "ruleForm.new": "A new workspace for each card",
  "ruleForm.workspace": "Workspace",
  "ruleForm.project": "Project",
  "ruleForm.host": "Host (optional)",
  "ruleForm.hostHint": "Where the project is, if Orca has more than one host.",
  "ruleForm.template": "Workspace name (optional)",
  "ruleForm.templateHint": "{title} becomes the card\u2019s title.",
  "ruleForm.on": "On: cards moved into {name} start it",
  "target.bot": "As the bot {name}",
  "target.workspace": "In the workspace {name}",
  "target.project": "In a new workspace of {name}"
  // @end
};

// src/shared/messages/es-core.ts
var esCore = {
  // the default columns of a new board
  "default.todo": "Por hacer",
  "default.doing": "En progreso",
  "default.review": "En revisi\xF3n",
  "default.done": "Hecho",
  // refusals of a command
  "refuse.cardsFull": "El tablero est\xE1 lleno (m\xE1ximo {max} tarjetas).",
  "refuse.noSlotInColumn": "Esa posici\xF3n no existe en la columna.",
  "refuse.cardThere": "La tarjeta ya est\xE1 ah\xED.",
  "refuse.cardBusy": "Esta tarjeta tiene una ejecuci\xF3n en curso. Desc\xE1rtala antes en Ejecuciones, dentro de la tarjeta.",
  "refuse.columnExists": "Ya existe una columna con ese nombre.",
  "refuse.columnsFull": "El tablero est\xE1 lleno (m\xE1ximo {max} columnas).",
  "refuse.noSlotOnBoard": "Esa posici\xF3n no existe en el tablero.",
  "refuse.columnThere": "La columna ya est\xE1 ah\xED.",
  "refuse.lastColumn": "No se puede eliminar la \xFAltima columna.",
  "refuse.moveIntoDeleted": "Las tarjetas no se pueden mover a la columna que se est\xE1 eliminando.",
  "refuse.ruleExists": "Esta columna ya tiene una regla con ese nombre.",
  "rules.full": "Una columna admite como m\xE1ximo {max} reglas.",
  "refuse.nothingToUpdate": "No hay nada que actualizar.",
  "refuse.runNotFound": "No se encontr\xF3 la ejecuci\xF3n.",
  "refuse.retryState": "Solo se pueden reintentar las ejecuciones fallidas o desconocidas.",
  "refuse.retryRuleOff": "La regla est\xE1 desactivada; act\xEDvala para reintentar.",
  "refuse.alreadyRetried": "Esta ejecuci\xF3n ya se reintent\xF3.",
  "refuse.alreadyDismissed": "Esta ejecuci\xF3n ya est\xE1 descartada.",
  "refuse.cardNotFound": "No se encontr\xF3 la tarjeta.",
  "refuse.columnNotFound": "No se encontr\xF3 la columna.",
  "refuse.ruleNotFound": "No se encontr\xF3 la regla.",
  "refuse.queueFull": "Hay demasiadas ejecuciones en cola; descarta algunas o espera.",
  "refuse.importRoom": "El tablero tiene sitio para {n} tarjetas m\xE1s (m\xE1ximo {max}).",
  // checks of a field; {what} is one of the subjects below
  "field.object": "{what} debe ser un objeto.",
  "field.notAllowed": "El comando tiene un campo que no est\xE1 permitido.",
  "field.badId": "{what} no tiene un id v\xE1lido.",
  "field.text": "{what} debe ser texto.",
  "field.empty": "{what} no puede quedar en blanco.",
  "field.control": "{what} no admite caracteres de control ni marcas de direcci\xF3n del texto.",
  "field.tooLong": "{what} supera el m\xE1ximo de {max} caracteres.",
  "field.position": "La posici\xF3n debe ser un n\xFAmero entero, cero o m\xE1s.",
  "field.flag": "{what} solo admite verdadero o falso.",
  "field.webAddress": "{what} debe ser una direcci\xF3n web de {max} caracteres como m\xE1ximo.",
  "field.httpAddress": "{what} debe ser una direcci\xF3n http o https.",
  "subject.cardLink": "El enlace de la tarjeta",
  "subject.cardLinkName": "El nombre del enlace de la tarjeta",
  "subject.column": "La columna",
  "subject.card": "La tarjeta",
  "subject.rule": "La regla",
  "subject.cardTitle": "El t\xEDtulo de la tarjeta",
  "subject.columnName": "El nombre de la columna",
  "subject.ruleName": "El nombre de la regla",
  "subject.agent": "El agente",
  "subject.prompt": "El prompt",
  "subject.enabled": "El ajuste de activaci\xF3n",
  "subject.nameTemplate": "La plantilla del nombre",
  "subject.workspace": "El workspace",
  "subject.project": "El proyecto",
  "subject.host": "El servidor",
  "subject.ruleTarget": "El destino de la regla",
  "subject.command": "El comando",
  "subject.run": "La ejecuci\xF3n",
  "subject.description": "La descripci\xF3n",
  "template.onlyTitle": "La plantilla del nombre solo admite {title}.",
  "target.mustBe": "El destino de la regla debe ser un workspace existente o uno nuevo.",
  "command.unknown": "Comando desconocido.",
  // worker: the board's notices, reasons and failures
  "notice.newerVersion": "Este tablero lo guard\xF3 una versi\xF3n m\xE1s reciente del plugin. Actualiza el plugin para abrirlo; hasta entonces no se muestra y no se cambia nada.",
  "notice.recoveredNoCopy": "El tablero guardado estaba da\xF1ado ({reason}) y no hab\xEDa sitio para conservar una copia. Se empez\xF3 un tablero nuevo.",
  "notice.recovered": "El tablero guardado estaba da\xF1ado ({reason}). Se conserva una copia en \xAB{key}\xBB y se empez\xF3 un tablero nuevo.",
  "notice.runsDroppedOne": "Se descart\xF3 una ejecuci\xF3n en cola porque su tarjeta o columna ya no existe.",
  "notice.runsDroppedMany": "Se descartaron {n} ejecuciones en cola porque su tarjeta o columna ya no existe.",
  "notice.unverifiedRuns": "Orca no dio la lista completa de sus workspaces, as\xED que las ejecuciones que estaban en curso conservan ese estado. Descarta las que ya hayan terminado.",
  "notice.stopping": "El plugin se est\xE1 cerrando.",
  "notice.unexpected": "El tablero tuvo un error inesperado. Int\xE9ntalo de nuevo.",
  "store.notLoaded": "El tablero a\xFAn no se ha cargado.",
  "store.appeared": "No se pudo leer el tablero guardado cuando arranc\xF3 el plugin, as\xED que no se cambi\xF3 nada. Desactiva y vuelve a activar el plugin en Ajustes \u2192 Plugins para abrirlo.",
  "store.invalid": "No se guard\xF3 el tablero porque no es v\xE1lido: {reason}",
  "service.readOnly": "El tablero es de solo lectura.",
  "budget.fullAdd": "El tablero est\xE1 lleno. Elimina las tarjetas o reglas que ya no necesites y vuelve a intentarlo.",
  "budget.fullEdit": "El tablero es demasiado grande para guardar este cambio. Elimina las tarjetas que ya no necesites y vuelve a intentarlo.",
  "descStore.noRoom": "No queda sitio para descripciones. Acorta o elimina alguna y vuelve a intentarlo.",
  "descStore.damaged": "La descripci\xF3n guardada est\xE1 da\xF1ada.",
  "descStore.badSeq": "El n\xFAmero de guardado de la descripci\xF3n no es v\xE1lido.",
  "storage.failed": "No se pudo {what}. Int\xE9ntalo de nuevo.",
  "storage.readBoard": "leer el tablero guardado",
  "storage.keepCopy": "conservar una copia del tablero da\xF1ado",
  "storage.listKeys": "listar las claves guardadas",
  "storage.deleteCopy": "eliminar una copia antigua",
  "storage.saveBoard": "guardar el tablero",
  "storage.readDescription": "leer la descripci\xF3n",
  "storage.saveDescription": "guardar la descripci\xF3n",
  "storage.deleteDescription": "eliminar la descripci\xF3n",
  "storage.deleteOld": "eliminar una descripci\xF3n antigua",
  "storage.readOne": "leer una descripci\xF3n",
  // worker: runs
  "run.outcomeUnknown": "El agente termin\xF3, pero Orca no dijo si tuvo \xE9xito.",
  "run.outcome": "El agente termin\xF3 con el resultado \xAB{outcome}\xBB.",
  "run.workspaceRemoved": "Se elimin\xF3 el workspace.",
  "run.pluginStopped": "El plugin se detuvo mientras se iniciaba esta ejecuci\xF3n; puede que el agente se iniciara o no. Reintenta si no lo hizo.",
  "run.terminalGone": "La terminal o el workspace de esta ejecuci\xF3n ya no existe.",
  "run.openNone": "Esta ejecuci\xF3n no tiene ning\xFAn agente que mostrar en Orca.",
  "run.openFailed": "Orca no pudo mostrar este agente. Puede que su terminal se haya cerrado.",
  "run.ruleDisabled": "Regla desactivada",
  "run.cardRemoved": "Tarjeta eliminada",
  "launch.retryLater": "Reintenta en un momento.",
  "launch.retryIn": "Reintenta en {s} s.",
  "launch.unknown": "Orca no confirm\xF3 si el agente se inici\xF3 ({code}). Comprueba Orca y reintenta si no lo hizo.",
  "launch.notPermitted": "Orca no permiti\xF3 que este plugin inicie agentes. Revisa los permisos del plugin en Orca y reintenta.",
  "launch.rateLimited": "Orca est\xE1 limitando cu\xE1ntas peticiones puede hacer el plugin. {retry}",
  "launch.unknownAgent": "Orca no conoce el agente \xAB{agent}\xBB. Corrige el agente en la regla y reintenta.",
  "launch.setupScript": "El script de configuraci\xF3n de este proyecto necesita una decisi\xF3n en Orca. Crea una vez un workspace en ese proyecto desde Orca, elige qu\xE9 hacer con el script y reintenta.",
  "launch.noWorkspace": "El workspace de esta regla ya no existe. Elige otro en la regla y reintenta.",
  "launch.noProject": "El proyecto de esta regla ya no existe. Elige otro en la regla y reintenta.",
  "launch.failed": "Orca no pudo iniciar el agente: {reason}",
  // worker: GitLab
  "glab.notFound": "No se encontr\xF3 glab. Instala la CLI de GitLab, inicia sesi\xF3n con ella y vuelve a intentarlo.",
  "glab.timeout": "GitLab no respondi\xF3 en {s} segundos. Comprueba la conexi\xF3n y vuelve a intentarlo.",
  "glab.refused": "GitLab rechaz\xF3 la petici\xF3n: {line}",
  "glab.failed": "glab fall\xF3. Int\xE9ntalo de nuevo.",
  "gitlab.badHost": "El servidor de GitLab no es un nombre de servidor v\xE1lido.",
  "gitlab.needSearch": "Escribe una b\xFAsqueda, pega la direcci\xF3n de una incidencia o marca \xABSolo incidencias asignadas a m\xED\xBB.",
  "gitlab.notJson": "GitLab respondi\xF3 con algo que no es JSON.",
  "gitlab.gone": "Esas incidencias ya no figuran en la lista. Vuelve a buscar.",
  "import.noText": "{n} de las tarjetas se a\xF1adieron sin su texto. {reason}"
  // @end
};

// src/shared/messages/es-panel.ts
var esPanel = {
  // board, columns, cards
  "board.label": "Tablero",
  "board.columns": "Columnas",
  "board.readOnly": "El tablero es de solo lectura: los cambios est\xE1n desactivados.",
  "common.cancel": "Cancelar",
  "limit.columnName": "El nombre de la columna es demasiado largo (m\xE1ximo {max} caracteres).",
  "limit.cardTitle": "El t\xEDtulo de la tarjeta es demasiado largo (m\xE1ximo {max} caracteres).",
  "limit.description": "La descripci\xF3n es demasiado larga (m\xE1ximo {max} caracteres).",
  "addColumn.nameLabel": "Nombre de la nueva columna",
  "addColumn.placeholder": "Nombre de la columna",
  "addColumn.hint": "Intro para a\xF1adir, Esc para cancelar",
  "addColumn.add": "A\xF1adir columna",
  "menu.rename": "Cambiar nombre",
  "menu.moveLeft": "Mover a la izquierda",
  "menu.moveRight": "Mover a la derecha",
  "menu.rules": "Reglas\u2026",
  "menu.deleteColumn": "Eliminar columna\u2026",
  "menu.firstColumn": "Es la primera columna.",
  "menu.lastColumn": "Es la \xFAltima columna.",
  "menu.keepOneColumn": "Un tablero conserva al menos una columna.",
  "menu.columnActions": "Acciones de la columna {name}",
  "menu.cardActions": "Acciones de {title}",
  "menu.deleteCard": "Eliminar tarjeta\u2026",
  "deleteCard.title": "\xBFEliminar la tarjeta?",
  "deleteCard.body": "Su descripci\xF3n y su historial de ejecuciones se eliminan con ella.",
  "deleteCard.queuedOne": "Su ejecuci\xF3n en cola se descarta.",
  "deleteCard.queuedMany": "Sus {n} ejecuciones en cola se descartan.",
  "deleteCard.confirm": "Eliminar tarjeta",
  "column.cardsOne": "{n} tarjeta",
  "column.cardsMany": "{n} tarjetas",
  "column.countOf": "{n} de {total}",
  "column.shownOf": "{n} de {total} tarjetas mostradas",
  "column.nameLabel": "Nombre de la columna",
  "column.rulesOf": "Reglas de {name}",
  "column.noCards": "Sin tarjetas",
  "column.noMatch": "Ninguna tarjeta coincide",
  "column.cardsLabel": "Tarjetas de {name}",
  "rules.countOne": "{n} regla",
  "rules.countMany": "{n} reglas",
  "rules.offOne": "{n} desactivada",
  "rules.offMany": "{n} desactivadas",
  "card.draggable": "tarjeta arrastrable",
  "card.titleLabel": "T\xEDtulo de la tarjeta",
  "search.placeholder": "Buscar tarjetas",
  "search.clear": "Borrar b\xFAsqueda",
  "search.import": "Importar incidencias",
  "search.nothing": "Ninguna tarjeta coincide con",
  "drag.position": "Columna {column}, posici\xF3n {position} de {count}.",
  "drag.positionShown": "Columna {column}, posici\xF3n {position} de {count} mostradas.",
  "drag.theCard": "La tarjeta",
  "drag.pickedUp": "Has cogido {title}. {where}",
  "drag.dropped": "Has soltado {title}. {where}",
  "drag.cancelled": "Movimiento cancelado. {title} vuelve a su sitio. {where}",
  "drag.gone": "Movimiento cancelado: {title} cambi\xF3 en el tablero mientras tanto.",
  "drag.readOnly": "El tablero es de solo lectura, as\xED que no se pueden mover las tarjetas.",
  "drag.busy": "El \xFAltimo cambio a\xFAn se est\xE1 guardando. Int\xE9ntalo de nuevo en un momento.",
  "drag.instructions": "Para mover la tarjeta, pulsa Espacio y despu\xE9s las flechas. Pulsa Espacio para soltarla o Esc para cancelar. F2 cambia el nombre, Supr la elimina, May\xFAs+F10 abre su men\xFA e Intro abre sus detalles.",
  // drawer, description, runs
  "common.tryAgain": "Reintentar",
  "common.retry": "Reintentar",
  "common.dismiss": "Descartar",
  "drawer.inThisColumn": "La tarjeta est\xE1 en esta columna.",
  "drawer.column": "Columna",
  "drawer.columnMenu": "Columna: {name}",
  "drawer.close": "Cerrar tarjeta",
  "drawer.closeTitle": "Cerrar (Esc)",
  "drawer.runs": "Ejecuciones",
  "desc.saving": "Guardando\u2026",
  "desc.saved": "Guardado",
  "desc.failed": "No se pudo guardar",
  "desc.heading": "Descripci\xF3n",
  "desc.loading": "Cargando la descripci\xF3n\u2026",
  "desc.loadFailed": "No se pudo cargar la descripci\xF3n. {reason}",
  "desc.view": "Vista de la descripci\xF3n",
  "desc.write": "Escribir",
  "desc.preview": "Vista previa",
  "desc.placeholder": "Notas, pasos, enlaces. Admite Markdown.",
  "desc.empty": "Todav\xEDa no hay nada escrito.",
  "desc.previewLabel": "Vista previa de la descripci\xF3n",
  "runs.open": "Abrir en Orca",
  "runs.openHelp": "Muestra en Orca el agente de esta ejecuci\xF3n y su conversaci\xF3n",
  "runs.none": "A\xFAn no hay ejecuciones.",
  "runs.retryN": "reintento {n}",
  "run.label.queued": "En cola",
  "run.label.launching": "Iniciando",
  "run.label.running": "En curso",
  "run.label.needs-you": "Te necesita",
  "run.label.done": "Hecha",
  "run.label.failed": "Fallida",
  "run.label.unknown": "Sin resultado",
  "run.label.dismissed": "Descartada",
  "run.help.queued": "Espera su turno: una regla ejecuta una tarjeta cada vez.",
  "run.help.launching": "Pidiendo a Orca que inicie el agente.",
  "run.help.running": "Se inici\xF3 el agente. Esto cambia cuando Orca informa de \xE9l; si sigue as\xED cuando el agente ya termin\xF3, desc\xE1rtala.",
  "run.help.needs-you": "El agente est\xE1 bloqueado o esperando por ti.",
  "run.help.done": "El agente termin\xF3 e inform\xF3 de que fue bien.",
  "run.help.failed": "La ejecuci\xF3n no tuvo \xE9xito.",
  "run.help.unknown": "El tablero no puede saber c\xF3mo termin\xF3 esta ejecuci\xF3n.",
  "run.help.dismissed": "El tablero ya no sigue esta ejecuci\xF3n.",
  "run.dismiss.queued": "La saca de la cola.",
  "run.dismiss.in-flight": "El tablero deja de seguirla; el agente contin\xFAa en Orca y la siguiente tarjeta en cola de la regla puede empezar.",
  "run.dismiss.finished": "La oculta de la tarjeta.",
  "run.deletedRule": "Una regla eliminada",
  "run.deletedColumn": "Una columna eliminada",
  "run.deletedCard": "Una tarjeta eliminada",
  "notice.dismissError": "Descartar error",
  "notice.dismiss": "Descartar aviso",
  "notice.label": "Avisos",
  "notice.readOnly": "Solo lectura: los cambios est\xE1n desactivados.",
  "state.loading": "Cargando el tablero\u2026",
  "state.loadFailed": "No se pudo cargar el tablero",
  "state.newerVersion": "Actualiza el plugin para abrir este tablero",
  "quickAdd.addTo": "A\xF1adir tarjeta a {name}",
  "quickAdd.add": "A\xF1adir tarjeta",
  "quickAdd.newIn": "Nueva tarjeta en {name}",
  "quickAdd.hint": "Intro para a\xF1adir, Esc para cerrar",
  // the panel's own messages
  "bridge.notInOrca": "El tablero solo funciona dentro de Orca.",
  "bridge.timeout": "El tablero no respondi\xF3 a tiempo.",
  "bridge.unavailable": "No se pudo iniciar el tablero. Vuelve a abrir el panel para reintentarlo.",
  "bridge.generic": "Algo sali\xF3 mal. Int\xE9ntalo de nuevo.",
  "board.timedOut": "Puede que el cambio se haya hecho; se recarg\xF3 el tablero.",
  "board.reloadFailed": "No se pudo recargar el tablero. {reason}",
  "search.matchNone": "Ninguna tarjeta coincide.",
  "search.matchOne": "Coincide {n} tarjeta.",
  "search.matchMany": "Coinciden {n} tarjetas.",
  "desc.notSaved": "No se guard\xF3 la descripci\xF3n. {reason}",
  "toast.label": "Mensajes",
  "toast.dismiss": "Descartar mensaje",
  "delColumn.title": "\xBFEliminar la columna \xAB{name}\xBB?",
  "delColumn.empty": "No tiene tarjetas.",
  "delColumn.holdsOne": "Contiene {n} tarjeta. Elige qu\xE9 pasa con ella.",
  "delColumn.holdsMany": "Contiene {n} tarjetas. Elige qu\xE9 pasa con ellas.",
  "delColumn.confirm": "Eliminar columna",
  "delColumn.choice": "Qu\xE9 pasa con las tarjetas",
  "delColumn.moveOne": "Mover la tarjeta a",
  "delColumn.moveMany": "Mover las {n} tarjetas a",
  "delColumn.target": "Columna a la que mover las tarjetas",
  "delColumn.deleteOne": "Eliminar tambi\xE9n la tarjeta",
  "delColumn.deleteMany": "Eliminar tambi\xE9n las {n} tarjetas",
  "delColumn.rulesOne": "Su {n} regla se elimina con ella.",
  "delColumn.rulesMany": "Sus {n} reglas se eliminan con ella.",
  "delColumn.droppedOne": "{n} ejecuci\xF3n en cola se descarta.",
  "delColumn.droppedMany": "{n} ejecuciones en cola se descartan.",
  "delColumn.queuesOne": "Mover las tarjetas a {to} pone en cola {n} ejecuci\xF3n de sus reglas.",
  "delColumn.queuesMany": "Mover las tarjetas a {to} pone en cola {n} ejecuciones de sus reglas.",
  // shared buttons
  "common.close": "Cerrar",
  "common.save": "Guardar",
  "common.delete": "Eliminar"
  // @end
};

// src/shared/messages/es-rules.ts
var esRules = {
  // import dialog
  "import.addedOne": "Se a\xF1adi\xF3 {n} tarjeta.",
  "import.addedMany": "Se a\xF1adieron {n} tarjetas.",
  "import.skipped": "{n} ya estaban en el tablero.",
  "import.title": "Importar incidencias de GitLab",
  "import.description": "Busca incidencias abiertas con la CLI de GitLab (glab). Las tarjetas que elijas se a\xF1aden al final de una columna y no inician ninguna de sus reglas: mueve una tarjeta para iniciarlas.",
  "import.importN": "Importar {n}",
  "import.import": "Importar",
  "import.host": "Servidor de GitLab (opcional)",
  "import.query": "Busca o pega la direcci\xF3n de una incidencia",
  "import.mine": "Solo incidencias asignadas a m\xED",
  "import.searching": "Buscando\u2026",
  "import.search": "Buscar",
  "import.none": "No se encontraron incidencias abiertas.",
  "import.found": "Incidencias encontradas",
  "import.onBoard": "Ya en el tablero",
  "import.truncated": "Solo se muestran las 20 primeras. Acota la b\xFAsqueda para ver otras.",
  "import.column": "A\xF1adir a la columna",
  // rules dialog and list
  "rules.stale": "Esta regla se cambi\xF3 en otro sitio, as\xED que se descart\xF3 tu edici\xF3n sin guardar. El formulario muestra la regla tal como est\xE1 ahora.",
  "rules.intro": "Cada regla activada inicia su agente con cada tarjeta que se mueve a {name}, una tarjeta cada vez. Una regla desactivada no inicia nada y sus ejecuciones en cola se omiten.",
  "rules.add": "A\xF1adir regla",
  "rules.edit": "Editar {name}",
  "rules.newIn": "Nueva regla en {name}",
  "rules.none": "Todav\xEDa no hay reglas.",
  "rules.on": "Activada",
  "rules.off": "Desactivada",
  "rules.editNamed": "Editar {name}",
  "rules.deleteNamed": "Eliminar {name}",
  "rules.deleteAsk": "\xBFEliminar {name}?",
  "rules.deleteThis": "\xBFEliminar esta regla?",
  "rules.queuedOne": "Su ejecuci\xF3n en cola se descarta.",
  "rules.queuedMany": "Sus {n} ejecuciones en cola se descartan.",
  // rule form
  "ruleForm.workspaceId": "El id del workspace",
  "ruleForm.projectId": "El id del proyecto",
  "ruleForm.loading": "Cargando\u2026",
  "ruleForm.chooseWorkspace": "Elige un workspace",
  "ruleForm.chooseProject": "Elige un proyecto",
  "ruleForm.notListed": "{id} (Orca no lo lista)",
  "ruleForm.workspacesFailed": "Orca no pudo listar los workspaces; escribe el id.",
  "ruleForm.projectsFailed": "Orca no pudo listar los proyectos git; escribe el id.",
  "ruleForm.noWorkspaces": "Orca no lista ning\xFAn workspace; escribe el id.",
  "ruleForm.noProjects": "Orca no lista ning\xFAn proyecto git; escribe el id.",
  "ruleForm.agentHint": "El id del agente, como lo nombra Orca.",
  "ruleForm.agentsFailed": "Orca no pudo listar sus agentes; escribe el id del agente como lo nombra Orca.",
  "ruleForm.agentsListed": "Sugeridos: los agentes que Orca lista en el workspace activo. Puedes escribir cualquier id de agente.",
  "ruleForm.listsFailed": "No se pudieron listar los workspaces, proyectos y agentes de Orca: {reason} Escribe los ids a mano.",
  "ruleForm.name": "Nombre",
  "ruleForm.bot": "Bot (opcional)",
  "ruleForm.botHint": "La regla se ejecuta en la carpeta propia del bot, as\xED que trabaja con sus propios archivos. Elegir un bot fija el agente y el workspace de abajo.",
  "ruleForm.noBot": "Sin bot",
  "ruleForm.agent": "Agente",
  "ruleForm.prompt": "Prompt",
  "ruleForm.promptHint": "Lo que debe hacer el agente. El t\xEDtulo y la descripci\xF3n de la tarjeta van despu\xE9s.",
  "ruleForm.runsIn": "Se ejecuta en",
  "ruleForm.existing": "Un workspace existente, en una terminal nueva",
  "ruleForm.new": "Un workspace nuevo por cada tarjeta",
  "ruleForm.workspace": "Workspace",
  "ruleForm.project": "Proyecto",
  "ruleForm.host": "Servidor (opcional)",
  "ruleForm.hostHint": "D\xF3nde est\xE1 el proyecto, si Orca tiene m\xE1s de un servidor.",
  "ruleForm.template": "Nombre del workspace (opcional)",
  "ruleForm.templateHint": "{title} se sustituye por el t\xEDtulo de la tarjeta.",
  "ruleForm.on": "Activada: las tarjetas que se muevan a {name} la inician",
  "target.bot": "Como el bot {name}",
  "target.workspace": "En el workspace {name}",
  "target.project": "En un workspace nuevo de {name}"
  // @end
};

// src/shared/i18n.ts
var en = { ...enCore, ...enPanel, ...enRules };
var es = { ...esCore, ...esPanel, ...esRules };
var MESSAGES = { en, es };
function resolveLang(locale) {
  return typeof locale === "string" && /^es(?:[-_.@]|$)/i.test(locale.trim()) ? "es" : "en";
}
var current = "en";
function setLang(next) {
  current = next;
}
function inEnglish(run) {
  const before = current;
  current = "en";
  try {
    return run();
  } finally {
    current = before;
  }
}
function t(key, vars) {
  const text4 = MESSAGES[current][key];
  return vars ? text4.replace(
    /\{(\w+)\}/g,
    (match, name) => name in vars ? String(vars[name]) : match
  ) : text4;
}
function tn(n, one, other, vars) {
  return t(n === 1 ? one : other, { n, ...vars });
}

// src/worker/system-port.ts
var GLAB_MS = 2e4;
var GLAB_MAX_BYTES = 8 * 1024 * 1024;
function glabFailure(error, stderr) {
  if (error.code === "ENOENT") {
    return t("glab.notFound");
  }
  if (error.killed === true || error.signal) {
    return t("glab.timeout", { s: GLAB_MS / 1e3 });
  }
  const line = stderr.split("\n").map((entry) => entry.replace(/[^\P{C}\t]/gu, " ").trim()).find((entry) => entry !== "");
  return line ? t("glab.refused", { line: line.slice(0, 300) }) : t("glab.failed");
}
function createSystemPort() {
  return {
    readText: (path) => readFile(path, "utf8"),
    glab: (args) => new Promise((resolve, reject) => {
      execFile(
        "glab",
        args,
        { timeout: GLAB_MS, maxBuffer: GLAB_MAX_BYTES, windowsHide: true, encoding: "utf8" },
        (error, stdout, stderr) => error ? reject(new Error(glabFailure(error, stderr))) : resolve(stdout)
      );
    })
  };
}

// src/shared/limits.ts
var LIMITS = {
  title: 300,
  description: 2e4,
  prompt: 2e3,
  ruleName: 80,
  columnName: 80,
  cards: 300,
  columns: 50,
  rulesPerColumn: 10,
  historyPerCard: 10,
  queuedRuns: 200,
  runMessage: 200,
  launchPromptCap: 4096,
  // Orca's ids: a workspace, project, host or terminal id up to 1024 characters, an agent id 64.
  externalId: 1024,
  agentId: 64
};
var ORCA_STORAGE = {
  valueBytes: 256 * 1024,
  totalBytes: 5 * 1024 * 1024,
  keys: 1024,
  keyLength: 256
};
var BUDGETS = {
  // The `board` value, compact JSON in bytes. Past `soft` nothing may be added; `hard` is the most
  // an edit may leave; a run changing state may use all the way up to Orca's own cap.
  boardSoft: 200 * 1024,
  boardHard: 250 * 1024,
  // All `desc:*` values together, as stored.
  descriptions: 4 * 1024 * 1024
};

// src/shared/context.ts
var Refusal = class extends Error {
};
var refuse = (message) => {
  throw new Refusal(message);
};
function required(value, message) {
  return value === void 0 ? refuse(message) : value;
}

// src/shared/fields.ts
var ENTITY_ID = /^[A-Za-z0-9_-]{1,64}$/;
var isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
function record2(value, what) {
  return isRecord(value) ? value : refuse(t("field.object", { what }));
}
function onlyKeys(value, allowed) {
  const extra = Object.keys(value).find((key) => value[key] !== void 0 && !allowed.includes(key));
  if (extra !== void 0) {
    refuse(t("field.notAllowed"));
  }
}
function entityId(value, what) {
  return typeof value === "string" && ENTITY_ID.test(value) ? value : refuse(t("field.badId", { what }));
}
function hasControl(text4, keep = "") {
  for (const char of text4) {
    const code = char.codePointAt(0) ?? 0;
    const control = code < 32 || code >= 127 && code <= 159 || code === 1564 || code === 8206 || code === 8207 || code >= 8234 && code <= 8238 || code >= 8294 && code <= 8297;
    if (control && !keep.includes(char)) {
      return true;
    }
  }
  return false;
}
function textOf(value, what, max, normalize, keep = "") {
  if (typeof value !== "string") {
    return refuse(t("field.text", { what }));
  }
  const text4 = normalize(value);
  if (!text4) {
    return refuse(t("field.empty", { what }));
  }
  if (hasControl(text4, keep)) {
    return refuse(t("field.control", { what }));
  }
  return text4.length > max ? refuse(t("field.tooLong", { what, max })) : text4;
}
var oneLine = (value, what, max) => textOf(value, what, max, (text4) => text4.replace(/\s+/g, " ").trim());
var multiLine = (value, what, max) => textOf(value, what, max, (text4) => text4.trim(), "\n	");
var externalId = (value, what, max = LIMITS.externalId) => textOf(value, what, max, (raw) => raw.trim());
var agentId = (value, what) => externalId(value, what, LIMITS.agentId);
function position(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : refuse(t("field.position"));
}
var flag = (value, what) => typeof value === "boolean" ? value : refuse(t("field.flag", { what }));
var optional = (value, parse2) => value === void 0 ? void 0 : parse2(value);

// src/shared/card-link.ts
var LINK_URL_MAX = 300;
var LINK_REF_MAX = 200;
function httpUrl(value, what) {
  if (typeof value !== "string" || value === "" || value.length > LINK_URL_MAX) {
    return refuse(t("field.webAddress", { what, max: LINK_URL_MAX }));
  }
  try {
    const { protocol } = new URL(value);
    if ((protocol === "http:" || protocol === "https:") && !hasControl(value) && !/\s/.test(value)) {
      return value;
    }
  } catch {
  }
  return refuse(t("field.httpAddress", { what }));
}
function cardLink(value) {
  const raw = record2(value, t("subject.cardLink"));
  onlyKeys(raw, ["url", "ref"]);
  return {
    url: httpUrl(raw.url, t("subject.cardLink")),
    ref: oneLine(raw.ref, t("subject.cardLinkName"), LINK_REF_MAX)
  };
}

// src/shared/launch-text.ts
var TRUNCATION_NOTE = "[Description shortened to fit the prompt limit.]";
function cut(value, length) {
  const last = value.charCodeAt(length - 1);
  return value.slice(0, last >= 55296 && last <= 56319 ? length - 1 : length);
}
var cutToLine = (value, max) => cut(value.replace(/\s+/g, " ").trim(), max);
function buildLaunchPrompt(input) {
  const head = [
    cut(input.rule.prompt.trim(), LIMITS.prompt),
    "",
    `Card: ${cutToLine(input.card.title, LIMITS.title)}`,
    ...input.card.link ? [`Link: ${cut(input.card.link.url, LINK_URL_MAX)}`] : [],
    `Column: ${cutToLine(input.column.name, LIMITS.columnName)}`
  ].join("\n");
  const body = input.description.trim();
  if (!body) {
    return head;
  }
  const label2 = "\n\nDescription:\n";
  const room = LIMITS.launchPromptCap - head.length - label2.length;
  if (body.length <= room) {
    return head + label2 + body;
  }
  return `${head}${label2}${cut(body, room - TRUNCATION_NOTE.length - 1)}
${TRUNCATION_NOTE}`;
}

// src/shared/run-state.ts
var IN_FLIGHT = ["launching", "running", "needs-you"];
var isInFlight = (run) => IN_FLIGHT.includes(run.state);
var isOpen = (run) => run.state === "queued" || isInFlight(run);
function mapAgentStatus({ state, outcome }) {
  switch (state) {
    case "blocked":
    case "waiting":
      return "needs-you";
    case "done":
      return outcome === "success" ? "done" : "failed";
    default:
      return "running";
  }
}

// src/worker/storage-port.ts
var failure = (error, detail) => detail === void 0 ? { ok: false, error } : { ok: false, error, detail };
var attemptText = (what) => t("storage.failed", { what: t(what) });
async function attempt(what, action) {
  try {
    return { ok: true, value: await action() };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return failure(attemptText(what), reason);
  }
}

// src/worker/board-budget.ts
var ROOM = {
  add: BUDGETS.boardSoft,
  edit: BUDGETS.boardHard,
  run: ORCA_STORAGE.valueBytes
};
var bytesOf = (value) => Buffer.byteLength(JSON.stringify(value));
var clipMessages = (data) => {
  const long = (message) => (message?.length ?? 0) > LIMITS.runMessage;
  return data.runs.some((run) => long(run.message)) ? {
    ...data,
    runs: data.runs.map(
      (run) => run.message !== void 0 && long(run.message) ? { ...run, message: cut(run.message, LIMITS.runMessage) } : run
    )
  } : data;
};
function trimRuns(data, limit) {
  let size = bytesOf(data);
  if (size <= limit) {
    return data;
  }
  const finished = data.runs.filter((run) => !isOpen(run));
  let dropped = 0;
  while (size > limit && dropped < finished.length) {
    size -= bytesOf(finished[dropped]) + 1;
    dropped += 1;
  }
  const without = (count) => {
    const gone = new Set(finished.slice(0, count).map((run) => run.id));
    return { ...data, runs: data.runs.filter((run) => !gone.has(run.id)) };
  };
  let next = without(dropped);
  while (dropped < finished.length && bytesOf(next) > limit) {
    dropped += 1;
    next = without(dropped);
  }
  return next;
}
function fitBoard(data, kind) {
  const fitted = trimRuns(clipMessages(data), BUDGETS.boardSoft);
  if (bytesOf(fitted) > ROOM[kind]) {
    return failure(t(kind === "add" ? "budget.fullAdd" : "budget.fullEdit"));
  }
  return { ok: true, data: fitted };
}

// src/worker/board-migrate.ts
var CURRENT_VERSION = 1;
var MIGRATIONS = { 1: (stored) => stored };
var invalid = (error) => ({ kind: "invalid", error });
function migrateBoard(stored, migrations = MIGRATIONS) {
  if (!isRecord(stored)) {
    return invalid("The saved board is not an object.");
  }
  const { version } = stored;
  if (typeof version !== "number" || !Number.isSafeInteger(version)) {
    return invalid("The saved board has no version number.");
  }
  if (version > CURRENT_VERSION) {
    return { kind: "newer", version };
  }
  const step = migrations[version];
  if (!step) {
    return invalid(`The saved board has version ${version}, which this plugin cannot read.`);
  }
  try {
    return { kind: "ready", value: step(stored) };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return invalid(`Moving the saved board from version ${version} failed: ${reason}`);
  }
}

// src/shared/parse-command.ts
var NAME_TEMPLATE_MAX = 200;
var OTHER_PLACEHOLDER = /\{(?!title\})[^}]*\}/;
var columnId = (value) => entityId(value, t("subject.column"));
var cardId = (value) => entityId(value, t("subject.card"));
var ruleId = (value) => entityId(value, t("subject.rule"));
var cardTitle = (value) => oneLine(value, t("subject.cardTitle"), LIMITS.title);
var columnName = (value) => oneLine(value, t("subject.columnName"), LIMITS.columnName);
var ruleName = (value) => oneLine(value, t("subject.ruleName"), LIMITS.ruleName);
var agent = (value) => agentId(value, t("subject.agent"));
var prompt = (value) => multiLine(value, t("subject.prompt"), LIMITS.prompt);
var enabled = (value) => flag(value, t("subject.enabled"));
function nameTemplate(value) {
  if (value === void 0 || value === "") {
    return void 0;
  }
  const template = oneLine(value, t("subject.nameTemplate"), NAME_TEMPLATE_MAX);
  return OTHER_PLACEHOLDER.test(template) ? refuse(t("template.onlyTitle")) : template;
}
var workspaceId = (value) => externalId(value, t("subject.workspace"));
var projectId = (value) => externalId(value, t("subject.project"));
var hostId = (value) => externalId(value, t("subject.host"));
function ruleTarget(value) {
  const raw = record2(value, t("subject.ruleTarget"));
  if (raw.mode === "existing") {
    onlyKeys(raw, ["mode", "workspaceId"]);
    return { mode: "existing", workspaceId: workspaceId(raw.workspaceId) };
  }
  if (raw.mode === "new") {
    onlyKeys(raw, ["mode", "projectId", "hostId", "nameTemplate"]);
    const template = nameTemplate(raw.nameTemplate);
    const host = optional(raw.hostId, hostId);
    return {
      mode: "new",
      projectId: projectId(raw.projectId),
      ...host === void 0 ? {} : { hostId: host },
      ...template === void 0 ? {} : { nameTemplate: template }
    };
  }
  return refuse(t("target.mustBe"));
}
function parseCommand(input) {
  const raw = record2(input, t("subject.command"));
  switch (raw.type) {
    case "card.add":
      onlyKeys(raw, ["type", "columnId", "title"]);
      return {
        type: "card.add",
        columnId: columnId(raw.columnId),
        title: cardTitle(raw.title)
      };
    case "card.rename":
      onlyKeys(raw, ["type", "cardId", "title"]);
      return {
        type: "card.rename",
        cardId: cardId(raw.cardId),
        title: cardTitle(raw.title)
      };
    case "card.move":
      onlyKeys(raw, ["type", "cardId", "toColumnId", "toIndex"]);
      return {
        type: "card.move",
        cardId: cardId(raw.cardId),
        toColumnId: columnId(raw.toColumnId),
        toIndex: position(raw.toIndex)
      };
    case "card.delete":
      onlyKeys(raw, ["type", "cardId"]);
      return { type: "card.delete", cardId: cardId(raw.cardId) };
    case "column.add":
      onlyKeys(raw, ["type", "name"]);
      return { type: "column.add", name: columnName(raw.name) };
    case "column.rename":
      onlyKeys(raw, ["type", "columnId", "name"]);
      return {
        type: "column.rename",
        columnId: columnId(raw.columnId),
        name: columnName(raw.name)
      };
    case "column.move":
      onlyKeys(raw, ["type", "columnId", "toIndex"]);
      return {
        type: "column.move",
        columnId: columnId(raw.columnId),
        toIndex: position(raw.toIndex)
      };
    case "column.delete":
      onlyKeys(raw, ["type", "columnId", "moveCardsTo"]);
      return {
        type: "column.delete",
        columnId: columnId(raw.columnId),
        moveCardsTo: optional(raw.moveCardsTo, columnId)
      };
    case "rule.add":
      onlyKeys(raw, ["type", "columnId", "name", "agent", "prompt", "target", "enabled"]);
      return {
        type: "rule.add",
        columnId: columnId(raw.columnId),
        name: ruleName(raw.name),
        agent: agent(raw.agent),
        prompt: prompt(raw.prompt),
        target: ruleTarget(raw.target),
        enabled: optional(raw.enabled, enabled)
      };
    case "rule.update":
      onlyKeys(raw, ["type", "ruleId", "name", "agent", "prompt", "target", "enabled"]);
      return {
        type: "rule.update",
        ruleId: ruleId(raw.ruleId),
        name: optional(raw.name, ruleName),
        agent: optional(raw.agent, agent),
        prompt: optional(raw.prompt, prompt),
        target: optional(raw.target, ruleTarget),
        enabled: optional(raw.enabled, enabled)
      };
    case "rule.delete":
      onlyKeys(raw, ["type", "ruleId"]);
      return { type: "rule.delete", ruleId: ruleId(raw.ruleId) };
    case "run.retry":
      onlyKeys(raw, ["type", "runId"]);
      return { type: "run.retry", runId: entityId(raw.runId, t("subject.run")) };
    case "run.dismiss":
      onlyKeys(raw, ["type", "runId"]);
      return { type: "run.dismiss", runId: entityId(raw.runId, t("subject.run")) };
    default:
      return refuse(t("command.unknown"));
  }
}

// src/shared/lookup.ts
var findCard = (data, cardId2) => required(
  data.cards.find((card) => card.id === cardId2),
  t("refuse.cardNotFound")
);
var findColumn = (data, columnId2) => required(
  data.columns.find((column) => column.id === columnId2),
  t("refuse.columnNotFound")
);
function findRule(data, ruleId2) {
  for (const column of data.columns) {
    const rule = column.rules.find((entry) => entry.id === ruleId2);
    if (rule) {
      return { column, rule };
    }
  }
  return refuse(t("refuse.ruleNotFound"));
}
var isRuleOn = (data, ruleId2) => data.columns.some((column) => column.rules.some((rule) => rule.id === ruleId2 && rule.enabled));
var hasRunInFlight = (data, cardId2) => data.runs.some((run) => run.cardId === cardId2 && isInFlight(run));
var cardsIn = (cards, columnId2) => cards.filter((card) => card.columnId === columnId2);

// src/shared/queue.ts
var launchKey = (run) => `${run.cardId}:${run.moveSeq}:${run.ruleId}:${run.attempt}`;
var makeRun = (parts, ctx) => ({
  id: ctx.newId(),
  key: launchKey(parts),
  cardId: parts.cardId,
  columnId: parts.columnId,
  ruleId: parts.ruleId,
  attempt: parts.attempt,
  moveSeq: parts.moveSeq,
  state: "queued",
  createdAt: ctx.now,
  updatedAt: ctx.now
});
function checkQueueRoom(data, adding) {
  const waiting = data.runs.filter((run) => run.state === "queued").length;
  if (adding > 0 && waiting + adding > LIMITS.queuedRuns) {
    refuse(t("refuse.queueFull"));
  }
}
function enqueueForMove(data, cardId2, columnId2, ctx) {
  const card = findCard(data, cardId2);
  const column = findColumn(data, columnId2);
  const runs = column.rules.filter((rule) => rule.enabled).map(
    (rule) => makeRun(
      {
        cardId: card.id,
        columnId: column.id,
        ruleId: rule.id,
        moveSeq: card.moveSeq,
        attempt: 0
      },
      ctx
    )
  );
  checkQueueRoom(data, runs.length);
  return { data: { ...data, runs: [...data.runs, ...runs] }, queued: runs.map((run) => run.id) };
}
function nextToLaunch(data) {
  const busy = new Set(data.runs.filter(isInFlight).map((run) => run.ruleId));
  const next = [];
  for (const run of data.runs) {
    if (run.state === "queued" && !busy.has(run.ruleId)) {
      busy.add(run.ruleId);
      next.push(run);
    }
  }
  return next;
}
var isRuleFree = (data, ruleId2, exceptRunId) => !data.runs.some((run) => run.id !== exceptRunId && run.ruleId === ruleId2 && isInFlight(run));
var dropQueuedRuns = (data, drop) => ({
  ...data,
  runs: data.runs.filter((run) => run.state !== "queued" || !drop(run))
});
function pruneRuns(data) {
  const cardIds = new Set(data.cards.map((card) => card.id));
  const kept = /* @__PURE__ */ new Map();
  const runs = data.runs.toReversed().filter((run) => {
    if (isOpen(run)) {
      return true;
    }
    const count = kept.get(run.cardId) ?? 0;
    if (!cardIds.has(run.cardId) || count >= LIMITS.historyPerCard) {
      return false;
    }
    kept.set(run.cardId, count + 1);
    return true;
  });
  return runs.length === data.runs.length ? data : { ...data, runs: runs.toReversed() };
}

// src/worker/board-parse.ts
var RUN_STATES = {
  queued: true,
  launching: true,
  running: true,
  "needs-you": true,
  done: true,
  failed: true,
  unknown: true,
  dismissed: true
};
var isRunState = (value) => typeof value === "string" && Object.hasOwn(RUN_STATES, value);
function at(path, parse2) {
  try {
    return parse2();
  } catch (error) {
    throw error instanceof Refusal ? new Refusal(`${path}: ${error.message}`) : error;
  }
}
function exactKeys(raw, keys) {
  const extra = Object.keys(raw).find((key) => raw[key] !== void 0 && !keys.includes(key));
  if (extra !== void 0) {
    refuse(`Unknown field "${extra}".`);
  }
}
var whole = (value, what) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : refuse(`${what} must be a whole number, zero or more.`);
function list(value, what, max = Infinity) {
  if (!Array.isArray(value)) {
    return refuse(`The ${what} must be a list.`);
  }
  return value.length > max ? refuse(`There are too many ${what} (at most ${max}).`) : value;
}
function unique(ids, what) {
  if (new Set(ids).size !== ids.length) {
    refuse(`Two of the ${what} share an id.`);
  }
}
function parseRule(value) {
  const raw = record2(value, "The rule");
  exactKeys(raw, ["id", "name", "enabled", "agent", "prompt", "target"]);
  return {
    id: entityId(raw.id, "The rule"),
    name: oneLine(raw.name, "The rule name", LIMITS.ruleName),
    enabled: flag(raw.enabled, "The enabled setting"),
    agent: agentId(raw.agent, "The agent"),
    prompt: multiLine(raw.prompt, "The prompt", LIMITS.prompt),
    target: ruleTarget(raw.target)
  };
}
function parseColumn(value) {
  const raw = record2(value, "The column");
  exactKeys(raw, ["id", "name", "rules"]);
  return {
    id: entityId(raw.id, "The column"),
    name: oneLine(raw.name, "The column name", LIMITS.columnName),
    rules: list(raw.rules, "rules", LIMITS.rulesPerColumn).map(
      (rule, index) => at(`rules[${index}]`, () => parseRule(rule))
    )
  };
}
function parseCard(value, columnIds) {
  const raw = record2(value, "The card");
  exactKeys(raw, ["id", "title", "link", "columnId", "moveSeq", "createdAt", "updatedAt"]);
  const columnId2 = entityId(raw.columnId, "The card column");
  if (!columnIds.has(columnId2)) {
    refuse("The card is in a column that does not exist.");
  }
  return {
    id: entityId(raw.id, "The card"),
    title: oneLine(raw.title, "The card title", LIMITS.title),
    ...raw.link === void 0 ? {} : { link: cardLink(raw.link) },
    columnId: columnId2,
    moveSeq: whole(raw.moveSeq, "The move number"),
    createdAt: whole(raw.createdAt, "The creation time"),
    updatedAt: whole(raw.updatedAt, "The update time")
  };
}
function parseRun(value) {
  const raw = record2(value, "The run");
  exactKeys(raw, [
    "id",
    "key",
    "cardId",
    "columnId",
    "ruleId",
    "attempt",
    "moveSeq",
    "state",
    "terminalId",
    "workspaceId",
    "reported",
    "message",
    "createdAt",
    "updatedAt"
  ]);
  const parts = {
    cardId: entityId(raw.cardId, "The run card"),
    columnId: entityId(raw.columnId, "The run column"),
    ruleId: entityId(raw.ruleId, "The run rule"),
    moveSeq: whole(raw.moveSeq, "The move number"),
    attempt: whole(raw.attempt, "The attempt number")
  };
  const key = launchKey(parts);
  if (raw.key !== key) {
    refuse("The run key does not match the run.");
  }
  const state = raw.state;
  const terminalId = optional(raw.terminalId, (id) => externalId(id, "The terminal"));
  const workspaceId2 = optional(raw.workspaceId, (id) => externalId(id, "The workspace"));
  const reported2 = optional(
    raw.reported,
    (mark) => mark === true ? mark : refuse("The reported mark must be true.")
  );
  const message = optional(
    raw.message,
    (text4) => typeof text4 === "string" ? cut(text4, LIMITS.runMessage) : refuse("The run message must be text.")
  );
  return {
    id: entityId(raw.id, "The run"),
    key,
    ...parts,
    state: isRunState(state) ? state : refuse("The run state is not known."),
    ...terminalId !== void 0 && { terminalId },
    ...workspaceId2 !== void 0 && { workspaceId: workspaceId2 },
    ...reported2 !== void 0 && { reported: reported2 },
    ...message !== void 0 && { message },
    createdAt: whole(raw.createdAt, "The creation time"),
    updatedAt: whole(raw.updatedAt, "The update time")
  };
}
function parse(value) {
  const raw = record2(value, "The board");
  exactKeys(raw, ["version", "revision", "columns", "cards", "runs"]);
  if (raw.version !== CURRENT_VERSION) {
    refuse("The board has a version this plugin does not read.");
  }
  const columns = list(raw.columns, "columns", LIMITS.columns).map(
    (column, index) => at(`columns[${index}]`, () => parseColumn(column))
  );
  if (columns.length === 0) {
    refuse("The board has no columns.");
  }
  unique(
    columns.map((column) => column.id),
    "columns"
  );
  unique(
    columns.flatMap((column) => column.rules.map((rule) => rule.id)),
    "rules"
  );
  const columnIds = new Set(columns.map((column) => column.id));
  const cards = list(raw.cards, "cards", LIMITS.cards).map(
    (card, index) => at(`cards[${index}]`, () => parseCard(card, columnIds))
  );
  unique(
    cards.map((card) => card.id),
    "cards"
  );
  const cardIds = new Set(cards.map((card) => card.id));
  const runs = list(raw.runs, "runs").map((run, index) => at(`runs[${index}]`, () => parseRun(run)));
  unique(
    runs.map((run) => run.id),
    "runs"
  );
  const kept = runs.filter(
    (run) => run.state !== "queued" || cardIds.has(run.cardId) && columnIds.has(run.columnId)
  );
  const data = {
    version: CURRENT_VERSION,
    revision: whole(raw.revision, "The revision"),
    columns,
    cards,
    runs: kept
  };
  return { data, droppedRuns: runs.length - kept.length };
}
function parseBoard(value) {
  try {
    return { ok: true, ...inEnglish(() => parse(value)) };
  } catch (error) {
    if (error instanceof Refusal) {
      return { ok: false, error: error.message };
    }
    throw error;
  }
}

// src/worker/description-store.ts
var DESCRIPTION_PREFIX = "desc:";
var noRoom = () => t("descStore.noRoom");
var unread = () => attemptText("storage.readDescription");
var isSeq = (value) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
function readText(value) {
  if (!isRecord(value)) {
    return void 0;
  }
  const { text: text4 } = value;
  return typeof text4 === "string" && text4.length <= LIMITS.description ? text4 : void 0;
}
function keyFor(cardId2) {
  try {
    return { ok: true, key: DESCRIPTION_PREFIX + entityId(cardId2, "The card") };
  } catch (error) {
    if (error instanceof Refusal) {
      return failure(error.message);
    }
    throw error;
  }
}
var DescriptionStore = class {
  #storage;
  #blocked;
  #sizes = /* @__PURE__ */ new Map();
  // The last save applied for each card, to drop one that arrives after a newer one of its page.
  #applied = /* @__PURE__ */ new Map();
  #total = 0;
  #chain = Promise.resolve();
  #budget;
  // `blocked` returns why writes are not allowed right now, or undefined when they are.
  constructor(storage, blocked, budget = BUDGETS.descriptions) {
    this.#storage = storage;
    this.#blocked = blocked;
    this.#budget = budget;
  }
  // Writes run one after another: each one checks the total and the order of the saves before it.
  #serial(task) {
    const result = this.#chain.then(task);
    this.#chain = result.catch(() => void 0);
    return result;
  }
  #remember(key, bytes) {
    this.#total += bytes - (this.#sizes.get(key) ?? 0);
    if (bytes === 0) {
      this.#sizes.delete(key);
    } else {
      this.#sizes.set(key, bytes);
    }
  }
  async get(cardId2) {
    const named = keyFor(cardId2);
    if (!named.ok) {
      return named;
    }
    const read2 = await attempt("storage.readDescription", () => this.#storage.get(named.key));
    if (!read2.ok) {
      return read2;
    }
    if (read2.value === null || read2.value === void 0) {
      if (this.#sizes.has(named.key)) {
        return failure(unread());
      }
      const listed = await attempt("storage.readDescription", () => this.#storage.keys());
      return !listed.ok || listed.value.length === 0 || listed.value.includes(named.key) ? failure(unread()) : { ok: true, text: "" };
    }
    const text4 = readText(read2.value);
    return text4 === void 0 ? failure(t("descStore.damaged")) : { ok: true, text: text4 };
  }
  // `applied` is false when a newer save of the same page got there first. A save that makes the
  // descriptions bigger than the budget is refused; one that makes them smaller never is.
  set(cardId2, text4, order) {
    return this.#serial(async () => {
      const named = keyFor(cardId2);
      if (!named.ok) {
        return named;
      }
      const reason = this.#blocked();
      if (reason !== void 0) {
        return failure(reason);
      }
      if (hasControl(text4, "\n	")) {
        return failure(t("field.control", { what: t("subject.description") }));
      }
      if (text4.length > LIMITS.description) {
        return failure(
          t("field.tooLong", { what: t("subject.description"), max: LIMITS.description })
        );
      }
      if (!isSeq(order.seq) || order.session === "") {
        return failure(t("descStore.badSeq"));
      }
      const last = this.#applied.get(cardId2);
      if (last?.session === order.session && order.seq <= last.seq) {
        return { ok: true, applied: false };
      }
      const value = { text: text4 };
      const bytes = bytesOf(value);
      const before = this.#sizes.get(named.key) ?? 0;
      if (bytes > before && this.#total - before + bytes > this.#budget) {
        return failure(noRoom());
      }
      const written = await attempt(
        "storage.saveDescription",
        () => this.#storage.set(named.key, value)
      );
      if (!written.ok) {
        return written;
      }
      this.#remember(named.key, bytes);
      this.#applied.set(cardId2, order);
      return { ok: true, applied: true };
    });
  }
  delete(cardId2) {
    return this.#serial(async () => {
      const named = keyFor(cardId2);
      if (!named.ok) {
        return named;
      }
      const reason = this.#blocked();
      if (reason !== void 0) {
        return failure(reason);
      }
      const removed = await attempt(
        "storage.deleteDescription",
        () => this.#storage.delete(named.key)
      );
      if (!removed.ok) {
        return removed;
      }
      this.#remember(named.key, 0);
      this.#applied.delete(cardId2);
      return { ok: true };
    });
  }
  // Reads the size of every description there is, and with `prune` removes those whose card is not
  // on the board. Meant for startup, with the board just loaded: a card added after `data` was
  // read would lose its description here.
  scan(data, prune) {
    return this.#serial(async () => {
      const reason = this.#blocked();
      if (reason !== void 0) {
        return failure(reason);
      }
      const listed = await attempt("storage.listKeys", () => this.#storage.keys());
      if (!listed.ok) {
        return listed;
      }
      const alive = new Set(data.cards.map((card) => DESCRIPTION_PREFIX + card.id));
      this.#sizes.clear();
      this.#total = 0;
      let removed = 0;
      for (const key of listed.value.filter((entry) => entry.startsWith(DESCRIPTION_PREFIX))) {
        const orphan = !alive.has(key);
        const step = await attempt(
          orphan && prune ? "storage.deleteOld" : "storage.readOne",
          () => orphan && prune ? this.#storage.delete(key) : this.#storage.get(key)
        );
        if (!step.ok) {
          return step;
        }
        if (orphan && prune) {
          removed += 1;
        } else {
          this.#remember(key, bytesOf(step.value));
        }
      }
      return { ok: true, removed };
    });
  }
};

// src/worker/board-store.ts
var BOARD_KEY = "board";
var CORRUPT_PREFIX = "board.corrupt-";
var notLoaded = () => t("store.notLoaded");
var newerVersion = () => t("notice.newerVersion");
var unreadable = () => attemptText("storage.readBoard");
var boardAppeared = () => t("store.appeared");
var defaultBoard = () => ({
  version: CURRENT_VERSION,
  revision: 0,
  columns: [
    { id: "col-todo", name: t("default.todo"), rules: [] },
    { id: "col-doing", name: t("default.doing"), rules: [] },
    { id: "col-review", name: t("default.review"), rules: [] },
    { id: "col-done", name: t("default.done"), rules: [] }
  ],
  cards: [],
  runs: []
});
var BoardStore = class {
  #storage;
  #now;
  #migrations;
  #descriptions;
  // Why writes are refused right now; undefined when they are allowed.
  #blocked = notLoaded();
  #revision = 0;
  // A damaged board was replaced this session; its cards' descriptions are kept for now.
  #recovered = false;
  // No board was found at load and none has been written since. Orca answers null for a store it
  // cannot read for a moment, so this may be a board that is there: nothing is pruned, and each
  // save looks once more until one is written. That look cannot close the gap between it and
  // Orca's write; only a conditional write in Orca could.
  #fresh = false;
  constructor(storage, options = {}) {
    this.#storage = storage;
    this.#now = options.now ?? Date.now;
    this.#migrations = options.migrations ?? MIGRATIONS;
    this.#descriptions = new DescriptionStore(storage, () => this.#blocked);
  }
  get readOnly() {
    return this.#blocked !== void 0;
  }
  async load() {
    this.#blocked = notLoaded();
    this.#recovered = false;
    this.#fresh = false;
    const read2 = await attempt("storage.readBoard", () => this.#storage.get(BOARD_KEY));
    if (!read2.ok) {
      return read2;
    }
    const stored = read2.value;
    if (stored === null || stored === void 0) {
      const listed = await attempt("storage.readBoard", () => this.#storage.keys());
      if (!listed.ok) {
        return listed;
      }
      if (listed.value.some(
        (key) => key === BOARD_KEY || key.startsWith(DESCRIPTION_PREFIX) || key.startsWith(CORRUPT_PREFIX)
      )) {
        return failure(unreadable(), "storage answered no board, but other keys of the board exist");
      }
      this.#fresh = true;
      this.#open(0);
      return { ok: true, data: defaultBoard(), readOnly: false };
    }
    const migrated = migrateBoard(stored, this.#migrations);
    if (migrated.kind === "newer") {
      this.#blocked = newerVersion();
      const notice = { kind: "newer-version", version: migrated.version };
      return { ok: true, data: defaultBoard(), readOnly: true, notice };
    }
    const parsed = migrated.kind === "ready" ? parseBoard(migrated.value) : failure(migrated.error);
    if (!parsed.ok) {
      return this.#recover(stored, parsed.error);
    }
    this.#open(parsed.data.revision);
    const { data, droppedRuns } = parsed;
    return droppedRuns > 0 ? { ok: true, data, readOnly: false, notice: { kind: "runs-dropped", count: droppedRuns } } : { ok: true, data, readOnly: false };
  }
  #open(revision) {
    this.#blocked = void 0;
    this.#revision = revision;
  }
  // The damaged value is copied aside first, and only that one copy is kept: an older copy goes
  // once the new one is stored. If the copy cannot be written nothing is replaced; one that
  // Orca has no room for (too large for a stored value, or the store is full) is left out, and the
  // notice says so.
  async #recover(stored, reason) {
    const backupKey = `${CORRUPT_PREFIX}${this.#now()}`;
    let kept = bytesOf(stored) <= ORCA_STORAGE.valueBytes;
    if (kept) {
      const copied = await attempt("storage.keepCopy", () => this.#storage.set(backupKey, stored));
      if (copied.ok) {
        await this.#dropOldCopies(backupKey);
      } else if (/exceeds/.test(copied.detail ?? "")) {
        kept = false;
      } else {
        return copied;
      }
    }
    this.#recovered = true;
    this.#open(0);
    const saved = await this.save(defaultBoard());
    const data = saved.ok ? saved.data : defaultBoard();
    const notice = kept ? { kind: "recovered", reason, backupKey } : { kind: "recovered", reason };
    return { ok: true, data, readOnly: false, notice };
  }
  async #dropOldCopies(keep) {
    const listed = await attempt("storage.listKeys", () => this.#storage.keys());
    for (const key of listed.ok ? listed.value : []) {
      if (key.startsWith(CORRUPT_PREFIX) && key !== keep) {
        await attempt("storage.deleteCopy", () => this.#storage.delete(key));
      }
    }
  }
  // The new revision is the last one written plus one, whatever `data.revision` says, and only
  // counts once the write went through. A board that would not load again is not written; what
  // is written is the parsed board, so a field set to undefined never reaches Orca. Past
  // the soft budget the oldest finished runs are dropped first (see `fitBoard` for what each
  // `kind` of save may use).
  async save(data, kind = "edit") {
    if (this.#blocked !== void 0) {
      return failure(this.#blocked);
    }
    const checked = parseBoard(data);
    if (!checked.ok) {
      return failure(t("store.invalid", { reason: checked.error }));
    }
    const fitted = fitBoard({ ...checked.data, revision: this.#revision + 1 }, kind);
    if (!fitted.ok) {
      return fitted;
    }
    const next = fitted.data;
    if (this.#fresh) {
      const again = await attempt("storage.saveBoard", () => this.#storage.get(BOARD_KEY));
      if (!again.ok) {
        return again;
      }
      if (again.value !== null && again.value !== void 0) {
        this.#blocked = boardAppeared();
        return failure(boardAppeared(), "the board was missing at load and is there now");
      }
    }
    const written = await attempt("storage.saveBoard", () => this.#storage.set(BOARD_KEY, next));
    if (!written.ok) {
      return written;
    }
    this.#fresh = false;
    this.#revision = next.revision;
    return { ok: true, data: next };
  }
  getDescription(cardId2) {
    return this.#descriptions.get(cardId2);
  }
  setDescription(cardId2, text4, order) {
    return this.#descriptions.set(cardId2, text4, order);
  }
  deleteDescription(cardId2) {
    return this.#descriptions.delete(cardId2);
  }
  // Reads the size of every description (the total budget needs it) and removes those whose card
  // is gone, except in a session that replaced a damaged board (the copy kept aside still names
  // those cards, and they go at the next start) or that found no board (see `#fresh`).
  scanDescriptions(data) {
    return this.#descriptions.scan(data, !this.#recovered && !this.#fresh);
  }
};

// src/worker/changed-posts.ts
function coalescePosts(post, gap = 100) {
  let newest;
  let timer;
  const send = (revision) => {
    post(revision);
    timer = setTimeout(release, gap);
  };
  function release() {
    timer = void 0;
    if (newest !== void 0) {
      const revision = newest;
      newest = void 0;
      send(revision);
    }
  }
  return {
    push(revision) {
      if (timer === void 0) {
        send(revision);
      } else {
        newest = revision;
      }
    },
    // Posts what is waiting now, and stops the timer.
    flush() {
      clearTimeout(timer);
      timer = void 0;
      if (newest !== void 0) {
        post(newest);
        newest = void 0;
      }
    }
  };
}

// src/worker/error-text.ts
var errorText = (error) => error instanceof Error ? error.stack ?? error.message : String(error);

// src/worker/notices.ts
function describeNotice(notice) {
  switch (notice.kind) {
    case "newer-version":
      return newerVersion();
    case "recovered":
      return notice.backupKey === void 0 ? t("notice.recoveredNoCopy", { reason: notice.reason }) : t("notice.recovered", { reason: notice.reason, key: notice.backupKey });
    case "runs-dropped":
      return tn(notice.count, "notice.runsDroppedOne", "notice.runsDroppedMany");
  }
}
var unverifiedRuns = () => t("notice.unverifiedRuns");
var stopping = () => t("notice.stopping");
var cardNotFound = () => t("refuse.cardNotFound");
var unexpected = () => t("notice.unexpected");

// src/shared/gitlab.ts
var SEARCH_MAX = 20;
var QUERY_MAX = 300;
var HOST_MAX = 255;
var UNSAFE = /[\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu;
var cleanLine = (value, max) => cut(value.replace(UNSAFE, " ").replace(/\s+/g, " ").trim(), max);
var cleanText = (value, max) => cut(
  value.replace(/\r\n?/g, "\n").replace(UNSAFE, (char) => char === "\n" || char === "	" ? char : " ").trim(),
  max
);
var isHostName = (value) => value.length <= HOST_MAX && /^[A-Za-z0-9][A-Za-z0-9.-]*(:\d{1,5})?$/.test(value);
var ISSUE_URL = /^https?:\/\/([^/\s]+)\/(\S+?)\/-\/(?:issues|work_items)\/(\d+)(?:[?#]\S*)?$/;
function issueTarget(text4) {
  const found = ISSUE_URL.exec(text4.trim());
  const iid = Number(found?.[3]);
  return found?.[1] && found[2] && Number.isSafeInteger(iid) ? { host: found[1], project: decodeURIComponent(found[2]), iid } : void 0;
}
var issueEndpoint = (target) => `projects/${encodeURIComponent(target.project)}/issues/${target.iid}`;
function searchEndpoint(query, mine) {
  const params = [
    mine ? "scope=assigned_to_me" : "scope=all",
    "state=opened",
    "order_by=updated_at",
    `per_page=${SEARCH_MAX}`,
    ...query === "" ? [] : [`search=${encodeURIComponent(query)}`]
  ];
  return `issues?${params.join("&")}`;
}
var text2 = (value) => typeof value === "string" ? value : "";
function webAddress(value) {
  const url = text2(value);
  try {
    const { protocol } = new URL(url);
    return url.length <= LINK_URL_MAX && (protocol === "https:" || protocol === "http:") ? url : void 0;
  } catch {
    return void 0;
  }
}
function parseIssue(raw) {
  if (!isRecord(raw)) {
    return void 0;
  }
  const url = webAddress(raw.web_url);
  const full = isRecord(raw.references) ? text2(raw.references.full) : "";
  const ref = cleanLine(full || (typeof raw.iid === "number" ? `#${raw.iid}` : ""), LINK_REF_MAX);
  if (url === void 0 || ref === "") {
    return void 0;
  }
  const labels = Array.isArray(raw.labels) ? raw.labels.map((label2) => cleanLine(text2(label2), 60)).filter((label2) => label2 !== "") : [];
  return {
    url,
    ref,
    title: cleanLine(text2(raw.title), LIMITS.title) || ref,
    labels: labels.slice(0, 20),
    description: cleanText(text2(raw.description), LIMITS.description)
  };
}
function parseIssues(json) {
  const parsed = JSON.parse(json);
  return (Array.isArray(parsed) ? parsed : [parsed]).flatMap((entry) => {
    const item = parseIssue(entry);
    return item === void 0 ? [] : [item];
  });
}
var hitOf = ({ url, ref, title, labels }) => ({
  url,
  ref,
  title,
  labels
});

// src/worker/gitlab-source.ts
var SETTINGS_KEY = "settings";
var GitlabSource = class {
  #system;
  #storage;
  #log;
  #found = /* @__PURE__ */ new Map();
  constructor(system, storage, log) {
    this.#system = system;
    this.#storage = storage;
    this.#log = log;
  }
  // The host of the last search that worked, so the dialog opens with it; empty when none.
  async host() {
    try {
      const saved = await this.#storage.get(SETTINGS_KEY);
      return isRecord(saved) && typeof saved.host === "string" && isHostName(saved.host) ? saved.host : "";
    } catch {
      return "";
    }
  }
  async search(input) {
    const query = cleanLine(input.query, QUERY_MAX);
    const target = issueTarget(query);
    const host = target?.host ?? input.host.trim();
    if (host !== "" && !isHostName(host)) {
      return failure(t("gitlab.badHost"));
    }
    if (target === void 0 && query === "" && !input.mine) {
      return failure(t("gitlab.needSearch"));
    }
    const endpoint = target ? issueEndpoint(target) : searchEndpoint(query, input.mine);
    let items2;
    try {
      const answer2 = await this.#system.glab([
        "api",
        ...host === "" ? [] : ["--hostname", host],
        endpoint
      ]);
      items2 = parseIssues(answer2);
    } catch (error) {
      if (error instanceof SyntaxError) {
        return failure(t("gitlab.notJson"));
      }
      this.#log(`The GitLab search failed: ${errorText(error)}`);
      return failure(error instanceof Error ? error.message : unexpected());
    }
    this.#found.clear();
    for (const item of items2) {
      this.#found.set(item.url, item);
    }
    if (host !== "") {
      await this.#remember(host);
    }
    return { ok: true, items: items2.map(hitOf), truncated: items2.length >= SEARCH_MAX };
  }
  // The issues of the last search, in the order asked; undefined when one is not among them.
  take(urls) {
    const items2 = [];
    for (const url of urls) {
      const item = this.#found.get(url);
      if (item === void 0) {
        return void 0;
      }
      items2.push(item);
    }
    return items2;
  }
  async #remember(host) {
    try {
      if (await this.host() !== host) {
        await this.#storage.set(SETTINGS_KEY, { host });
      }
    } catch (error) {
      this.#log(`The GitLab host was not saved: ${errorText(error)}`);
    }
  }
};

// src/shared/protocol.ts
var MAX_INPUT_BYTES = 64 * 1024;

// src/worker/request-input.ts
var RequestError = class extends Error {
  code;
  constructor(code, message) {
    super(message);
    this.code = code;
  }
};
function checkSize(input) {
  let json;
  try {
    json = JSON.stringify(input);
  } catch {
    throw new RequestError("invalid_params", "The request is not valid JSON.");
  }
  if (json !== void 0 && Buffer.byteLength(json) > MAX_INPUT_BYTES) {
    throw new RequestError(
      "invalid_params",
      `The request is too large (at most ${MAX_INPUT_BYTES / 1024} KiB).`
    );
  }
}
function invalid2(read2) {
  try {
    return read2();
  } catch (error) {
    throw error instanceof Refusal ? new RequestError("invalid_params", error.message) : error;
  }
}
var loadRequest = (raw) => raw === void 0 || raw === null ? void 0 : invalid2(() => {
  const input = record2(raw, "The request");
  onlyKeys(input, ["locale"]);
  return { locale: text3(input.locale, "The locale", 35) };
});
var wholeNumber = (value, what) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : refuse(`${what} must be a whole number, zero or more.`);
var text3 = (value, what, max) => typeof value === "string" && value.length <= max ? value : refuse(`${what} must be text of at most ${max} characters.`);
var gitlabSearchRequest = (raw) => invalid2(() => {
  const input = record2(raw, "The request");
  onlyKeys(input, ["host", "query", "mine"]);
  return {
    host: text3(input.host, "The host", HOST_MAX),
    query: text3(input.query, "The search", 2e3),
    mine: flag(input.mine, "Assigned to me")
  };
});
var gitlabImportRequest = (raw) => invalid2(() => {
  const input = record2(raw, "The request");
  onlyKeys(input, ["columnId", "urls"]);
  const urls = Array.isArray(input.urls) ? input.urls : refuse("The issues must be a list.");
  if (urls.length === 0 || urls.length > SEARCH_MAX) {
    refuse(`Choose between one and ${SEARCH_MAX} issues.`);
  }
  return {
    columnId: entityId(input.columnId, "The column"),
    urls: urls.map((url) => text3(url, "An issue address", LINK_URL_MAX))
  };
});
var noInput = (raw) => raw === void 0 || raw === null || isRecord(raw) && Object.keys(raw).length === 0 ? void 0 : invalid2(() => refuse("This request takes no input."));
var commandRequest = (raw) => invalid2(() => {
  const input = record2(raw, "The request");
  onlyKeys(input, ["command"]);
  return { command: input.command };
});
var descriptionGetRequest = (raw) => invalid2(() => {
  const input = record2(raw, "The request");
  onlyKeys(input, ["cardId"]);
  return { cardId: entityId(input.cardId, "The card") };
});
var runOpenRequest = (raw) => invalid2(() => {
  const input = record2(raw, "The request");
  onlyKeys(input, ["runId"]);
  return { runId: entityId(input.runId, "The run") };
});
var noticeDismissRequest = (raw) => invalid2(() => {
  const input = record2(raw, "The request");
  onlyKeys(input, ["notice"]);
  return {
    notice: typeof input.notice === "string" ? input.notice : refuse("The notice must be text.")
  };
});
var descriptionSetRequest = (raw) => invalid2(() => {
  const input = record2(raw, "The request");
  onlyKeys(input, ["cardId", "text", "session", "seq"]);
  return {
    cardId: entityId(input.cardId, "The card"),
    text: typeof input.text === "string" ? input.text : refuse("The description must be text."),
    session: entityId(input.session, "The session"),
    seq: wholeNumber(input.seq, "The save number")
  };
});

// src/shared/apply-card.ts
function addCard(data, command, ctx) {
  const column = findColumn(data, command.columnId);
  if (data.cards.length >= LIMITS.cards) {
    refuse(t("refuse.cardsFull", { max: LIMITS.cards }));
  }
  const card = {
    id: ctx.newId(),
    title: command.title,
    columnId: column.id,
    moveSeq: 1,
    createdAt: ctx.now,
    updatedAt: ctx.now
  };
  return enqueueForMove({ ...data, cards: [...data.cards, card] }, card.id, column.id, ctx);
}
function renameCard(data, command, ctx) {
  findCard(data, command.cardId);
  const cards = data.cards.map(
    (card) => card.id === command.cardId ? { ...card, title: command.title, updatedAt: ctx.now } : card
  );
  return { data: { ...data, cards }, queued: [] };
}
function moveCard(data, command, ctx) {
  const card = findCard(data, command.cardId);
  const target = findColumn(data, command.toColumnId);
  const rest = data.cards.filter((entry) => entry.id !== card.id);
  const siblings = cardsIn(rest, target.id);
  const sameColumn = card.columnId === target.id;
  if (command.toIndex > siblings.length) {
    refuse(t("refuse.noSlotInColumn"));
  }
  if (sameColumn && command.toIndex === cardsIn(data.cards, target.id).indexOf(card)) {
    refuse(t("refuse.cardThere"));
  }
  const moved = sameColumn ? { ...card, updatedAt: ctx.now } : { ...card, columnId: target.id, moveSeq: card.moveSeq + 1, updatedAt: ctx.now };
  const before = siblings[command.toIndex];
  const at2 = before ? rest.indexOf(before) : rest.length;
  const next = { ...data, cards: rest.toSpliced(at2, 0, moved) };
  return sameColumn ? { data: next, queued: [] } : enqueueForMove(next, moved.id, target.id, ctx);
}
function deleteCard(data, command) {
  findCard(data, command.cardId);
  if (hasRunInFlight(data, command.cardId)) {
    refuse(t("refuse.cardBusy"));
  }
  const next = { ...data, cards: data.cards.filter((card) => card.id !== command.cardId) };
  return { data: dropQueuedRuns(next, (run) => run.cardId === command.cardId), queued: [] };
}

// src/shared/apply-column.ts
function checkNameFree(data, name, exceptId) {
  const taken = data.columns.some(
    (column) => column.id !== exceptId && column.name.toLowerCase() === name.toLowerCase()
  );
  if (taken) {
    refuse(t("refuse.columnExists"));
  }
}
function addColumn(data, command, ctx) {
  if (data.columns.length >= LIMITS.columns) {
    refuse(t("refuse.columnsFull", { max: LIMITS.columns }));
  }
  checkNameFree(data, command.name);
  const column = { id: ctx.newId(), name: command.name, rules: [] };
  return { data: { ...data, columns: [...data.columns, column] }, queued: [] };
}
function renameColumn(data, command) {
  findColumn(data, command.columnId);
  checkNameFree(data, command.name, command.columnId);
  const columns = data.columns.map(
    (column) => column.id === command.columnId ? { ...column, name: command.name } : column
  );
  return { data: { ...data, columns }, queued: [] };
}
function moveColumn(data, command) {
  const column = findColumn(data, command.columnId);
  if (command.toIndex >= data.columns.length) {
    refuse(t("refuse.noSlotOnBoard"));
  }
  if (command.toIndex === data.columns.indexOf(column)) {
    refuse(t("refuse.columnThere"));
  }
  const rest = data.columns.filter((entry) => entry.id !== column.id);
  return { data: { ...data, columns: rest.toSpliced(command.toIndex, 0, column) }, queued: [] };
}
function withoutColumn(data, columnId2) {
  return {
    ...data,
    columns: data.columns.filter((column) => column.id !== columnId2),
    cards: data.cards.filter((card) => card.columnId !== columnId2)
  };
}
function deleteColumn(data, command, ctx) {
  const column = findColumn(data, command.columnId);
  if (data.columns.length === 1) {
    refuse(t("refuse.lastColumn"));
  }
  const target = command.moveCardsTo === void 0 ? void 0 : findColumn(data, command.moveCardsTo);
  if (target?.id === column.id) {
    refuse(t("refuse.moveIntoDeleted"));
  }
  const ruleIds = new Set(column.rules.map((rule) => rule.id));
  const leaving = cardsIn(data.cards, column.id);
  const stripped = withoutColumn(data, column.id);
  if (!target) {
    const busy = leaving.find((card) => hasRunInFlight(data, card.id));
    if (busy) {
      refuse(
        `\u201C${busy.title}\u201D has a run in progress. Dismiss it under Runs in that card first, or move the cards to another column.`
      );
    }
    const gone = new Set(leaving.map((card) => card.id));
    const next2 = dropQueuedRuns(stripped, (run) => ruleIds.has(run.ruleId) || gone.has(run.cardId));
    return { data: next2, queued: [] };
  }
  const moved = leaving.map((card) => ({
    ...card,
    columnId: target.id,
    moveSeq: card.moveSeq + 1,
    updatedAt: ctx.now
  }));
  let next = dropQueuedRuns(
    { ...stripped, cards: [...stripped.cards, ...moved] },
    (run) => ruleIds.has(run.ruleId)
  );
  const queued = [];
  for (const card of moved) {
    const result = enqueueForMove(next, card.id, target.id, ctx);
    next = result.data;
    queued.push(...result.queued);
  }
  return { data: next, queued };
}

// src/shared/apply-rule.ts
function checkNameFree2(column, name, exceptId) {
  const taken = column.rules.some(
    (rule) => rule.id !== exceptId && rule.name.toLowerCase() === name.toLowerCase()
  );
  if (taken) {
    refuse(t("refuse.ruleExists"));
  }
}
var replaceColumn = (data, column) => ({
  ...data,
  columns: data.columns.map((entry) => entry.id === column.id ? column : entry)
});
function addRule(data, command, ctx) {
  const column = findColumn(data, command.columnId);
  if (column.rules.length >= LIMITS.rulesPerColumn) {
    refuse(t("rules.full", { max: LIMITS.rulesPerColumn }));
  }
  checkNameFree2(column, command.name);
  const rule = {
    id: ctx.newId(),
    name: command.name,
    enabled: command.enabled ?? true,
    agent: command.agent,
    prompt: command.prompt,
    target: command.target
  };
  return { data: replaceColumn(data, { ...column, rules: [...column.rules, rule] }), queued: [] };
}
function updateRule(data, command) {
  const { column, rule } = findRule(data, command.ruleId);
  const changes = [command.name, command.agent, command.prompt, command.target, command.enabled];
  if (changes.every((value) => value === void 0)) {
    refuse(t("refuse.nothingToUpdate"));
  }
  if (command.name !== void 0) {
    checkNameFree2(column, command.name, rule.id);
  }
  const updated = {
    ...rule,
    name: command.name ?? rule.name,
    agent: command.agent ?? rule.agent,
    prompt: command.prompt ?? rule.prompt,
    target: command.target ?? rule.target,
    enabled: command.enabled ?? rule.enabled
  };
  const rules = column.rules.map((entry) => entry.id === rule.id ? updated : entry);
  return { data: replaceColumn(data, { ...column, rules }), queued: [] };
}
function deleteRule(data, command) {
  const { column } = findRule(data, command.ruleId);
  const rules = column.rules.filter((rule) => rule.id !== command.ruleId);
  const next = replaceColumn(data, { ...column, rules });
  return { data: dropQueuedRuns(next, (run) => run.ruleId === command.ruleId), queued: [] };
}

// src/shared/apply-run.ts
var findRun = (data, runId) => required(
  data.runs.find((run) => run.id === runId),
  t("refuse.runNotFound")
);
function retryRun(data, command, ctx) {
  const run = findRun(data, command.runId);
  if (run.state !== "failed" && run.state !== "unknown") {
    refuse(t("refuse.retryState"));
  }
  findCard(data, run.cardId);
  if (!findRule(data, run.ruleId).rule.enabled) {
    refuse(t("refuse.retryRuleOff"));
  }
  const ofRule = data.runs.filter(
    (entry) => entry.cardId === run.cardId && entry.ruleId === run.ruleId
  );
  if (ofRule.some((entry) => entry.moveSeq === run.moveSeq && entry.attempt > run.attempt)) {
    refuse(t("refuse.alreadyRetried"));
  }
  const attempt3 = 1 + Math.max(...ofRule.map((entry) => entry.attempt));
  checkQueueRoom(data, 1);
  const retried = makeRun({ ...run, attempt: attempt3 }, ctx);
  return { data: { ...data, runs: [...data.runs, retried] }, queued: [retried.id] };
}
function dismissRun(data, command, ctx) {
  const run = findRun(data, command.runId);
  if (run.state === "dismissed") {
    refuse(t("refuse.alreadyDismissed"));
  }
  const runs = data.runs.map(
    (entry) => entry.id === run.id ? { ...entry, state: "dismissed", updatedAt: ctx.now } : entry
  );
  return { data: { ...data, runs }, queued: [] };
}

// src/shared/commands.ts
function dispatch(data, command, ctx) {
  switch (command.type) {
    case "card.add":
      return addCard(data, command, ctx);
    case "card.rename":
      return renameCard(data, command, ctx);
    case "card.move":
      return moveCard(data, command, ctx);
    case "card.delete":
      return deleteCard(data, command);
    case "column.add":
      return addColumn(data, command, ctx);
    case "column.rename":
      return renameColumn(data, command);
    case "column.move":
      return moveColumn(data, command);
    case "column.delete":
      return deleteColumn(data, command, ctx);
    case "rule.add":
      return addRule(data, command, ctx);
    case "rule.update":
      return updateRule(data, command);
    case "rule.delete":
      return deleteRule(data, command);
    case "run.retry":
      return retryRun(data, command, ctx);
    case "run.dismiss":
      return dismissRun(data, command, ctx);
  }
}
function applyCommand(data, command, ctx) {
  try {
    const applied = dispatch(data, parseCommand(command), ctx);
    return { ok: true, data: pruneRuns(applied.data), queued: applied.queued };
  } catch (error) {
    if (error instanceof Refusal) {
      return { ok: false, error: error.message };
    }
    throw error;
  }
}

// src/worker/board-state.ts
var BoardState = class {
  // Empty and read-only until the board loads.
  data = defaultBoard();
  // Why every write is refused right now; undefined when writes are allowed.
  readOnly = notLoaded();
  notices = [];
  stopped = false;
  #store;
  #changed;
  #log;
  #chain = Promise.resolve();
  constructor(store, changed, log) {
    this.#store = store;
    this.#changed = changed;
    this.#log = log;
  }
  serial(task) {
    const result = this.#chain.then(task);
    this.#chain = result.catch(() => void 0);
    return result;
  }
  // Resolves when everything queued so far has run.
  settled() {
    return this.#chain;
  }
  // Stores `next` (finished runs pruned) and makes it the board; tells the panel once it is
  // durable. `kind` says how much room the save may use (see `SaveKind`). Only chain tasks call it.
  async commit(next, kind = "edit") {
    const saved = await this.#store.save(pruneRuns(next), kind);
    if (!saved.ok) {
      if (saved.detail !== void 0 || kind === "run") {
        this.#log(saved.detail ?? saved.error);
      }
      return saved;
    }
    this.data = saved.data;
    try {
      this.#changed(saved.data.revision);
    } catch (error) {
      this.#log(`Could not tell the panel about the change: ${errorText(error)}`);
    }
    return { ok: true };
  }
};

// src/shared/import-cards.ts
function importCards(data, columnId2, entries, ctx) {
  const column = findColumn(data, columnId2);
  const known = new Set(data.cards.flatMap((card) => card.link ? [card.link.url] : []));
  const fresh = entries.filter((entry) => {
    const isNew = !known.has(entry.link.url);
    known.add(entry.link.url);
    return isNew;
  });
  const room = LIMITS.cards - data.cards.length;
  if (fresh.length > room) {
    refuse(t("refuse.importRoom", { n: Math.max(room, 0), max: LIMITS.cards }));
  }
  const made = fresh.map((entry) => ({
    entry,
    card: {
      id: ctx.newId(),
      title: entry.title,
      link: entry.link,
      columnId: column.id,
      moveSeq: 1,
      createdAt: ctx.now,
      updatedAt: ctx.now
    }
  }));
  return {
    data: { ...data, cards: [...data.cards, ...made.map(({ card }) => card)] },
    added: made.map(({ card, entry }) => ({ cardId: card.id, url: entry.link.url })),
    skipped: entries.length - fresh.length
  };
}

// src/worker/issue-import.ts
var IssueImport = class {
  #deps;
  constructor(deps) {
    this.#deps = deps;
  }
  run(columnId2, items2) {
    const { state, store, log } = this.#deps;
    return state.serial(async () => {
      if (state.stopped) {
        return failure(stopping());
      }
      if (state.readOnly !== void 0) {
        return failure(state.readOnly);
      }
      let applied;
      try {
        applied = importCards(
          state.data,
          columnId2,
          items2.map((item) => ({ title: item.title, link: { url: item.url, ref: item.ref } })),
          { now: this.#deps.now(), newId: this.#deps.newId }
        );
      } catch (error) {
        if (error instanceof Refusal) {
          return failure(error.message);
        }
        throw error;
      }
      const saved = await state.commit(applied.data, "add");
      if (!saved.ok) {
        return saved;
      }
      const textOf2 = new Map(items2.map((item) => [item.url, item.description]));
      const unsaved = [];
      for (const { cardId: cardId2, url } of applied.added) {
        const text4 = textOf2.get(url) ?? "";
        if (text4 === "") {
          continue;
        }
        const written = await store.setDescription(cardId2, text4, { session: "import", seq: 1 });
        if (!written.ok) {
          log(written.detail ?? written.error);
          unsaved.push(written.error);
        }
      }
      return {
        ok: true,
        added: applied.added.length,
        skipped: applied.skipped,
        notice: unsaved.length === 0 ? null : t("import.noText", { n: unsaved.length, reason: unsaved[0] ?? "" })
      };
    });
  }
};

// src/worker/bot-homes.ts
var MAX_BOTS = 50;
var BOT_HOME = /[\\/]\.orca[\\/]bots[\\/][^\\/]+$/;
async function botAgent(home, readText2) {
  try {
    const parsed = JSON.parse(await readText2(`${home}/bot.json`));
    const agent2 = typeof parsed === "object" && parsed !== null ? Reflect.get(parsed, "agent") : null;
    return typeof agent2 === "string" ? agentId(agent2, "The agent") : null;
  } catch {
    return null;
  }
}
async function listBots(workspaces, readText2) {
  const homes = workspaces.flatMap(
    (workspace) => workspace.path !== void 0 && BOT_HOME.test(workspace.path) ? [{ name: workspace.name, id: workspace.id, path: workspace.path }] : []
  ).slice(0, MAX_BOTS);
  return Promise.all(
    homes.map(async (home) => ({
      name: home.name,
      workspaceId: home.id,
      agent: await botAgent(home.path, readText2)
    }))
  );
}

// src/worker/pick-targets.ts
var read = async (call) => call();
async function pickTargets(host, log, readText2 = () => Promise.reject(new Error("No file reads here."))) {
  const [workspaces, projects, agents] = await Promise.allSettled([
    read(() => host.workspaceList()),
    read(() => host.projectList()),
    // Only the focused workspace's agents: that is all `agents.list` answers without a workspace.
    read(() => host.agentsList())
  ]);
  const failed = [];
  const check = (what, result) => {
    if (result.status === "rejected") {
      const reason = result.reason;
      log(`Could not list ${what}: ${reason instanceof Error ? reason.message : String(reason)}`);
      failed.push(what);
    }
  };
  check("workspaces", workspaces);
  check("projects", projects);
  check("agents", agents);
  const listed = workspaces.status === "fulfilled" ? workspaces.value.workspaces : [];
  return {
    workspaces: listed.map(({ id, name, projectId: projectId2, hostId: hostId2 }) => ({ id, name, projectId: projectId2, hostId: hostId2 })),
    bots: await listBots(listed, readText2),
    // A folder cannot host a new workspace, a project with no host cannot be named to Orca, and
    // a project the person hid is not one they want offered.
    projects: projects.status === "fulfilled" ? projects.value.projects.flatMap(
      (project) => project.kind === "git" && project.hostId !== null && !project.hidden ? [{ id: project.id, name: project.name, hostId: project.hostId }] : []
    ) : [],
    agents: agents.status === "fulfilled" ? [
      ...new Set(agents.value.flatMap((entry) => entry.agent === null ? [] : [entry.agent]))
    ].sort() : [],
    failed
  };
}

// src/worker/run-open.ts
async function openRun(host, data, runId, log) {
  const run = data.runs.find((entry) => entry.id === runId);
  const { terminalId, workspaceId: workspaceId2 } = run ?? {};
  if (terminalId === void 0 && workspaceId2 === void 0) {
    return { ok: false, error: t("run.openNone") };
  }
  try {
    if (terminalId !== void 0) {
      await host.terminalFocus({ terminalId });
    } else if (workspaceId2 !== void 0) {
      await host.workspaceOpen({ workspaceId: workspaceId2 });
    }
    return { ok: true };
  } catch (error) {
    log(`The run was not shown: ${errorText(error)}`);
    return { ok: false, error: t("run.openFailed") };
  }
}

// src/worker/launch-failure.ts
var MAYBE_STARTED = /* @__PURE__ */ new Set(["timeout", "cancelled", "unavailable", "invalid_reply"]);
var retryText = (ms) => ms === void 0 ? t("launch.retryLater") : t("launch.retryIn", { s: Math.max(1, Math.ceil(ms / 1e3)) });
function describeFailure(error, rule) {
  const { code, message } = error;
  if (MAYBE_STARTED.has(code)) {
    return {
      state: "unknown",
      message: t("launch.unknown", { code })
    };
  }
  if (code === "not_permitted" || code === "capability_denied") {
    return {
      state: "failed",
      message: t("launch.notPermitted")
    };
  }
  if (code === "rate_limited") {
    return {
      state: "failed",
      message: t("launch.rateLimited", { retry: retryText(error.retryAfterMs) })
    };
  }
  if (/unknown agent/i.test(message)) {
    return {
      state: "failed",
      message: t("launch.unknownAgent", { agent: cutToLine(rule.agent, LIMITS.agentId) })
    };
  }
  if (/setup script needs a decision/i.test(message)) {
    return {
      state: "failed",
      message: t("launch.setupScript")
    };
  }
  if (/no workspace has this id/i.test(message)) {
    return {
      state: "failed",
      message: t("launch.noWorkspace")
    };
  }
  if (/no project has this id/i.test(message)) {
    return {
      state: "failed",
      message: t("launch.noProject")
    };
  }
  return { state: "failed", message: t("launch.failed", { reason: cutToLine(message, 150) }) };
}

// src/worker/run-update.ts
function withState(run, state, now, message) {
  const next = { ...run, state, updatedAt: now };
  if (message === void 0) {
    delete next.message;
  } else {
    next.message = message;
  }
  return next;
}
var isLive = (run) => run.state === "running" || run.state === "needs-you";

// src/worker/workspace-name.ts
var NAME_MAX = 80;
var HIDDEN = [
  [0, 31],
  [127, 159],
  [173, 173],
  [847, 847],
  [1564, 1564],
  [4447, 4448],
  [6068, 6069],
  [6155, 6159],
  [8203, 8207],
  [8232, 8238],
  [8288, 8303],
  [10240, 10240],
  [12644, 12644],
  [65024, 65039],
  [65279, 65279],
  [65440, 65440],
  [65520, 65531],
  [119155, 119162],
  [917504, 921599]
];
var isHidden = (char) => {
  const code = char.codePointAt(0) ?? 0;
  return HIDDEN.some(([low, high]) => code >= low && code <= high);
};
var plain = (value) => cutToLine(
  [...value.replace(/\s+/g, " ")].filter((char) => !isHidden(char)).join(""),
  NAME_MAX
).trim();
function workspaceName(template, title) {
  const filled = template === void 0 ? "" : plain(template.replaceAll("{title}", () => title));
  return filled || plain(title) || void 0;
}

// src/worker/launcher.ts
async function start(host, rule, title, prompt2) {
  const { target, agent: agent2 } = rule;
  if (target.mode === "existing") {
    const { terminalId } = await host.agentLaunch({
      workspaceId: target.workspaceId,
      agent: agent2,
      prompt: prompt2
    });
    return { terminalId, workspaceId: target.workspaceId };
  }
  const name = workspaceName(target.nameTemplate, title);
  const { workspaceId: workspaceId2 } = await host.workspaceCreate({
    projectId: target.projectId,
    ...target.hostId === void 0 ? {} : { hostId: target.hostId },
    ...name === void 0 ? {} : { name },
    agent: agent2,
    prompt: prompt2
  });
  return { workspaceId: workspaceId2 };
}
async function launchRun(run, data, deps) {
  if (run.state !== "queued") {
    return;
  }
  const column = data.columns.find((entry) => entry.id === run.columnId);
  const rule = column?.rules.find((entry) => entry.id === run.ruleId);
  const card = data.cards.find((entry) => entry.id === run.cardId);
  if (!rule?.enabled) {
    await deps.record(withState(run, "dismissed", deps.now(), t("run.ruleDisabled")), "queued");
    return;
  }
  if (!column || !card) {
    await deps.record(withState(run, "dismissed", deps.now(), t("run.cardRemoved")), "queued");
    return;
  }
  const prompt2 = buildLaunchPrompt({
    rule,
    card,
    column,
    description: await deps.loadDescription(card.id)
  });
  const launching = withState(run, "launching", deps.now());
  if (!await deps.record(launching, "queued")) {
    return;
  }
  let started;
  try {
    started = await start(deps.host, rule, card.title, prompt2);
  } catch (error) {
    const failure2 = describeFailure(toHostError(error), rule);
    await deps.record(withState(launching, failure2.state, deps.now(), failure2.message), "launching");
    return;
  }
  await deps.record({ ...withState(launching, "running", deps.now()), ...started }, "launching");
}
async function launchQueued(getData, deps) {
  const tried = /* @__PURE__ */ new Set();
  const lanes = [];
  const failures = [];
  const scan = () => {
    for (const run of nextToLaunch(getData())) {
      if (!tried.has(run.id)) {
        tried.add(run.id);
        lanes.push(
          launchRun(run, getData(), deps).then(scan).catch((error) => void failures.push(error))
        );
      }
    }
  };
  scan();
  for (let index = 0; index < lanes.length; index += 1) {
    await lanes[index];
  }
  if (failures.length > 0) {
    throw failures[0];
  }
}

// src/worker/run-tracker.ts
var BUFFER_MAX = 50;
var BUFFER_TTL_MS = 6e4;
var outcomeUnknown = () => t("run.outcomeUnknown");
var STARTUP_MS = 3e4;
var startingUp = (run, at2) => at2 - run.createdAt < STARTUP_MS;
var update = (runs, change) => {
  const next = runs.map(change);
  return next.some((run, index) => run !== runs[index]) ? next : runs;
};
var inWorkspace = (run, ids) => run.workspaceId !== void 0 && ids.includes(run.workspaceId);
var matches = (run, event) => run.terminalId === void 0 ? inWorkspace(run, [event.workspaceListId, event.workspaceId]) : event.terminalId === run.terminalId;
function stateOf(event) {
  const verdict = event.mainAgent;
  const state = mapAgentStatus({ state: verdict?.state ?? event.state, outcome: verdict?.outcome });
  if (state !== "failed") {
    return { state };
  }
  return verdict?.outcome === void 0 ? { state: "unknown", message: outcomeUnknown() } : { state, message: t("run.outcome", { outcome: verdict.outcome }) };
}
var reported = (run) => run.terminalId === void 0 || run.reported ? run : { ...run, reported: true };
var isGone = (run, snapshot) => {
  if (run.workspaceId === void 0) {
    return false;
  }
  if (snapshot.workspaceIds && !snapshot.workspaceIds.has(run.workspaceId)) {
    return true;
  }
  const terminals = snapshot.terminalsByWorkspace.get(run.workspaceId);
  return run.terminalId !== void 0 && run.reported === true && terminals !== void 0 && !terminals.has(run.terminalId);
};
function listedState(run, snapshot, now) {
  const listed = run.terminalId === void 0 ? void 0 : snapshot.terminalStates.get(run.terminalId);
  if (listed === void 0) {
    return run;
  }
  const seen = reported(run);
  if (listed === "done") {
    return startingUp(seen, now()) ? seen : withState(seen, "unknown", now(), outcomeUnknown());
  }
  const state = mapAgentStatus({ state: listed });
  return state === seen.state ? seen : withState(seen, state, now());
}
function createRunTracker(now = Date.now) {
  const lastSeen = /* @__PURE__ */ new Map();
  let buffer = [];
  function apply(runs, event) {
    let matched = false;
    const next = update(runs, (run) => {
      if (!isLive(run) || !matches(run, event)) {
        return run;
      }
      matched = true;
      const seen = reported(run);
      if (event.receivedAt < (lastSeen.get(run.id) ?? Number.NEGATIVE_INFINITY)) {
        return seen;
      }
      lastSeen.set(run.id, event.receivedAt);
      const { state, message } = stateOf(event);
      if (state === "unknown" && startingUp(seen, now())) {
        return seen;
      }
      return state === seen.state && message === seen.message ? seen : withState(seen, state, now(), message);
    });
    for (const id of [...lastSeen.keys()]) {
      if (!next.some((run) => run.id === id && isLive(run))) {
        lastSeen.delete(id);
      }
    }
    return { runs: next, matched };
  }
  const fresh = () => buffer.filter((entry) => now() - entry.at < BUFFER_TTL_MS);
  return {
    onAgentStatus(runs, event) {
      const result = apply(runs, event);
      if (!result.matched && runs.some((run) => run.state === "launching")) {
        buffer = [...fresh(), { event, at: now() }].slice(-BUFFER_MAX);
      }
      return result.runs;
    },
    onWorkspaceRemoved(runs, event) {
      const ids = [event.workspaceListId, event.workspaceId];
      return update(
        runs,
        (run) => isLive(run) && inWorkspace(run, ids) ? withState(run, "unknown", now(), t("run.workspaceRemoved")) : run
      );
    },
    flush(runs) {
      const pending = fresh();
      buffer = [];
      let current2 = runs;
      for (const entry of pending) {
        const result = apply(current2, entry.event);
        current2 = result.runs;
        if (!result.matched) {
          buffer.push(entry);
        }
      }
      return current2;
    },
    reconcile(runs, snapshot) {
      return update(runs, (run) => {
        if (run.state === "launching") {
          return withState(run, "unknown", now(), t("run.pluginStopped"));
        }
        if (!isLive(run)) {
          return run;
        }
        if (isGone(run, snapshot)) {
          return withState(run, "unknown", now(), t("run.terminalGone"));
        }
        return listedState(run, snapshot, now);
      });
    }
  };
}

// src/worker/snapshot.ts
var AGENTS_LIST_CAP = 50;
var unknown = () => ({
  workspaceIds: null,
  terminalsByWorkspace: /* @__PURE__ */ new Map(),
  terminalStates: /* @__PURE__ */ new Map()
});
var attempt2 = async (call) => {
  try {
    return await call();
  } catch {
    return null;
  }
};
async function readLive(host, live, signal) {
  const list2 = await attempt2(() => host.workspaceList({ signal }));
  const workspaceIds = list2 && !list2.truncated ? new Set(list2.workspaces.map((row) => row.id)) : null;
  const terminalsByWorkspace = /* @__PURE__ */ new Map();
  const terminalStates = /* @__PURE__ */ new Map();
  const asked = new Set(
    live.flatMap(
      (run) => run.terminalId !== void 0 && run.workspaceId !== void 0 && (workspaceIds?.has(run.workspaceId) ?? true) ? [run.workspaceId] : []
    )
  );
  for (const workspaceId2 of asked) {
    if (signal.aborted) {
      break;
    }
    const agents = await attempt2(() => host.agentsList({ workspaceId: workspaceId2 }, { signal }));
    if (agents && agents.length < AGENTS_LIST_CAP && agents.every((agent2) => agent2.terminalId !== null)) {
      const ids = /* @__PURE__ */ new Set();
      for (const agent2 of agents) {
        if (agent2.terminalId !== null) {
          ids.add(agent2.terminalId);
          terminalStates.set(agent2.terminalId, agent2.state);
        }
      }
      terminalsByWorkspace.set(workspaceId2, ids);
    }
  }
  return { workspaceIds, terminalsByWorkspace, terminalStates };
}
async function readSnapshot(host, runs, timeoutMs) {
  const live = runs.filter(isLive);
  if (live.length === 0) {
    return unknown();
  }
  const controller = new AbortController();
  let timer;
  const late = new Promise((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(unknown());
    }, timeoutMs);
  });
  try {
    return await Promise.race([readLive(host, live, controller.signal), late]);
  } finally {
    clearTimeout(timer);
  }
}

// src/worker/run-queue.ts
var SNAPSHOT_MS = 5e3;
var REFRESH_MS = 3e4;
var RunQueue = class {
  #state;
  #deps;
  #tracker;
  #launcher;
  // The queue passes and the live-run checks that are running.
  #passes = /* @__PURE__ */ new Set();
  #refreshedAt = Number.NEGATIVE_INFINITY;
  #refreshing = false;
  constructor(state, deps) {
    this.#state = state;
    this.#deps = deps;
    this.#tracker = createRunTracker(deps.now);
    this.#launcher = {
      host: deps.host,
      record: (next, expected) => this.#record(next, expected),
      loadDescription: (cardId2) => this.#descriptionText(cardId2),
      now: deps.now
    };
  }
  // A run left `launching` by a crash, or `running` in a terminal or workspace that is gone,
  // becomes `unknown`. When Orca cannot say what exists (or does not answer in time), live runs
  // are left as they are, and a run that was `launching` is `unknown` all the same: that needs
  // nothing from Orca. It must run before the first pass: it would take a launch of this session
  // for one left by a crash.
  async reconcile() {
    const { runs } = this.#state.data;
    this.#refreshedAt = this.#deps.now();
    const snapshot = await readSnapshot(this.#deps.host, runs, this.#deps.snapshotMs ?? SNAPSHOT_MS);
    if (snapshot.workspaceIds === null && runs.some(isLive)) {
      this.#state.notices.push(unverifiedRuns());
    }
    const reconciled = this.#tracker.reconcile(runs, snapshot);
    if (reconciled !== runs) {
      await this.#state.commit({ ...this.#state.data, runs: reconciled }, "run");
    }
  }
  // Checks the runs that are live now against what Orca lists, in the background and at most
  // every 30 seconds: a closed terminal sends no event. A run that was not live when the check
  // began is left alone, and so is one that changed meanwhile.
  refresh() {
    const now = this.#deps.now();
    const watched = this.#state.data.runs.filter(isLive);
    const idle = !this.#state.stopped && this.#state.readOnly === void 0 && !this.#refreshing;
    if (!idle || watched.length === 0 || now - this.#refreshedAt < REFRESH_MS) {
      return;
    }
    this.#refreshedAt = now;
    this.#refreshing = true;
    const check = this.#check(watched).catch((error) => this.#deps.log(`The runs were not checked: ${errorText(error)}`)).finally(() => {
      this.#refreshing = false;
      this.#passes.delete(check);
    });
    this.#passes.add(check);
  }
  async #check(watched) {
    const snapshot = await readSnapshot(
      this.#deps.host,
      watched,
      this.#deps.snapshotMs ?? SNAPSHOT_MS
    );
    await this.#state.serial(async () => {
      const { data } = this.#state;
      if (this.#state.stopped || this.#state.readOnly !== void 0) {
        return;
      }
      const before = new Map(watched.map((run) => [run.id, run]));
      const candidates = data.runs.filter((run) => {
        const seen = before.get(run.id);
        return seen?.updatedAt === run.updatedAt && seen.reported === run.reported && isLive(run);
      });
      const settled = this.#tracker.reconcile(candidates, snapshot);
      if (settled === candidates) {
        return;
      }
      const changed = new Map(settled.map((run) => [run.id, run]));
      const runs = data.runs.map((run) => changed.get(run.id) ?? run);
      if ((await this.#state.commit({ ...data, runs }, "run")).ok) {
        this.pump();
      }
    });
  }
  onAgentStatus(event) {
    return this.#apply((runs) => this.#tracker.onAgentStatus(runs, event));
  }
  onWorkspaceRemoved(event) {
    return this.#apply((runs) => this.#tracker.onWorkspaceRemoved(runs, event));
  }
  // Resolves once the change is stored, not once what it freed has launched.
  #apply(change) {
    return this.#state.serial(async () => {
      const { data } = this.#state;
      if (this.#state.stopped || this.#state.readOnly !== void 0) {
        return;
      }
      const runs = change(data.runs);
      if (runs !== data.runs && (await this.#state.commit({ ...data, runs }, "run")).ok) {
        this.pump();
      }
    });
  }
  // The text a launch sends along. One that cannot be read counts as empty: the agent still gets
  // the rule's prompt and the card's title.
  async #descriptionText(cardId2) {
    const read2 = await this.#deps.store.getDescription(cardId2);
    if (!read2.ok) {
      this.#deps.log(read2.detail ?? read2.error);
    }
    return read2.ok ? read2.text : "";
  }
  // The launcher's compare-and-set: writes `next` only while the stored run is still in state
  // `expected`, and says whether it did. Starting a run also needs its rule to be on still and
  // free: at most one run of a rule is in flight.
  #record(next, expected) {
    return this.#state.serial(async () => {
      const { data } = this.#state;
      const current2 = data.runs.find((run) => run.id === next.id);
      if (current2?.state !== expected || this.#state.readOnly !== void 0) {
        return false;
      }
      const mayStart = !this.#state.stopped && isRuleOn(data, next.ruleId) && isRuleFree(data, next.ruleId, next.id);
      if (next.state === "launching" && !mayStart) {
        return false;
      }
      const runs = data.runs.map((run) => run.id === next.id ? next : run);
      if (!(await this.#state.commit({ ...data, runs }, "run")).ok) {
        return false;
      }
      if (next.state === "running") {
        const replayed = this.#tracker.flush(this.#state.data.runs);
        if (replayed !== this.#state.data.runs) {
          await this.#state.commit({ ...this.#state.data, runs: replayed }, "run");
        }
      }
      return true;
    });
  }
  // One pass per trigger, all at once: a slow launch in one must not hold up the rest, and two
  // passes cannot start one run twice because `#record` lets only the first through.
  pump() {
    if (this.#state.stopped || this.#state.readOnly !== void 0) {
      return;
    }
    const pass = launchQueued(() => this.#state.data, this.#launcher).catch((error) => this.#deps.log(`The queue stopped: ${errorText(error)}`)).finally(() => this.#passes.delete(pass));
    this.#passes.add(pass);
  }
  // Resolves when no pass is running and the chain has nothing queued.
  async idle() {
    do {
      await Promise.allSettled([...this.#passes]);
      await this.#state.settled();
    } while (this.#passes.size > 0);
  }
};

// src/worker/service.ts
var countOf = (data) => data.cards.length + data.columns.length + data.columns.reduce((total, column) => total + column.rules.length, 0);
function saveKind(before, after, queued) {
  return countOf(after) > countOf(before) || queued > 0 ? "add" : "edit";
}
var BoardService = class {
  #store;
  #host;
  #system;
  #log;
  #now;
  #newId;
  #state;
  #runs;
  #imports;
  #epoch;
  #starting;
  #loaded = false;
  #newerVersion = false;
  constructor(deps) {
    this.#store = deps.store;
    this.#host = deps.host;
    this.#system = deps.system;
    this.#log = deps.log;
    this.#now = deps.now ?? Date.now;
    this.#newId = deps.newId ?? (() => crypto.randomUUID());
    this.#epoch = deps.epoch ?? crypto.randomUUID();
    this.#state = new BoardState(deps.store, deps.changed, deps.log);
    this.#runs = new RunQueue(this.#state, { ...deps, now: this.#now });
    this.#imports = new IssueImport({
      state: this.#state,
      store: deps.store,
      now: this.#now,
      newId: this.#newId,
      log: deps.log
    });
  }
  // Loads the board, checks the runs against what Orca lists, then starts what is queued. Every
  // other method waits for it. It never rejects; while the board cannot be read nothing is
  // written, `load` rejects, and the next call tries again.
  start() {
    this.#starting ??= this.#state.serial(() => this.#startUp()).catch((error) => {
      this.#log(`The board did not start: ${errorText(error)}`);
      return false;
    }).then((loaded) => {
      if (loaded) {
        this.#runs.pump();
      } else {
        this.#starting = void 0;
      }
      return loaded;
    });
    return this.#starting;
  }
  async #startUp() {
    if (this.#loaded) {
      return true;
    }
    const state = this.#state;
    const loaded = await this.#store.load();
    if (!loaded.ok) {
      state.readOnly = loaded.error;
      this.#log(loaded.detail ?? loaded.error);
      return false;
    }
    this.#loaded = true;
    state.data = loaded.data;
    state.notices = loaded.notice ? [describeNotice(loaded.notice)] : [];
    if (loaded.readOnly) {
      this.#newerVersion = loaded.notice?.kind === "newer-version";
      state.readOnly = state.notices[0] ?? t("service.readOnly");
      return true;
    }
    state.readOnly = void 0;
    if (loaded.notice?.kind === "runs-dropped") {
      await state.commit(state.data);
    }
    const scanned = await this.#store.scanDescriptions(state.data);
    if (!scanned.ok) {
      this.#log(scanned.detail ?? scanned.error);
    }
    await this.#runs.reconcile();
    return true;
  }
  // Rejects while the board has never been read, with the reason: the panel then says it could not
  // be loaded and offers to try again, where an empty board would look like lost cards.
  async load(locale) {
    if (locale !== void 0) {
      setLang(resolveLang(locale));
    }
    if (!await this.start()) {
      throw new RequestError("action_failed", this.#state.readOnly ?? notLoaded());
    }
    await this.#localizeNewBoard();
    this.#runs.refresh();
    const { data, readOnly, notices } = this.#state;
    return {
      data,
      readOnly: readOnly !== void 0,
      newerVersion: this.#newerVersion,
      notices: [...notices],
      epoch: this.#epoch
    };
  }
  // A board nobody has saved yet was built before the panel said its language: its default
  // columns are named again in it. Saving bumps the revision, so a board in use is never touched.
  #localizeNewBoard() {
    return this.#state.serial(async () => {
      const state = this.#state;
      if (state.data.revision === 0 && state.readOnly === void 0) {
        state.data = defaultBoard();
      }
    });
  }
  // A notice the person has read is not sent again; the reason the board is read-only always is.
  async dismissNotice(notice) {
    await this.start();
    const state = this.#state;
    state.notices = state.notices.filter((entry) => entry !== notice || entry === state.readOnly);
  }
  async command({ command }) {
    await this.start();
    const epoch = this.#epoch;
    const refused = (error) => ({
      ok: false,
      error,
      data: this.#state.data,
      epoch
    });
    try {
      return await this.#state.serial(async () => {
        const state = this.#state;
        if (state.stopped) {
          return refused(stopping());
        }
        if (state.readOnly !== void 0) {
          return refused(state.readOnly);
        }
        const before = state.data;
        const applied = applyCommand(before, command, { now: this.#now(), newId: this.#newId });
        if (!applied.ok) {
          return refused(applied.error);
        }
        const kind = saveKind(before, applied.data, applied.queued.length);
        const saved = await state.commit(applied.data, kind);
        if (!saved.ok) {
          return refused(saved.error);
        }
        await this.#forgetDescriptions(before, state.data);
        this.#runs.pump();
        return { ok: true, data: state.data, epoch };
      });
    } catch (error) {
      this.#log(`A command failed: ${errorText(error)}`);
      return refused(unexpected());
    }
  }
  // The text of a card that a command removed has nothing left to belong to.
  async #forgetDescriptions(before, after) {
    const alive = new Set(after.cards.map((card) => card.id));
    for (const card of before.cards.filter((entry) => !alive.has(entry.id))) {
      const removed = await this.#store.deleteDescription(card.id);
      if (!removed.ok) {
        this.#log(removed.detail ?? removed.error);
      }
    }
  }
  async getDescription(cardId2) {
    await this.start();
    if (!this.#loaded) {
      return failure(this.#state.readOnly ?? notLoaded());
    }
    if (!this.#state.data.cards.some((card) => card.id === cardId2)) {
      return failure(cardNotFound());
    }
    const read2 = await this.#store.getDescription(cardId2);
    return read2.ok ? { ok: true, text: read2.text } : read2;
  }
  // Checked and written inside the chain, so a card deleted a moment earlier is not given a
  // description again. Ordering the saves of one page is the store's.
  async setDescription(cardId2, text4, order) {
    await this.start();
    try {
      return await this.#state.serial(async () => {
        const state = this.#state;
        if (state.readOnly !== void 0) {
          return failure(state.readOnly);
        }
        if (!state.data.cards.some((card) => card.id === cardId2)) {
          return failure(cardNotFound());
        }
        return await this.#store.setDescription(cardId2, text4, order);
      });
    } catch (error) {
      this.#log(`A description was not saved: ${errorText(error)}`);
      return failure(unexpected());
    }
  }
  // Cards for issues, at the foot of a column; they start no rules (see `importCards`).
  async importIssues(columnId2, items2) {
    await this.start();
    try {
      return await this.#imports.run(columnId2, items2);
    } catch (error) {
      this.#log(`An import failed: ${errorText(error)}`);
      return failure(unexpected());
    }
  }
  async openRun(runId) {
    await this.start();
    return openRun(this.#host, this.#state.data, runId, this.#log);
  }
  pickTargets() {
    return pickTargets(this.#host, this.#log, (path) => this.#system.readText(path));
  }
  onAgentStatus(event) {
    return this.#afterStart(() => this.#runs.onAgentStatus(event));
  }
  onWorkspaceRemoved(event) {
    return this.#afterStart(() => this.#runs.onWorkspaceRemoved(event));
  }
  // An event never rejects: it is Orca's, not the panel's, and an unhandled rejection would end
  // the worker.
  async #afterStart(apply) {
    try {
      if (!this.#state.stopped && await this.start()) {
        await apply();
      }
    } catch (error) {
      this.#log(`An event was not applied: ${errorText(error)}`);
    }
  }
  // Resolves when nothing is queued on the chain and nothing runs in the background.
  idle() {
    return this.#runs.idle();
  }
  // No new launch starts and later events are ignored; the launches under way still record how
  // they ended.
  async stop() {
    this.#state.stopped = true;
    await this.idle();
  }
};

// src/worker/wire.ts
function answer(orca, name, parse2, run) {
  return orca.panels.handle(name, async (raw) => {
    try {
      checkSize(raw);
      return await run(parse2(raw));
    } catch (error) {
      if (error instanceof RequestError) {
        throw error;
      }
      orca.log(`${name} failed: ${errorText(error)}`);
      throw new RequestError("action_failed", unexpected());
    }
  });
}
function wire(orca, host, system) {
  const epoch = crypto.randomUUID();
  const changes = coalescePosts(
    (revision) => orca.panels.post("board.changed", { epoch, revision })
  );
  const service = new BoardService({
    store: new BoardStore(orca.storage),
    host,
    system,
    changed: (revision) => changes.push(revision),
    log: (message) => orca.log(message),
    epoch
  });
  const gitlab = new GitlabSource(system, orca.storage, (message) => orca.log(message));
  const subscriptions = [
    answer(orca, "board.load", loadRequest, (input) => service.load(input?.locale)),
    answer(orca, "board.command", commandRequest, (request) => service.command(request)),
    answer(orca, "board.description.get", descriptionGetRequest, async ({ cardId: cardId2 }) => {
      const read2 = await service.getDescription(cardId2);
      if (!read2.ok) {
        throw new RequestError("action_failed", read2.error);
      }
      return { text: read2.text };
    }),
    answer(orca, "board.description.set", descriptionSetRequest, async (request) => {
      const { cardId: cardId2, text: text4, session, seq } = request;
      const written = await service.setDescription(cardId2, text4, { session, seq });
      return written.ok ? { ok: true, applied: written.applied } : { ok: false, error: written.error };
    }),
    answer(orca, "board.pickTargets", noInput, () => service.pickTargets()),
    answer(orca, "board.run.open", runOpenRequest, async ({ runId }) => {
      const opened = await service.openRun(runId);
      if (!opened.ok) {
        throw new RequestError("action_failed", opened.error);
      }
      return null;
    }),
    answer(orca, "board.notices.dismiss", noticeDismissRequest, async ({ notice }) => {
      await service.dismissNotice(notice);
      return null;
    }),
    answer(orca, "board.gitlab.settings", noInput, async () => ({ host: await gitlab.host() })),
    answer(orca, "board.gitlab.search", gitlabSearchRequest, async (request) => {
      const found = await gitlab.search(request);
      if (!found.ok) {
        throw new RequestError("action_failed", found.error);
      }
      return { items: found.items, truncated: found.truncated };
    }),
    answer(orca, "board.gitlab.import", gitlabImportRequest, async ({ columnId: columnId2, urls }) => {
      const items2 = gitlab.take(urls);
      if (items2 === void 0) {
        throw new RequestError("action_failed", t("gitlab.gone"));
      }
      const imported = await service.importIssues(columnId2, items2);
      if (!imported.ok) {
        throw new RequestError("action_failed", imported.error);
      }
      return { added: imported.added, skipped: imported.skipped, notice: imported.notice };
    }),
    orca.events.on("agent.status.changed", (event) => service.onAgentStatus(event)),
    orca.events.on("workspace.removed", (event) => service.onWorkspaceRemoved(event))
  ];
  void service.start();
  return {
    async stop() {
      for (const subscription of subscriptions) {
        subscription.dispose();
      }
      await service.stop();
      changes.flush();
    }
  };
}

// src/worker/main.ts
var running;
function activate(orca) {
  running = wire(orca, createHostPort(orca.host), createSystemPort());
}
async function deactivate() {
  await running?.stop();
}
export {
  deactivate,
  activate as default
};
