import { describe, expect, it } from 'vitest'
import type { Lap } from '../analysis/track'
import { fastestLap, lapAt, sectorAt, sectorModel } from './sectorModel'

// A loop driven three times along a north-south line and back, 1 fix/s.
// Each lap goes out 20 fixes and back 20 fixes; lap 2 is slower out.
const lat: number[] = []
const time: number[] = []
let t = 0
const laps: Lap[] = []
const lapAtSpeed = (n: number, slowOut: number) => {
  const start = lat.length
  const t0 = t
  for (let i = 0; i < 20; i++) {
    lat.push(40 + i * 0.0001)
    time.push(t)
    t += i < 10 ? slowOut : 1
  }
  for (let i = 20; i > 0; i--) {
    lat.push(40 + i * 0.0001)
    time.push(t)
    t += 1
  }
  laps.push({
    key: `L${n}`,
    label: String(n),
    kind: 'lap',
    number: n,
    start,
    end: lat.length - 1,
    t0,
    t1: t,
    time: t - t0,
    distance: 0,
  })
}
lapAtSpeed(1, 1)
lapAtSpeed(2, 1.5)
lapAtSpeed(3, 1)
const lon = lat.map(() => -75)
const distance = Float64Array.from(lat, (_, i) => (i % 40) * 11)
// Split at the far end of the out leg.
const splits = [{ lat: 40 + 19 * 0.0001, lon: -75 }]
const base = { time, lat, lon, distance, laps, splits, radius: 15 }

describe('sectorModel', () => {
  it('compares each sector of a lap with the ref lap', () => {
    const m = sectorModel({ ...base, main: laps[1], ref: laps[0], mode: 'time' })
    expect(m.rows.map((r) => r.name)).toEqual(['S1', 'S2'])
    expect(m.rows[0].time).toBeCloseTo(24)
    expect(m.rows[0].refTime).toBeCloseTo(19)
    expect(m.rows[0].delta).toBeCloseTo(5)
    expect(m.rows[1].delta).toBeCloseTo(0)
  })

  it('zooms to the main lap in time, or along the ref lap when overlaid', () => {
    const timeView = sectorModel({ ...base, main: laps[1], ref: laps[0], mode: 'time' })
    expect(timeView.rows[0].zoom).toEqual({ min: laps[1].t0, max: laps[1].t0 + 24 })
    const overlaid = sectorModel({ ...base, main: laps[1], ref: laps[0], mode: 'distance' })
    expect(overlaid.rows[0].zoom).toEqual({ min: 0, max: 19 * 11 })
  })

  it('gives the best sectors and the theoretical best', () => {
    const m = sectorModel({ ...base, main: laps[1], ref: laps[0], mode: 'time' })
    expect(m.best).toEqual([19, 21])
    expect(m.theoretical).toBe(40)
    expect(m.laps).toHaveLength(3)
  })

  it('works without a ref lap', () => {
    const m = sectorModel({ ...base, main: laps[0], ref: null, mode: 'time' })
    expect(m.rows[0].refTime).toBeNaN()
    expect(m.rows[0].time).toBeCloseTo(19)
  })
})

describe('helpers', () => {
  it('finds the fastest lap, the lap at a time and the sector at x', () => {
    expect(fastestLap(laps)?.key).toBe('L1')
    expect(lapAt(laps, laps[1].t0 + 1)?.key).toBe('L2')
    const m = sectorModel({ ...base, main: laps[0], ref: null, mode: 'time' })
    expect(sectorAt(m.rows, 5)).toBe(0)
    expect(sectorAt(m.rows, 30)).toBe(1)
    expect(sectorAt(m.rows, 1e6)).toBe(-1)
  })
})
