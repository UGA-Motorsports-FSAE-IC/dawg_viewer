import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { openLog } from './viewer/openLog'
import App from './App'

vi.mock('./live/connection', () => ({
  useInfo: () => null,
  setLiveShown: () => {},
  useTestMode: () => false,
}))
vi.mock('./testmode/testMode', () => ({
  startTestMode: vi.fn(),
  stopTestMode: vi.fn(),
  testSession: vi.fn(),
  TEST_LOG_PATH: 'test',
}))
vi.mock('./viewer/openLog', () => ({ openLog: vi.fn(), pickAndOpenLog: vi.fn() }))
vi.mock('./maintenance/MaintenanceView', () => ({ default: () => <h1>Maintenance</h1> }))
vi.mock('./views/LiveView', () => ({
  LiveView: ({ layoutMode }: { layoutMode: string }) => <div>Live dashboard: {layoutMode}</div>,
}))
vi.mock('./views/LogsView', () => ({
  LogsView: ({ onOpen, opening }: { onOpen: (path: string) => void; opening: boolean }) => (
    <>
      <button disabled={opening} onClick={() => onOpen('run.csv')}>
        Open downloaded log
      </button>
      <button
        onClick={() => {
          onOpen('first.csv')
          onOpen('second.csv')
        }}
      >
        Open two logs
      </button>
    </>
  ),
}))
vi.mock('./views/ViewerView', () => ({
  ViewerView: ({ session, error }: { session: { name: string } | null; error: string }) => (
    <div>
      {session?.name ?? 'No log open'}
      {error && <p>{error}</p>}
    </div>
  ),
}))

vi.mock('./views/SimView', () => ({
  SimView: ({
    session,
    onView,
  }: {
    session: { name: string } | null
    onView: (made: object) => void
  }) => (
    <>
      <p>Sim source: {session?.name ?? 'none'}</p>
      <button
        onClick={() =>
          onView({
            name: 'Simulated lap',
            path: 'sim://lap',
            note: '',
            sampleRate: 0,
            time: new Float64Array(),
            channels: [],
            byId: new Map(),
            simulated: true,
          })
        }
      >
        View lap
      </button>
    </>
  ),
}))

beforeEach(() => {
  vi.mocked(openLog).mockReset()
})

describe('App navigation', () => {
  it('opens the empty Settings page and returns to the mounted Live view', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('button', { name: 'Settings' }))
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Plot layout' }))
    expect(screen.getByRole('menuitemradio', { name: 'default' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    await user.click(screen.getByRole('menuitemradio', { name: 'bento' }))
    expect(localStorage.getItem('dawg.live-layout-mode.v1')).toBe('bento')

    await user.click(screen.getByRole('button', { name: 'Live' }))
    expect(screen.getByText('Live dashboard: bento')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Settings' }))
    await user.click(screen.getByRole('button', { name: 'Plot layout' }))
    await user.click(screen.getByRole('menuitemradio', { name: 'default' }))
    await user.click(screen.getByRole('button', { name: 'Live' }))
    expect(screen.getByText('Live dashboard: default')).toBeVisible()
  })

  it('switches tabs and lists the shortcuts from the keyboard', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.keyboard('{Control>}6{/Control}')
    expect(await screen.findByRole('heading', { name: 'Maintenance' })).toBeInTheDocument()
    await user.keyboard('{Control>}7{/Control}')
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument()
    await user.keyboard('?')
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('defers the empty viewer until the tab is selected', async () => {
    const user = userEvent.setup()
    render(<App />)
    expect(screen.queryByText('No log open')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Viewer' }))
    expect(await screen.findByText('No log open')).toBeVisible()
  })

  it('opens a downloaded log in the viewer', async () => {
    const user = userEvent.setup()
    vi.mocked(openLog).mockResolvedValue({
      name: 'run.csv',
      path: 'run.csv',
      note: '',
      sampleRate: 0,
      time: new Float64Array(),
      channels: [],
      byId: new Map(),
    })
    render(<App />)

    await user.click(screen.getByRole('button', { name: 'Logs' }))
    await user.click(await screen.findByRole('button', { name: 'Open downloaded log' }))
    expect(await screen.findByText('run.csv')).toBeInTheDocument()
    expect(openLog).toHaveBeenCalledWith('run.csv')
  })

  it('goes back to the log a lap was simulated from until another log is opened', async () => {
    const user = userEvent.setup()
    const log = (name: string) => ({
      name,
      path: name,
      note: '',
      sampleRate: 0,
      time: new Float64Array(),
      channels: [],
      byId: new Map(),
    })
    render(<App />)
    const open = async (name: string) => {
      vi.mocked(openLog).mockResolvedValue(log(name))
      await user.click(screen.getByRole('button', { name: 'Logs' }))
      await user.click(await screen.findByRole('button', { name: 'Open downloaded log' }))
      expect(await screen.findByText(name)).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Sim' }))
    }
    await open('first.csv')
    await user.click(await screen.findByRole('button', { name: 'View lap' }))
    expect(screen.getByText('Simulated lap')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Sim' }))
    expect(screen.getByText('Sim source: first.csv')).toBeInTheDocument()
    await open('second.csv')
    expect(screen.getByText('Sim source: second.csv')).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'View lap' }))
    await user.click(screen.getByRole('button', { name: 'Sim' }))
    expect(screen.getByText('Sim source: second.csv')).toBeInTheDocument()
  })

  it('ignores another open request while a log is loading', async () => {
    const user = userEvent.setup()
    const loadedSession = {
      name: 'first.csv',
      path: 'first.csv',
      note: '',
      sampleRate: 0,
      time: new Float64Array(),
      channels: [],
      byId: new Map(),
    }
    let finish!: () => void
    vi.mocked(openLog).mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(loadedSession)
        }),
    )
    render(<App />)

    await user.click(screen.getByRole('button', { name: 'Logs' }))
    await user.click(await screen.findByRole('button', { name: 'Open two logs' }))
    expect(openLog).toHaveBeenCalledTimes(1)
    expect(openLog).toHaveBeenCalledWith('first.csv')
    expect(screen.getByRole('button', { name: 'Open downloaded log' })).toBeDisabled()

    finish()
    expect(await screen.findByText('first.csv')).toBeInTheDocument()
    expect(openLog).toHaveBeenCalledTimes(1)
  })
})
