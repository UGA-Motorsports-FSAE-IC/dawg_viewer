import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { createViewSync } from '../plot/sync'
import { barSegments, placeMarks } from './barSegments'
import { RangeBar } from './RangeBar'

const laps = [
  { x: 0, label: 'Out' },
  { x: 29, label: 'L1' },
  { x: 53.7, label: 'L2' },
  { x: 77.5, label: '' },
]

describe('barSegments', () => {
  it('runs each labelled marker to the next marker', () => {
    expect(barSegments(laps, 100)).toEqual([
      { label: 'Out', from: 0, to: 29 },
      { label: 'L1', from: 29, to: 53.7 },
      { label: 'L2', from: 53.7, to: 77.5 },
    ])
  })

  it('runs the last labelled marker to the end and ignores order', () => {
    expect(
      barSegments(
        [
          { x: 40, label: 'L2' },
          { x: 10, label: 'L1' },
        ],
        60,
      ),
    ).toEqual([
      { label: 'L1', from: 10, to: 40 },
      { label: 'L2', from: 40, to: 60 },
    ])
  })

  it('skips empty segments', () => {
    expect(barSegments([{ x: 5, label: 'A' }], 5)).toEqual([])
  })
})

describe('RangeBar lap labels', () => {
  it('zooms the plots to a lap when its label is clicked', () => {
    const sync = createViewSync('test')
    render(<RangeBar sync={sync} bounds={() => [0, 100]} markers={laps} />)
    fireEvent.click(screen.getByRole('button', { name: 'L1' }))
    expect(sync.range()).toEqual({ min: 29, max: 53.7 })
  })

  it('draws no labels when markers have none', () => {
    const sync = createViewSync('test')
    render(<RangeBar sync={sync} bounds={() => [0, 100]} markers={[{ x: 50 }]} />)
    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })
})

describe('RangeBar dragging with lap labels', () => {
  function setup() {
    const sync = createViewSync('test')
    sync.setRange({ min: 40, max: 60 })
    const view = render(<RangeBar sync={sync} bounds={() => [0, 100]} markers={laps} />)
    const track = view.getByRole('scrollbar')
    const thumb = track.lastElementChild as HTMLElement
    const rect = (left: number, width: number) =>
      ({ left, right: left + width, width, top: 0, bottom: 20, height: 20 }) as DOMRect
    track.getBoundingClientRect = () => rect(0, 1000)
    thumb.getBoundingClientRect = () => rect(400, 200)
    track.setPointerCapture = () => {}
    return { sync, track }
  }

  it('still slides the view when the bar is pressed away from a label', () => {
    const { sync, track } = setup()
    fireEvent.pointerDown(track, { clientX: 500, pointerId: 1 })
    fireEvent.pointerMove(track, { clientX: 600, pointerId: 1 })
    fireEvent.pointerUp(track, { pointerId: 1 })
    expect(sync.range()).toEqual({ min: 50, max: 70 })
  })

  it('does not start a drag from a label', () => {
    const { sync, track } = setup()
    fireEvent.pointerDown(screen.getByRole('button', { name: 'L2' }), {
      clientX: 540,
      pointerId: 1,
    })
    fireEvent.pointerMove(track, { clientX: 640, pointerId: 1 })
    fireEvent.pointerUp(track, { pointerId: 1 })
    expect(sync.range()).toEqual({ min: 40, max: 60 })
  })
})

describe('placeMarks', () => {
  function bar(markers: { x: number }[], segments: [number, number][]) {
    const el = document.createElement('div')
    for (const m of markers) {
      const s = document.createElement('span')
      s.dataset.mark = String(m.x)
      s.className = 'hidden'
      el.appendChild(s)
    }
    for (const [from, to] of segments) {
      const s = document.createElement('span')
      s.dataset.from = String(from)
      s.dataset.to = String(to)
      s.className = 'hidden'
      el.appendChild(s)
    }
    return el
  }

  it('places marks inside the bounds and hides the rest', () => {
    const el = bar([{ x: 5 }, { x: 50 }], [])
    placeMarks(el, [10, 110])
    const [a, b] = el.querySelectorAll<HTMLElement>('[data-mark]')
    expect(a.classList.contains('hidden')).toBe(true)
    expect(b.classList.contains('hidden')).toBe(false)
    expect(b.style.left).toBe('40%')
  })

  it('clips segments to the bounds, including one running to the end', () => {
    const el = bar(
      [],
      [
        [0, 30],
        [30, Infinity],
        [-20, 5],
      ],
    )
    placeMarks(el, [10, 110])
    const [first, last, gone] = el.querySelectorAll<HTMLElement>('[data-from]')
    expect([first.style.left, first.style.width]).toEqual(['0%', '20%'])
    expect([last.style.left, last.style.width]).toEqual(['20%', '80%'])
    expect(gone.classList.contains('hidden')).toBe(true)
  })
})

describe('RangeBar wheel', () => {
  function setup() {
    const sync = createViewSync('test')
    sync.setRange({ min: 40, max: 60 })
    const view = render(<RangeBar sync={sync} bounds={() => [0, 100]} />)
    const track = view.getByRole('scrollbar')
    return { sync, track }
  }

  it('slides a tenth of the view per mouse notch, either way', () => {
    const { sync, track } = setup()
    fireEvent.wheel(track, { deltaY: 100 })
    expect(sync.range()).toEqual({ min: 42, max: 62 })
    fireEvent.wheel(track, { deltaX: -100 })
    expect(sync.range()).toEqual({ min: 40, max: 60 })
  })

  it('slides by scroll distance, so small touchpad events add up to the same', () => {
    const { sync, track } = setup()
    for (let i = 0; i < 25; i++) fireEvent.wheel(track, { deltaX: 4, deltaY: 1 })
    expect(sync.range()!.min).toBeCloseTo(42)
    expect(sync.range()!.max).toBeCloseTo(62)
  })

  it('stays inside the data', () => {
    const { sync, track } = setup()
    for (let i = 0; i < 60; i++) fireEvent.wheel(track, { deltaY: -100 })
    expect(sync.range()).toEqual({ min: 0, max: 20 })
  })
})
