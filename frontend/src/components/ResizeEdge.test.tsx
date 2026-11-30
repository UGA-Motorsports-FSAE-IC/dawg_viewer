import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { LIVE_ROW_PX, rowsHeight } from './liveRows'
import { ResizeEdge } from './ResizeEdge'

function show(rows: number | undefined) {
  const onRows = vi.fn()
  render(
    <section>
      <ResizeEdge label="plot 1" rows={rows} onRows={onRows} />
    </section>,
  )
  const edge = screen.getByRole('separator', { name: 'Resize plot 1' })
  // The panel's top is at y = 100.
  vi.spyOn(edge.parentElement!, 'getBoundingClientRect').mockReturnValue({
    top: 100,
  } as DOMRect)
  return { edge, onRows }
}

describe('ResizeEdge', () => {
  it('sets the height in whole rows as the edge is dragged', () => {
    const { edge, onRows } = show(undefined)
    fireEvent.pointerDown(edge, { button: 0 })
    fireEvent.pointerMove(window, { clientY: 100 + 6.4 * LIVE_ROW_PX })
    fireEvent.pointerMove(window, { clientY: 100 + 6.2 * LIVE_ROW_PX })
    fireEvent.pointerUp(window)
    fireEvent.pointerMove(window, { clientY: 100 + 10 * LIVE_ROW_PX })
    expect(onRows.mock.calls).toEqual([[6]])
  })

  it('keeps to the smallest and largest heights', () => {
    const { edge, onRows } = show(4)
    fireEvent.pointerDown(edge, { button: 0 })
    fireEvent.pointerMove(window, { clientY: 100 })
    fireEvent.pointerMove(window, { clientY: 100 + 100 * LIVE_ROW_PX })
    expect(onRows.mock.calls).toEqual([[2], [24]])
  })

  it('goes back to sharing the space on double-click, and steps with arrow keys', () => {
    const { edge, onRows } = show(5)
    fireEvent.doubleClick(edge)
    fireEvent.keyDown(edge, { key: 'ArrowDown' })
    fireEvent.keyDown(edge, { key: 'ArrowUp' })
    expect(onRows.mock.calls).toEqual([[undefined], [6], [4]])
  })

  it('turns rows into a height', () => {
    expect(rowsHeight(undefined)).toBeUndefined()
    expect(rowsHeight(5)).toBe(5 * LIVE_ROW_PX)
    expect(rowsHeight(99)).toBe(24 * LIVE_ROW_PX)
  })
})
