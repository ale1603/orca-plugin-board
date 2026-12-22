import { describe, expect, it } from 'vitest'
import { run } from '../shared/test-data'
import { HostError } from './host-port'
import { runOpenRequest, RequestError } from './request-input'
import { createServiceHarness, singleRuleBoard } from '../../test/service-harness'

const withRuns = (...runs: ReturnType<typeof run>[]) => ({ ...singleRuleBoard(), runs })

describe('showing a run’s agent in Orca', () => {
  it('focuses the terminal of a run that has one', async () => {
    const h = createServiceHarness({
      data: withRuns(
        run({ id: 'run-1', state: 'running', terminalId: 'term-1', workspaceId: 'ws-main' })
      )
    })
    expect(await h.service.openRun('run-1')).toEqual({ ok: true })
    expect(h.host.callsOf('terminalFocus')).toEqual([
      { method: 'terminalFocus', params: { terminalId: 'term-1' } }
    ])
    expect(h.host.callsOf('workspaceOpen')).toEqual([])
  })

  it('opens the workspace of a run that has only one (a new workspace per run)', async () => {
    const h = createServiceHarness({
      data: withRuns(run({ id: 'run-1', state: 'running', workspaceId: 'ws-main' }))
    })
    expect(await h.service.openRun('run-1')).toEqual({ ok: true })
    expect(h.host.callsOf('workspaceOpen')[0]?.params).toEqual({ workspaceId: 'ws-main' })
    expect(h.host.callsOf('terminalFocus')).toEqual([])
  })

  it('says so when the run has no agent yet, or does not exist', async () => {
    const h = createServiceHarness({ data: withRuns(run({ id: 'run-1', state: 'queued' })) })
    for (const id of ['run-1', 'run-gone']) {
      const result = await h.service.openRun(id)
      expect(result).toMatchObject({ ok: false })
      expect(JSON.stringify(result)).toContain('no agent to show')
    }
    expect(h.host.calls).toEqual([])
  })

  it('gives a sentence, and logs the reason, when Orca cannot show it', async () => {
    const h = createServiceHarness({
      data: withRuns(
        run({ id: 'run-1', state: 'running', terminalId: 'term-9', workspaceId: 'ws-main' })
      )
    })
    h.host.failNext('terminalFocus', new HostError('action_failed', 'no terminal has this id'))
    const result = await h.service.openRun('run-1')
    expect(result).toMatchObject({ ok: false })
    expect(JSON.stringify(result)).toContain('may have been closed')
    expect(h.logs.join('\n')).toContain('no terminal has this id')
  })

  it('works on a read-only board: it changes nothing on it', async () => {
    const h = createServiceHarness({
      data: withRuns(
        run({ id: 'run-1', state: 'done', terminalId: 'term-1', workspaceId: 'ws-main' })
      )
    })
    const before = await h.data()
    await h.service.openRun('run-1')
    expect(await h.data()).toEqual(before)
  })
})

describe('the request that asks for it', () => {
  it('takes a run id and nothing else', () => {
    expect(runOpenRequest({ runId: 'run-1' })).toEqual({ runId: 'run-1' })
    expect(() => runOpenRequest({})).toThrow(RequestError)
    expect(() => runOpenRequest({ runId: 'run-1', extra: 1 })).toThrow(RequestError)
    expect(() => runOpenRequest('run-1')).toThrow(RequestError)
  })
})
