// English text: the source of the Spanish in es-rules.ts, key for key.
// {name} marks a value filled in at run time.
export const enRules = {
  // import dialog
  'import.addedOne': 'Added {n} card.',
  'import.addedMany': 'Added {n} cards.',
  'import.skipped': '{n} already on the board.',
  'import.title': 'Import GitLab issues',
  'import.description':
    'Finds open issues with the GitLab CLI (glab). The cards you pick are added at the foot of a column and start none of its rules: move a card to start them.',
  'import.importN': 'Import {n}',
  'import.import': 'Import',
  'import.host': 'GitLab host (optional)',
  'import.query': 'Search, or paste an issue address',
  'import.mine': 'Only issues assigned to me',
  'import.searching': 'Searching…',
  'import.search': 'Search',
  'import.none': 'No open issues found.',
  'import.found': 'Issues found',
  'import.onBoard': 'On the board',
  'import.truncated': 'Only the first 20 are shown. Narrow the search to see others.',
  'import.column': 'Add to column',
  // rules dialog and list
  'rules.stale':
    'This rule was changed elsewhere, so your unsaved edit was dropped. The form shows the rule as it is now.',
  'rules.intro':
    'Each rule that is on starts its agent on every card moved into {name}, one card at a time. A rule turned off starts nothing, and its queued runs are skipped.',
  'rules.add': 'Add rule',
  'rules.edit': 'Edit {name}',
  'rules.newIn': 'New rule in {name}',
  'rules.none': 'No rules yet.',
  'rules.on': 'On',
  'rules.off': 'Off',
  'rules.editNamed': 'Edit {name}',
  'rules.deleteNamed': 'Delete {name}',
  'rules.deleteAsk': 'Delete {name}?',
  'rules.deleteThis': 'Delete this rule?',
  'rules.queuedOne': 'Its queued run is dropped.',
  'rules.queuedMany': 'Its {n} queued runs are dropped.',
  // rule form
  'ruleForm.workspaceId': 'The workspace id',
  'ruleForm.projectId': 'The project id',
  'ruleForm.loading': 'Loading…',
  'ruleForm.chooseWorkspace': 'Choose a workspace',
  'ruleForm.chooseProject': 'Choose a project',
  'ruleForm.notListed': '{id} (not listed by Orca)',
  'ruleForm.workspacesFailed': 'Orca could not list workspaces; type the id.',
  'ruleForm.projectsFailed': 'Orca could not list git projects; type the id.',
  'ruleForm.noWorkspaces': 'Orca lists no workspaces; type the id.',
  'ruleForm.noProjects': 'Orca lists no git projects; type the id.',
  'ruleForm.agentHint': 'The agent id, as Orca names it.',
  'ruleForm.agentsFailed': 'Orca could not list its agents; type the agent id as Orca names it.',
  'ruleForm.agentsListed':
    'Suggested: the agents Orca lists in the focused workspace. Any agent id can be typed.',
  'ruleForm.listsFailed':
    'Orca’s workspaces, projects and agents could not be listed: {reason} Type the ids instead.',
  'ruleForm.name': 'Name',
  'ruleForm.bot': 'Bot (optional)',
  'ruleForm.botHint':
    'The rule runs in the bot’s own folder, so it works from its own files. Picking a bot sets the agent and the workspace below.',
  'ruleForm.noBot': 'No bot',
  'ruleForm.agent': 'Agent',
  'ruleForm.prompt': 'Prompt',
  'ruleForm.promptHint': 'What the agent should do. The card’s title and description follow it.',
  'ruleForm.runsIn': 'Runs in',
  'ruleForm.existing': 'An existing workspace, in a new terminal',
  'ruleForm.new': 'A new workspace for each card',
  'ruleForm.workspace': 'Workspace',
  'ruleForm.project': 'Project',
  'ruleForm.host': 'Host (optional)',
  'ruleForm.hostHint': 'Where the project is, if Orca has more than one host.',
  'ruleForm.template': 'Workspace name (optional)',
  'ruleForm.templateHint': '{title} becomes the card’s title.',
  'ruleForm.on': 'On: cards moved into {name} start it',
  'target.bot': 'As the bot {name}',
  'target.workspace': 'In the workspace {name}',
  'target.project': 'In a new workspace of {name}'
  // @end
}
