import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { PlotContextMenu } from './PlotContextMenu'
import type { PercentEnds } from './PercentRange'

// The menu closes and reopens between right-clicks; the ends live outside it.
function Harness({ onGenerate }: { onGenerate: (id: string, min: number, max: number) => void }) {
  const [ends, setEnds] = useState<PercentEnds>({ id: '' })
  const [click, setClick] = useState<number | null>(null)
  const [note, setNote] = useState('')
  return (
    <>
      <p>{note}</p>
      <button onClick={() => setClick(612)}>click low</button>
      <button onClick={() => setClick(3480)}>click high</button>
      {click !== null && (
        <PlotContextMenu
          key={click}
          panel={{ id: 1, kind: 'time', channelIds: ['TPS1', 'FBPS'], wide: true }}
          x={0}
          y={0}
          units={[]}
          onPatch={vi.fn()}
          onEdit={vi.fn()}
          onClose={() => setClick(null)}
          percent={{
            channels: [
              { id: 'TPS1', title: 'Throttle', unit: 'raw', precision: 0, value: click },
              { id: 'FBPS', title: 'Brake', unit: '', precision: 0, value: undefined },
            ],
            ends,
            onEnds: setEnds,
            onFirstEnd: (message) => {
              setClick(null)
              setNote(message)
            },
            onGenerate,
          }}
        />
      )}
    </>
  )
}

it('takes min and max from two right-clicks, then generates', () => {
  const onGenerate = vi.fn()
  render(<Harness onGenerate={onGenerate} />)
  fireEvent.click(screen.getByText('click low'))
  expect(screen.getByRole('button', { name: /Generate/ })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: /Set min/ }))
  expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  expect(screen.getByText(/Min set to 612 raw.*Throttle is at its highest/)).toBeInTheDocument()
  fireEvent.click(screen.getByText('click high'))
  fireEvent.click(screen.getByRole('button', { name: /Set max/ }))
  fireEvent.click(screen.getByRole('button', { name: /Generate/ }))
  expect(onGenerate).toHaveBeenCalledWith('TPS1', 612, 3480)
})

it('forgets the ends when another channel is chosen, and needs a value to set one', () => {
  render(<Harness onGenerate={vi.fn()} />)
  fireEvent.click(screen.getByText('click low'))
  fireEvent.click(screen.getByRole('button', { name: /Set min/ }))
  fireEvent.click(screen.getByText('click low'))
  fireEvent.change(screen.getByRole('combobox', { name: 'Range channel' }), {
    target: { value: 'FBPS' },
  })
  expect(screen.getByRole('button', { name: /Set min/ })).toBeDisabled()
  expect(screen.getByRole('button', { name: /Set min/ })).not.toHaveTextContent('612')
})

it('will not generate from two equal ends', () => {
  render(<Harness onGenerate={vi.fn()} />)
  fireEvent.click(screen.getByText('click low'))
  fireEvent.click(screen.getByRole('button', { name: /Set min/ }))
  fireEvent.click(screen.getByText('click low'))
  fireEvent.click(screen.getByRole('button', { name: /Set max/ }))
  expect(screen.getByRole('button', { name: /Generate/ })).toBeDisabled()
})
