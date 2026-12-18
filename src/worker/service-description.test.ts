import { describe, expect, it } from 'vitest'
import { LIMITS } from '../shared/limits'
import { board } from '../shared/test-data'
import { statusEvent } from '../../test/fake-host'
import {
  createServiceHarness,
  moveToReview,
  singleRuleBoard,
  page
} from '../../test/service-harness'

describe('the description of a card', () => {
  it('is read back as it was saved, empty when it never was', async () => {
    const h = createServiceHarness({ data: board() })
    expect(await h.service.getDescription('card-notes')).toEqual({ ok: true, text: '' })
    expect(await h.service.setDescription('card-notes', 'Mention the new theme', page(1))).toEqual({
      ok: true,
      applied: true
    })
    expect(await h.service.getDescription('card-notes')).toEqual({
      ok: true,
      text: 'Mention the new theme'
    })
  })

  it('belongs to a card on the board: a missing one is refused, and nothing is stored', async () => {
    const h = createServiceHarness({ data: board() })
    const refusal = { ok: false, error: 'Card not found.' }
    expect(await h.service.getDescription('card-nope')).toEqual(refusal)
    expect(await h.service.setDescription('card-nope', 'Text', page(1))).toEqual(refusal)
    expect(h.storage.writes()).toEqual([])
    expect([...h.storage.values.keys()]).toEqual(['board'])
  })

  it('is refused above the limit with the limit in the message, and the old text stays', async () => {
    const h = createServiceHarness({ data: board() })
    await h.service.setDescription('card-notes', 'Short', page(1))
    const tooLong = 'x'.repeat(LIMITS.description + 1)
    const refused = await h.service.setDescription('card-notes', tooLong, page(2))
    expect(refused).toMatchObject({
      ok: false,
      error: expect.stringContaining(`${LIMITS.description}`)
    })
    expect(await h.service.getDescription('card-notes')).toMatchObject({ text: 'Short' })

    const exact = 'x'.repeat(LIMITS.description)
    expect(await h.service.setDescription('card-notes', exact, page(3))).toEqual({
      ok: true,
      applied: true
    })
  })

  it('keeps the newest save when an older one arrives late', async () => {
    const h = createServiceHarness({ data: board() })
    await Promise.all([
      h.service.setDescription('card-notes', 'third', page(3)),
      h.service.setDescription('card-notes', 'second', page(2))
    ])
    expect(await h.service.getDescription('card-notes')).toMatchObject({ text: 'third' })
    // A late save is not an error: it is only not applied, and the panel is told so.
    expect(await h.service.setDescription('card-notes', 'first', page(1))).toEqual({
      ok: true,
      applied: false
    })
    expect(await h.service.getDescription('card-notes')).toMatchObject({ text: 'third' })
  })

  it('is not a change to the board: nobody is told', async () => {
    const h = createServiceHarness({ data: board() })
    await h.service.setDescription('card-notes', 'Notes', page(1))
    expect(h.pushed).toEqual([])
    expect(h.storage.values.get('board')).toMatchObject({ revision: 1 })
  })

  it('goes to the agent with the card, and a text that cannot be read does not stop it', async () => {
    const h = createServiceHarness({ data: singleRuleBoard() })
    await h.service.setDescription('card-notes', 'Mention the new theme', page(1))
    await h.send(moveToReview('card-notes'))
    await h.service.idle()
    expect(JSON.stringify(h.host.callsOf('agentLaunch')[0]?.params)).toContain('the new theme')

    h.storage.failWhen = ({ op, key }) => op === 'get' && key === 'desc:card-login'
    await h.send(moveToReview('card-login'))
    await h.service.onAgentStatus(
      statusEvent({ state: 'done', outcome: 'success', receivedAt: 9, terminalId: 'term-1' })
    )
    await h.service.idle()
    expect(h.host.callsOf('agentLaunch')).toHaveLength(2)
    expect(h.logs).toContain('The storage rejected the call.')
  })
})
