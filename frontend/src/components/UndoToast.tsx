import { useEffect } from 'react'

export const UNDO_MS = 8000

/** Says what was just closed and offers it back for a few seconds. */
export function UndoToast({
  text,
  onUndo,
  onDismiss,
}: {
  text: string
  onUndo: () => void
  /** Pass a stable function: a new one restarts the countdown. */
  onDismiss: () => void
}) {
  useEffect(() => {
    const timer = setTimeout(onDismiss, UNDO_MS)
    return () => clearTimeout(timer)
  }, [text, onDismiss])
  return (
    <div
      role="status"
      className="fixed bottom-16 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-lg border border-zinc-600 bg-zinc-900 py-1.5 pr-1.5 pl-3 text-xs text-zinc-200 shadow-2xl"
    >
      {text}
      <button
        type="button"
        className="rounded bg-red-500/20 px-2.5 py-1 text-red-100 hover:bg-red-500/35"
        onClick={onUndo}
      >
        Undo
      </button>
      <button
        type="button"
        aria-label="Dismiss"
        className="px-1.5 text-zinc-500 hover:text-zinc-200"
        onClick={onDismiss}
      >
        ✕
      </button>
    </div>
  )
}
