import assert from 'node:assert/strict'
import type { Page } from 'playwright-core'
import type { Fixture } from './checks'
import {
  commandsSent,
  grab,
  liveText,
  middleOf,
  moveTo,
  overlay,
  placeholder,
  settled
} from './drag-helpers'
import { descriptionField, drawer, openCard, shown, titleField } from './drawer-helpers'
import { focusedName, until } from './edit-helpers'
import { card, cardTitles, column, waitForBoard } from './page-helpers'
import { seedBoard } from './seed'

const NOTES = 'Write the release notes'
const LOGIN = 'Fix flaky login test'

async function drawerLeft(page: Page): Promise<number> {
  const box = await drawer(page).boundingBox()
  assert.ok(box, 'the drawer is on screen')
  return box.x
}

// Whether the overlay is what is drawn on top at its middle. It takes no pointer events, so it is
// asked with them on for a moment.
const overlayOnTop = (page: Page): Promise<boolean> =>
  overlay(page).evaluate((element) => {
    if (!(element instanceof HTMLElement)) {
      return false
    }
    element.style.pointerEvents = 'auto'
    const box = element.getBoundingClientRect()
    const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
    element.style.pointerEvents = ''
    return top !== null && element.contains(top)
  })

const board = (page: Page) => page.getByRole('main', { name: 'Board' })

// The column the focus is in, or null when it is not in one (on the page itself, say).
const focusedColumn = (page: Page): Promise<string | null> =>
  page.evaluate(
    () =>
      document.activeElement?.closest('[data-column-id]')?.getAttribute('data-column-id') ?? null
  )

export const drawerDragFixture: Fixture = {
  name: 'Pointer drags while the card drawer is open',
  async run({ check, open }) {
    const scenario = await open({ width: 1100, setUp: seedBoard })
    const { page } = scenario
    await waitForBoard(page)
    await openCard(page, NOTES)
    const edge = await drawerLeft(page)
    const runs = scenario.board().runs.length
    const start = await middleOf(card(page, LOGIN))

    await grab(page, card(page, LOGIN))
    await moveTo(page, { x: edge + 60, y: start.y })
    await check(
      'over the drawer the carried card is drawn above it, and no gap opens under it',
      async () => {
        assert.equal(await overlayOnTop(page), true)
        const gap = await placeholder(page).boundingBox()
        assert.ok(!gap || gap.x + gap.width <= edge, 'a gap only left of the drawer')
      }
    )
    await scenario.shot('drawer-drag-light-1100')
    await page.mouse.up()
    await settled(page)
    await check('a release over the drawer sends nothing and queues nothing', async () => {
      assert.deepEqual(commandsSent(scenario), [])
      assert.equal(scenario.board().runs.length, runs)
      assert.ok((await cardTitles(page, 'Todo')).includes(LOGIN))
      assert.match((await liveText(page)) ?? '', /^Move cancelled/)
    })

    const columns = await Promise.all(
      ['Todo', 'Doing', 'Review', 'Done'].map(async (name) => ({
        id: `col-${name.toLowerCase()}`,
        box: await column(page, name).boundingBox()
      }))
    )
    const partly = columns.find(({ box }) => box && box.x < edge && box.x + box.width > edge)
    assert.ok(partly?.box, 'a column runs under the drawer')
    await grab(page, card(page, LOGIN))
    await moveTo(page, { x: partly.box.x + 20, y: partly.box.y + partly.box.height - 30 })
    await page.mouse.up()
    await settled(page)
    await check(
      'a release on the part of a column left of the drawer drops the card there',
      async () => {
        const sent = commandsSent(scenario)
        assert.equal(sent.length, 1)
        assert.equal(Reflect.get(Object(sent[0]), 'toColumnId'), partly.id)
      }
    )

    const narrow = await open({ width: 700, theme: 'dark', setUp: seedBoard })
    await waitForBoard(narrow.page)
    await openCard(narrow.page, NOTES)
    const left = await drawerLeft(narrow.page)
    const from = await middleOf(card(narrow.page, LOGIN))
    await grab(narrow.page, card(narrow.page, LOGIN))
    await moveTo(narrow.page, { x: left - 10, y: from.y })
    await check(
      'near the drawer’s edge the board scrolls sideways, as near the panel’s',
      async () =>
        until(
          'scrolled',
          async () => (await board(narrow.page).evaluate((main) => main.scrollLeft)) > 0
        )
    )
    await narrow.page.keyboard.press('Escape')
    await narrow.page.mouse.up()
    await settled(narrow.page)
  }
}

export const drawerCoversFixture: Fixture = {
  name: 'A drawer that covers the board makes it inert; a narrower one does not',
  async run({ check, open }) {
    const scenario = await open({ width: 320, theme: 'dark', setUp: seedBoard })
    const { page } = scenario
    await waitForBoard(page)
    const inert = (): Promise<boolean> =>
      board(page).evaluate((main) => main instanceof HTMLElement && main.inert)
    // Whether the focus can be put on a card at all.
    const cardTakesFocus = (): Promise<boolean> =>
      page.evaluate(() => {
        const login = document.querySelector<HTMLElement>('[data-card-id="card-login"]')
        login?.focus()
        return login !== null && document.activeElement === login
      })

    await check('without a drawer the board is not inert', async () =>
      assert.equal(await inert(), false)
    )
    await openCard(page, NOTES)
    await check(
      'at 320px the drawer covers the board, which is inert: nothing in it takes the focus',
      async () => {
        assert.equal(await inert(), true)
        assert.equal(await cardTakesFocus(), false)
      }
    )
    await scenario.resize(1100)
    await check(
      'at 1100px the board is not inert, and a click on another card shows that one',
      async () => {
        await until('not inert', async () => !(await inert()))
        await card(page, LOGIN).click()
        await until('the other card', async () => (await shown(page)).name === LOGIN)
      }
    )
    await scenario.resize(320)
    await check('narrowed again with the drawer open, the board is inert again', () =>
      until('inert', inert)
    )
    await page.keyboard.press('Escape')
    await check('closed, the board is not inert and the focus is back on the card', async () => {
      assert.equal(await inert(), false)
      await until('the focus', async () => (await focusedName(page)) === 'card-login')
    })
  }
}

export const drawerFocusFixture: Fixture = {
  name: 'Card drawer: the focus never falls to the page, Escape while composing, frame blur',
  async run({ check, open }) {
    const scenario = await open({ width: 700, setUp: seedBoard })
    const { page } = scenario
    await waitForBoard(page)
    const search = page.getByRole('searchbox', { name: 'Search cards' })
    const titled = (title: string) => () =>
      scenario.board().cards.some((each) => each.title === title)

    await search.fill('release')
    await openCard(page, NOTES)
    await titleField(page).fill('Draft the changelog')
    await titleField(page).press('Enter')
    await until('renamed', titled('Draft the changelog'))
    await page.keyboard.press('Escape')
    await check(
      'closing the drawer of a card the search now hides puts the focus in its column',
      async () => {
        await until('the focus', async () => (await focusedColumn(page)) === 'col-todo')
      }
    )
    await search.fill('')

    await openCard(page, LOGIN)
    await titleField(page).focus()
    await scenario.request('board.command', {
      command: { type: 'card.delete', cardId: 'card-login' }
    })
    await check(
      'a card deleted elsewhere closes its drawer, and the focus goes to its column',
      async () => {
        await drawer(page).waitFor({ state: 'detached' })
        await until('the focus', async () => (await focusedColumn(page)) === 'col-todo')
      }
    )

    await openCard(page, 'Draft the changelog')
    await descriptionField(page).dispatchEvent('keydown', { key: 'Escape', isComposing: true })
    await check('Escape while composing text in the drawer keeps it open', async () =>
      assert.equal(await drawer(page).count(), 1)
    )
    await search.fill('parser')
    await search.dispatchEvent('keydown', { key: 'Escape', isComposing: true })
    await check('Escape while composing text in the search keeps the search', async () =>
      assert.equal(await search.inputValue(), 'parser')
    )
    await search.fill('')

    await titleField(page).fill('Draft the changelog for the beta')
    // As when the person clicks Orca's own UI: the whole frame loses the focus, and Orca may hide
    // the panel next.
    await titleField(page).evaluate((field) => {
      document.hasFocus = () => false
      if (field instanceof HTMLElement) {
        field.blur()
      }
    })
    await check('a title draft is renamed when the frame loses the focus', () =>
      until('renamed', titled('Draft the changelog for the beta'))
    )
  }
}
