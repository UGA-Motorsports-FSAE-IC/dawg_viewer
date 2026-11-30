import { bestSectors, sectorDurations, sectorName } from '../analysis/sectors'
import type { LiveLaps } from './laps'

export interface LiveSectors {
  /** Sectors per lap: splits + 1. */
  count: number
  /** Sector times of each completed lap, oldest first. */
  perLap: number[][]
  best: number[]
  /** Sector times of the fastest completed lap. */
  bestLap: number[] | null
  /** Where the lap in progress started and the splits it has passed so far. */
  current: { start: number; passed: number[] } | null
}

/** Boundary times of the lap from t0 to t1: t0, the first pass of each split in between (NaN if none), t1. */
function bounds(t0: number, t1: number, splits: LiveLaps['splits'], n: number): number[] {
  const at = [t0]
  for (let k = 0; k < n; k++)
    at.push(splits.find((s) => s.k === k && s.t > t0 && s.t < t1)?.t ?? NaN)
  at.push(t1)
  return at
}

export function liveSectors(laps: LiveLaps, splitCount: number): LiveSectors {
  const count = splitCount + 1
  const { crossings, splits } = laps
  const perLap: number[][] = []
  let bestIdx = -1
  for (let i = 1; i < crossings.length; i++) {
    perLap.push(sectorDurations(bounds(crossings[i - 1], crossings[i], splits, splitCount)))
    const time = crossings[i] - crossings[i - 1]
    if (bestIdx < 0 || time < crossings[bestIdx + 1] - crossings[bestIdx]) bestIdx = i - 1
  }
  const start = crossings[crossings.length - 1]
  let current: LiveSectors['current'] = null
  if (start !== undefined) {
    // Splits passed in order since the lap started.
    const passed: number[] = []
    for (let k = 0; k < splitCount; k++) {
      const t = splits.find((s) => s.k === k && s.t > start)?.t
      if (t === undefined || (passed.length && t <= passed[passed.length - 1])) break
      passed.push(t)
    }
    current = { start, passed }
  }
  return {
    count,
    perLap,
    best: bestSectors(perLap, count),
    bestLap: bestIdx >= 0 ? perLap[bestIdx] : null,
    current,
  }
}

/**
 * The lap in progress against the fastest lap, at the last split passed:
 * negative is ahead. Null before the first split or without a full best lap.
 */
export function gapToBest(s: LiveSectors): { delta: number; at: string } | null {
  const cur = s.current
  if (!cur || !s.bestLap || cur.passed.length === 0) return null
  const m = cur.passed.length
  let best = 0
  for (let k = 0; k < m; k++) best += s.bestLap[k]
  const delta = cur.passed[m - 1] - cur.start - best
  return Number.isFinite(delta) ? { delta, at: sectorName(m - 1) } : null
}
