import { describe, expect, it } from 'vitest'
import { board } from '../shared/test-data'
import { createFakeOrca } from '../../test/fake-orca'
import { createFakeSystem } from '../../test/fake-system'
import { wire } from './wire'

// The wire over the invented board and a fake glab; the board has loaded.
async function started() {
  const fake = createFakeOrca()
  fake.storage.seed('board', board())
  const system = createFakeSystem()
  wire(fake.orca, fake.host.port, system.port)
  await fake.request('board.load')
  return { ...fake, system }
}

describe('the GitLab requests', () => {
  const issue = {
    iid: 3,
    title: 'Export fails',
    description: 'It fails on empty tables.',
    web_url: 'https://gitlab.example.com/team/tools/-/issues/3',
    references: { full: 'team/tools#3' },
    labels: ['bug']
  }

  it('search, then import the issues found as cards that start nothing', async () => {
    const fake = await started()
    fake.system.glabAnswers([issue])

    expect(
      await fake.request('board.gitlab.search', {
        host: 'gitlab.example.com',
        query: '',
        mine: true
      })
    ).toEqual({
      items: [{ url: issue.web_url, ref: 'team/tools#3', title: 'Export fails', labels: ['bug'] }],
      truncated: false
    })
    expect(await fake.request('board.gitlab.settings')).toEqual({ host: 'gitlab.example.com' })

    expect(
      await fake.request('board.gitlab.import', { columnId: 'col-review', urls: [issue.web_url] })
    ).toEqual({ added: 1, skipped: 0, notice: null })
    const loaded = await fake.request('board.load')
    expect(loaded).toMatchObject({
      data: {
        cards: expect.arrayContaining([expect.objectContaining({ title: 'Export fails' })]),
        runs: []
      }
    })
    expect(fake.host.calls.filter((call) => call.method === 'agentLaunch')).toEqual([])
  })

  it('refuse to import what the last search did not list, and say why', async () => {
    const fake = await started()
    await expect(
      fake.request('board.gitlab.import', { columnId: 'col-todo', urls: [issue.web_url] })
    ).rejects.toMatchObject({
      code: 'action_failed',
      message: expect.stringContaining('Search again')
    })
  })

  it('hand glab’s reason to the panel when a search fails', async () => {
    const fake = await started()
    fake.system.glabAnswers(new Error('glab was not found.'))
    await expect(
      fake.request('board.gitlab.search', { host: '', query: 'x', mine: false })
    ).rejects.toMatchObject({ code: 'action_failed', message: 'glab was not found.' })
  })
})
