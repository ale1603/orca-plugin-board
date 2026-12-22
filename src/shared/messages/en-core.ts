// English text: the source of the Spanish in es-core.ts, key for key.
// {name} marks a value filled in at run time.
export const enCore = {
  // the default columns of a new board
  'default.todo': 'Todo',
  'default.doing': 'Doing',
  'default.review': 'Review',
  'default.done': 'Done',
  // refusals of a command
  'refuse.cardsFull': 'The board is full (at most {max} cards).',
  'refuse.noSlotInColumn': 'That position does not exist in the column.',
  'refuse.cardThere': 'The card is already there.',
  'refuse.cardBusy': 'This card has a run in progress. Dismiss it under Runs in the card first.',
  'refuse.columnExists': 'A column with that name already exists.',
  'refuse.columnsFull': 'The board is full (at most {max} columns).',
  'refuse.noSlotOnBoard': 'That position does not exist on the board.',
  'refuse.columnThere': 'The column is already there.',
  'refuse.lastColumn': 'The last column cannot be deleted.',
  'refuse.moveIntoDeleted': 'The cards cannot be moved into the column being deleted.',
  'refuse.ruleExists': 'This column already has a rule with that name.',
  'rules.full': 'A column holds at most {max} rules.',
  'refuse.nothingToUpdate': 'There is nothing to update.',
  'refuse.runNotFound': 'Run not found.',
  'refuse.retryState': 'Only failed or unknown runs can be retried.',
  'refuse.retryRuleOff': 'The rule is off; turn it on to retry.',
  'refuse.alreadyRetried': 'This run was already retried.',
  'refuse.alreadyDismissed': 'This run is already dismissed.',
  'refuse.cardNotFound': 'Card not found.',
  'refuse.columnNotFound': 'Column not found.',
  'refuse.ruleNotFound': 'Rule not found.',
  'refuse.queueFull': 'Too many queued runs; dismiss some or wait.',
  'refuse.importRoom': 'The board has room for {n} more cards (at most {max}).',
  // checks of a field; {what} is one of the subjects below
  'field.object': '{what} must be an object.',
  'field.notAllowed': 'The command has a field that is not allowed.',
  'field.badId': '{what} is not a valid id.',
  'field.text': '{what} must be text.',
  'field.empty': '{what} cannot be empty.',
  'field.control': '{what} cannot contain control characters or text-direction marks.',
  'field.tooLong': '{what} is too long (at most {max} characters).',
  'field.position': 'The position must be a whole number, zero or more.',
  'field.flag': '{what} must be true or false.',
  'field.webAddress': '{what} must be a web address of at most {max} characters.',
  'field.httpAddress': '{what} must be an http or https address.',
  'subject.cardLink': 'The card link',
  'subject.cardLinkName': 'The card link name',
  'subject.column': 'The column',
  'subject.card': 'The card',
  'subject.rule': 'The rule',
  'subject.cardTitle': 'The card title',
  'subject.columnName': 'The column name',
  'subject.ruleName': 'The rule name',
  'subject.agent': 'The agent',
  'subject.prompt': 'The prompt',
  'subject.enabled': 'The enabled setting',
  'subject.nameTemplate': 'The name template',
  'subject.workspace': 'The workspace',
  'subject.project': 'The project',
  'subject.host': 'The host',
  'subject.ruleTarget': 'The rule target',
  'subject.command': 'The command',
  'subject.run': 'The run',
  'subject.description': 'The description',
  'template.onlyTitle': 'The name template only supports {title}.',
  'target.mustBe': 'The rule target must run in an existing workspace or a new one.',
  'command.unknown': 'Unknown command.',
  // worker: the board's notices, reasons and failures
  'notice.newerVersion':
    'This board was saved by a newer version of the plugin. Update the plugin to open it; until then it is not shown and nothing is changed.',
  'notice.recoveredNoCopy':
    'The saved board was damaged ({reason}) and there was no room to keep a copy. A new board was started.',
  'notice.recovered':
    'The saved board was damaged ({reason}). A copy is kept under "{key}" and a new board was started.',
  'notice.runsDroppedOne': 'A queued run was dropped because its card or column no longer exists.',
  'notice.runsDroppedMany':
    '{n} queued runs were dropped because their card or column no longer exists.',
  'notice.unverifiedRuns':
    'Orca did not give the full list of its workspaces, so runs that were running keep that state. Dismiss the ones that have ended.',
  'notice.stopping': 'The plugin is shutting down.',
  'notice.unexpected': 'The board hit an unexpected error. Try again.',
  'store.notLoaded': 'The board has not been loaded yet.',
  'store.appeared':
    'The saved board could not be read when the plugin started, so nothing was changed. Turn the plugin off and on under Settings → Plugins to open it.',
  'store.invalid': 'The board was not saved because it is not valid: {reason}',
  'service.readOnly': 'The board is read-only.',
  'budget.fullAdd': 'The board is full. Delete cards or rules you no longer need, then try again.',
  'budget.fullEdit':
    'The board is too large to save this change. Delete cards you no longer need, then try again.',
  'descStore.noRoom':
    'There is no room left for descriptions. Shorten or delete some, then try again.',
  'descStore.damaged': 'The saved description is damaged.',
  'descStore.badSeq': 'The description save number is not valid.',
  'storage.failed': 'Could not {what}. Try again.',
  'storage.readBoard': 'read the saved board',
  'storage.keepCopy': 'keep a copy of the damaged board',
  'storage.listKeys': 'list the saved keys',
  'storage.deleteCopy': 'delete an old copy',
  'storage.saveBoard': 'save the board',
  'storage.readDescription': 'read the description',
  'storage.saveDescription': 'save the description',
  'storage.deleteDescription': 'delete the description',
  'storage.deleteOld': 'delete an old description',
  'storage.readOne': 'read a description',
  // worker: runs
  'run.outcomeUnknown': 'The agent finished, but Orca did not say whether it succeeded.',
  'run.outcome': 'The agent ended with outcome "{outcome}".',
  'run.workspaceRemoved': 'The workspace was removed.',
  'run.pluginStopped':
    'The plugin stopped while this run was starting; the agent may or may not have started. Retry if it did not.',
  'run.terminalGone': 'The terminal or workspace of this run no longer exists.',
  'run.openNone': 'This run has no agent to show in Orca.',
  'run.openFailed': 'Orca could not show this agent. Its terminal may have been closed.',
  'run.ruleDisabled': 'Rule disabled',
  'run.cardRemoved': 'Card removed',
  'launch.retryLater': 'Retry in a moment.',
  'launch.retryIn': 'Retry in {s} s.',
  'launch.unknown':
    'Orca did not confirm whether the agent started ({code}). Check Orca, then retry if it did not.',
  'launch.notPermitted':
    "Orca did not allow this plugin to start agents. Check the plugin's permissions in Orca, then retry.",
  'launch.rateLimited': 'Orca is limiting how fast the plugin may call it. {retry}',
  'launch.unknownAgent':
    'Orca does not know the agent "{agent}". Fix the agent in the rule, then retry.',
  'launch.setupScript':
    "This project's setup script needs a decision in Orca. Create a workspace in that project from Orca once and choose what to do with the script, then retry.",
  'launch.noWorkspace':
    'The workspace of this rule no longer exists. Pick another one in the rule, then retry.',
  'launch.noProject':
    'The project of this rule no longer exists. Pick another one in the rule, then retry.',
  'launch.failed': 'Orca could not start the agent: {reason}',
  // worker: GitLab
  'glab.notFound':
    'glab was not found. Install the GitLab CLI and sign in with it, then try again.',
  'glab.timeout': 'GitLab did not answer within {s} seconds. Check the connection and try again.',
  'glab.refused': 'GitLab refused the request: {line}',
  'glab.failed': 'glab failed. Try again.',
  'gitlab.badHost': 'The GitLab host is not a valid host name.',
  'gitlab.needSearch':
    'Type a search, paste an issue address, or tick “Only issues assigned to me”.',
  'gitlab.notJson': 'GitLab answered with something that is not JSON.',
  'gitlab.gone': 'Those issues are no longer listed. Search again.',
  'import.noText': '{n} of the cards were added without their text. {reason}'
  // @end
}
