import type { SystemPort } from '../src/worker/system-port'

// The worker's view of the machine: files by path, and the answers `glab` would give. Every
// `glab` call is recorded with its arguments; a path or a call with no answer rejects.
export function createFakeSystem() {
  const files = new Map<string, string>()
  const glabCalls: string[][] = []
  const glabReplies: (string | Error)[] = []

  const port: SystemPort = {
    readText: async (path) => {
      const text = files.get(path)
      if (text === undefined) {
        throw new Error(`No such file: ${path}`)
      }
      return text
    },
    glab: async (args) => {
      glabCalls.push(args)
      const reply = glabReplies.shift()
      if (reply === undefined) {
        throw new Error('No glab reply scripted.')
      }
      if (reply instanceof Error) {
        throw reply
      }
      return reply
    }
  }

  return {
    port,
    glabCalls,
    file: (path: string, text: string): void => void files.set(path, text),
    // The next `glab` call answers with this JSON, or fails with this error.
    glabAnswers: (reply: unknown): void =>
      void glabReplies.push(reply instanceof Error ? reply : JSON.stringify(reply)),
    // The next `glab` call answers with this text as it is.
    glabText: (text: string): void => void glabReplies.push(text)
  }
}

export type FakeSystem = ReturnType<typeof createFakeSystem>
