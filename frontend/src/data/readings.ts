import { rawLimits, type RawFn } from './rawView'
import type { Limits } from './limits'

/**
 * What the channel list shows beside each channel: a value, the min–max of
 * what is on screen, and the channel's limits. Live reads the newest sample;
 * the Viewer reads the sample under the cursor.
 */
export interface ChannelReadings {
  /** Calls fn when values may have changed (data arrived, cursor or view moved). */
  subscribe(fn: () => void): () => void
  value(id: string): number | undefined
  /** Lowest and highest value in the visible range, or null if none. */
  seen(id: string): readonly [number, number] | null
  limits(id: string): Limits | undefined
  format(id: string, v: number): string
}

/** Most samples looked at per channel when finding the visible min–max. */
export const SEEN_SAMPLE_CAP = 4000

/**
 * Min and max of `data` over the given index ranges ([start, end), end
 * exclusive), reading at most about `cap` samples in total. Striding can skip
 * a one-sample spike; that is acceptable for an overview bar.
 */
export function seenRange(
  data: ArrayLike<number>,
  ranges: readonly { start: number; end: number }[],
  cap = SEEN_SAMPLE_CAP,
): [number, number] | null {
  let total = 0
  for (const r of ranges) total += Math.max(0, r.end - r.start)
  if (total === 0) return null
  const step = Math.max(1, Math.ceil(total / cap))
  let lo = Infinity
  let hi = -Infinity
  for (const r of ranges) {
    const end = Math.min(r.end, data.length)
    for (let i = Math.max(0, r.start); i < end; i += step) {
      const v = data[i]
      if (!Number.isFinite(v)) continue
      if (v < lo) lo = v
      if (v > hi) hi = v
    }
  }
  return lo <= hi ? [lo, hi] : null
}

/**
 * Readings with the channels that `rawFor` names shown as their raw reading:
 * value, seen range and limits run backwards through the calibration, so a
 * channel warns the same either way, and a raw format. `onChange` tells it when the
 * set of raw channels may have changed, so the list repaints.
 */
export function withRaw(
  inner: ChannelReadings,
  rawFor: (id: string) => RawFn | null,
  onChange: (fn: () => void) => () => void,
  formatRawValue: (v: number) => string,
): ChannelReadings {
  return {
    subscribe(fn) {
      const a = inner.subscribe(fn)
      const b = onChange(fn)
      return () => {
        a()
        b()
      }
    },
    value(id) {
      const v = inner.value(id)
      const inv = rawFor(id)
      return inv && v !== undefined ? inv(v) : v
    },
    seen(id) {
      const s = inner.seen(id)
      const inv = rawFor(id)
      if (!inv || !s) return s
      const a = inv(s[0])
      const b = inv(s[1])
      if (!Number.isFinite(a) || !Number.isFinite(b)) return null
      return a <= b ? [a, b] : [b, a]
    },
    limits: (id) => {
      const inv = rawFor(id)
      return inv ? rawLimits(inner.limits(id), inv) : inner.limits(id)
    },
    format: (id, v) => (rawFor(id) ? formatRawValue(v) : inner.format(id, v)),
  }
}
