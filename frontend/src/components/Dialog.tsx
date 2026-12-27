import { useEffect, type ReactNode } from 'react'

interface OverlayProps {
  label: string
  onClose: () => void
  /** Off for editors, where a stray Escape would lose unsaved work. */
  closeOnEscape?: boolean
  className: string
  children: ReactNode
}

/** A dialog box over the dimmed app. Clicking outside it closes it. */
export function Overlay({
  label,
  onClose,
  closeOnEscape = true,
  className,
  children,
}: OverlayProps) {
  useEffect(() => {
    if (!closeOnEscape) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [closeOnEscape, onClose])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className={`rounded-lg border border-zinc-700 bg-zinc-950 shadow-2xl ${className}`}
      >
        {children}
      </div>
    </div>
  )
}

/** An overlay with a title bar; the children fill the rest and scroll themselves. */
export function Dialog({
  title,
  width,
  children,
  ...overlay
}: Omit<OverlayProps, 'className'> & { title: ReactNode; width: string }) {
  return (
    <Overlay {...overlay} className={`flex max-h-[calc(100vh-3rem)] w-full flex-col ${width}`}>
      <header className="flex items-center gap-3 border-b border-zinc-800 px-4 py-2">
        {title}
        <button
          type="button"
          aria-label="Close"
          className="ml-auto text-zinc-500 hover:text-zinc-200"
          onClick={overlay.onClose}
        >
          ✕
        </button>
      </header>
      {children}
    </Overlay>
  )
}
