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

function makePlot(y: (number | null)[], sync = createViewSync('test'), dragZoomDist?: number) {
  vi.stubGlobal('Path2D', Path)
  vi.stubGlobal('ResizeObserver', Observer)
  vi.stubGlobal('IntersectionObserver', Observer)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(canvas as never)
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(600)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200)
  return mountPlot(document.createElement('div'), {
    series: [{ name: 'a', unit: 'u', color: '#fff' }],
    data: [y.map((_, i) => i), y],
    sync,
    bounds: () => [0, y.length - 1],
    minSpan: 1,
    dragZoomDist,
    onCursor: noop,
  })
}

async function yRange(y: (number | null)[], spikeFree: boolean[]) {
  const plot = makePlot(y)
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

describe('pinned cursor clicks', () => {
  it('places, moves and removes the shared pin within six pixels, even after zooming', async () => {
    const sync = createViewSync('pins')
    const y = Array.from({ length: 101 }, (_, i) => i)
    const first = makePlot(y, sync)
    const second = makePlot(y, sync)
    const onPin = vi.fn()
    sync.onPin(onPin)
    const pointer = (plot: typeof first, event: string, x: number) =>
      plot.u.over.dispatchEvent(new MouseEvent(event, { clientX: x, clientY: 50, button: 0 }))
    const click = (plot: typeof first, x: number) => {
      pointer(plot, 'pointerdown', x)
      pointer(plot, 'pointerup', x)
    }
    try {
      await Promise.resolve()
      click(first, first.u.valToPos(50, 'x'))
      expect(sync.pinnedX()).toBe(50)

      // Outside the margin, move to another sample instead of clearing.
      click(first, first.u.valToPos(50, 'x') + 8)
      expect(sync.pinnedX()).not.toBeNull()
      expect(sync.pinnedX()).not.toBe(50)

      sync.setRange({ min: 40, max: 60 })
      await Promise.resolve()
      click(second, second.u.valToPos(sync.pinnedX()!, 'x') - 5)
      expect(sync.pinnedX()).toBeNull()
      expect(onPin).toHaveBeenCalledTimes(3)

      click(first, first.u.valToPos(50, 'x'))
      const x = first.u.valToPos(50, 'x')
      // Dragging through the marker or cancelling a gesture must not remove it.
      pointer(first, 'pointerdown', x - 20)
      pointer(first, 'pointerup', x)
      expect(sync.pinnedX()).toBe(50)
      pointer(first, 'pointerdown', x)
      pointer(first, 'pointercancel', x)
      pointer(first, 'pointerup', x)
      expect(sync.pinnedX()).toBe(50)

      click(first, x)
      expect(sync.pinnedX()).toBeNull()
    } finally {
      first.destroy()
      second.destroy()
    }
  })
})

it('only zooms live plots when the horizontal drag exceeds 20 pixels', async () => {
  const sync = createViewSync('live-drag')
  const plot = makePlot(
    Array.from({ length: 101 }, (_, i) => i),
    sync,
    21,
  )
  const event = (target: EventTarget, type: string, x: number, movementX = 0) => {
    const e = new MouseEvent(type, { clientX: x, clientY: 50, button: 0, bubbles: true })
    Object.defineProperty(e, 'movementX', { value: movementX })
    target.dispatchEvent(e)
  }
  const drag = async (distance: number) => {
    event(plot.u.over, 'mousedown', 150)
    event(plot.u.over, 'mousemove', 150 + distance, distance)
    expect(plot.u.select.width).toBe(Math.abs(distance) > 20 ? Math.abs(distance) : 0)
    const selection = plot.u.over.querySelector<HTMLElement>('.u-select')!
    expect(parseFloat(selection.style.width) || 0).toBe(plot.u.select.width)
    event(document, 'mouseup', 150 + distance)
    await Promise.resolve()
    expect(parseFloat(selection.style.width) || 0).toBe(0)
  }
  try {
    await Promise.resolve()
    const initial = sync.range()
    expect(initial).toEqual({ min: 0, max: 100 })
    for (const distance of [0, 1, 10, 20, -20]) {
      await drag(distance)
      expect(sync.range()).toEqual(initial)
    }
    await drag(21)
    expect(sync.range()!.max - sync.range()!.min).toBeLessThan(100)
  } finally {
    plot.destroy()
  }
})
