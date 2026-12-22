# Manual test in a real Orca

Run by hand in the Orca desktop app, in order: each part relies on the ones before it. Use a
throwaway git project, because rules start real agents, which spend tokens and create branches.
Tick what behaves as written; note anything else in the table at the end.

## Install

1. [ ] **Clone.** Do: `git clone <this repository> <new folder>`. Expect: `dist/` and
       `orca-plugin.json`, no `node_modules` (Orca copies every file; a plugin may hold 2,000).
2. [ ] **Add.** Do: **Settings → Plugins → Add plugin → From a folder…**, approve, turn it on under
       **Installed**. Expect: `local.board`; it warns about full access and asks only for
       `storage:own`, `workspace:read`, `workspace:create`, `workspace:write`, `agent:launch` and
       `agent:read`.
3. [ ] **Open.** Do: open **Board** from the right sidebar. Expect: columns Todo, Doing, Review and
       Done, each "No cards". On "The board could not be loaded", note the message and stop.

## Board, without agents

4. [ ] **Columns.** Do: **Add column**; from a column's **…** menu **Rename**, **Move left**, **Move
       right**, **Delete column…** (with a card in it). Expect: each applies at once; deleting asks
       to move the card or delete it.
5. [ ] **Cards.** Do: **Add card**, type a title, Enter, twice; Esc. On a card: F2 renames, Delete
       asks "Delete the card?", **…** opens its menu. Expect: the focus is never lost.
6. [ ] **Pointer drag.** Do: drag within a column, across columns, past a side edge, and release
       outside the columns. Expect: a gap where the card will land, auto-scroll, and no move for the
       last one.
7. [ ] **Keyboard drag.** Do: Space on a card, arrows, Space. Again, then Escape. Expect: it moves,
       then stays where it was.
8. [ ] **Search.** Do: type part of a title in **Search cards**, then gibberish, then Escape.
       Expect: "1 of 3" counts, "No cards match “…”.", then all cards, with the focus still in the
       field.
9. [ ] **Description.** Do: open a card, type Markdown with a link, **Preview**, close, reopen.
       Expect: "Saved"; it reopens as a preview; a click on the link goes nowhere (address shown).
10. [ ] **Limit.** Do: paste over 20,000 characters, then leave the field. Expect: a red counter and
        "The description was not saved. The description is too long (at most 20000 characters)."
11. [ ] **Drawer.** Do: with the sidebar wider than 440 px, open a card and drag another card onto
        the drawer. Then pick a column in the drawer's **Column** menu, then Escape. Expect: the
        drop changes nothing; the menu moves the card; Escape closes and returns the focus to the
        card.
12. [ ] **Rule form.** Do: column **…** → **Rules…** → **Add rule**; use the **Workspace** and
        **Project** lists and the **Agent** suggestions. Save one rule, edit it, switch it off and
        on. Expect: the lists open inside the panel and hold your workspaces and projects; Tab stays
        in the dialog; Escape on the form returns to the list.

## Real agents

13. [ ] **Existing workspace.** Do: add a rule to Doing with "An existing workspace, in a new
        terminal" and the prompt "Repeat the text you received, then stop."; move a card with a
        short description there. Expect: a new terminal; the text is the prompt, then `Card:`,
        `Column:` and `Description:`; the chip goes Queued or Launching → **Running** → **Done**. A
        chip stuck on Running after the agent ends means Orca did not name the terminal (open point
        1). **Failed** or **Unknown** instead: record its text (Orca did name it).
14. [ ] **Long description.** Do: move a card with over 4,100 characters of description into Doing.
        Expect: the text ends with `[Description shortened to fit the prompt limit.]`.
15. [ ] **New workspace.** Do: a rule on Review with "A new workspace for each card" and **Workspace
        name (optional)** `test {title}`; move a card there. Expect: a new workspace and branch
        named from it, the agent in it, **Running** → **Done**.
16. [ ] **Needs you.** Do: give the Doing rule a prompt and agent setting that make the agent ask
        for permission. Expect: **Needs you**; after you answer, **Running**, then **Done**.
17. [ ] **One at a time.** Do: with step 16's rule, move two cards into Doing and leave the first at
        Needs you; reorder cards inside it; press Delete on the first card and confirm; delete the
        Doing column, choosing to delete its cards too; dismiss the first card's run under **Runs**,
        then delete that card. Expect: the second is **Queued**; reordering starts nothing; both
        deletes are refused with "… has a run in progress. Dismiss it under Runs …", the card and
        the column stay, and the focus is back on the card, then on the column's **…**; after
        **Dismiss** the second starts, the first agent keeps going, and the first card can be
        deleted.
18. [ ] **Unknown agent.** Do: set a rule's agent to `no-such-agent`, move a card in, press
        **Retry**. Expect: **Failed**, "Orca does not know the agent "no-such-agent"…"; the retry
        fails the same way, marked "retry 1". "Orca could not start the agent: …" instead: copy it
        here.
19. [ ] **Workspace removed.** Do: while a run from a new workspace is Running, delete that
        workspace in Orca. Expect: **Unknown**, "The workspace was removed."
20. [ ] **Gone workspace.** Do: point a rule at a disposable workspace, delete it, move a card in.
        Expect: **Failed**, "The workspace of this rule no longer exists…". "Orca could not start
        the agent: …" instead: copy it here.
21. [ ] **Closed terminal.** Do: take a run that has shown **Needs you** at least once (as in step
        16: Orca has then named its terminal) and close its terminal in Orca. Wait over 30 s, then
        hide and show the panel; if the chip has not changed, switch the plugin off and on under
        **Installed** and open the panel (a kept panel may not load the board when shown; the
        plugin checks when it starts). Expect: **Unknown**, "The terminal or workspace of this run
        no longer exists." A run whose terminal never showed an agent status in Orca stays
        **Running** instead, until you **Dismiss** it. Any other result: record the chip and its
        text.
22. [ ] **Still running a minute later.** Do: give the Doing rule a prompt that keeps the agent
        busy for over two minutes (for example, one that runs `sleep 120` in its shell) and move
        two cards into Doing. Time how long after the chip turns **Running** Orca first shows a
        status for the new terminal. A minute after the launch, hide and show the panel; then
        switch the plugin off and on under **Installed** and open the panel. Expect: the first card
        says **Running** (or **Needs you**, if the agent asks for permission) each time, never
        Unknown; the second stays **Queued**, with no second agent, until the first ends. Time to
        the first status: ___ s
23. [ ] **Agents that post a session start.** Do: for each of `pi`, `prime-agent` and `jcode` that
        is installed, point the Doing rule (existing workspace) at it, move two cards into Doing and
        watch the first card's chip for a minute. Expect: **Running** (or **Needs you**), never
        **Unknown** right after the launch; the second card stays **Queued**. These agents may
        report a placeholder "done" when their session starts; if the first run turns **Unknown**
        while its agent works and the second starts beside it, record the agent and the run's
        text. Agents tried: ___

## Restart

24. [ ] **Mid-run.** Do: quit Orca with a run in flight (Running, or Needs you left unanswered as in
        step 16) and one Queued on the same rule; reopen. Expect: no second agent for the first run;
        it stays in flight or turns Unknown; the queued one starts once, when the first is no longer
        in flight. If it turns Unknown while its agent is still working after the restart, record
        it: the plugin took a live agent for gone.
25. [ ] **Mid-launch.** Do: quit right after moving a card into a column with a rule; reopen.
        Expect, if it was still Launching: **Unknown**, "The plugin stopped while this run was
        starting…", and no agent started again on its own.
26. [ ] **Kept data.** Expect: columns, cards, descriptions, rules and run history are as before.
        Copy any notice above the board, dismiss it, hide and show the panel: it stays gone.

## Panel, theme and accessibility

27. [ ] **Hide and show.** Do: open a card, type a search, hide the panel, show it. Record: drawer
        still open (kept), only the search back (reloaded), or neither (reloaded, search gone): ___
28. [ ] **Hide while typing.** Do: type in a description and at once hide the panel with a keyboard
        shortcut; show it; then disable and enable the plugin. Repeat with a title. Expect: all the
        text both times (the second proves it was stored). Shortcut used: ___
29. [ ] **Theme and width.** Do: switch light/dark with the panel open; narrow and widen the
        sidebar. Expect: colors follow; columns scroll sideways; up to 440 px the drawer covers the
        board. Text, chips and placeholders are readable in both themes.
30. [ ] **Shortcuts.** Do: with the focus on a card, press `N`, then Ctrl+F (Cmd+F). Expect: the
        first column's new card field; the search field. Type an `n` there: it is only text.
31. [ ] **IME.** Do: compose text (Japanese or Chinese input) in a new card, a title and the search;
        press Enter and Escape mid-composition. Expect: they act on the composition only.
32. [ ] **Screen reader.** Do: move a card by keyboard into a column with a rule. Expect: pick-up,
        position, drop and the run's result are read, once each.
33. [ ] **Forced colors** (Windows contrast theme). Expect: the focus shows on fields, buttons and
        menu items.

33a. [ ] **Language.** Do: set Orca to Spanish, restart it, open the panel on a new board (disable and
enable the plugin only if the board has been changed). Expect: the columns are Por hacer, En
progreso, En revisión, Hecho; the toolbar, menus, drawer, rules and import dialogs and a
refused action (a duplicate column name) read in Spanish; dates in the runs follow Spanish.
Set Orca to English, or to a language the plugin does not have: English. Record the language
setting used and whether `orca.locale` was given: ___

## Bots and GitLab

Needs an Orca bot with a home under `~/.orca/bots/`, and the GitLab CLI (`glab`) signed in to a
GitLab you can read. Use a throwaway issue or project.

B1. [ ] **Bot.** Do: **Rules…** → **Add rule**, pick the bot under **Bot**. Expect: **Agent** and the
workspace become the bot's agent and home, the card of the rule says "As the bot …", and
**No bot** clears only the workspace. Then move a card in: the agent starts with the bot's
own files (ask it who it is).
B2. [ ] **No bots.** Do: with no bot folders, open the rule form. Expect: no **Bot** menu.
G1. [ ] **Search.** Do: **Import issues**, type your host, leave **Only issues assigned to me**
ticked, **Search**. Expect: up to 20 open issues with their short names and labels; the host
is filled in the next time.
G2. [ ] **Paste.** Do: paste one issue's address in the search field, untick **assigned to me**,
**Search**. Expect: that one issue, from the host in the address.
G3. [ ] **Import.** Do: tick two issues, pick a column that has a rule, **Import 2**. Expect: two
cards at the foot of the column with the short name under the title, the issue's text as the
description, and **no run started**. Open one: its address is shown. Move it to another
column with a rule: the agent starts and its prompt has a `Link:` line.
G4. [ ] **Again.** Do: search the same issues again. Expect: the imported ones are ticked and
cannot be picked.
G5. [ ] **Failures.** Do: search with `glab` signed out (or a wrong host), then with `glab` not on
the PATH. Expect: a message with the reason in the dialog, nothing added.

## Open points (design, section 9)

34. [ ] Point 1: do status events name the terminal of `agent.launch` and the workspace of
        `workspace.create`? Result: ___
35. [ ] Point 2: which agent ids do both calls accept, and does the form suggest them? Result: ___
36. [ ] Point 3: do paste and card drags work in the panel, also released outside it? Result: ___
37. [ ] Point 5: Orca version used (the manifest asks for 1.4.291 or later). Result: ___
38. [ ] Point 6: set a project's setup script to ask, then run a new-workspace rule. Expect:
        **Failed**, "This project's setup script needs a decision in Orca…". Result: ___

Point 4 (storage limits) is settled.

## Disable and remove (last: Remove destroys the board)

39. [ ] **Disable.** Do: with the panel open, switch the plugin off and on under **Installed**, then
        edit the board. Expect: the board is unchanged and editable; agents already started are not
        closed.
40. [ ] **Remove.** Do: plugin card **⋯** → **Remove…**, add the same folder again. Expect: an empty
        board (Orca's source says Remove deletes the plugin's data); terminals and workspaces
        remain.

## Results

Orca version: ___ OS: ___ Commit: ___

| Step | What happened instead | Message or screenshot |
| ---- | --------------------- | --------------------- |
|      |                       |                       |
