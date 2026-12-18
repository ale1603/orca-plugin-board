import type { BoardData } from './types'

export type Ctx = { now: number; newId: () => string }

export type Applied = { data: BoardData; queued: string[] }

// Thrown by validators and caught by `applyCommand`; any other error is a bug and propagates.
export class Refusal extends Error {}

export const refuse = (message: string): never => {
  throw new Refusal(message)
}

export function required<T>(value: T | undefined, message: string): T {
  return value === undefined ? refuse(message) : value
}
