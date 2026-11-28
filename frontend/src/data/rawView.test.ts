import { describe, expect, it } from 'vitest'
import type { Calibration } from '../../bindings/dawg_viewer/internal/config/models'
import { applyCal } from './calibration'
import {
  cachedRawColumn,
  formatRaw,
  rawColumn,
  rawColumnInto,
  rawInverter,
  rawLimits,
} from './rawView'

const cal = (c: Partial<Calibration>) => c as Calibration

describe('rawInverter', () => {
  it('reverses a linear calibration exactly', () => {
    const c = cal({ type: 'linear', mult: 0.5, div: 1, add: -10 })
    const inv = rawInverter(c)!
    expect(inv(applyCal(300, c))).toBeCloseTo(300, 9)
  })

  it('reverses a throttle table (ADC closed → 0 %, open → 100 %)', () => {
    const c = cal({
      type: 'table',
      points: [
        [512, 0],
        [3600, 100],
      ],
    })
    const inv = rawInverter(c)!
    expect(inv(0)).toBeCloseTo(512, 6)
    expect(inv(50)).toBeCloseTo(2056, 6)
    expect(inv(100)).toBeCloseTo(3600, 6)
  })

  it('reverses a falling curve', () => {
    const c = cal({ type: 'poly', coeffs: [100, -0.02] })
    const inv = rawInverter(c)!
    expect(inv(applyCal(1234, c))).toBeCloseTo(1234, 3)
  })

  it('gives NaN for values the calibration never reaches', () => {
    const c = cal({
      type: 'table',
      points: [
        [512, 0],
        [3600, 100],
      ],
    })
    expect(rawInverter(c)!(1e9)).toBeNaN()
  })

  it('refuses a calibration that turns back on itself', () => {
    expect(rawInverter(cal({ type: 'poly', coeffs: [0, -1, 0.0005] }))).toBeNull()
  })

  it('has nothing to reverse without a calibration', () => {
    expect(rawInverter(undefined)).toBeNull()
  })

  it('reuses the inverter for the same calibration', () => {
    const c = cal({ type: 'poly', coeffs: [1, 2] })
    expect(rawInverter(c)).toBe(rawInverter(c))
  })
})

describe('rawColumn and formatRaw', () => {
  it('maps a column', () => {
    const inv = rawInverter(cal({ type: 'linear', mult: 2, div: 1, add: 0 }))!
    expect([...rawColumn([2, 4], inv)]).toEqual([1, 2])
  })

  it('computes a log column once per calibration', () => {
    const inv = rawInverter(cal({ type: 'linear', mult: 2, div: 1, add: 0 }))!
    const data = new Float64Array([2, 4])
    expect(cachedRawColumn(data, inv)).toBe(cachedRawColumn(data, inv))
    expect([...cachedRawColumn(data, inv)]).toEqual([1, 2])
  })

  it('maps into a reused buffer', () => {
    const inv = rawInverter(cal({ type: 'linear', mult: 2, div: 1, add: 0 }))!
    const buf = new Float64Array(8)
    const out = rawColumnInto([2, 4, 6], inv, buf)
    expect([...out]).toEqual([1, 2, 3])
    expect(out.buffer).toBe(buf.buffer)
  })

  it('formats counts whole and small values with decimals', () => {
    expect(formatRaw(2056.4)).toBe('2056')
    expect(formatRaw(3.14159)).toBe('3.14')
    expect(formatRaw(NaN)).toBe('–')
  })
})

describe('rawLimits', () => {
  it('moves limits into raw units', () => {
    const inv = rawInverter(cal({ type: 'linear', mult: 0.1, div: 1, add: 0 }))!
    expect(rawLimits({ warnMax: 100, critMax: 108 }, inv)).toEqual({
      warnMin: null,
      warnMax: 1000,
      critMin: null,
      critMax: 1080,
    })
  })

  it('swaps low and high when raw falls as the value rises', () => {
    const inv = rawInverter(cal({ type: 'linear', mult: -0.1, div: 1, add: 400 }))!
    expect(rawLimits({ warnMax: 100, critMax: 108 }, inv)).toEqual({
      warnMin: 3000,
      warnMax: null,
      critMin: 2920,
      critMax: null,
    })
  })

  it('drops a limit the calibration never reaches', () => {
    const inv = rawInverter(
      cal({
        type: 'table',
        points: [
          [512, 0],
          [3600, 100],
        ],
      }),
    )!
    expect(rawLimits({ warnMax: 500 }, inv)?.warnMax).toBeNull()
  })
})
