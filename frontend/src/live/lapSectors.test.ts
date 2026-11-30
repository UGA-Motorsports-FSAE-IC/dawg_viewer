import { describe, expect, it } from 'vitest'
import { gapToBest, liveSectors } from './lapSectors'

// Laps start at 0, 40 and 78; one split, passed at 15, 54 and 92.
const laps = {
  crossings: [0, 40, 78],
  lastLap: 38,
  bestLap: 38,
  splits: [
    { t: 15, k: 0 },
    { t: 54, k: 0 },
    { t: 92, k: 0 },
  ],
}

describe('liveSectors', () => {
  it('times the sectors of each completed lap', () => {
    const s = liveSectors(laps, 1)
    expect(s.count).toBe(2)
    expect(s.perLap).toEqual([
      [15, 25],
      [14, 24],
    ])
    expect(s.best).toEqual([14, 24])
    expect(s.bestLap).toEqual([14, 24])
  })

  it('follows the lap in progress', () => {
    expect(liveSectors(laps, 1).current).toEqual({ start: 78, passed: [92] })
  })

  it('marks a sector whose split was missed', () => {
    const s = liveSectors({ ...laps, splits: [{ t: 15, k: 0 }] }, 1)
    expect(s.perLap[1].every(Number.isNaN)).toBe(true)
    expect(s.current?.passed).toEqual([])
  })

  it('has nothing before the first crossing', () => {
    const s = liveSectors({ crossings: [], lastLap: NaN, bestLap: NaN, splits: [] }, 2)
    expect(s.perLap).toEqual([])
    expect(s.current).toBeNull()
    expect(s.bestLap).toBeNull()
  })
})

describe('gapToBest', () => {
  it('compares the lap in progress with the best lap at the last split', () => {
    expect(gapToBest(liveSectors(laps, 1))).toEqual({ delta: 0, at: 'S1' })
    const slower = { ...laps, splits: [...laps.splits.slice(0, 2), { t: 93.5, k: 0 }] }
    expect(gapToBest(liveSectors(slower, 1))?.delta).toBeCloseTo(1.5)
  })

  it('has no gap before the first split of the lap', () => {
    expect(gapToBest(liveSectors({ ...laps, splits: laps.splits.slice(0, 2) }, 1))).toBeNull()
  })
})
