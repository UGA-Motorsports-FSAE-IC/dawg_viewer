import type { ChannelMeta } from '../../bindings/dawg_viewer/internal/config/models'
import { lowerBound } from '../analysis/track'
import { seenRange, type ChannelReadings } from '../data/readings'
import { onLiveFrame, store } from './connection'
import { liveSync } from './follow'
import { formatValue } from './format'

/** How long a visible min–max stays valid before it is worked out again. */
const SEEN_TTL_MS = 250

/**
 * Channel-list readings for the Live tab: each channel's newest value and the
 * min–max of what the live plots currently show.
 */
export function liveReadings(
  metas: () => Record<string, ChannelMeta | undefined>,
): ChannelReadings {
  const cache = new Map<string, readonly [number, number] | null>()
  let cachedAt = -Infinity

  const visibleRows = (): { start: number; end: number } | null => {
    const t = store.times()
    if (t.length === 0) return null
    const r = liveSync.range()
    if (!r) return { start: 0, end: t.length }
    return { start: lowerBound(t, r.min), end: lowerBound(t, r.max + 1e-9) }
  }

  return {
    subscribe: (fn) => onLiveFrame(fn),
    value: (id) => store.latest(id),
    seen(id) {
      const now = performance.now()
      if (now - cachedAt > SEEN_TTL_MS) {
        cache.clear()
        cachedAt = now
      }
      if (cache.has(id)) return cache.get(id)!
      const col = store.column(id)
      const w = visibleRows()
      const out = col && w ? seenRange(col, [w]) : null
      cache.set(id, out)
      return out
    },
    limits: (id) => metas()[id],
    format: (id, v) => formatValue(v, metas()[id]),
  }
}
