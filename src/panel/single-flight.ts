// Runs `task` one at a time. Asking while it runs makes it run once more when it ends, however
// many times it was asked, so a burst of `board.changed` pushes costs at most one extra load.
// The promise settles when the runs started by this call (and the extra one) have ended.
export function singleFlight(task: () => Promise<void>): () => Promise<void> {
  let running: Promise<void> | undefined
  let again = false

  async function loop(): Promise<void> {
    try {
      do {
        again = false
        // A failed run must not stop the extra one; the task reports its own failures.
        await task().catch(() => undefined)
      } while (again)
    } finally {
      running = undefined
    }
  }

  return () => {
    if (running) {
      again = true
      return running
    }
    running = loop()
    return running
  }
}
