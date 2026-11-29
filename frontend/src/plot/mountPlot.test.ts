import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createViewSync } from './sync'

const noop = () => {}
const canvas = new Proxy(
  { measureText: () => ({ width: 10 }) },
  { get: (t, k) => Reflect.get(t, k) ?? noop, set: () => true },
)
class Path {
  moveTo = noop
  lineTo = noop
  rect = noop
  arc = noop
}
class Observer {
  observe = noop
  disconnect = noop
}

// jsdom has no canvas or pixel ratio, which uPlot needs to draw.
let mountPlot: typeof import('./mountPlot').mountPlot
beforeAll(async () => {
  vi.stubGlobal('matchMedia', () => ({ addEventListener: noop, removeEventListener: noop }))
  ;({ mountPlot } = await import('./mountPlot'))
})
afterAll(() => vi.unstubAllGlobals())

async function yRange(y: (number | null)[], spikeFree: boolean[]) {
  vi.stubGlobal('Path2D', Path)
  vi.stubGlobal('ResizeObserver', Observer)
  vi.stubGlobal('IntersectionObserver', Observer)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(canvas as never)
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(600)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200)
  const plot = mountPlot(document.createElement('div'), {
    series: [{ name: 'a', unit: 'u', color: '#fff' }],
    data: [y.map((_, i) => i), y],
    sync: createViewSync('test'),
    bounds: () => [0, y.length - 1],
    minSpan: 1,
    onCursor: noop,
  })
  for (const on of spikeFree) {
    plot.setSpikeFree(on)
    await Promise.resolve()
  }
  const { min, max } = plot.u.scales.u
  plot.destroy()
  return [min, max]
}

describe('y range', () => {
  const few = [null, 3, 9, null, -4, 20, 7, null]
  it.each([
    ['few samples', few],
    ['leading NaN', [NaN, ...few]],
    ['nothing finite', [NaN, NaN, NaN]],
    ['only gaps', [null, null, null]],
  ])('is the same with and without spikes ignored: %s', async (_, y) => {
    expect(await yRange(y, [true])).toEqual(await yRange(y, [false]))
  })

  it('leaves out a spike and takes it back when spikes are shown again', async () => {
    const y = Array.from({ length: 5000 }, (_, i) => (i === 2500 ? 1000 : i % 10))
    const [, quiet] = await yRange(y, [true])
    expect(quiet).toBeLessThan(20)
    const [, all] = await yRange(y, [true, false])
    expect(all).toBeGreaterThan(1000)
  })
})

it('ignores spikes straight after mounting, before the first draw', async () => {
  const y = Array.from({ length: 5000 }, (_, i) => (i === 10 ? 1e6 : i % 10))
  const [min, max] = await yRange(y, [true])
  expect(max).toBeLessThan(20)
  expect(min).toBeLessThanOrEqual(0)
})
