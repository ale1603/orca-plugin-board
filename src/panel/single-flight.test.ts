import { describe, expect, it } from 'vitest'
import { singleFlight } from './single-flight'

// A task whose runs end only when the test says so.
function gatedTask() {
  const gates: { end(): void; fail(): void }[] = []
  let running = 0
  let most = 0
  const task = () => {
    running += 1
    most = Math.max(most, running)
    return new Promise<void>((resolve, reject) => {
      gates.push({
        end: () => {
          running -= 1
          resolve()
        },
        fail: () => {
          running -= 1
          reject(new Error('The load failed.'))
        }
      })
    })
  }
  const settle = async () => {
    await Promise.resolve()
    await Promise.resolve()
  }
  return { task, gates, most: () => most, settle }
}

describe('singleFlight', () => {
  it('runs the task once when asked once', async () => {
    const { task, gates } = gatedTask()
    const done = singleFlight(task)()
    expect(gates).toHaveLength(1)
    gates[0]?.end()
    await done
    expect(gates).toHaveLength(1)
  })

  it('a burst while running costs exactly one more run, never two at once', async () => {
    const { task, gates, most, settle } = gatedTask()
    const reload = singleFlight(task)
    const done = reload()
    reload()
    reload()
    reload()
    expect(gates).toHaveLength(1)
    gates[0]?.end()
    await settle()
    expect(gates).toHaveLength(2)
    gates[1]?.end()
    await done
    expect(gates).toHaveLength(2)
    expect(most()).toBe(1)
  })

  it('asking during the extra run makes one more after it', async () => {
    const { task, gates, settle } = gatedTask()
    const reload = singleFlight(task)
    const done = reload()
    reload()
    gates[0]?.end()
    await settle()
    reload()
    gates[1]?.end()
    await settle()
    expect(gates).toHaveLength(3)
    gates[2]?.end()
    await done
  })

  it('a failed run still makes the extra run, and the next call starts afresh', async () => {
    const { task, gates, settle } = gatedTask()
    const reload = singleFlight(task)
    const done = reload()
    reload()
    gates[0]?.fail()
    await settle()
    expect(gates).toHaveLength(2)
    gates[1]?.end()
    await expect(done).resolves.toBeUndefined()
    void reload()
    expect(gates).toHaveLength(3)
  })

  it('every caller of one flight waits for the same end', async () => {
    const { task, gates, settle } = gatedTask()
    const reload = singleFlight(task)
    const first = reload()
    const second = reload()
    expect(second).toBe(first)
    gates[0]?.end()
    await settle()
    gates[1]?.end()
    await Promise.all([first, second])
  })
})
