import { describe, expect, it } from 'vitest'
import type uPlot from 'uplot'
import { innerAxes, niceTicks } from './innerAxes'

describe('niceTicks', () => {
  it('picks round steps', () => {
    expect(niceTicks(0, 100, 5)).toEqual({ values: [0, 20, 40, 60, 80, 100], decimals: 0 })
    expect(niceTicks(13.1, 13.9, 4)).toEqual({ values: [13.2, 13.4, 13.6, 13.8], decimals: 1 })
  })

  it('handles negative ranges and small steps', () => {
    expect(niceTicks(-1, 1, 4).values).toEqual([-1, -0.5, 0, 0.5, 1])
    expect(niceTicks(0, 0.05, 5).decimals).toBe(2)
  })

  it('gives nothing for an empty range', () => {
    expect(niceTicks(5, 5).values).toEqual([])
    expect(niceTicks(NaN, 1).values).toEqual([])
  })
})

describe('innerAxes', () => {
  function draw(axes: { unit: string; color: string }[]) {
    const texts: { text: string; x: number; color: string }[] = []
    const ctx = {
      save() {},
      restore() {},
      fillRect() {},
      strokeText() {},
      fillText(text: string, x: number) {
        texts.push({ text, x, color: ctx.fillStyle })
      },
      fillStyle: '',
      strokeStyle: '',
      font: '',
      textAlign: '',
      textBaseline: '',
      lineWidth: 1,
      lineJoin: '',
    }
    const u = {
      ctx,
      bbox: { left: 100, top: 0, width: 800, height: 300 },
      scales: { V: { min: 12, max: 14 }, A: { min: 0, max: 50 } },
      valToPos: (v: number, unit: string) => (unit === 'V' ? 300 - (v - 12) * 150 : 300 - v * 6),
    } as unknown as uPlot
    ;(innerAxes(axes).hooks.draw as (u: uPlot) => void)(u)
    return texts
  }

  it('labels each extra unit in its colour, alternating sides', () => {
    const texts = draw([
      { unit: 'V', color: 'red' },
      { unit: 'A', color: 'blue' },
    ])
    const v = texts.filter((t) => t.color === 'red')
    const a = texts.filter((t) => t.color === 'blue')
    expect(v.map((t) => t.text)).toContain('V')
    expect(v.map((t) => t.text)).toContain('13.0')
    expect(a.map((t) => t.text)).toContain('A')
    expect(Math.max(...v.map((t) => t.x))).toBeLessThan(200)
    expect(Math.min(...a.map((t) => t.x))).toBeGreaterThan(800)
  })

  it('draws nothing without extra units', () => {
    expect(draw([])).toEqual([])
  })
})
