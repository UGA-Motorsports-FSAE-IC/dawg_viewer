import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Events } from '@wailsio/runtime'
import { LogService } from '../../bindings/dawg_viewer/services'
import type { LocalLog, RemoteLog } from '../../bindings/dawg_viewer/services/models'
import { LogsView } from './LogsView'

vi.mock('@wailsio/runtime', () => ({ Events: { On: vi.fn(() => vi.fn()) } }))
vi.mock('../../bindings/dawg_viewer/services', () => ({
  LogService: {
    LogsFolder: vi.fn(),
    LocalLogs: vi.fn(),
    RemoteLogs: vi.fn(),
    Download: vi.fn(),
    FinishRemote: vi.fn(),
    ConvertLocal: vi.fn(),
    Sessions: vi.fn(),
    SessionHistory: vi.fn(),
  },
}))

const local: LocalLog = {
  name: 'run.bin',
  path: 'C:/logs/run.bin',
  kind: 'bin',
  size: 2048,
  modified: 0,
}
const remote: RemoteLog = {
  name: 'run.bin',
  number: 1,
  date: '2026-10-28',
  downloaded: false,
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(LogService.LogsFolder).mockResolvedValue('C:/logs')
  vi.mocked(LogService.LocalLogs).mockResolvedValue([local])
  vi.mocked(LogService.RemoteLogs).mockResolvedValue([remote])
  vi.mocked(LogService.Download).mockResolvedValue([])
  vi.mocked(LogService.FinishRemote).mockResolvedValue(undefined)
  vi.mocked(LogService.ConvertLocal).mockResolvedValue(local)
  vi.mocked(LogService.Sessions).mockResolvedValue([])
  vi.mocked(LogService.SessionHistory).mockResolvedValue([])
})

describe('LogsView', () => {
  it('loads local logs and opens the selected file', async () => {
    const onOpen = vi.fn()
    const user = userEvent.setup()
    render(<LogsView onOpen={onOpen} />)
    expect(LogService.Sessions).toHaveBeenCalledTimes(1)
    expect(LogService.LocalLogs).not.toHaveBeenCalled()
    expect(LogService.LogsFolder).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Files & logger' }))

    expect(await screen.findByText('run.bin')).toBeInTheDocument()
    expect(screen.getByText('2 KB')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^Open$/ }))
    expect(onOpen).toHaveBeenCalledWith(local.path)
  })

  it('filters logs by name and opens one on double-click', async () => {
    const other = { ...local, name: 'skidpad.csv', path: 'C:/logs/skidpad.csv', kind: 'csv' }
    vi.mocked(LogService.LocalLogs).mockResolvedValue([local, other])
    const onOpen = vi.fn()
    const user = userEvent.setup()
    render(<LogsView onOpen={onOpen} />)
    await user.click(screen.getByRole('button', { name: 'Files & logger' }))
    await user.type(await screen.findByRole('textbox', { name: 'Filter logs' }), 'SKID')
    expect(screen.queryByText('run.bin')).not.toBeInTheDocument()
    await user.dblClick(screen.getByText('skidpad.csv'))
    expect(onOpen).toHaveBeenCalledExactlyOnceWith(other.path)
    await user.type(screen.getByRole('textbox', { name: 'Filter logs' }), 'x')
    expect(screen.getByText(/No logs match/)).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.getByText('run.bin')).toBeInTheDocument()
  })

  it('ignores a double-click while another log is opening', async () => {
    const onOpen = vi.fn()
    render(<LogsView opening onOpen={onOpen} />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Files & logger' }))
    await user.dblClick(await screen.findByText('run.bin'))
    expect(onOpen).not.toHaveBeenCalled()
  })

  it('disables local open controls while another log is opening', async () => {
    render(<LogsView opening onOpen={vi.fn()} />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Files & logger' }))

    expect(await screen.findByText('run.bin')).toBeInTheDocument()
    expect(screen.getByText('Opening log…')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open file…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: /^Open$/ })).toBeDisabled()
  })

  it('connects, selects, and downloads a remote log', async () => {
    const user = userEvent.setup()
    render(<LogsView onOpen={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Files & logger' }))

    await user.click(screen.getByRole('button', { name: /^Connect$/ }))
    expect(
      await screen.findByText(/isn't recording while its file server is on/),
    ).toBeInTheDocument()
    const selected = screen.getByRole('button', { name: 'Download selected' })
    expect(selected).toBeDisabled()
    await user.click(screen.getByRole('checkbox'))
    expect(selected).toBeEnabled()
    await user.click(selected)
    await waitFor(() => expect(LogService.Download).toHaveBeenCalledWith(['run.bin']))
    expect(LogService.RemoteLogs).toHaveBeenCalledTimes(2)
    expect(LogService.LocalLogs).toHaveBeenCalledTimes(2)
  })

  it('shows service failures and closes the remote server on unmount', async () => {
    vi.mocked(LogService.RemoteLogs).mockRejectedValue(new Error('Logger unavailable'))
    const user = userEvent.setup()
    const view = render(<LogsView onOpen={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Files & logger' }))

    await user.click(screen.getByRole('button', { name: /^Connect$/ }))
    expect(await screen.findByText('Logger unavailable')).toBeInTheDocument()
    view.unmount()
    expect(Events.On).toHaveBeenCalledWith('logs:progress', expect.any(Function))
    expect(LogService.FinishRemote).toHaveBeenCalled()
  })
})
