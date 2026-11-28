import { describe, expect, it } from 'vitest'
import { seenRange, withRaw, type ChannelReadings } from './readings'

describe('seenRange', () => {
  const data = Float64Array.from([5, 1, 9, NaN, 3, 7])

  it('finds the min and max over the given ranges', () => {
    expect(seenRange(data, [{ start: 0, end: 3 }])).toEqual([1, 9])
    expect(seenRange(data, [{ start: 4, end: 6 }])).toEqual([3, 7])
  })

  it('skips missing values and clamps ranges to the data', () => {
    expect(seenRange(data, [{ start: 3, end: 100 }])).toEqual([3, 7])
  })

  it('is null for empty ranges or only missing values', () => {
    expect(seenRange(data, [])).toBeNull()
    expect(seenRange(data, [{ start: 2, end: 2 }])).toBeNull()
    expect(seenRange(data, [{ start: 3, end: 4 }])).toBeNull()
  })

  it('reads no more than about the cap on long ranges', () => {
    const long = Float64Array.from({ length: 100_000 }, (_, i) => i)
    let reads = 0
    const counting = new Proxy(long, {
      get(target, key) {
        if (typeof key === 'string' && /^\d+$/.test(key)) reads++
        return Reflect.get(target, key)
      },
    })
    const [lo, hi] = seenRange(counting, [{ start: 0, end: long.length }], 1000)!
    expect(reads).toBeLessThanOrEqual(1000)
    expect(lo).toBe(0)
    expect(hi).toBeGreaterThan(99_800)
  })
})

describe('withRaw', () => {
  const inner: ChannelReadings = {
    subscribe: () => () => {},
    value: (id) => (id === 'TPS' ? 50 : 90),
    seen: () => [0, 100],
    limits: () => ({ warnMax: 95 }),
    format: (_id, v) => `${v.toFixed(1)}%`,
  }
  // TPS raw = 512 + value × 30.88.
  const inv = Object.assign((v: number) => 512 + v * 30.88, { rising: true })
  const raw = withRaw(
    inner,
    (id) => (id === 'TPS' ? inv : null),
    () => () => {},
    (v) => v.toFixed(0),
  )

  it('shows the raw channel as its reading, with limits in raw units', () => {
    expect(raw.value('TPS')).toBeCloseTo(2056)
    expect(raw.seen('TPS')).toEqual([512, 3600])
    expect(raw.limits('TPS')?.warnMax).toBeCloseTo(512 + 95 * 30.88)
    expect(raw.format('TPS', 2056.3)).toBe('2056')
  })

  it('leaves other channels as they are', () => {
    expect(raw.value('CLT1')).toBe(90)
    expect(raw.limits('CLT1')).toEqual({ warnMax: 95 })
    expect(raw.format('CLT1', 90)).toBe('90.0%')
  })

  it('orders the seen range for a falling calibration', () => {
    const falling = withRaw(
      inner,
      () => Object.assign((v: number) => 1000 - v, { rising: false }),
      () => () => {},
      String,
    )
    expect(falling.seen('X')).toEqual([900, 1000])
  })

  it('subscribes to both the data and the raw switches', () => {
    const offs = { a: 0, b: 0 }
    const r = withRaw(
      { ...inner, subscribe: () => () => offs.a++ },
      () => null,
      () => () => offs.b++,
      String,
    )
    r.subscribe(() => {})()
    expect(offs).toEqual({ a: 1, b: 1 })
  })
})
