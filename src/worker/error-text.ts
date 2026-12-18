// For `orca.log` only: the stack helps whoever reads the plugin's logs, and never reaches a panel.
export const errorText = (error: unknown): string =>
  error instanceof Error ? (error.stack ?? error.message) : String(error)
