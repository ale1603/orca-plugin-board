import { describe, expect, it } from 'vitest'
import { board, card } from '../shared/test-data'
import type { BoardData } from '../shared/types'
import {
  initialModel,
  isBehind,
  reduceBoard,
  shownBoard,
  type BoardAction,
  type BoardModel
} from './board-model'

const at = (revision: number, title = 'Write the release notes'): BoardData =>
  board({ revision, cards: [card({ title })] })

const run = (actions: BoardAction[], from: BoardModel = initialModel): BoardModel =>
  actions.reduce(reduceBoard, from)

// The worker life every reply below comes from, unless a test says otherwise.
const EPOCH = 'epoch-1'

type LoadExtra = { readOnly?: boolean; newerVersion?: boolean; notices?: string[]; epoch?: string }

const loaded = (data: BoardData, extra: LoadExtra = {}) =>
  ({
    type: 'loaded',
    reply: {
      data,
      readOnly: extra.readOnly ?? false,
      newerVersion: extra.newerVersion ?? false,
      notices: extra.notices ?? [],
      epoch: extra.epoch ?? EPOCH
    }
  }) as const

const replied = (data: BoardData, epoch = EPOCH) =>
  ({ type: 'replied', reply: { ok: true, data, epoch } }) as const

const ready = (revision = 5): BoardModel => run([loaded(at(revision))])

describe('loading', () => {
  it('the first load makes the board ready with its notices and read-only flag', () => {
    const model = run([loaded(at(3), { readOnly: true, notices: ['Could not be read.'] })])
    expect(model).toMatchObject({ status: 'ready', readOnly: true, newerVersion: false })
    expect(model.notices).toEqual(['Could not be read.'])
    expect(model.data?.revision).toBe(3)
  })

  it('a board saved by a newer plugin is flagged, so the panel shows no board', () => {
    const notices = ['Saved by a newer version.']
    const model = run([loaded(at(0), { readOnly: true, newerVersion: true, notices })])
    expect(model).toMatchObject({ status: 'ready', readOnly: true, newerVersion: true, notices })
  })

  it('a load older than the board held is ignored, a newer or equal one applies', () => {
    expect(run([loaded(at(4, 'Old'))], ready(5)).data?.revision).toBe(5)
    expect(run([loaded(at(5, 'Same'))], ready(5)).data?.cards[0]?.title).toBe('Same')
    expect(run([loaded(at(6))], ready(5)).data?.revision).toBe(6)
  })

  it('a load from a worker that started since applies whole, even at a lower revision', () => {
    const model = run([loaded(at(1, 'Recovered'), { epoch: 'epoch-2' })], ready(9))
    expect(model.epoch).toBe('epoch-2')
    expect(model.data?.cards[0]?.title).toBe('Recovered')
    // From then on that worker's revisions are the ones compared.
    expect(run([loaded(at(0, 'Older'), { epoch: 'epoch-2' })], model).data?.revision).toBe(1)
  })

  it('a failed first load has nothing to show and says why', () => {
    expect(
      run([{ type: 'load-failed', error: 'The board did not answer in time.' }])
    ).toMatchObject({
      status: 'failed',
      error: 'The board did not answer in time.',
      data: undefined
    })
  })

  it('a failed reload keeps the board on screen and reports it', () => {
    const model = run(
      [{ type: 'load-failed', error: 'The board did not answer in time.' }],
      ready()
    )
    expect(model.status).toBe('ready')
    expect(model.data?.revision).toBe(5)
    expect(model.error).toBe('The board could not be reloaded. The board did not answer in time.')
  })

  it('trying again goes back to loading and clears the error', () => {
    const failed = run([{ type: 'load-failed', error: 'No.' }])
    expect(run([{ type: 'retried' }], failed)).toMatchObject({
      status: 'loading',
      error: undefined
    })
  })

  it('a later load keeps an error the person has not dismissed', () => {
    const failed = run([{ type: 'load-failed', error: 'Timed out.' }], ready())
    expect(run([loaded(at(6))], failed).error).toBe('The board could not be reloaded. Timed out.')
  })

  it('a load that works after a failed first load leaves no error over the board', () => {
    const failed = run([{ type: 'load-failed', error: 'Timed out.' }])
    expect(failed.error).toBe('Timed out.')
    const model = run([loaded(at(6))], failed)
    expect(model.status).toBe('ready')
    expect(model.error).toBeUndefined()
  })
})

describe('commands', () => {
  const preview = at(5, 'Moved by drag')

  it('the preview shows while the command is pending', () => {
    const model = run([{ type: 'sent', preview }], ready())
    expect(model.pending).toBe(1)
    expect(shownBoard(model)).toBe(preview)
  })

  it('an applied command shows the worker board and drops the preview', () => {
    const answer = at(6, 'Moved')
    const model = run([{ type: 'sent', preview }, replied(answer)], ready())
    expect(model.pending).toBe(0)
    expect(shownBoard(model)).toBe(answer)
  })

  it('a refusal shows the board the worker sent back, and its reason', () => {
    const current = at(7, 'As the worker has it')
    const model = run(
      [
        { type: 'sent', preview },
        {
          type: 'replied',
          reply: { ok: false, error: 'Card not found.', data: current, epoch: EPOCH }
        }
      ],
      ready()
    )
    expect(shownBoard(model)).toBe(current)
    expect(model.message).toEqual({ id: 1, text: 'Card not found.' })
    expect(model.error).toBeUndefined()
    expect(model.pending).toBe(0)
  })

  it('the preview stays while a later command is still pending', () => {
    const second = at(5, 'Second drag')
    const model = run(
      [{ type: 'sent', preview }, { type: 'sent', preview: second }, replied(at(6))],
      ready()
    )
    expect(model.pending).toBe(1)
    expect(shownBoard(model)).toBe(second)
    expect(model.data?.revision).toBe(6)
  })

  it('a refusal drops the preview even with another command pending', () => {
    const model = run(
      [
        { type: 'sent', preview },
        { type: 'sent' },
        { type: 'replied', reply: { ok: false, error: 'No.', data: at(6), epoch: EPOCH } }
      ],
      ready()
    )
    expect(model.pending).toBe(1)
    expect(shownBoard(model)?.revision).toBe(6)
  })

  it('a command with no preview keeps showing the board until answered', () => {
    const before = ready()
    expect(shownBoard(run([{ type: 'sent' }], before))).toBe(before.data)
  })

  it('a reply older than the board held does not replace it', () => {
    const model = run([loaded(at(9)), replied(at(8, 'Stale'))], run([{ type: 'sent' }], ready()))
    expect(model.data?.revision).toBe(9)
    expect(model.pending).toBe(0)
  })

  it('a reply from a worker that started since is not taken, whatever its revision', () => {
    const model = run(
      [{ type: 'sent', preview }, replied(at(12, 'Other life'), 'epoch-2')],
      ready()
    )
    expect(model.data?.revision).toBe(5)
    expect(model.epoch).toBe(EPOCH)
    expect(model).toMatchObject({ pending: 0, preview: undefined })
  })

  it('a command that failed in transit drops the preview and reports the error', () => {
    const model = run(
      [
        { type: 'sent', preview },
        { type: 'send-failed', error: 'Timed out.' }
      ],
      ready()
    )
    expect(model).toMatchObject({ pending: 0, preview: undefined, error: undefined })
    expect(model.message).toEqual({ id: 1, text: 'Timed out.' })
    expect(shownBoard(model)?.revision).toBe(5)
  })

  it('the count never goes below zero', () => {
    expect(run([{ type: 'send-failed', error: 'x' }], ready()).pending).toBe(0)
  })

  it('dismissing clears the error only', () => {
    const model = run([{ type: 'load-failed', error: 'x' }, { type: 'error-dismissed' }], ready())
    expect(model.error).toBeUndefined()
    expect(model.data?.revision).toBe(5)
  })
})

describe('messages', () => {
  it('each refusal, failure or word of the panel gets the next id, the same text too', () => {
    const refused = {
      type: 'replied',
      reply: { ok: false, error: 'No.', data: at(5), epoch: EPOCH }
    } as const
    const model = run(
      [
        { type: 'sent' },
        refused,
        { type: 'sent' },
        refused,
        { type: 'sent' },
        { type: 'send-failed', error: 'Timed out.' },
        { type: 'told', text: 'The board is read-only.' }
      ],
      ready()
    )
    expect(model.message).toEqual({ id: 4, text: 'The board is read-only.' })
  })

  it('neither a load nor an applied command says anything', () => {
    const model = run([loaded(at(6)), { type: 'sent' }, replied(at(7))], ready())
    expect(model.message).toBeUndefined()
  })
})

describe('pushes', () => {
  const held = { epoch: EPOCH, revision: 5 }

  it('a push asks for a load only when the page is behind', () => {
    expect(isBehind({ epoch: undefined, revision: undefined }, { epoch: EPOCH, revision: 0 })).toBe(
      true
    )
    expect(isBehind(held, { epoch: EPOCH, revision: 6 })).toBe(true)
    expect(isBehind(held, { epoch: EPOCH, revision: 5 })).toBe(false)
    expect(isBehind(held, { epoch: EPOCH, revision: 4 })).toBe(false)
  })

  it('a push from a worker that started since asks for a load, even at a lower revision', () => {
    expect(isBehind(held, { epoch: 'epoch-2', revision: 1 })).toBe(true)
  })
})
