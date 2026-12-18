import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // One fork per thread made the CPU-heavy budget tests time out on a busy laptop (a test of
    // 0.6 s took 8 s); a third of the threads runs the suite as fast, without the stalls.
    maxWorkers: '33%'
  }
})
