import { describe, expect, it, vi } from 'vitest'
import type uPlot from 'uplot'
import { spreadTags, valueTags } from './valueTags'

describe('spreadTags', () => {
  it('leaves tags that fit alone', () => {
    expect(spreadTags([50, 10], 10, 0, 100)).toEqual([50, 10])
  })

  it('pushes overlapping tags apart in order', () => {
    expect(spreadTags([20, 22, 21], 10, 0, 100)).toEqual([20, 40, 30])
  })

  it('keeps tags inside the plot', () => {
    expect(spreadTags([-5], 10, 0, 100)).toEqual([5])
    expect(spreadTags([99, 99], 10, 0, 100)).toEqual([85, 95])
  })
})

describe('valueTags', () => {
  function run(data: (number | null)[][], show = [true, true]) {
    const texts: string[] = []
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      fillRect: vi.fn(),
      fillText: (t: string) => texts.push(t),
      measureText: () => ({ width: 20 }),
    }
    const u = {
      ctx,
      data,
      bbox: { left: 0, top: 0, width: 100, height: 100 },
      scales: { x: { max: 2 } },
      series: [{}, ...show.map((s) => ({ show: s, scale: 'y' }))],
      valToPos: (v: number) => 100 - v,
    } as unknown as uPlot
    const plugin = valueTags([{ color: 'red' }, { color: 'blue' }], (i, v) => `${i}:${v}`)
    ;(plugin.hooks.draw as (u: uPlot) => void)(u)
    return texts
  }

  it('tags the newest finite value of each series', () => {
    expect(
      run([
        [0, 1, 2],
        [5, 6, 7],
        [8, null, null],
      ]),
    ).toEqual(['0:7', '1:8'])
  })

  it('skips hidden series and values past the view', () => {
    expect(
      run(
        [
          [0, 1, 3],
          [5, 6, 7],
          [1, 2, 3],
        ],
        [true, false],
      ),
    ).toEqual(['0:6'])
  })
})
