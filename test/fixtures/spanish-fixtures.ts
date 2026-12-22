import assert from 'node:assert/strict'
import type { Fixture } from './checks'
import { dialog } from './edit-helpers'
import { drawer } from './drawer-helpers'
import { card, columnsList, pageScrollsX, waitForBoard } from './page-helpers'
import { seedBoard } from './seed'

// Orca in Spanish (`orca.locale` es-ES): the panel's text, the worker's sentences and a new
// board's column names come out in Spanish; a board saved before keeps the names it was saved with.

export const spanishFixture: Fixture = {
  name: 'Spanish',
  async run({ check, open }) {
    const empty = await open({ width: 360, locale: 'es-ES' })
    await waitForBoard(empty.page, 'Columnas')
    await check('a new board is named in Spanish, and the page says it is Spanish', async () => {
      assert.deepEqual(
        await columnsList(empty.page, 'Columnas').locator('.column-name').allTextContents(),
        ['Por hacer', 'En progreso', 'En revisión', 'Hecho']
      )
      assert.equal(await empty.page.evaluate(() => document.documentElement.lang), 'es')
    })
    await check('the worker answers a refusal in Spanish', async () => {
      const reply = await empty.request('board.command', {
        command: { type: 'column.add', name: 'Hecho' }
      })
      assert.match(JSON.stringify(reply), /Ya existe/)
    })

    const seeded = await open({ width: 360, locale: 'es-ES', setUp: seedBoard })
    const { page } = seeded
    await waitForBoard(page, 'Columnas')
    await check('a saved board keeps its names, with the controls in Spanish', async () => {
      await columnsList(page, 'Columnas')
        .getByRole('listitem', { name: 'Todo', exact: true })
        .waitFor()
      await page.getByRole('button', { name: 'Importar incidencias' }).waitFor()
      await page.getByRole('searchbox', { name: 'Buscar tarjetas' }).waitFor()
      await page.getByRole('button', { name: 'Añadir tarjeta a Todo', exact: true }).waitFor()
    })
    await check('nothing overflows a 360 px panel in Spanish', async () =>
      assert.equal(await pageScrollsX(page), false)
    )

    await card(page, 'Speed up the search index rebuild').click()
    await drawer(page).waitFor()
    await check('the drawer and the run states are in Spanish', async () => {
      await drawer(page).getByText('Ejecuciones').waitFor()
      await drawer(page).getByRole('textbox', { name: 'Título de la tarjeta' }).waitFor()
      // The drawer slides in from the right: the page is wider until it has arrived.
      await drawer(page).evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
      assert.equal(await pageScrollsX(page), false)
    })
    await page.keyboard.press('Escape')
    await drawer(page).waitFor({ state: 'detached' })

    await page.getByRole('button', { name: 'Acciones de la columna Review' }).click()
    await page.getByRole('menuitem', { name: 'Reglas…' }).click()
    await dialog(page).waitFor()
    await check('the rules dialog is in Spanish and fits', async () => {
      await dialog(page).getByRole('button', { name: 'Añadir regla' }).waitFor()
      assert.equal(await pageScrollsX(page), false)
    })
    await page.keyboard.press('Escape')
    await dialog(page).waitFor({ state: 'detached' })

    await page.getByRole('button', { name: 'Importar incidencias' }).click()
    await dialog(page).waitFor()
    await check('the import dialog is in Spanish and fits', async () => {
      await dialog(page).getByRole('button', { name: 'Buscar', exact: true }).waitFor()
      await dialog(page)
        .getByRole('checkbox', { name: 'Solo incidencias asignadas a mí' })
        .waitFor()
      assert.equal(await pageScrollsX(page), false)
    })
  }
}
