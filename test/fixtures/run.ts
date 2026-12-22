// Entry of `pnpm fixtures` (bundled and started by scripts/fixtures.mjs after the panel is built).
import { boardFixture } from './board-fixtures'
import { cardEditFixture } from './card-fixtures'
import { boardChangesFixture, quickDragsFixture, workerAnswersFixture } from './change-fixtures'
import { runFixtures, type Fixture } from './checks'
import { columnsFixture } from './column-fixtures'
import { columnLimitsFixture, deleteColumnFixture } from './delete-column-fixtures'
import { descriptionClaimFixture } from './description-claim-fixtures'
import { descriptionFixture, descriptionLeaveFixture } from './description-fixtures'
import { drawerCoversFixture, drawerDragFixture, drawerFocusFixture } from './drawer-cover-fixtures'
import { drawerFixture, drawerKeysFixture } from './drawer-fixtures'
import { drawerPointerFixture, drawerReadOnlyFixture } from './drawer-pointer-fixtures'
import { launchChrome } from './harness'
import { importFixture, importReadOnlyFixture } from './import-fixtures'
import { hostileMarkdownFixture } from './markdown-fixtures'
import { runHistoryFixture } from './history-fixtures'
import { keyboardFixture, readOnlyDragFixture } from './keyboard-fixtures'
import {
  pointerDarkFixture,
  pointerLightFixture,
  reducedMotionFixture,
  reloadFailsMidDragFixture
} from './pointer-fixtures'
import {
  quickAddFixture,
  quickAddKeyFixture,
  quickAddRefusedFixture,
  quickAddScrollFixture
} from './quick-add-fixtures'
import { staleRuleDraftFixture } from './rule-draft-fixtures'
import { spanishFixture } from './spanish-fixtures'
import { ruleEditorFixture } from './rule-fixtures'
import {
  ruleKeyboardOfflineFixture,
  rulesReadOnlyFixture,
  ruleTargetsFixture
} from './rule-target-fixtures'
import { runChipsFixture, runNewsTwiceFixture } from './run-fixtures'
import { autoScrollFixture, hostileTitlesFixture } from './scroll-fixtures'
import { searchFixture } from './search-fixtures'
import { targetFixture } from './target-fixtures'
import {
  damagedFixture,
  emptyBoardFixture,
  firstLoadFailsFixture,
  loadingFixture,
  newerVersionFixture,
  noticesFixture,
  reloadFailsFixture,
  workerRestartFixture
} from './state-fixtures'
import {
  hostileNamesFixture,
  narrowFixture,
  readOnlyControlsFixture,
  toastFixture
} from './ui-fixtures'

const FIXTURES: Fixture[] = [
  boardFixture,
  emptyBoardFixture,
  noticesFixture,
  newerVersionFixture,
  workerRestartFixture,
  damagedFixture,
  loadingFixture,
  firstLoadFailsFixture,
  reloadFailsFixture,
  pointerLightFixture,
  pointerDarkFixture,
  reducedMotionFixture,
  boardChangesFixture,
  workerAnswersFixture,
  quickDragsFixture,
  reloadFailsMidDragFixture,
  keyboardFixture,
  readOnlyDragFixture,
  autoScrollFixture,
  hostileTitlesFixture,
  quickAddFixture,
  quickAddScrollFixture,
  quickAddKeyFixture,
  quickAddRefusedFixture,
  columnsFixture,
  deleteColumnFixture,
  columnLimitsFixture,
  cardEditFixture,
  searchFixture,
  importFixture,
  importReadOnlyFixture,
  toastFixture,
  readOnlyControlsFixture,
  narrowFixture,
  targetFixture,
  hostileNamesFixture,
  ruleEditorFixture,
  ruleKeyboardOfflineFixture,
  ruleTargetsFixture,
  rulesReadOnlyFixture,
  staleRuleDraftFixture,
  runChipsFixture,
  runNewsTwiceFixture,
  runHistoryFixture,
  drawerFixture,
  drawerKeysFixture,
  drawerPointerFixture,
  drawerDragFixture,
  drawerCoversFixture,
  drawerFocusFixture,
  drawerReadOnlyFixture,
  descriptionFixture,
  descriptionLeaveFixture,
  descriptionClaimFixture,
  hostileMarkdownFixture,
  spanishFixture
]

// `pnpm fixtures <words>` runs only the fixtures whose name holds one of the words.
const only = process.argv.slice(2).filter((arg) => !arg.startsWith('--'))
const chosen =
  only.length === 0
    ? FIXTURES
    : FIXTURES.filter((fixture) =>
        only.some((word) => fixture.name.toLowerCase().includes(word.toLowerCase()))
      )

const browser = await launchChrome()
try {
  process.exitCode = (await runFixtures(browser, chosen)) > 0 ? 1 : 0
} finally {
  await browser.close()
}
