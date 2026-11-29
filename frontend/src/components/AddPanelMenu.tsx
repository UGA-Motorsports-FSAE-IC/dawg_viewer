import { useEffect, useRef, useState } from 'react'
import { PANEL_TYPES, type PanelKind } from '../state/panels'
import { toolbarButton, toolbarButtonActive } from '../ui'

/** One button for every kind of panel, so the toolbar keeps to a single row. */
export function AddPanelMenu({ onAdd }: { onAdd: (kind: PanelKind) => void }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const items = useRef<(HTMLButtonElement | null)[]>([])

  useEffect(() => {
    if (!open) return
    items.current[0]?.focus()
    const close = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])

  const closeToButton = () => {
    setOpen(false)
    button.current?.focus()
  }

  return (
    <div
      ref={root}
      className="relative"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
      }}
      onKeyDown={(e) => {
        if (!open) return
        if (e.key === 'Escape') {
          e.stopPropagation()
          closeToButton()
          return
        }
        const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
        if (!step) return
        e.preventDefault()
        const at = items.current.indexOf(document.activeElement as HTMLButtonElement)
        items.current[(at + step + PANEL_TYPES.length) % PANEL_TYPES.length]?.focus()
      }}
    >
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        className={open ? toolbarButtonActive : toolbarButton}
        onClick={() => setOpen((o) => !o)}
      >
        Add panel ▾
      </button>
      {open && (
        <div
          role="menu"
          aria-label="Add panel"
          className="absolute top-full left-0 z-40 mt-1 w-80 rounded-lg border border-zinc-700 bg-zinc-950 p-1 shadow-2xl"
        >
          {PANEL_TYPES.map(([kind, label, help], i) => (
            <button
              key={kind}
              ref={(el) => {
                items.current[i] = el
              }}
              type="button"
              role="menuitem"
              className="block w-full rounded px-2.5 py-1.5 text-left outline-none hover:bg-zinc-800 focus-visible:bg-zinc-800"
              onClick={() => {
                onAdd(kind)
                closeToButton()
              }}
            >
              <span className="block text-xs text-zinc-100">{label}</span>
              <span className="block text-[11px] leading-snug text-zinc-500">{help}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
