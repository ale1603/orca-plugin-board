import { afterEach, describe, expect, it } from 'vitest'
import { setLang } from '../shared/i18n'
import { board } from '../shared/test-data'
import { FakeStorage } from '../../test/fake-storage'
import { createServiceHarness } from '../../test/service-harness'

// The worker has no locale of its own: the panel sends its language with `board.load`.
afterEach(() => setLang('en'))

const names = (data: { columns: { name: string }[] }): string[] =>
  data.columns.map((column) => column.name)

describe('the language of the board', () => {
  it('names the columns of a new board in the language of the panel', async () => {
    const h = createServiceHarness({})
    const loaded = await h.service.load('es-ES')
    expect(names(loaded.data)).toEqual(['Por hacer', 'En progreso', 'En revisión', 'Hecho'])
    expect(loaded.data.revision).toBe(0)
  })

  it('names them in English for English, for another language and for no language', async () => {
    for (const locale of ['en-US', 'pt-BR', undefined]) {
      const h = createServiceHarness({})
      const loaded = await h.service.load(locale)
      expect(names(loaded.data)).toEqual(['Todo', 'Doing', 'Review', 'Done'])
    }
  })

  it('keeps the names of a board that was saved, whatever the language', async () => {
    const saved = board()
    const h = createServiceHarness({ storage: new FakeStorage().seed('board', saved) })
    const loaded = await h.service.load('es')
    expect(names(loaded.data)).toEqual(names(saved))
  })

  it('stops renaming once the board has been changed', async () => {
    const h = createServiceHarness({})
    await h.service.load('es')
    await h.send({ type: 'column.add', name: 'Bloqueadas' })
    const again = await h.service.load('en')
    expect(names(again.data)).toEqual([
      'Por hacer',
      'En progreso',
      'En revisión',
      'Hecho',
      'Bloqueadas'
    ])
  })

  it('refuses in the language of the panel', async () => {
    const h = createServiceHarness({})
    await h.service.load('es')
    const reply = await h.send({ type: 'column.add', name: 'Hecho' })
    expect(reply).toMatchObject({ ok: false, error: 'Ya existe una columna con ese nombre.' })
  })
})
