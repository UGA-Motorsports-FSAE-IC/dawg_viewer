import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import type { Session } from '../data/session'
import { ComparisonPanel } from './ComparisonPanel'

const mocks = vi.hoisted(() => ({
  sessions: vi.fn(),
  openLog: vi.fn(),
}))
vi.mock('../../bindings/dawg_viewer/services', () => ({
  LogService: { Sessions: mocks.sessions },
}))
vi.mock('../viewer/openLog', () => ({ openLog: mocks.openLog }))

const recording = (path: string, name: string, values: number[]): Session => {
  const channel = {
    id: 'RPM',
    name: 'RPM',
    group: '',
    unit: 'rpm',
    color: '#fff',
    precision: 0,
    data: new Float64Array(values),
  }
  return {
    path,
    name,
    note: '',
    sampleRate: 1,
    time: new Float64Array([0, 1, 2]),
    channels: [channel],
    byId: new Map([['RPM', channel]]),
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  mocks.sessions.mockResolvedValue([{ id: 'other', name: 'Other', revision: 1 }])
  mocks.openLog.mockResolvedValue(recording('library:other:1', 'Other', [20, 30, 40]))
})

it('overlays another library session and restores the selection without creating a merged recording', async () => {
  const base = recording('library:base', 'Base', [10, 15, 20])
  const onChange = vi.fn()
  const { unmount } = render(
    <ComparisonPanel base={base} laps={[]} onClose={vi.fn()} onChange={onChange} />,
  )
  fireEvent.change(await screen.findByLabelText('Add session'), {
    target: { value: 'library:other:1' },
  })
  await waitFor(() => {
    expect(onChange.mock.lastCall?.[0].traces).toHaveLength(1)
  })
  expect(JSON.parse(localStorage.getItem('dawg.comparison.library:base')!)).toHaveLength(2)
  unmount()
  render(<ComparisonPanel base={base} laps={[]} onClose={vi.fn()} onChange={onChange} />)
  await waitFor(() => {
    expect(onChange.mock.lastCall?.[0].traces).toHaveLength(1)
  })
  expect(mocks.openLog).toHaveBeenCalledWith('library:other:1')
})
