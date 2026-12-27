import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { LiveService } from '../bindings/dawg_viewer/services'
import type { Preset } from '../bindings/dawg_viewer/services/models'
import { SetupsDialog } from './components/SetupsDialog'
import { ShortcutsDialog } from './components/ShortcutsDialog'
import { focusFilter, MOD_LABEL, useShortcuts } from './components/shortcuts'
import type { Session } from './data/session'
import { firstBootLog, sampleLog, useActiveSetup, useSaveState } from './state/session'
import { askOnStart, lastLog, savedWorkbook, showSimSheet } from './state/setup'
import { setLiveShown, useInfo, useTestMode } from './live/connection'
import { LIVE_PATH, liveSession } from './live/liveSession'
import { startTestMode, stopTestMode, TEST_LOG_PATH, testSession } from './testmode/testMode'
import { openLog, pickAndOpenLog } from './viewer/openLog'
import { LiveView } from './views/LiveView'
import { SettingsView } from './views/SettingsView'
import { loadLiveLayoutMode, saveLiveLayoutMode, type LiveLayoutMode } from './settings/liveLayout'
import type { Meter } from './maintenance/LiveMeter'
import { errorText } from './errorText'

const LiveMeter = lazy(() => import('./maintenance/LiveMeter'))
const MaintenanceView = lazy(() => import('./maintenance/MaintenanceView'))
const CarView = lazy(() => import('./views/CarView').then((m) => ({ default: m.CarView })))
const LogsView = lazy(() => import('./views/LogsView').then((m) => ({ default: m.LogsView })))
const SimView = lazy(() => import('./views/SimView').then((m) => ({ default: m.SimView })))
const ViewerView = lazy(() => import('./views/ViewerView').then((m) => ({ default: m.ViewerView })))
const loadingView = <p className="p-3 text-sm text-zinc-400">Loading view...</p>

type Tab = 'live' | 'logs' | 'viewer' | 'sim' | 'car' | 'maintenance' | 'settings'

const TABS: { id: Tab; label: string }[] = [
  { id: 'live', label: 'Live' },
  { id: 'logs', label: 'Logs' },
  { id: 'viewer', label: 'Viewer' },
  { id: 'sim', label: 'Sim' },
  { id: 'car', label: 'Car' },
  { id: 'maintenance', label: 'Maintenance' },
  { id: 'settings', label: 'Settings' },
]

function App() {
  const [tab, setTab] = useState<Tab>('live')
  const [liveLayoutMode, setLiveLayoutMode] = useState<LiveLayoutMode>(loadLiveLayoutMode)
  const changeLiveLayoutMode = (mode: LiveLayoutMode) => {
    setLiveLayoutMode(mode)
    saveLiveLayoutMode(mode)
  }
  useEffect(() => setLiveShown(tab === 'live'), [tab])
  const info = useInfo()
  const version = info?.version
  const activeSetup = useActiveSetup()
  const saving = useSaveState()
  const testing = useTestMode()
  const [session, setSession] = useState<Session | null>(null)
  const [simOf, setSimOf] = useState<Session | null>(null)
  // simOf is only for going back from a simulated lap; don't keep that log once another is open.
  if (simOf && session && !session.simulated) setSimOf(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [setups, setSetups] = useState<Preset[] | 'manage' | null>(null)
  const [meter, setMeter] = useState<Meter | null>(null)
  const [watching, setWatching] = useState(false)
  const [waitingLive, setWaitingLive] = useState(false)
  const [helping, setHelping] = useState(false)
  const openingLog = useRef(false)
  const booted = useRef(false)

  useEffect(() => {
    if (!watching || tab !== 'viewer') return
    const tick = () => {
      if (document.hidden) return
      const s = liveSession()
      setWaitingLive(!s)
      if (s) setSession(s)
    }
    tick()
    const t = window.setInterval(tick, 1000)
    return () => window.clearInterval(t)
  }, [watching, tab])

  const load = async (open: () => Promise<Session | null>) => {
    if (openingLog.current) return
    openingLog.current = true
    setWatching(false)
    setLoading(true)
    setError('')
    try {
      const s = await open()
      if (s) {
        setSession(s)
        setTab('viewer')
        if (s.path !== TEST_LOG_PATH) lastLog.set(s.path)
      }
    } catch (e) {
      setError(errorText(e))
      setTab('viewer')
    } finally {
      openingLog.current = false
      setLoading(false)
    }
  }

  useEffect(() => {
    const first = firstBootLog()
    if (first) {
      if (!booted.current) {
        booted.current = true
        void load(() => openLog(first))
      }
      return
    }
    if (!askOnStart.get()) return
    let live = true
    LiveService.Presets()
      .then((p) => {
        if (live && ((p?.length ?? 0) > 0 || lastLog.get() || savedWorkbook())) setSetups(p ?? [])
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])

  useShortcuts((key) => {
    const at = /^mod\+([1-9])$/.exec(key)
    const to = at && TABS[Number(at[1]) - 1]
    if (to) setTab(to.id)
    else if (key === 'mod+o') void load(pickAndOpenLog)
    else if (key === '/') return focusFilter()
    else if (key === '?') setHelping(true)
    else return false
    return true
  })
  const reopen = lastLog.get()

  return (
    <div className="flex h-full max-w-full min-w-0 flex-col overflow-hidden select-none">
      <nav className="flex min-w-0 flex-wrap items-center gap-1 border-b border-zinc-800 px-3">
        <img
          src="/bulldog.png"
          alt="Georgia Bulldogs"
          className="mr-2 h-6 w-auto select-none"
          draggable={false}
        />
        <img
          src="/ugams-logo.png"
          alt="UGA Motorsports"
          title="UGA Motorsports"
          className="mr-2 h-5 w-auto select-none"
          draggable={false}
        />
        <h1 className="mr-4 text-sm font-semibold tracking-tight max-xl:sr-only">Dawg Viewer</h1>
        {TABS.map((t, i) => (
          <button
            key={t.id}
            type="button"
            title={`${MOD_LABEL}+${i + 1}`}
            onClick={() => setTab(t.id)}
            className={`border-b-2 px-3 py-2 text-sm ${
              tab === t.id
                ? 'border-red-500 text-zinc-100'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {t.label}
          </button>
        ))}
        <span className="ml-auto flex min-w-0 flex-wrap items-center gap-3">
          <span
            role="status"
            className={`max-w-56 truncate text-xs ${saving.phase === 'error' ? 'text-red-400' : 'text-zinc-500'}`}
            title={
              saving.phase === 'error'
                ? `Couldn't save to the config folder: ${saving.error}. The app keeps trying.`
                : activeSetup
                  ? `What you change is saved into presets/${activeSetup}.json in the config folder${info?.configDir?.path ? ` (${info.configDir.path})` : ''}`
                  : `This view has no name. It is kept in session.json in the config folder${info?.configDir?.path ? ` (${info.configDir.path})` : ''}. Name it in Setups to give it a file of its own.`
            }
          >
            {activeSetup || 'Unnamed view'}
            {saving.phase === 'error'
              ? " · couldn't save"
              : saving.phase === 'pending' || saving.phase === 'saving'
                ? ' · saving…'
                : saving.phase === 'saved'
                  ? ' · saved'
                  : ''}
          </span>
          <button
            type="button"
            className="rounded border border-zinc-700 px-2 py-0.5 text-xs text-zinc-400 hover:text-zinc-100"
            title="Make a new setup or switch to a saved one. The setup in use is saved as you work."
            onClick={() => setSetups('manage')}
          >
            Setups
          </button>
          {session && sampleLog() && session.path === sampleLog() && (
            <span
              className="rounded border border-sky-500/50 bg-sky-500/15 px-2 py-0.5 text-xs font-medium text-sky-200"
              title="This log comes with the app so there is something to look at. It is real data measured on the G26 (Run-1), not a session from your car. Open your own from the Logs tab."
            >
              SAMPLE LOG · measured on the G26, comes with the app
            </span>
          )}
          {testing && (
            <span className="rounded border border-amber-500/50 bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-300">
              TEST MODE · not real data
            </span>
          )}
          <button
            type="button"
            aria-pressed={testing}
            title={
              testing
                ? 'Stop the simulated car and go back to the logger'
                : 'Drive a simulated car through the Live tab and open a sample outing in the Viewer, to try the app without the car'
            }
            className={`rounded border px-2 py-0.5 text-xs ${
              testing
                ? 'border-amber-500/60 text-amber-200 hover:bg-amber-500/10'
                : 'border-zinc-700 text-zinc-400 hover:text-zinc-100'
            }`}
            onClick={() => {
              if (testing) {
                stopTestMode()
                return
              }
              startTestMode()
              setSession(testSession())
              setError('')
              setTab('live')
            }}
          >
            {testing ? 'Exit test mode' : 'Test mode'}
          </button>
          <button
            type="button"
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
            className="rounded border border-zinc-700 px-2 py-0.5 text-xs text-zinc-400 hover:text-zinc-100"
            onClick={() => setHelping(true)}
          >
            ?
          </button>
          {version && <span className="text-xs text-zinc-600">v{version}</span>}
        </span>
      </nav>
      {meter && (
        <Suspense fallback={null}>
          <LiveMeter meter={meter} shown={tab === 'live'} stop={() => setMeter(null)} />
        </Suspense>
      )}
      <div className={`min-h-0 min-w-0 flex-1 overflow-hidden ${tab === 'live' ? '' : 'hidden'}`}>
        <LiveView layoutMode={liveLayoutMode} shown={tab === 'live'} />
      </div>
      {tab === 'logs' && (
        <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
          <Suspense fallback={loadingView}>
            <LogsView opening={loading} onOpen={(path) => load(() => openLog(path))} />
          </Suspense>
        </div>
      )}
      <div className={`min-h-0 min-w-0 flex-1 overflow-hidden ${tab === 'viewer' ? '' : 'hidden'}`}>
        <Suspense fallback={loadingView}>
          {(tab === 'viewer' || loading || session) && (
            <ViewerView
              session={session}
              loading={loading}
              error={error}
              shown={tab === 'viewer'}
              reopen={reopen || undefined}
              onReopen={() => void load(() => openLog(reopen))}
              onOpenFile={() => load(pickAndOpenLog)}
              watching={watching}
              waitingLive={watching && waitingLive}
              onWatchLive={() => {
                setError('')
                setWatching(true)
              }}
              onStopLive={() => {
                setWatching(false)
                setSession((s) => (s?.path === LIVE_PATH ? null : s))
              }}
              onReload={() =>
                session &&
                load(async () =>
                  session.path === TEST_LOG_PATH
                    ? testSession()
                    : session.path === LIVE_PATH
                      ? liveSession()
                      : session.simulated
                        ? session
                        : openLog(session.path),
                )
              }
            />
          )}
        </Suspense>
      </div>
      {tab === 'sim' && (
        <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
          <Suspense fallback={loadingView}>
            <SimView
              session={session?.simulated ? simOf : session}
              onView={(made) => {
                if (!session?.simulated) setSimOf(session)
                setWatching(false)
                setError('')
                showSimSheet(new Set(made.channels.map((c) => c.id)))
                setSession(made)
                setTab('viewer')
              }}
            />
          </Suspense>
        </div>
      )}
      {tab === 'car' && (
        <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
          <Suspense fallback={loadingView}>
            <CarView />
          </Suspense>
        </div>
      )}
      {tab === 'maintenance' && (
        <Suspense fallback={loadingView}>
          <MaintenanceView
            opening={loading}
            onOpen={(path, maintenance) =>
              void load(async () => ({ ...(await openLog(path)), maintenance }))
            }
            meter={meter}
            setMeter={setMeter}
          />
        </Suspense>
      )}
      {tab === 'settings' && (
        <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
          <SettingsView layoutMode={liveLayoutMode} onLayoutMode={changeLiveLayoutMode} />
        </div>
      )}
      {helping && <ShortcutsDialog onClose={() => setHelping(false)} />}
      {setups && (
        <SetupsDialog
          startup={setups !== 'manage'}
          initialPresets={setups === 'manage' ? undefined : setups}
          openLog={
            session &&
            !session.simulated &&
            session.path !== TEST_LOG_PATH &&
            session.path !== LIVE_PATH
              ? session.path
              : undefined
          }
          onOpenLog={(path) => void load(() => openLog(path))}
          onClose={() => setSetups(null)}
        />
      )}
    </div>
  )
}

export default App
