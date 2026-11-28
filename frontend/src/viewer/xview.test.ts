import { describe, expect, it } from 'vitest'
import { sampleNear, timeView } from './xview'

describe('sampleNear', () => {
  const view = timeView(Float64Array.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), [])

  it('finds the nearest sample to a place across the plot', () => {
    expect(sampleNear(view, null, 0.5)).toBe(5)
    expect(sampleNear(view, { min: 2, max: 4 }, 0.29)).toBe(3)
    expect(sampleNear(view, { min: 2, max: 4 }, 0.2)).toBe(2)
  })

  it('stays inside the data', () => {
    expect(sampleNear(view, null, 1)).toBe(10)
    expect(sampleNear(view, { min: -5, max: 5 }, 0)).toBe(0)
    expect(sampleNear(timeView(new Float64Array(0), []), null, 0.5)).toBe(-1)
  })
})
