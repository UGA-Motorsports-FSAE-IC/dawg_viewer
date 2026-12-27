import { useEffect, useRef } from 'react'
import { Overlay } from './Dialog'
import { SHORTCUTS } from './shortcuts'
import { toolbarButton } from '../ui'

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const done = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    done.current?.focus()
  }, [])
  return (
    <Overlay label="Keyboard shortcuts" onClose={onClose} className="w-full max-w-md p-4">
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
    </Overlay>
  )
}
