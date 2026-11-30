import {
  bestSectors,
  lapSectorBounds,
  sectorDurations,
  sectorName,
  theoreticalBest,
} from '../analysis/sectors'
import type { Beacon, Lap } from '../analysis/track'

export interface SectorRow {
  name: string
  /** Where the sector starts and ends along the lap, in metres (when distance is known). */
  span: [number, number] | null
  time: number
  refTime: number
  /** time − refTime: negative is a gain. */
  delta: number
  /** The range to zoom to, in the view's x units. */
  zoom: { min: number; max: number } | null
}

export interface SectorModel {
  main: Lap
  ref: Lap | null
  rows: SectorRow[]
  /** Sector times of every timed lap, for the table. */
  laps: { lap: Lap; times: number[] }[]
  best: number[]
  theoretical: number
}

export interface SectorInput {
  time: ArrayLike<number>
  lat: ArrayLike<number>
  lon: ArrayLike<number>
  distance: ArrayLike<number> | null
  laps: Lap[]
  splits: readonly Beacon[]
  radius: number
  main: Lap
  ref: Lap | null
  /** 'distance' when laps are overlaid: x is metres along the ref lap. */
  mode: 'time' | 'distance'
}

export function sectorModel(input: SectorInput): SectorModel {
  const { time, lat, lon, distance, laps, splits, radius, main, ref, mode } = input
  const count = splits.length + 1
  const bounds = (lap: Lap) => lapSectorBounds(time, lat, lon, lap, splits, radius)
  const timed = laps.filter((l) => l.kind === 'lap')
  const perLap = timed.map((lap) => ({ lap, times: sectorDurations(bounds(lap).times) }))
  const best = bestSectors(
    perLap.map((l) => l.times),
    count,
  )
  const mb = bounds(main)
  const rb = ref ? bounds(ref) : null
  const mainTimes = sectorDurations(mb.times)
  const refTimes = rb ? sectorDurations(rb.times) : []
  const along = (lap: Lap, idx: number) =>
    distance && idx >= 0 ? distance[idx] - distance[lap.start] : NaN

  const rows = Array.from({ length: count }, (_, k): SectorRow => {
    const t = mainTimes[k]
    const r = refTimes[k] ?? NaN
    let zoom: SectorRow['zoom'] = null
    if (mode === 'distance' && rb && ref) {
      const a = along(ref, rb.index[k])
      const b = along(ref, rb.index[k + 1])
      if (Number.isFinite(a) && Number.isFinite(b) && b > a) zoom = { min: a, max: b }
    } else {
      const a = mb.times[k]
      const b = mb.times[k + 1]
      if (Number.isFinite(a) && Number.isFinite(b) && b > a) zoom = { min: a, max: b }
    }
    const a = along(main, mb.index[k])
    const b = along(main, mb.index[k + 1])
    return {
      name: sectorName(k),
      span: Number.isFinite(a) && Number.isFinite(b) ? [a, b] : null,
      time: t,
      refTime: r,
      delta: t - r,
      zoom,
    }
  })
  return { main, ref, rows, laps: perLap, best, theoretical: theoreticalBest(best) }
}

/** The fastest timed lap, the default to compare against. */
export function fastestLap(laps: Lap[]): Lap | null {
  let best: Lap | null = null
  for (const l of laps) if (l.kind === 'lap' && (!best || l.time < best.time)) best = l
  return best
}

/** The lap a time falls in. */
export const lapAt = (laps: Lap[], t: number) => laps.find((l) => t >= l.t0 && t < l.t1) ?? null

/** Which sector a point along the view's x falls in, from the rows' zoom ranges. */
export function sectorAt(rows: SectorRow[], x: number): number {
  return rows.findIndex((r) => r.zoom && x >= r.zoom.min && x < r.zoom.max)
}
