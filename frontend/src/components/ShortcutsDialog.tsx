import { useEffect, useRef } from 'react'
import { SHORTCUTS } from './shortcuts'
import { toolbarButton } from '../ui'

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const done = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    done.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        className="w-full max-w-md rounded-lg border border-zinc-700 bg-zinc-950 p-4 shadow-2xl"
      >
        <div className="mb-3 flex items-center">
          <h2 className="text-sm font-semibold">Keyboard shortcuts</h2>
          <button ref={done} type="button" className={`${toolbarButton} ml-auto`} onClick={onClose}>
            Done
          </button>
        </div>
        <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-2 text-xs">
          {SHORTCUTS.map(([keys, does]) => (
            <div key={keys} className="contents">
              <dt>
                <kbd className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 font-sans whitespace-nowrap text-zinc-200">
                  {keys}
                </kbd>
              </dt>
              <dd className="text-zinc-400">{does}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  )
}
