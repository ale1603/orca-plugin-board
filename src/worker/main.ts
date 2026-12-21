import { createHostPort } from './host-port'
import type { OrcaWorker } from './orca-worker'
import { createSystemPort } from './system-port'
import { wire } from './wire'

let running: ReturnType<typeof wire> | undefined

// Orca calls the default export once when the worker starts; a named export is not called.
export default function activate(orca: OrcaWorker): void {
  running = wire(orca, createHostPort(orca.host), createSystemPort())
}

// Orca waits for this, for up to two seconds, before it stops the worker.
export async function deactivate(): Promise<void> {
  await running?.stop()
}
