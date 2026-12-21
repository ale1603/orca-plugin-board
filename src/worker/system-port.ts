// oxlint-disable-next-line no-restricted-imports -- the one place that runs a program: the GitLab CLI, for importing issues
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'

// What the worker uses outside Orca's host API: a small file read (a bot's `bot.json`) and the
// GitLab CLI. Kept behind a port so tests never touch the disk or run a program.
export type SystemPort = {
  readText(path: string): Promise<string>
  // Runs `glab` with these arguments (never through a shell) and answers its output. Rejects
  // with an error whose message is a sentence for the person.
  glab(args: string[]): Promise<string>
}

const GLAB_MS = 20_000
const GLAB_MAX_BYTES = 8 * 1024 * 1024

type ExecFailure = { code?: unknown; killed?: boolean; signal?: unknown }

// A readable reason for a `glab` run that failed. The first line glab printed is kept (it names
// the HTTP status or the host it could not reach); anything beyond that stays out of the panel.
export function glabFailure(error: ExecFailure, stderr: string): string {
  if (error.code === 'ENOENT') {
    return 'glab was not found. Install the GitLab CLI and sign in with it, then try again.'
  }
  if (error.killed === true || error.signal) {
    return `GitLab did not answer within ${GLAB_MS / 1000} seconds. Check the connection and try again.`
  }
  const line = stderr
    .split('\n')
    .map((entry) => entry.replace(/[^\P{C}\t]/gu, ' ').trim())
    .find((entry) => entry !== '')
  return line ? `GitLab refused the request: ${line.slice(0, 300)}` : 'glab failed. Try again.'
}

export function createSystemPort(): SystemPort {
  return {
    readText: (path) => readFile(path, 'utf8'),
    glab: (args) =>
      new Promise((resolve, reject) => {
        execFile(
          'glab',
          args,
          { timeout: GLAB_MS, maxBuffer: GLAB_MAX_BYTES, windowsHide: true, encoding: 'utf8' },
          (error, stdout, stderr) =>
            error ? reject(new Error(glabFailure(error, stderr))) : resolve(stdout)
        )
      })
  }
}
