import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react'
import type { BoardCommand } from '../shared/commands'
import { t } from '../shared/i18n'
import type { BoardData } from '../shared/types'
import { initialModel, isBehind, reduceBoard, shownBoard, type BoardModel } from './board-model'
import { errorCode, errorText, frameLocale, onBoardChanged, request } from './orca-bridge'
import { singleFlight } from './single-flight'

export type Board = {
  model: BoardModel
  // What to draw: the optimistic preview while commands are pending, else the worker's board.
  board: BoardData | undefined
  // Resolves true when the worker applied the command. Never sent again on its own: a command
  // that timed out may have been applied, and a second `card.add` would add a second card.
  send(command: BoardCommand, preview?: BoardData): Promise<boolean>
  // Shows a short message, as a refusal is shown.
  tell(text: string): void
  retry(): void
  dismissError(): void
  // Tells the worker once; if that fails, the notice is back on the next load, nothing worse.
  dismissNotice(notice: string): void
}

const failedText = (error: unknown): string =>
  errorCode(error) === 'timeout' ? `${errorText(error)} ${t('board.timedOut')}` : errorText(error)

// The board as the worker holds it. Orca may close the page while the panel is hidden (keeping it
// is only a hint), so all of it comes from the worker on every mount.
export function useBoard(): Board {
  const [model, dispatch] = useReducer(reduceBoard, initialModel)
  const held = useRef<{
    revision: number | undefined
    epoch: string | undefined
    readOnly: boolean
  }>({ revision: undefined, epoch: undefined, readOnly: false })

  useEffect(() => {
    held.current = { revision: model.data?.revision, epoch: model.epoch, readOnly: model.readOnly }
  }, [model.data, model.epoch, model.readOnly])

  const reload = useMemo(
    () =>
      singleFlight(async () => {
        try {
          dispatch({
            type: 'loaded',
            reply: await request('board.load', { locale: frameLocale() })
          })
        } catch (error) {
          dispatch({ type: 'load-failed', error: errorText(error) })
        }
      }),
    []
  )

  useEffect(() => {
    // Listening first, so a change made while the first load is on its way is not missed.
    const stop = onBoardChanged((push) => {
      if (isBehind(held.current, push)) {
        void reload()
      }
    })
    void reload()
    return stop
  }, [reload])

  const send = useCallback(
    async (command: BoardCommand, preview?: BoardData): Promise<boolean> => {
      if (held.current.revision === undefined || held.current.readOnly) {
        return false
      }
      dispatch({ type: 'sent', preview })
      try {
        const reply = await request('board.command', { command })
        dispatch({ type: 'replied', reply })
        if (reply.epoch !== held.current.epoch) {
          // The worker started again meanwhile: its board is loaded whole.
          void reload()
        }
        return reply.ok
      } catch (error) {
        dispatch({ type: 'send-failed', error: failedText(error) })
        void reload()
        return false
      }
    },
    [reload]
  )

  const retry = useCallback(() => {
    dispatch({ type: 'retried' })
    void reload()
  }, [reload])

  const dismissError = useCallback(() => dispatch({ type: 'error-dismissed' }), [])
  const tell = useCallback((text: string) => dispatch({ type: 'told', text }), [])
  const dismissNotice = useCallback((notice: string) => {
    request('board.notices.dismiss', { notice }).catch(() => undefined)
  }, [])

  return { model, board: shownBoard(model), send, tell, retry, dismissError, dismissNotice }
}
