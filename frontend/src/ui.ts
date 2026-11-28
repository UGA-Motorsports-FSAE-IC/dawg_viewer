export const toolbarButton =
  'rounded border border-zinc-700 px-2.5 py-1 text-xs text-zinc-200 hover:bg-zinc-800 disabled:text-zinc-600 disabled:hover:bg-transparent'

export const toolbarButtonActive =
  'rounded border border-red-500 bg-red-500/15 px-2.5 py-1 text-xs text-zinc-100'

/** Text colour for a value at each limit level, shared by the channel list and the live top strip. */
export const levelText = {
  ok: 'text-zinc-300',
  warn: 'text-amber-300',
  crit: 'text-red-400',
} as const

/** Words a screen reader hears for a level; colour alone is not enough. */
export const levelWords = { ok: '', warn: 'warning', crit: 'critical' } as const
