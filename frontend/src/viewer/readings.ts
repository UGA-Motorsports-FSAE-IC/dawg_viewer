import type { ChannelMeta } from '../../bindings/dawg_viewer/internal/config/models'
import type { Channel } from '../data/session'
import { seenRange, type ChannelReadings } from '../data/readings'
import type { ViewSync } from '../plot/sync'
import type { XView } from './xview'

/**
 * Channel-list readings for the Viewer: each channel's value at the cursor
 * (the first overlaid lap when overlaying) and the min–max over the visible
 * range of that lap or of the whole log. Limits come from the channel config,
 * matched by channel name.
 */
export function viewerReadings(
  channel: (id: string) => Channel | undefined,
  view: XView,
  sync: ViewSync,
  metas: () => Record<string, ChannelMeta | undefined> | undefined,
): ChannelReadings {
  let idx: number | null = null
  const cache = new Map<string, readonly [number, number] | null>()

  return {
    subscribe(fn) {
      const offCursor = sync.onCursor((i) => {
        idx = i
        fn()
      })
      const offRange = sync.onRange(() => {
        cache.clear()
        fn()
      })
      // A pinned cursor survives a switch between time and distance view, but
      // this source starts without an index: ask for the pinned one again.
      sync.refreshPin()
      return () => {
        offCursor()
        offRange()
      }
    },
    value(id) {
      const ch = channel(id)
      if (!ch || idx == null) return undefined
      const s = view.samplesAt(idx)[0] ?? -1
      return s >= 0 && s < ch.data.length ? ch.data[s] : undefined
    },
    seen(id) {
      if (cache.has(id)) return cache.get(id)!
      const ch = channel(id)
      const first = view.visible(sync.range())[0]
      const out =
        ch && first ? seenRange(ch.data, [{ start: first.start, end: first.end + 1 }]) : null
      cache.set(id, out)
      return out
    },
    limits: (id) => {
      const ch = channel(id)
      return ch ? metas()?.[ch.name] : undefined
    },
    format: (id, v) => (Number.isFinite(v) ? v.toFixed(channel(id)?.precision ?? 2) : '–'),
  }
}
