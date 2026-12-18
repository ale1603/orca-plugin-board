import { useEffect, useState } from 'react'
import type { PickTargets } from '../shared/protocol'
import { errorText, request } from './orca-bridge'

export type Targets =
  | { status: 'loading' }
  | { status: 'ready'; lists: PickTargets }
  | { status: 'failed'; error: string }

// Orca's workspaces, projects and agents for the rule editor, asked once each time it opens. The
// editor still works without them: ids can be typed.
export function usePickTargets(): Targets {
  const [targets, setTargets] = useState<Targets>({ status: 'loading' })
  useEffect(() => {
    let open = true
    request('board.pickTargets', undefined).then(
      (lists) => open && setTargets({ status: 'ready', lists }),
      (error: unknown) => open && setTargets({ status: 'failed', error: errorText(error) })
    )
    return () => {
      open = false
    }
  }, [])
  return targets
}
