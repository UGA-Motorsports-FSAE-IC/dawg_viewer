import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import MaintenanceView from './MaintenanceView'
import type {
  Book,
  Record as Recording,
  Vehicle,
} from '../../bindings/dawg_viewer/internal/maintenance/models'
import { LogService } from '../../bindings/dawg_viewer/services'

let book: Book
let records: Recording[]
vi.mock('../../bindings/dawg_viewer/services', () => ({
  LogService: {
    Maintenance: vi.fn(async () => ({ book, records })),
    SaveMaintenance: vi.fn(async (b: Book) => {
      book = { ...b, version: b.version + 1 }
    }),
  },
}))
vi.mock('../live/connection', () => ({ useInfo: () => null }))
beforeEach(() => {
  records = []
  book = {
    version: 0,
    vehicles: null,
    parts: null,
    entries: null,
    fits: null,
    rules: null,
    choices: null,
    checks: null,
    templates: null,
  }
  vi.clearAllMocks()
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
})
describe('Maintenance', () => {
  it('opens the specific revision and timestamp for a recorded event', async () => {
    book.vehicles = [{ id: 'car', name: 'G26' } as Vehicle]
    records = [
      {
        id: 'run',
        revision: 2,
        name: 'morning.csv',
        vehicle: 'car',
        start: Date.UTC(2026, 0, 1),
        clock: 'Confirmed',
        asset: 'a',
        origin: 'morning.csv',
        source: 'local',
        sample: false,
        excluded: false,
        pending: false,
        report: {
          duration: 10000,
          epoch: 0,
          note: '',
          problem: '',
          segments: [],
          events: [{ offset: 3500, kind: 'condition', rule: 'oil', value: 8 }],
        },
      },
    ]
    const user = userEvent.setup(),
      onOpen = vi.fn()
    render(<MaintenanceView opening={false} meter={null} setMeter={vi.fn()} onOpen={onOpen} />)
    await user.click(await screen.findByRole('button', { name: 'Usage' }))
    await user.click(screen.getByText('morning.csv'))
    await user.click(screen.getByRole('button', { name: /View \+3.5 s/ }))
    expect(onOpen).toHaveBeenCalledWith('library:run:2', { focus: 3.5, markers: [3.5] })
  })
  it('guides first setup, installs a component and saves a service interval', async () => {
    const user = userEvent.setup()
    render(<MaintenanceView opening={false} meter={null} setMeter={vi.fn()} onOpen={vi.fn()} />)
    const click = async (name: string) => user.click(await screen.findByRole('button', { name }))
    const save = async () => {
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    }
    await click('Add vehicle')
    await user.type(screen.getByLabelText('Vehicle name'), 'G26')
    await save()
    await click('Add component')
    await user.type(screen.getByLabelText('Component name'), 'Hub')
    await user.click(screen.getByLabelText('Install on G26'))
    await save()
    expect(book.fits?.[0].vehicle).toBe(book.vehicles?.[0].id)
    await click('Schedule')
    await user.selectOptions(screen.getByLabelText('Add schedule for component'), book.parts![0].id)
    await user.type(screen.getByLabelText('Task'), 'Check bearing')
    await user.type(screen.getByLabelText('Engine h'), '10')
    await save()
    expect(await screen.findByText('Check bearing')).toBeInTheDocument()
    expect(book.rules?.[0].limits).toEqual({ hours: 10 })
    await click('Log work')
    await save()
    expect(book.entries?.[0].rules).toEqual([book.rules![0].id])
    expect(LogService.SaveMaintenance).toHaveBeenCalledTimes(4)
  })
})
