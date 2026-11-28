import { describe, expect, it } from 'vitest'
import { evaluate, type MathDef } from './math'
import { percentExpr, upsertPercent } from './percentRange'

const run = (name: string, min: number, max: number, data: number[]) => {
  const col = Float64Array.from(data)
  return [
    ...evaluate(percentExpr(name, min, max)!, {
      n: col.length,
      time: col,
      get: (n) => (n === name ? col : undefined),
    }),
  ].map((v) => v + 0) // -0 reads as 0
}

describe('percentExpr', () => {
  it('maps min to 0 and max to 100 and keeps going outside them', () => {
    expect(run('TPS1', 600, 3600, [600, 2100, 3600, 3900])).toEqual([0, 50, 100, 110])
  })

  it('works for a sensor that reads backwards, negative values and odd names', () => {
    expect(run('Pedal Pos', 10, -10, [10, 0, -10])).toEqual([0, 50, 100])
    expect(run('a]b', -5, 5, [-5, 5])).toEqual([0, 100])
  })

  it('refuses ends that are equal or not numbers', () => {
    expect(percentExpr('TPS1', 5, 5)).toBeNull()
    expect(percentExpr('TPS1', NaN, 5)).toBeNull()
    expect(percentExpr('TPS1', 0, Infinity)).toBeNull()
  })
})

describe('upsertPercent', () => {
  const source = { name: 'TPS1' }
  const none = () => false
  const make = (
    defs: MathDef[],
    min: number,
    max: number,
    taken = none as (n: string) => boolean,
  ) => upsertPercent(defs, source, min, max, taken, () => 'new')

  it('adds a channel in percent', () => {
    const r = make([], 0, 10)
    expect(r).toMatchObject({ name: 'TPS1 %', replaced: false })
    expect('defs' in r && r.defs).toEqual([
      { id: 'new', name: 'TPS1 %', expr: percentExpr('TPS1', 0, 10), unit: '%', precision: 1 },
    ])
  })

  it('replaces the range it made before, keeping its id', () => {
    const first = make([], 0, 10)
    if (!('defs' in first)) throw new Error(first.error)
    const again = upsertPercent(
      first.defs,
      source,
      2,
      12,
      () => true,
      () => 'other',
    )
    expect('defs' in again && again.defs).toEqual([
      { ...first.defs[0], expr: percentExpr('TPS1', 2, 12) },
    ])
    expect(again).toMatchObject({ replaced: true })
  })

  it("leaves alone a log channel or someone's own math channel of that name", () => {
    expect(make([], 0, 10, (n) => n === 'TPS1 %')).toHaveProperty('error')
    const own = { id: 'x', name: 'TPS1 %', expr: 'TPS1 * 2', unit: '', precision: 0 }
    expect(make([own], 0, 10)).toHaveProperty('error')
  })
})
