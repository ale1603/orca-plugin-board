import { describe, expect, it } from 'vitest'
import { createFakeSystem } from '../../test/fake-system'
import { FakeStorage } from '../../test/fake-storage'
import { GitlabSource } from './gitlab-source'

const issue = (iid: number, overrides: Record<string, unknown> = {}) => ({
  iid,
  title: `Issue ${iid}`,
  description: `Text of ${iid}`,
  web_url: `https://gitlab.example.com/team/tools/-/issues/${iid}`,
  references: { full: `team/tools#${iid}` },
  labels: [],
  ...overrides
})

function source() {
  const system = createFakeSystem()
  const storage = new FakeStorage()
  const logs: string[] = []
  return {
    system,
    storage,
    logs,
    gitlab: new GitlabSource(system.port, storage, (m) => logs.push(m))
  }
}

describe('searching GitLab', () => {
  it('asks glab for the person’s own open issues on the host given, and answers without their text', async () => {
    const { gitlab, system } = source()
    system.glabAnswers([issue(1), issue(2)])

    const found = await gitlab.search({ host: ' gitlab.example.com ', query: '', mine: true })

    expect(system.glabCalls).toEqual([
      [
        'api',
        '--hostname',
        'gitlab.example.com',
        'issues?scope=assigned_to_me&state=opened&order_by=updated_at&per_page=20'
      ]
    ])
    expect(found).toEqual({
      ok: true,
      truncated: false,
      items: [
        { url: issue(1).web_url, ref: 'team/tools#1', title: 'Issue 1', labels: [] },
        { url: issue(2).web_url, ref: 'team/tools#2', title: 'Issue 2', labels: [] }
      ]
    })
  })

  it('passes the text as one encoded argument, never through a shell', async () => {
    const { gitlab, system } = source()
    system.glabAnswers([])
    await gitlab.search({ host: '', query: 'a & b; rm -rf /', mine: false })
    expect(system.glabCalls[0]).toEqual([
      'api',
      'issues?scope=all&state=opened&order_by=updated_at&per_page=20&search=a%20%26%20b%3B%20rm%20-rf%20%2F'
    ])
  })

  it('says there may be more when it got a full page', async () => {
    const { gitlab, system } = source()
    system.glabAnswers(Array.from({ length: 20 }, (_, index) => issue(index + 1)))
    expect(await gitlab.search({ host: '', query: 'x', mine: false })).toMatchObject({
      truncated: true
    })
  })

  it('reads a pasted issue address with the host and project it names', async () => {
    const { gitlab, system } = source()
    system.glabAnswers(issue(12))

    const found = await gitlab.search({
      host: 'other.example.com',
      query: ' https://gitlab.example.com/team/sub/tools/-/issues/12 ',
      mine: false
    })

    expect(system.glabCalls).toEqual([
      ['api', '--hostname', 'gitlab.example.com', 'projects/team%2Fsub%2Ftools/issues/12']
    ])
    expect(found).toMatchObject({ ok: true, items: [{ ref: 'team/tools#12' }] })
  })

  it('refuses a search that asks for nothing, and a host that could be an option', async () => {
    const { gitlab, system } = source()
    expect(await gitlab.search({ host: '', query: '  ', mine: false })).toMatchObject({
      ok: false,
      error: expect.stringContaining('Type a search')
    })
    expect(await gitlab.search({ host: '--config=x', query: 'a', mine: false })).toMatchObject({
      ok: false,
      error: 'The GitLab host is not a valid host name.'
    })
    expect(system.glabCalls).toEqual([])
  })

  it('answers with glab’s own reason when it fails, and says when the answer is not JSON', async () => {
    const { gitlab, system, logs } = source()
    system.glabAnswers(new Error('GitLab refused the request: 401 Unauthorized'))
    expect(await gitlab.search({ host: '', query: 'a', mine: false })).toEqual({
      ok: false,
      error: 'GitLab refused the request: 401 Unauthorized'
    })
    expect(logs).toHaveLength(1)

    system.glabText('<html>login</html>')
    expect(await gitlab.search({ host: '', query: 'a', mine: false })).toEqual({
      ok: false,
      error: 'GitLab answered with something that is not JSON.'
    })
  })
})

describe('the host and the issues kept for importing', () => {
  it('remembers the host of a search that worked, and offers it again', async () => {
    const { gitlab, system, storage } = source()
    expect(await gitlab.host()).toBe('')
    system.glabAnswers([])
    await gitlab.search({ host: 'gitlab.example.com', query: 'a', mine: false })
    expect(await gitlab.host()).toBe('gitlab.example.com')
    expect(storage.values.get('settings')).toEqual({ host: 'gitlab.example.com' })
  })

  it('does not remember a host when the search failed', async () => {
    const { gitlab, system } = source()
    system.glabAnswers(new Error('nope'))
    await gitlab.search({ host: 'gitlab.example.com', query: 'a', mine: false })
    expect(await gitlab.host()).toBe('')
  })

  it('ignores a saved host that is not a host name', async () => {
    const { gitlab, storage } = source()
    storage.seed('settings', { host: '--oops' })
    expect(await gitlab.host()).toBe('')
  })

  it('hands back the issues of the last search with their text, in the order asked', async () => {
    const { gitlab, system } = source()
    system.glabAnswers([issue(1), issue(2)])
    await gitlab.search({ host: '', query: 'a', mine: false })

    expect(
      gitlab.take([issue(2).web_url, issue(1).web_url])?.map((item) => item.description)
    ).toEqual(['Text of 2', 'Text of 1'])
    expect(gitlab.take([issue(3).web_url])).toBeUndefined()
  })

  it('forgets the issues of an earlier search when it searches again', async () => {
    const { gitlab, system } = source()
    system.glabAnswers([issue(1)])
    await gitlab.search({ host: '', query: 'a', mine: false })
    system.glabAnswers([issue(2)])
    await gitlab.search({ host: '', query: 'b', mine: false })
    expect(gitlab.take([issue(1).web_url])).toBeUndefined()
    expect(gitlab.take([issue(2).web_url])).toHaveLength(1)
  })
})
