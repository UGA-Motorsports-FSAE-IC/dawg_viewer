import { validFix, type Beacon } from './track'

const M_PER_DEG = 111320

/** Metres between a fix and a point, flat-earth (fine over a track). */
export function metresTo(la: number, lo: number, p: Beacon): number {
  const kx = Math.cos((p.lat * Math.PI) / 180) * M_PER_DEG
  return Math.hypot((lo - p.lon) * kx, (la - p.lat) * M_PER_DEG)
}

/** Index of the fix in [start, end] closest to p (the earliest on a tie), or -1 when none comes within `radius` metres. */
export function closestFix(
  lat: ArrayLike<number>,
  lon: ArrayLike<number>,
  start: number,
  end: number,
  p: Beacon,
  radius: number,
): number {
  let best = -1
  let bestD = radius
  for (let i = Math.max(0, start); i <= end && i < lat.length; i++) {
    if (!validFix(lat[i], lon[i])) continue
    const d = metresTo(lat[i], lon[i], p)
    // Ties keep the earliest fix: the first time the lap gets there.
    if (best < 0 ? d <= bestD : d < bestD) {
      bestD = d
      best = i
    }
  }
  return best
}

export interface LapSpan {
  start: number
  end: number
  t0: number
  t1: number
}

/**
 * Sector times of one lap: from the lap start to the first split, between
 * splits, and from the last split to the lap end. A split is passed where the
 * lap comes closest to it within `radius` metres. A sector whose split the
 * lap never reached, or passed out of order, is NaN.
 */
export function lapSectorTimes(
  time: ArrayLike<number>,
  lat: ArrayLike<number>,
  lon: ArrayLike<number>,
  lap: LapSpan,
  splits: readonly Beacon[],
  radius: number,
): number[] {
  return sectorDurations(lapSectorBounds(time, lat, lon, lap, splits, radius).times)
}

/**
 * Where a lap's sectors start and end: sample indices and times, from the lap
 * start through each split to the lap end. A split the lap never reached is
 * -1 / NaN.
 */
export function lapSectorBounds(
  time: ArrayLike<number>,
  lat: ArrayLike<number>,
  lon: ArrayLike<number>,
  lap: LapSpan,
  splits: readonly Beacon[],
  radius: number,
): { index: number[]; times: number[] } {
  const index = [lap.start]
  const times = [lap.t0]
  for (const p of splits) {
    const i = closestFix(lat, lon, lap.start, lap.end, p, radius)
    index.push(i)
    times.push(i < 0 ? NaN : time[i])
  }
  index.push(lap.end)
  times.push(lap.t1)
  return { index, times }
}

/** Durations between consecutive boundary times; NaN where a boundary is missing or out of order. */
export function sectorDurations(at: readonly number[]): number[] {
  const out: number[] = []
  for (let k = 1; k < at.length; k++) {
    const d = at[k] - at[k - 1]
    out.push(Number.isFinite(d) && d > 0 ? d : NaN)
  }
  return out
}

/** The best time in each sector across laps (NaN where no lap has one). */
export function bestSectors(perLap: readonly (readonly number[])[], count: number): number[] {
  return Array.from({ length: count }, (_, k) => {
    let best = NaN
    for (const lap of perLap) {
      const v = lap[k]
      if (Number.isFinite(v) && !(v >= best)) best = v
    }
    return best
  })
}

/** Sum of the best sectors: the lap you'd get from putting them together. NaN unless every sector has one. */
export function theoreticalBest(best: readonly number[]): number {
  return best.length && best.every(Number.isFinite) ? best.reduce((a, b) => a + b, 0) : NaN
}

/**
 * Puts split points in the order a lap passes them, so S1, S2… follow the
 * track whatever order they were added in. Points the lap doesn't pass go last.
 */
export function orderSplits(
  lat: ArrayLike<number>,
  lon: ArrayLike<number>,
  lap: { start: number; end: number },
  splits: readonly Beacon[],
  radius: number,
): Beacon[] {
  return splits
    .map((p) => ({ p, i: closestFix(lat, lon, lap.start, lap.end, p, radius) }))
    .sort((a, b) => (a.i < 0 ? Infinity : a.i) - (b.i < 0 ? Infinity : b.i))
    .map((x) => x.p)
}

export const sectorName = (k: number) => `S${k + 1}`
