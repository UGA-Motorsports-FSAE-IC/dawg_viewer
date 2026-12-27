import { describe, expect, it } from 'vitest'
import type { Beacon } from './track'
import {
  bestSectors,
  closestFix,
  lapSectorBounds,
  metresTo,
  orderSplits,
  sectorDurations,
  theoreticalBest,
} from './sectors'

// A straight run north along a meridian, one fix a second, ~11 m apart.
const N = 40
const time = Float64Array.from({ length: N }, (_, i) => i)
const lat = Float64Array.from({ length: N }, (_, i) => 40 + i * 0.0001)
const lon = new Float64Array(N).fill(-75)
const at = (i: number) => ({ lat: 40 + i * 0.0001, lon: -75 })
const sectorTimes = (splits: Beacon[]) =>
  sectorDurations(lapSectorBounds(time, lat, lon, lap, splits, 15).times)
const lap = { start: 0, end: N - 1, t0: 0, t1: N - 1 }

describe('closestFix', () => {
  it('finds the nearest fix within the gate', () => {
    expect(closestFix(lat, lon, 0, N - 1, at(12), 15)).toBe(12)
    expect(closestFix(lat, lon, 0, N - 1, { lat: 40.00121, lon: -75 }, 15)).toBe(12)
  })

  it('gives -1 when nothing comes within the gate', () => {
    expect(closestFix(lat, lon, 0, N - 1, { lat: 41, lon: -75 }, 15)).toBe(-1)
    expect(closestFix(lat, lon, 20, N - 1, at(5), 15)).toBe(-1)
  })

  it('measures metres', () => {
    expect(metresTo(40, -75, { lat: 40.0001, lon: -75 })).toBeCloseTo(11.13, 1)
  })
})

describe('sector times', () => {
  it('splits a lap at each point', () => {
    expect(sectorTimes([at(10), at(25)])).toEqual([10, 15, 14])
  })

  it('gives where each sector starts and ends', () => {
    const b = lapSectorBounds(time, lat, lon, lap, [at(10), { lat: 41, lon: -75 }], 15)
    expect(b.index).toEqual([0, 10, -1, 39])
    expect(b.times.slice(0, 2)).toEqual([0, 10])
    expect(b.times[2]).toBeNaN()
  })

  it('is one sector without splits', () => {
    expect(sectorTimes([])).toEqual([39])
  })

  it('marks sectors around a split the lap missed', () => {
    const t = sectorTimes([at(10), { lat: 41, lon: -75 }])
    expect(t[0]).toBe(10)
    expect(t[1]).toBeNaN()
    expect(t[2]).toBeNaN()
  })

  it('marks splits passed out of order', () => {
    expect(sectorDurations([0, 20, 10, 30])).toEqual([20, NaN, 20])
  })
})

describe('bestSectors and theoreticalBest', () => {
  const laps = [
    [10, 15, 14],
    [9.5, 16, NaN],
    [10.2, 14.8, 14.5],
  ]
  it('takes the best of each sector', () => {
    expect(bestSectors(laps, 3)).toEqual([9.5, 14.8, 14])
  })

  it('adds them up', () => {
    expect(theoreticalBest([9.5, 14.8, 14])).toBeCloseTo(38.3)
  })

  it('has no theoretical best while a sector has no time', () => {
    expect(theoreticalBest([9.5, NaN])).toBeNaN()
    expect(theoreticalBest([])).toBeNaN()
    expect(bestSectors([], 2).every(Number.isNaN)).toBe(true)
  })
})

describe('orderSplits', () => {
  it('orders splits the way the lap passes them', () => {
    expect(orderSplits(lat, lon, lap, [at(30), at(5), at(18)], 15)).toEqual([at(5), at(18), at(30)])
  })

  it('puts splits the lap never passes last', () => {
    const far = { lat: 41, lon: -75 }
    expect(orderSplits(lat, lon, lap, [far, at(5)], 15)).toEqual([at(5), far])
  })
})
