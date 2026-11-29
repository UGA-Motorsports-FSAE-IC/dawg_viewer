import { useReducer } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { layoutReducer, makeLayout } from '../state/layout'
import { UNDO_MS, UndoToast } from './UndoToast'
import { useUndoClose } from './useUndoClose'

const seenDispatch = new Set<unknown>()

function Harness({ place = 0, panels = [['RPM'], ['TPS1'], []] }) {
  const [layout, dispatch] = useReducer(layoutReducer, makeLayout(panels))
  const { send, closed, undo, dismiss } = useUndoClose(layout, dispatch, place)
  seenDispatch.add(send)
  return (
    <>
      <p data-testid="panels">
        {layout.panels.map((p) => p.channelIds.join('+') || '-').join(' ')}
      </p>
      {layout.panels.map((p) => (
        <button key={p.id} onClick={() => send({ type: 'removePanel', panelId: p.id })}>
          close {p.id}
        </button>
      ))}
      {closed && <UndoToast text={`Closed ${closed.name}`} onUndo={undo} onDismiss={dismiss} />}
    </>
  )
}

const panels = () => screen.getByTestId('panels').textContent

afterEach(() => vi.useRealTimers())

describe('closing a panel', () => {
  it('can be undone, back in the same place', () => {
    seenDispatch.clear()
    render(<Harness />)
    fireEvent.click(screen.getByText('close 1'))
    expect(panels()).toBe('TPS1 -')
    expect(screen.getByRole('status')).toHaveTextContent('Closed RPM')
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(panels()).toBe('RPM TPS1 -')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(seenDispatch.size).toBe(1)
  })

  it('brings back the last panel, which is blanked instead of removed', () => {
    render(<Harness panels={[['RPM']]} />)
    fireEvent.click(screen.getByText('close 1'))
    expect(panels()).toBe('-')
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(panels()).toBe('RPM')
  })

  it('offers nothing for an empty plot or on another sheet', () => {
    const view = render(<Harness />)
    fireEvent.click(screen.getByText('close 3'))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('close 1'))
    view.rerender(<Harness place={2} />)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('stops offering after a while', () => {
    vi.useFakeTimers()
    render(<Harness />)
    fireEvent.click(screen.getByText('close 1'))
    act(() => void vi.advanceTimersByTime(UNDO_MS - 1))
    expect(screen.getByRole('status')).toBeInTheDocument()
    act(() => void vi.advanceTimersByTime(1))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})
