import { describe, expect, it, vi } from 'vitest'
import type uPlot from 'uplot'

vi.mock('uplot', () => ({ default: { paths: { linear: () => () => 'stroked' } } }))
const { denseLines, drawDenseLine, linePath } = await import('./denseLine')

vi.stubGlobal('devicePixelRatio', 1)

const WIDTH = 50
const HEIGHT = 100

type Value = number | null

// Values 0..100 map onto canvas y 100..0, and the samples span 50 columns.
function draw(ys: Value[], xs = ys.map((_, i) => i)) {
  const rects: number[][] = []
  const ctx = {
    save: vi.fn(),
    restore: vi.fn(),
    fillRect: (...rect: number[]) => void rects.push(rect),
    fillStyle: '',
  }
  const u = {
    ctx,
    bbox: { left: 0, top: 0, width: WIDTH, height: HEIGHT },
    data: [xs, ys],
    scales: { x: { min: xs[0], max: xs[xs.length - 1] }, y: { min: 0, max: 100 } },
    series: [{ idxs: [0, xs.length - 1] }, { scale: 'y', width: 1 }],
  } as unknown as uPlot
  drawDenseLine(u, 1, 'red')
  // What each column covers, as [top, bottom].
  const columns = new Map<number, [number, number]>()
  for (const [x, y, w, h] of rects)
    for (let c = x; c < x + w; c++) {
      const had = columns.get(c)
      columns.set(c, had ? [Math.min(had[0], y), Math.max(had[1], y + h)] : [y, y + h])
    }
  return { rects, columns, ctx, u }
}

const series = (n: number, fn: (i: number) => Value) => Array.from({ length: n }, (_, i) => fn(i))

describe('drawDenseLine', () => {
  it('covers every sample, one-sample spikes included', () => {
    const ys = series(5000, (i) => (i === 1234 ? 95 : 20 + ((i * 7919) % 30)))
    const { columns } = draw(ys)
    ys.forEach((y, i) => {
      const [top, bottom] = columns.get(Math.round((i / 4999) * WIDTH))!
      expect(top).toBeLessThanOrEqual(HEIGHT - y! + 0.5)
      expect(bottom).toBeGreaterThanOrEqual(HEIGHT - y! + 0.5)
    })
  })

  it('leaves no gap between columns on a slope or a step', () => {
    for (const fn of [(i: number) => i / 10, (i: number) => (i < 500 ? 10 : 90)]) {
      const { columns } = draw(series(1000, fn))
      for (let c = 1; c <= WIDTH; c++) {
        expect(columns.get(c)![0]).toBeLessThanOrEqual(columns.get(c - 1)![1])
        expect(columns.get(c)![1]).toBeGreaterThanOrEqual(columns.get(c - 1)![0])
      }
    }
  })

  it('draws a flat line as one rectangle, also on the bottom edge', () => {
    expect(draw(series(1000, () => 40)).rects).toEqual([[0, 60, WIDTH + 1, 1]])
    expect(draw(series(1000, () => 0)).rects).toEqual([[0, 100, WIDTH + 1, 1]])
  })

  it('breaks at null and passes over NaN', () => {
    const inGap = (i: number) => i >= 400 && i < 600
    const broken = draw(series(1000, (i) => (inGap(i) ? null : 40))).columns
    expect(broken.has(25)).toBe(false)
    expect(broken.has(15) && broken.has(35)).toBe(true)
    const joined = draw(series(1000, (i) => (inGap(i) ? NaN : 40))).columns
    expect(joined.get(25)).toEqual([60, 61])
  })

  it('carries a straight line over columns with no samples', () => {
    // Dense at both ends with nothing in between: 0 rises to 100.
    const xs = [...series(100, (i) => i / 100), ...series(100, (i) => 49 + (i + 1) / 100)]
    const { columns } = draw(
      xs.map((x) => (x! < 25 ? 0 : 100)),
      xs as number[],
    )
    for (let c = 2; c < 49; c++) {
      const [top, bottom] = columns.get(c)!
      expect(Math.abs((top + bottom) / 2 - (HEIGHT - (c - 1) * (HEIGHT / 48)))).toBeLessThan(2)
    }
  })
})

describe('linePath and denseLines', () => {
  const drawSeries = (u: uPlot) =>
    (denseLines(['red']).hooks.drawSeries as (u: uPlot, i: number) => void)(u, 1)

  it('draws each line exactly once: dense as bars, sparse and dashed as strokes', () => {
    const cases = [
      { n: 1000, dash: undefined, bars: true },
      { n: 10, dash: undefined, bars: false },
      { n: 1000, dash: [4, 3], bars: false },
    ]
    for (const { n, dash, bars } of cases) {
      const { u, rects } = draw(series(n, () => 40))
      u.series[1].dash = dash
      rects.length = 0
      drawSeries(u)
      expect(rects.length > 0).toBe(bars)
      expect(linePath(u, 1, 0, n - 1)).toBe(bars ? null : 'stroked')
    }
  })
})
