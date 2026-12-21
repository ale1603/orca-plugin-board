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
var GLAB_MS = 2e4;
var GLAB_MAX_BYTES = 8 * 1024 * 1024;
function glabFailure(error, stderr) {
  if (error.code === "ENOENT") {
    return "glab was not found. Install the GitLab CLI and sign in with it, then try again.";
  }
  if (error.killed === true || error.signal) {
    return `GitLab did not answer within ${GLAB_MS / 1e3} seconds. Check the connection and try again.`;
  }
  const line = stderr.split("\n").map((entry) => entry.replace(/[^\P{C}\t]/gu, " ").trim()).find((entry) => entry !== "");
  return line ? `GitLab refused the request: ${line.slice(0, 300)}` : "glab failed. Try again.";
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
  return isRecord(value) ? value : refuse(`${what} must be an object.`);
}
function onlyKeys(value, allowed) {
  const extra = Object.keys(value).find((key) => value[key] !== void 0 && !allowed.includes(key));
  if (extra !== void 0) {
    refuse("The command has a field that is not allowed.");
  }
}
function entityId(value, what) {
  return typeof value === "string" && ENTITY_ID.test(value) ? value : refuse(`${what} is not a valid id.`);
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
var CONTROL_REFUSAL = "cannot contain control characters or text-direction marks.";
function textOf(value, what, max, normalize, keep = "") {
  if (typeof value !== "string") {
    return refuse(`${what} must be text.`);
  }
  const text4 = normalize(value);
  if (!text4) {
    return refuse(`${what} cannot be empty.`);
  }
  if (hasControl(text4, keep)) {
    return refuse(`${what} ${CONTROL_REFUSAL}`);
  }
  return text4.length > max ? refuse(`${what} is too long (at most ${max} characters).`) : text4;
}
var oneLine = (value, what, max) => textOf(value, what, max, (text4) => text4.replace(/\s+/g, " ").trim());
var multiLine = (value, what, max) => textOf(value, what, max, (text4) => text4.trim(), "\n	");
var externalId = (value, what, max = LIMITS.externalId) => textOf(value, what, max, (raw) => raw.trim());
var agentId = (value, what) => externalId(value, what, LIMITS.agentId);
function position(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : refuse("The position must be a whole number, zero or more.");
}
var flag = (value, what) => typeof value === "boolean" ? value : refuse(`${what} must be true or false.`);
var optional = (value, parse2) => value === void 0 ? void 0 : parse2(value);

// src/shared/card-link.ts
var LINK_URL_MAX = 300;
var LINK_REF_MAX = 200;
function httpUrl(value, what) {
  if (typeof value !== "string" || value === "" || value.length > LINK_URL_MAX) {
    return refuse(`${what} must be a web address of at most ${LINK_URL_MAX} characters.`);
  }
  try {
    const { protocol } = new URL(value);
    if ((protocol === "http:" || protocol === "https:") && !hasControl(value) && !/\s/.test(value)) {
      return value;
    }
  } catch {
  }
  return refuse(`${what} must be an http or https address.`);
}
function cardLink(value) {
  const raw = record2(value, "The card link");
  onlyKeys(raw, ["url", "ref"]);
  return {
    url: httpUrl(raw.url, "The card link"),
    ref: oneLine(raw.ref, "The card link name", LINK_REF_MAX)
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
async function attempt(what, action) {
  try {
    return { ok: true, value: await action() };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return failure(`Could not ${what}. Try again.`, reason);
  }
}

// src/worker/board-budget.ts
var ROOM = {
  add: BUDGETS.boardSoft,
  edit: BUDGETS.boardHard,
  run: ORCA_STORAGE.valueBytes
};
var FULL_ADD = "The board is full. Delete cards or rules you no longer need, then try again.";
var FULL_EDIT = "The board is too large to save this change. Delete cards you no longer need, then try again.";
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
    return failure(kind === "add" ? FULL_ADD : FULL_EDIT);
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
var columnId = (value) => entityId(value, "The column");
var cardId = (value) => entityId(value, "The card");
var ruleId = (value) => entityId(value, "The rule");
var cardTitle = (value) => oneLine(value, "The card title", LIMITS.title);
var columnName = (value) => oneLine(value, "The column name", LIMITS.columnName);
var ruleName = (value) => oneLine(value, "The rule name", LIMITS.ruleName);
var agent = (value) => agentId(value, "The agent");
var prompt = (value) => multiLine(value, "The prompt", LIMITS.prompt);
var enabled = (value) => flag(value, "The enabled setting");
function nameTemplate(value) {
  if (value === void 0 || value === "") {
    return void 0;
  }
  const template = oneLine(value, "The name template", NAME_TEMPLATE_MAX);
  return OTHER_PLACEHOLDER.test(template) ? refuse("The name template only supports {title}.") : template;
}
var workspaceId = (value) => externalId(value, "The workspace");
var projectId = (value) => externalId(value, "The project");
var hostId = (value) => externalId(value, "The host");
function ruleTarget(value) {
  const raw = record2(value, "The rule target");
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
  return refuse("The rule target must run in an existing workspace or a new one.");
}
function parseCommand(input) {
  const raw = record2(input, "The command");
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
      return { type: "run.retry", runId: entityId(raw.runId, "The run") };
    case "run.dismiss":
      onlyKeys(raw, ["type", "runId"]);
      return { type: "run.dismiss", runId: entityId(raw.runId, "The run") };
    default:
      return refuse("Unknown command.");
  }
}

// src/shared/lookup.ts
var findCard = (data, cardId2) => required(
  data.cards.find((card) => card.id === cardId2),
  "Card not found."
);
var findColumn = (data, columnId2) => required(
  data.columns.find((column) => column.id === columnId2),
  "Column not found."
);
function findRule(data, ruleId2) {
  for (const column of data.columns) {
    const rule = column.rules.find((entry) => entry.id === ruleId2);
    if (rule) {
      return { column, rule };
    }
  }
  return refuse("Rule not found.");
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
    refuse("Too many queued runs; dismiss some or wait.");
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
    return { ok: true, ...parse(value) };
  } catch (error) {
    if (error instanceof Refusal) {
      return { ok: false, error: error.message };
    }
    throw error;
  }
}

// src/worker/description-store.ts
var DESCRIPTION_PREFIX = "desc:";
var NO_ROOM = "There is no room left for descriptions. Shorten or delete some, then try again.";
var UNREAD = "Could not read the description. Try again.";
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
    const read2 = await attempt("read the description", () => this.#storage.get(named.key));
    if (!read2.ok) {
      return read2;
    }
    if (read2.value === null || read2.value === void 0) {
      if (this.#sizes.has(named.key)) {
        return failure(UNREAD);
      }
      const listed = await attempt("read the description", () => this.#storage.keys());
      return !listed.ok || listed.value.length === 0 || listed.value.includes(named.key) ? failure(UNREAD) : { ok: true, text: "" };
    }
    const text4 = readText(read2.value);
    return text4 === void 0 ? failure("The saved description is damaged.") : { ok: true, text: text4 };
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
        return failure(`The description ${CONTROL_REFUSAL}`);
      }
      if (text4.length > LIMITS.description) {
        return failure(`The description is too long (at most ${LIMITS.description} characters).`);
      }
      if (!isSeq(order.seq) || order.session === "") {
        return failure("The description save number is not valid.");
      }
      const last = this.#applied.get(cardId2);
      if (last?.session === order.session && order.seq <= last.seq) {
        return { ok: true, applied: false };
      }
      const value = { text: text4 };
      const bytes = bytesOf(value);
      const before = this.#sizes.get(named.key) ?? 0;
      if (bytes > before && this.#total - before + bytes > this.#budget) {
        return failure(NO_ROOM);
      }
      const written = await attempt(
        "save the description",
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
      const removed = await attempt("delete the description", () => this.#storage.delete(named.key));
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
      const listed = await attempt("list the saved keys", () => this.#storage.keys());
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
          orphan && prune ? "delete an old description" : "read a description",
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
var NOT_LOADED = "The board has not been loaded yet.";
var NEWER_VERSION = "This board was saved by a newer version of the plugin. Update the plugin to open it; until then it is not shown and nothing is changed.";
var UNREADABLE = "Could not read the saved board. Try again.";
var BOARD_APPEARED = "The saved board could not be read when the plugin started, so nothing was changed. Turn the plugin off and on under Settings \u2192 Plugins to open it.";
var defaultBoard = () => ({
  version: CURRENT_VERSION,
  revision: 0,
  columns: [
    { id: "col-todo", name: "Todo", rules: [] },
    { id: "col-doing", name: "Doing", rules: [] },
    { id: "col-review", name: "Review", rules: [] },
    { id: "col-done", name: "Done", rules: [] }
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
  #blocked = NOT_LOADED;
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
    this.#blocked = NOT_LOADED;
    this.#recovered = false;
    this.#fresh = false;
    const read2 = await attempt("read the saved board", () => this.#storage.get(BOARD_KEY));
    if (!read2.ok) {
      return read2;
    }
    const stored = read2.value;
    if (stored === null || stored === void 0) {
      const listed = await attempt("read the saved board", () => this.#storage.keys());
      if (!listed.ok) {
        return listed;
      }
      if (listed.value.some(
        (key) => key === BOARD_KEY || key.startsWith(DESCRIPTION_PREFIX) || key.startsWith(CORRUPT_PREFIX)
      )) {
        return failure(UNREADABLE, "storage answered no board, but other keys of the board exist");
      }
      this.#fresh = true;
      this.#open(0);
      return { ok: true, data: defaultBoard(), readOnly: false };
    }
    const migrated = migrateBoard(stored, this.#migrations);
    if (migrated.kind === "newer") {
      this.#blocked = NEWER_VERSION;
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
      const copied = await attempt(
        "keep a copy of the damaged board",
        () => this.#storage.set(backupKey, stored)
      );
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
    const listed = await attempt("list the saved keys", () => this.#storage.keys());
    for (const key of listed.ok ? listed.value : []) {
      if (key.startsWith(CORRUPT_PREFIX) && key !== keep) {
        await attempt("delete an old copy", () => this.#storage.delete(key));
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
      return failure(`The board was not saved because it is not valid: ${checked.error}`);
    }
    const fitted = fitBoard({ ...checked.data, revision: this.#revision + 1 }, kind);
    if (!fitted.ok) {
      return fitted;
    }
    const next = fitted.data;
    if (this.#fresh) {
      const again = await attempt("save the board", () => this.#storage.get(BOARD_KEY));
      if (!again.ok) {
        return again;
      }
      if (again.value !== null && again.value !== void 0) {
        this.#blocked = BOARD_APPEARED;
        return failure(BOARD_APPEARED, "the board was missing at load and is there now");
      }
    }
    const written = await attempt("save the board", () => this.#storage.set(BOARD_KEY, next));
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
      return NEWER_VERSION;
    case "recovered":
      return notice.backupKey === void 0 ? `The saved board was damaged (${notice.reason}) and there was no room to keep a copy. A new board was started.` : `The saved board was damaged (${notice.reason}). A copy is kept under "${notice.backupKey}" and a new board was started.`;
    case "runs-dropped":
      return `${notice.count === 1 ? "A queued run was" : `${notice.count} queued runs were`} dropped because its card or column no longer exists.`;
  }
}
var UNVERIFIED_RUNS = "Orca did not give the full list of its workspaces, so runs that were running keep that state. Dismiss the ones that have ended.";
var STOPPING = "The plugin is shutting down.";
var CARD_NOT_FOUND = "Card not found.";
var UNEXPECTED = "The board hit an unexpected error. Try again.";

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
      return failure("The GitLab host is not a valid host name.");
    }
    if (target === void 0 && query === "" && !input.mine) {
      return failure("Type a search, paste an issue address, or choose Assigned to me.");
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
        return failure("GitLab answered with something that is not JSON.");
      }
      this.#log(`The GitLab search failed: ${errorText(error)}`);
      return failure(error instanceof Error ? error.message : UNEXPECTED);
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
    refuse(`The board is full (at most ${LIMITS.cards} cards).`);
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
    refuse("That position does not exist in the column.");
  }
  if (sameColumn && command.toIndex === cardsIn(data.cards, target.id).indexOf(card)) {
    refuse("The card is already there.");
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
    refuse("This card has a run in progress. Dismiss it under Runs in the card first.");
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
    refuse("A column with that name already exists.");
  }
}
function addColumn(data, command, ctx) {
  if (data.columns.length >= LIMITS.columns) {
    refuse(`The board is full (at most ${LIMITS.columns} columns).`);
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
    refuse("That position does not exist on the board.");
  }
  if (command.toIndex === data.columns.indexOf(column)) {
    refuse("The column is already there.");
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
    refuse("The last column cannot be deleted.");
  }
  const target = command.moveCardsTo === void 0 ? void 0 : findColumn(data, command.moveCardsTo);
  if (target?.id === column.id) {
    refuse("The cards cannot be moved into the column being deleted.");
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
    refuse("This column already has a rule with that name.");
  }
}
var replaceColumn = (data, column) => ({
  ...data,
  columns: data.columns.map((entry) => entry.id === column.id ? column : entry)
});
function addRule(data, command, ctx) {
  const column = findColumn(data, command.columnId);
  if (column.rules.length >= LIMITS.rulesPerColumn) {
    refuse(`A column holds at most ${LIMITS.rulesPerColumn} rules.`);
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
    refuse("There is nothing to update.");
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
  "Run not found."
);
function retryRun(data, command, ctx) {
  const run = findRun(data, command.runId);
  if (run.state !== "failed" && run.state !== "unknown") {
    refuse("Only failed or unknown runs can be retried.");
  }
  findCard(data, run.cardId);
  if (!findRule(data, run.ruleId).rule.enabled) {
    refuse("The rule is off; turn it on to retry.");
  }
  const ofRule = data.runs.filter(
    (entry) => entry.cardId === run.cardId && entry.ruleId === run.ruleId
  );
  if (ofRule.some((entry) => entry.moveSeq === run.moveSeq && entry.attempt > run.attempt)) {
    refuse("This run was already retried.");
  }
  const attempt3 = 1 + Math.max(...ofRule.map((entry) => entry.attempt));
  checkQueueRoom(data, 1);
  const retried = makeRun({ ...run, attempt: attempt3 }, ctx);
  return { data: { ...data, runs: [...data.runs, retried] }, queued: [retried.id] };
}
function dismissRun(data, command, ctx) {
  const run = findRun(data, command.runId);
  if (run.state === "dismissed") {
    refuse("This run is already dismissed.");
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
  readOnly = NOT_LOADED;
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
    refuse(`The board has room for ${Math.max(room, 0)} more cards (at most ${LIMITS.cards}).`);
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
        return failure(STOPPING);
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
        notice: unsaved.length === 0 ? null : `${unsaved.length} of the cards were added without their text. ${unsaved[0]}`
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

// src/worker/launch-failure.ts
var MAYBE_STARTED = /* @__PURE__ */ new Set(["timeout", "cancelled", "unavailable", "invalid_reply"]);
var retryText = (ms) => ms === void 0 ? "Retry in a moment." : `Retry in ${Math.max(1, Math.ceil(ms / 1e3))} s.`;
function describeFailure(error, rule) {
  const { code, message } = error;
  if (MAYBE_STARTED.has(code)) {
    return {
      state: "unknown",
      message: `Orca did not confirm whether the agent started (${code}). Check Orca, then retry if it did not.`
    };
  }
  if (code === "not_permitted" || code === "capability_denied") {
    return {
      state: "failed",
      message: "Orca did not allow this plugin to start agents. Check the plugin's permissions in Orca, then retry."
    };
  }
  if (code === "rate_limited") {
    return {
      state: "failed",
      message: `Orca is limiting how fast the plugin may call it. ${retryText(error.retryAfterMs)}`
    };
  }
  if (/unknown agent/i.test(message)) {
    return {
      state: "failed",
      message: `Orca does not know the agent "${cutToLine(rule.agent, LIMITS.agentId)}". Fix the agent in the rule, then retry.`
    };
  }
  if (/setup script needs a decision/i.test(message)) {
    return {
      state: "failed",
      message: "This project's setup script needs a decision in Orca. Create a workspace in that project from Orca once and choose what to do with the script, then retry."
    };
  }
  if (/no workspace has this id/i.test(message)) {
    return {
      state: "failed",
      message: "The workspace of this rule no longer exists. Pick another one in the rule, then retry."
    };
  }
  if (/no project has this id/i.test(message)) {
    return {
      state: "failed",
      message: "The project of this rule no longer exists. Pick another one in the rule, then retry."
    };
  }
  return { state: "failed", message: `Orca could not start the agent: ${cutToLine(message, 150)}` };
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
    await deps.record(withState(run, "dismissed", deps.now(), "Rule disabled"), "queued");
    return;
  }
  if (!column || !card) {
    await deps.record(withState(run, "dismissed", deps.now(), "Card removed"), "queued");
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
var OUTCOME_UNKNOWN = "The agent finished, but Orca did not say whether it succeeded.";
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
  return verdict?.outcome === void 0 ? { state: "unknown", message: OUTCOME_UNKNOWN } : { state, message: `The agent ended with outcome "${verdict.outcome}".` };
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
    return withState(seen, "unknown", now(), OUTCOME_UNKNOWN);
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
        (run) => isLive(run) && inWorkspace(run, ids) ? withState(run, "unknown", now(), "The workspace was removed.") : run
      );
    },
    flush(runs) {
      const pending = fresh();
      buffer = [];
      let current = runs;
      for (const entry of pending) {
        const result = apply(current, entry.event);
        current = result.runs;
        if (!result.matched) {
          buffer.push(entry);
        }
      }
      return current;
    },
    reconcile(runs, snapshot) {
      return update(runs, (run) => {
        if (run.state === "launching") {
          return withState(
            run,
            "unknown",
            now(),
            "The plugin stopped while this run was starting; the agent may or may not have started. Retry if it did not."
          );
        }
        if (!isLive(run)) {
          return run;
        }
        if (isGone(run, snapshot)) {
          return withState(
            run,
            "unknown",
            now(),
            "The terminal or workspace of this run no longer exists."
          );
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
      this.#state.notices.push(UNVERIFIED_RUNS);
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
      const current = data.runs.find((run) => run.id === next.id);
      if (current?.state !== expected || this.#state.readOnly !== void 0) {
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
      state.readOnly = state.notices[0] ?? "The board is read-only.";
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
  async load() {
    if (!await this.start()) {
      throw new RequestError("action_failed", this.#state.readOnly ?? NOT_LOADED);
    }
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
          return refused(STOPPING);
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
      return refused(UNEXPECTED);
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
      return failure(this.#state.readOnly ?? NOT_LOADED);
    }
    if (!this.#state.data.cards.some((card) => card.id === cardId2)) {
      return failure(CARD_NOT_FOUND);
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
          return failure(CARD_NOT_FOUND);
        }
        return await this.#store.setDescription(cardId2, text4, order);
      });
    } catch (error) {
      this.#log(`A description was not saved: ${errorText(error)}`);
      return failure(UNEXPECTED);
    }
  }
  // Cards for issues, at the foot of a column; they start no rules (see `importCards`).
  async importIssues(columnId2, items2) {
    await this.start();
    try {
      return await this.#imports.run(columnId2, items2);
    } catch (error) {
      this.#log(`An import failed: ${errorText(error)}`);
      return failure(UNEXPECTED);
    }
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
      throw new RequestError("action_failed", UNEXPECTED);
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
    answer(orca, "board.load", noInput, () => service.load()),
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
        throw new RequestError("action_failed", "Those issues are no longer listed. Search again.");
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
