import { describe, expect, it } from 'vitest'
import { glabFailure } from './system-port'

describe('why a glab run failed', () => {
  it('says glab is missing when the program is not found', () => {
    expect(glabFailure({ code: 'ENOENT' }, '')).toMatch(/glab was not found/)
  })

  it('says GitLab did not answer when the run was stopped for taking too long', () => {
    expect(glabFailure({ killed: true, signal: 'SIGTERM' }, '')).toMatch(/did not answer within 20/)
  })

  it('keeps the first line glab printed, without control characters, and cuts it', () => {
    const stderr = `\n\u001b[31m401 Unauthorized\u001b[0m\r\nsecond line\n`
    expect(glabFailure({ code: 1 }, stderr)).toBe(
      'GitLab refused the request: [31m401 Unauthorized [0m'
    )
    expect(glabFailure({ code: 1 }, 'x'.repeat(500)).length).toBeLessThan(340)
  })

  it('has a plain sentence when glab said nothing', () => {
    expect(glabFailure({ code: 1 }, '  \n')).toBe('glab failed. Try again.')
  })
})
