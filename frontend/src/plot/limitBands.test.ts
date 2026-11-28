import { describe, expect, it, vi } from 'vitest'
import type uPlot from 'uplot'
import { limitBands, type BandSeries } from './limitBands'

// A fake plot: scale 'C' maps 0..200 onto canvas y 200..0, plot box 10..110 wide.
function fakePlot(nSeries: number, hidden: number[] = []) {
  const ctx = {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    setLineDash: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
  }
  const u = {
    ctx,
    bbox: { left: 10, top: 0, width: 100, height: 200 },
    scales: { C: { min: 0, max: 200 } },
    series: [{}, ...Array.from({ length: nSeries }, (_, i) => ({ show: !hidden.includes(i + 1) }))],
    valToPos: (v: number) => 200 - v,
  }
  return { u: u as unknown as uPlot, ctx }
}

const draw = (series: BandSeries[], u: uPlot) =>
  (limitBands(series).hooks.drawAxes as (u: uPlot) => void)(u)

const temp = (limits?: BandSeries['limits']): BandSeries => ({
  unit: 'C',
  limits,
})

describe('limitBands', () => {
  it('shades past each limit and draws a line at it', () => {
    const { u, ctx } = fakePlot(1)
    draw([temp({ warnMax: 100, critMax: 150 })], u)
    // warn band 100..150 and crit band 150..200
    expect(ctx.fillRect).toHaveBeenCalledWith(10, 50, 100, 50)
    expect(ctx.fillRect).toHaveBeenCalledWith(10, 0, 100, 50)
    expect(ctx.fillRect).toHaveBeenCalledTimes(2)
    expect(ctx.stroke).toHaveBeenCalledTimes(2)
  })

  it('draws nothing for channels without limits', () => {
    const { u, ctx } = fakePlot(1)
    draw([temp()], u)
    expect(ctx.fillRect).not.toHaveBeenCalled()
    expect(ctx.stroke).not.toHaveBeenCalled()
  })

  it('draws overlaid laps of one channel once', () => {
    const { u, ctx } = fakePlot(2)
    draw([temp({ warnMax: 100 }), temp({ warnMax: 100 })], u)
    expect(ctx.fillRect).toHaveBeenCalledTimes(1)
  })

  it('skips hidden series', () => {
    const { u, ctx } = fakePlot(1, [1])
    draw([temp({ warnMax: 100 })], u)
    expect(ctx.fillRect).not.toHaveBeenCalled()
  })
})

describe('limitBands with two scales', () => {
  it('shades only the first scale with limits', () => {
    const { u, ctx } = fakePlot(2)
    ;(u.scales as Record<string, { min: number; max: number }>).F = { min: 0, max: 200 }
    draw([temp({ warnMax: 100 }), { unit: 'F', limits: { warnMax: 50 } }], u)
    expect(ctx.fillRect).toHaveBeenCalledTimes(1)
    expect(ctx.fillRect).toHaveBeenCalledWith(10, 0, 100, 100)
  })
})
