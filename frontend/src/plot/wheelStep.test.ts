import { describe, expect, it } from 'vitest'
import { wheelStep } from './wheelStep'

const wheel = (init: WheelEventInit) => wheelStep(new WheelEvent('wheel', init))
const zoomOf = (init: WheelEventInit) => {
  const step = wheel(init)
  if (step?.kind !== 'zoom') throw new Error('expected a zoom')
  return step.factor
}

describe('wheelStep zoom', () => {
  it('zooms one full step per mouse wheel notch', () => {
    expect(zoomOf({ deltaY: -100 })).toBeCloseTo(0.8)
    expect(zoomOf({ deltaY: 100 })).toBeCloseTo(1.25)
  })

  it('zooms by scroll distance, not by the number of events', () => {
    let total = 1
    for (let i = 0; i < 25; i++) total *= zoomOf({ deltaY: -4 })
    expect(total).toBeCloseTo(zoomOf({ deltaY: -100 }))
  })

  it('never zooms more than one step in one event', () => {
    expect(zoomOf({ deltaY: -900 })).toBeCloseTo(0.8)
    expect(zoomOf({ deltaY: -100, ctrlKey: true })).toBeCloseTo(0.8)
  })

  it('makes a pinch follow the fingers', () => {
    // Browsers send a pinch as ctrl+wheel with deltaY = -100 ln(scale).
    const spread = 1.05
    expect(zoomOf({ deltaY: -100 * Math.log(spread), ctrlKey: true })).toBeCloseTo(1 / spread)
  })

  it('reads line and page deltas', () => {
    expect(zoomOf({ deltaY: -3, deltaMode: WheelEvent.DOM_DELTA_LINE })).toBeCloseTo(0.8)
    expect(zoomOf({ deltaY: 1, deltaMode: WheelEvent.DOM_DELTA_PAGE })).toBeCloseTo(1.25)
  })
})

describe('wheelStep pan', () => {
  it('pans a tenth of the view per notch, and less for smaller deltas', () => {
    expect(wheel({ deltaX: 100 })).toEqual({ kind: 'pan', fraction: 0.1 })
    const small = wheel({ deltaX: -5, deltaY: 2 })
    expect(small?.kind === 'pan' && small.fraction).toBeCloseTo(-0.005)
  })

  it('pans with shift and a vertical wheel', () => {
    expect(wheel({ deltaY: -100, shiftKey: true })).toEqual({ kind: 'pan', fraction: -0.1 })
  })
})

it('does nothing for an event with no movement', () => {
  expect(wheel({})).toBeNull()
})
