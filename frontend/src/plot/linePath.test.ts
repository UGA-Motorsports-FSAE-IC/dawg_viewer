import { describe, expect, it, vi } from 'vitest'
import type uPlot from 'uplot'

// uPlot asks for the screen's pixel ratio when it is imported; jsdom has no matchMedia.
vi.stubGlobal('matchMedia', () => ({ addEventListener() {}, removeEventListener() {} }))
const { default: UPlot } = await import('uplot')
const { linePath } = await import('./linePath')

const points: number[][] = []
class FakePath {
  lineTo(x: number, y: number) {
    points.push([x, y])
  }
  rect() {}
}

// The parts of a uPlot that both path builders read.
function fakePlot(xs: ArrayLike<number>, ys: ArrayLike<number | null>, min: number, max: number) {
  const bbox = { left: 78, top: 15, width: 300, height: 120 }
  const scales = {
    x: { key: 'x', ori: 0, dir: 1, min, max },
    y: { key: 'y', ori: 1, dir: 1, min: -3, max: 7 },
  }
  const H = (v: number, s: { min: number; max: number }, dim: number, off: number) =>
    off + dim * ((v - s.min) / (s.max - s.min))
  const V = (v: number, s: { min: number; max: number }, dim: number, off: number) =>
    off + dim * (1 - (v - s.min) / (s.max - s.min))
  return {
    mode: 1,
    bbox,
    scales,
    bands: [],
    data: [xs, ys],
    _data: [xs, ys],
    valToPosH: H,
    valToPosV: V,
    valToPos: (v: number, key: string) =>
      key === 'x' ? H(v, scales.x, bbox.width, bbox.left) : V(v, scales.y, bbox.height, bbox.top),
    posToVal: (px: number) => min + ((px - bbox.left) / bbox.width) * (max - min),
    series: [
      { scale: 'x' },
      {
        scale: 'y',
        pxRound: Math.round,
        fill: null,
        gaps: (_u: unknown, _s: number, _a: number, _b: number, g: unknown) => g,
      },
    ],
  } as unknown as uPlot
}

function drawn(build: uPlot.Series.PathBuilder, u: uPlot, i0: number, i1: number) {
  points.length = 0
  const { flags, clip, fill, gaps } = build(u, 1, i0, i1)!
  return { points: points.slice(), flags, clip, fill, gaps }
}

describe('linePath', () => {
  const n = 20_000
  const random = (() => {
    let s = 7
    return () => (s = (s * 16807) % 2147483647) / 2147483647
  })()
  const times: Record<string, Float64Array> = {
    even: Float64Array.from({ length: n }, (_, i) => i / 100),
    uneven: Float64Array.from({ length: n }, () => random() * 200).sort(),
    outOfOrder: Float64Array.from({ length: n }, (_, i) => (i + (i % 7 === 0 ? -3 : 0)) / 100),
    repeated: Float64Array.from({ length: n }, (_, i) => Math.floor(i / 500) * 5),
  }
  const values: Record<string, Float64Array> = {
    noise: Float64Array.from({ length: n }, () => random() * 8 - 2),
    steps: Float64Array.from({ length: n }, (_, i) => Math.floor(i / 700) % 5),
    flat: new Float64Array(n).fill(2),
    notNumbers: Float64Array.from({ length: n }, (_, i) =>
      i % 900 < 300 ? NaN : i === 5000 ? Infinity : random(),
    ),
  }
  for (const [x, xs] of Object.entries(times))
    for (const [y, ys] of Object.entries(values))
      it(`draws what uPlot draws: ${x} time, ${y}`, () => {
        vi.stubGlobal('Path2D', FakePath)
        for (const [i0, i1] of [
          [0, n - 1],
          [1234, 9000],
        ]) {
          const u = fakePlot(xs, ys, xs[i0] + 0.0037, xs[i1] - 0.0041)
          expect(drawn(linePath, u, i0, i1)).toEqual(drawn(UPlot.paths.linear!(), u, i0, i1))
          expect(points.length).toBeGreaterThan(0)
        }
      })

  it('leaves columns with gaps to uPlot', () => {
    vi.stubGlobal('Path2D', FakePath)
    const ys = Array.from({ length: n }, (_, i) => (i % 3000 < 100 ? null : i % 7))
    const u = fakePlot(times.even, ys, 0, 199.99)
    const got = drawn(linePath, u, 0, n - 1)
    expect(got).toEqual(drawn(UPlot.paths.linear!(), u, 0, n - 1))
    expect(got.gaps!.length).toBeGreaterThan(0)
  })
})
