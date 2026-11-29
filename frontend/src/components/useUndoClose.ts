import { useCallback, useEffect, useRef, useState, type Dispatch } from 'react'
import type { Layout, LayoutAction, Panel } from '../state/layout'

interface Closed {
  panel: Panel
  index: number
  name: string
  /** Where it was closed; undo is only offered there. */
  place: number
}

/**
 * Wraps a layout dispatch so closing a panel can be undone. The returned
 * dispatch stays the same function, so memoized panels don't re-render.
 */
export function useUndoClose(layout: Layout, dispatch: Dispatch<LayoutAction>, place = 0) {
  const [closed, setClosed] = useState<Closed | null>(null)
  const latest = useRef({ layout, place })
  useEffect(() => {
    latest.current = { layout, place }
  }, [layout, place])

  const send = useCallback(
    (action: LayoutAction) => {
      if (action.type === 'removePanel') {
        const { layout, place } = latest.current
        const index = layout.panels.findIndex((p) => p.id === action.panelId)
        const panel = layout.panels[index]
        // An empty panel has nothing worth bringing back.
        if (panel && (panel.channelIds.length > 0 || panel.kind !== 'time')) {
          const name = panel.channelIds.join(', ') || `${panel.kind} panel`
          setClosed({ panel, index, name, place })
        }
      }
      dispatch(action)
    },
    [dispatch],
  )
  const dismiss = useCallback(() => setClosed(null), [])
  const undo = () => {
    if (closed) dispatch({ type: 'restorePanel', panel: closed.panel, index: closed.index })
    dismiss()
  }
  return { send, closed: closed?.place === place ? closed : null, undo, dismiss }
}
