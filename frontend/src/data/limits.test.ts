import { describe, expect, it } from 'vitest'
import {
  barFraction,
  barScale,
  barZones,
  levelOf,
  limitLines,
  limitsProblem,
  parseLimits,
  urgency,
  type Limits,
} from './limits'

const oilTemp: Limits = { warnMin: 60, warnMax: 105, critMax: 115 }

describe('levelOf', () => {
  it('reads the worst limit a value is past', () => {
    expect(levelOf(90, oilTemp)).toBe('ok')
    expect(levelOf(110, oilTemp)).toBe('warn')
    expect(levelOf(120, oilTemp)).toBe('crit')
    expect(levelOf(50, oilTemp)).toBe('warn')
  })

  it('treats a value exactly on a limit as inside it', () => {
    expect(levelOf(105, oilTemp)).toBe('ok')
    expect(levelOf(115, oilTemp)).toBe('warn')
  })

  it('is ok with no value, no limits, null limits or NaN', () => {
    expect(levelOf(undefined, oilTemp)).toBe('ok')
    expect(levelOf(200, undefined)).toBe('ok')
    expect(levelOf(200, { warnMax: null, critMax: null })).toBe('ok')
    expect(levelOf(NaN, oilTemp)).toBe('ok')
  })
})

describe('urgency', () => {
  it('orders critical before warning before ok', () => {
    const levels = ['ok', 'crit', 'warn', 'ok'] as const
    expect([...levels].sort((a, b) => urgency(a) - urgency(b))).toEqual([
      'crit',
      'warn',
      'ok',
      'ok',
    ])
  })
})

describe('barScale', () => {
  it('spans every limit and what is on screen, with padding', () => {
    const [lo, hi] = barScale(oilTemp, [80, 95])!
    expect(lo).toBeLessThan(60)
    expect(hi).toBeGreaterThan(115)
  })

  it('grows to include a value seen beyond the limits', () => {
    const [, hi] = barScale(oilTemp, [80, 130])!
    expect(hi).toBeGreaterThan(130)
  })

  it('uses only what is on screen when there are no limits', () => {
    const [lo, hi] = barScale(undefined, [10, 20])!
    expect(lo).toBeLessThan(10)
    expect(lo).toBeGreaterThan(9)
    expect(hi).toBeGreaterThan(20)
    expect(hi).toBeLessThan(21)
  })

  it('opens a flat range so the bar still has width', () => {
    const [lo, hi] = barScale(undefined, [0, 0])!
    expect(hi).toBeGreaterThan(lo)
  })

  it('is null with nothing to draw', () => {
    expect(barScale(undefined, null)).toBeNull()
    expect(barScale({}, [NaN, NaN])).toBeNull()
  })
})

describe('barZones', () => {
  it('splits the scale at each limit inside it', () => {
    expect(barZones(oilTemp, [40, 130])).toEqual([
      { from: 40, to: 60, level: 'warn' },
      { from: 60, to: 105, level: 'ok' },
      { from: 105, to: 115, level: 'warn' },
      { from: 115, to: 130, level: 'crit' },
    ])
  })

  it('is one ok zone without limits', () => {
    expect(barZones(undefined, [0, 10])).toEqual([{ from: 0, to: 10, level: 'ok' }])
  })

  it('merges neighbours with the same level and drops limits outside the scale', () => {
    expect(barZones({ warnMax: 50, critMax: 500 }, [0, 100])).toEqual([
      { from: 0, to: 50, level: 'ok' },
      { from: 50, to: 100, level: 'warn' },
    ])
  })
})

describe('barFraction', () => {
  it('places a value on the scale and clamps outside it', () => {
    expect(barFraction(5, [0, 10])).toBe(0.5)
    expect(barFraction(-3, [0, 10])).toBe(0)
    expect(barFraction(30, [0, 10])).toBe(1)
    expect(barFraction(5, [3, 3])).toBe(0)
  })
})

describe('limitLines', () => {
  it('lists the limits inside the range with their level', () => {
    expect(limitLines(oilTemp, [50, 110])).toEqual([
      { value: 60, level: 'warn' },
      { value: 105, level: 'warn' },
    ])
  })

  it('is empty without limits', () => {
    expect(limitLines(undefined, [0, 10])).toEqual([])
  })
})

describe('limitsProblem', () => {
  it('accepts ordered, partial and empty limits', () => {
    expect(limitsProblem({ critMin: 1, warnMin: 2, warnMax: 8, critMax: 9 })).toBe('')
    expect(limitsProblem({ warnMax: 100, critMax: 108 })).toBe('')
    expect(limitsProblem({ critMin: 12 })).toBe('')
    expect(limitsProblem({})).toBe('')
  })

  it('rejects a critical limit inside its warning one', () => {
    expect(limitsProblem({ warnMax: 110, critMax: 100 })).toMatch(/critical high/)
    expect(limitsProblem({ critMin: 12.5, warnMin: 12 })).toMatch(/critical low/)
  })

  it('rejects low limits above high ones', () => {
    expect(limitsProblem({ warnMin: 90, warnMax: 80 })).toMatch(/low limits/)
    expect(limitsProblem({ critMin: 10, critMax: 5 })).toMatch(/low limits/)
  })

  it('rejects equal limits', () => {
    expect(limitsProblem({ warnMax: 100, critMax: 100 })).not.toBe('')
  })
})

describe('parseLimits', () => {
  const text = (t: Partial<Record<'critMin' | 'warnMin' | 'warnMax' | 'critMax', string>>) => ({
    critMin: '',
    warnMin: '',
    warnMax: '',
    critMax: '',
    ...t,
  })

  it('reads numbers and turns empty boxes into no limit', () => {
    expect(parseLimits(text({ warnMax: ' 100 ', critMax: '108,5' }))).toEqual({
      values: { critMin: null, warnMin: null, warnMax: 100, critMax: 108.5 },
      problem: '',
    })
  })

  it('reports text that is not a number', () => {
    expect(parseLimits(text({ warnMax: 'hot' })).problem).toMatch(/"hot" is not a number/)
  })

  it('reports limits in the wrong order', () => {
    expect(parseLimits(text({ warnMax: '110', critMax: '100' })).problem).toMatch(/critical high/)
  })
})
