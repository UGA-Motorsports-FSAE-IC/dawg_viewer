import { describe, expect, it } from 'vitest'
import type { GGEnvelope } from './gg'
import { axisEnds, ggStats, lateralAxis } from './ggStats'

const env: GGEnvelope = {
  points: [],
  area: 5.2,
  radius: 1.29,
  xMin: -1.6,
  xMax: 1.5,
  yMin: -1.4,
  yMax: 0.8,
  count: 1000,
}

describe('ggStats', () => {
  it('reads the envelope without a comparison', () => {
    expect(ggStats(env, null, 'x')).toEqual([
      { label: 'Envelope', value: '5.20 g²', delta: '', more: null },
      { label: 'Equal-area r', value: '1.29 g', delta: '', more: null },
      { label: 'Max lateral', value: '1.60 g', delta: '', more: null },
    ])
  })

  it('compares with another envelope', () => {
    const ref = {
      name: 'L3',
      area: 5.0,
      radius: 1.3,
      points: [
        [1.7, 0.2],
        [-1.2, -0.9],
      ] as [number, number][],
    }
    const s = ggStats(env, ref, 'x')
    expect(s[0]).toMatchObject({ delta: '+0.20', more: true })
    expect(s[1]).toMatchObject({ delta: '−0.01', more: false })
    expect(s[2]).toMatchObject({ delta: '−0.10', more: false })
  })

  it('takes sideways grip from y when y is the lateral channel', () => {
    expect(ggStats(env, null, 'y')[2].value).toBe('1.40 g')
  })
})

describe('lateralAxis and axisEnds', () => {
  it('finds the sideways axis', () => {
    expect(lateralAxis('Lat G (+left −right)', 'Long G')).toBe('x')
    expect(lateralAxis('AccelX', 'AccelY')).toBe('y')
    expect(lateralAxis('Foo', 'Bar')).toBe('x')
  })

  it('reads axis directions from a channel name', () => {
    expect(axisEnds('Long G (+accel −brake) · filtered')).toEqual(['+accel', '−brake'])
    expect(axisEnds('AccelY (+left -right)')).toEqual(['+left', '−right'])
    expect(axisEnds('AccelX')).toBeNull()
  })
})
