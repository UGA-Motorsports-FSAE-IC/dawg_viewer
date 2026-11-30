import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'
import { MAX_PANEL_ROWS, MIN_PANEL_ROWS } from '../state/layout'
import { clampRows, LIVE_ROW_PX } from './liveRows'

/**
 * A drag handle on a panel's bottom edge, like the Viewer's: drag to make the
 * panel taller or shorter in whole rows, double-click to go back to sharing
 * the space, arrow keys to step. Sits inside the panel (its parent).
 */
export function ResizeEdge({
  label,
  rows,
  onRows,
}: {
  label: string
  /** The set height in rows, or undefined while the panel shares the space. */
  rows: number | undefined
  onRows: (rows: number | undefined) => void
}) {
  const start = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    const frame = event.currentTarget.parentElement
    if (!frame) return
    event.preventDefault()
    let last = rows
    const move = (e: PointerEvent) => {
      const top = frame.getBoundingClientRect().top
      const next = clampRows(Math.round((e.clientY - top) / LIVE_ROW_PX))
      if (next !== last) {
        last = next
        onRows(next)
      }
    }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
  }
  const byKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const now =
      rows ?? Math.round((event.currentTarget.parentElement?.offsetHeight ?? 0) / LIVE_ROW_PX)
    onRows(clampRows(now + (event.key === 'ArrowDown' ? 1 : -1)))
  }
  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label={`Resize ${label}`}
      aria-valuenow={rows}
      aria-valuemin={MIN_PANEL_ROWS}
      aria-valuemax={MAX_PANEL_ROWS}
      tabIndex={0}
      title="Drag to make this taller or shorter. Double-click to go back to sharing the space."
      className="absolute inset-x-0 bottom-0 z-10 h-1.5 cursor-ns-resize touch-none outline-none hover:bg-red-500/50 focus-visible:bg-red-500/50"
      onPointerDown={start}
      onDoubleClick={() => onRows(undefined)}
      onKeyDown={byKey}
    />
  )
}
