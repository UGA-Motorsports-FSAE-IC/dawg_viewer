import { useEffect, useRef } from 'react'

const isMac = /mac/i.test(globalThis.navigator?.userAgent ?? '')
export const MOD_LABEL = isMac ? '⌘' : 'Ctrl'

export const SHORTCUTS: [keys: string, does: string][] = [
  [`${MOD_LABEL}+1 … ${MOD_LABEL}+7`, 'Live, Logs, Viewer, Sim, Car, Maintenance, Settings'],
  [`${MOD_LABEL}+O`, 'Open a log'],
  ['/', 'Filter channels, or logs on the Logs tab'],
  ['R', 'Viewer: reset zoom. Live: back to the newest data'],
  ['Esc', 'Clear a filter, unpin the cursor, close a menu'],
  ['?', 'This list'],
]

/**
 * A keypress as a name like "mod+o", "/" or "r", or '' when it belongs to
 * something else: typing in a field, an open dialog or menu, or another
 * modifier.
 */
export function shortcutKey(e: KeyboardEvent): string {
  if (e.defaultPrevented || e.repeat || e.altKey || e.isComposing) return ''
  if (document.querySelector('[role="dialog"], [role="menu"]')) return ''
  const mod = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey
  if (mod) return e.shiftKey ? '' : `mod+${e.key.toLowerCase()}`
  if (e.ctrlKey || e.metaKey) return ''
  const at = e.target as HTMLElement | null
  if (at?.closest?.('input, textarea, select, [contenteditable="true"]')) return ''
  return e.key.toLowerCase()
}

/** Runs `act` for each shortcut key while `on`; `act` returns true if it used the key. */
export function useShortcuts(act: (key: string) => boolean, on = true) {
  const latest = useRef(act)
  useEffect(() => {
    latest.current = act
  })
  useEffect(() => {
    if (!on) return
    const onKey = (e: KeyboardEvent) => {
      const key = shortcutKey(e)
      if (key && latest.current(key)) e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [on])
}

/** Puts the cursor in the filter box that is on screen, if there is one. */
export function focusFilter(): boolean {
  const boxes = document.querySelectorAll<HTMLInputElement>('input[data-filter]')
  const box = [...boxes].find((b) => b.offsetParent !== null)
  box?.focus()
  box?.select()
  return box !== undefined
}
