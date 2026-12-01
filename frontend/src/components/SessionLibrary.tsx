import { useCallback, useEffect, useState } from 'react'
import { LogService } from '../../bindings/dawg_viewer/services'
import type {
  Session as LibrarySession,
  Revision,
  SourceFile,
} from '../../bindings/dawg_viewer/internal/sessionlibrary/models'
import { toolbarButton } from '../ui'

interface Props {
  onOpen: (path: string) => void
  opening: boolean
}

export function SessionLibrary({ onOpen, opening }: Props) {
  const [sessions, setSessions] = useState<LibrarySession[]>([])
  const [deleted, setDeleted] = useState(false)
  const [selected, setSelected] = useState('')
  const [history, setHistory] = useState<Revision[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')
  const [summary, setSummary] = useState('')
  const [showFiles, setShowFiles] = useState(false)
  const [files, setFiles] = useState<SourceFile[]>([])
  const [status, setStatus] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const refresh = useCallback(async () => {
    const next = (await LogService.Sessions(deleted)) ?? []
    let changed = JSON.stringify(sessions) !== JSON.stringify(next)
    setSessions(changed ? next : sessions)
    if (showFiles) {
      const nextFiles = (await LogService.LibraryFiles()) ?? []
      const filesChanged = JSON.stringify(files) !== JSON.stringify(nextFiles)
      changed ||= filesChanged
      setFiles(filesChanged ? nextFiles : files)
    }
    return changed
  }, [deleted, showFiles, sessions, files])
  useEffect(() => {
    void LogService.Sessions(deleted).then(
      (items) => setSessions(items ?? []),
      (e: unknown) => setError(String(e)),
    )
  }, [deleted])
  useEffect(() => {
    if (!selected) return
    void LogService.SessionHistory(selected).then(
      (items) => setHistory(items ?? []),
      (e: unknown) => setError(String(e)),
    )
  }, [selected])
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await action()
      await refresh()
      if (selected) setHistory((await LogService.SessionHistory(selected)) ?? [])
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }
  const pick = async () => LogService.PickFile()
  const importFile = async () => {
    setBusy(true)
    setError('')
    setStatus('')
    try {
      const path = await pick()
      if (!path) {
        setStatus('File import cancelled')
        return
      }
      await LogService.ImportSession(path)
      await refresh()
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }
  const replace = () =>
    run(async () => {
      const path = await pick()
      if (path) await LogService.ReplaceSession(selected, path)
    })
  const rename = () => {
    const name = window.prompt('Session name', sessions.find((s) => s.id === selected)?.name)
    if (name) void run(() => LogService.RenameSession(selected, name))
  }
  const inspect = () =>
    run(async () => {
      const result = await LogService.InspectSession(selected)
      setSummary(
        `${result.rows} rows · ${result.duration.toFixed(1)} s · ${(result.channels ?? []).join(', ')}`,
      )
    })
  return (
    <section className="flex min-h-0 flex-1 flex-col border-b border-zinc-800 px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-sm font-medium">Session library</h2>
        <button
          className={toolbarButton}
          onClick={() => {
            setShowFiles(!showFiles)
            setSelected('')
            setHistory([])
            if (!showFiles)
              void LogService.LibraryFiles().then(
                (items) => setFiles(items ?? []),
                (e: unknown) => setError(String(e)),
              )
          }}
          aria-pressed={showFiles}
        >
          {showFiles ? 'Show sessions' : 'Show files'}
        </button>
        <input
          aria-label={showFiles ? 'Filter files' : 'Filter sessions'}
          placeholder={showFiles ? 'Filter files' : 'Filter sessions'}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1"
        />
        <button className={toolbarButton} disabled={busy} onClick={importFile}>
          Import file…
        </button>
        {!showFiles && (
          <div
            className="flex rounded border border-zinc-700"
            role="group"
            aria-label="Session list"
          >
            {([false, true] as const).map((item) => (
              <button
                key={String(item)}
                type="button"
                className={`${toolbarButton} ${deleted === item ? 'bg-zinc-700 text-white' : ''}`}
                disabled={busy}
                aria-pressed={deleted === item}
                onClick={() => {
                  setDeleted(item)
                  setSelected('')
                  setHistory([])
                }}
              >
                {item ? 'Trash' : 'Sessions'}
              </button>
            ))}
          </div>
        )}
        <button
          className={toolbarButton}
          disabled={busy || refreshing}
          onClick={() => {
            setRefreshing(true)
            setStatus('Refreshing…')
            void refresh()
              .then(
                (changed) => setStatus(changed ? 'Updated' : 'Up to date'),
                (e: unknown) => setError(String(e)),
              )
              .finally(() => setRefreshing(false))
          }}
        >
          {refreshing ? '⟳ Refreshing…' : 'Refresh'}
        </button>
      </div>
      {error && <p className="text-red-300">{error}</p>}
      {status && (
        <p className="text-zinc-400" role="status">
          {status}
        </p>
      )}
      <div className="mt-2 min-h-0 flex-1 overflow-y-auto">
        {showFiles &&
          files
            .filter((f) => f.path.toLowerCase().includes(query.toLowerCase()))
            .map((f) => (
              <div key={f.path} className="flex gap-3 border-b border-zinc-800 px-3 py-2">
                <span className="min-w-0 flex-1 truncate" title={f.path}>
                  {f.path}
                </span>
                {f.sessionId && (
                  <span className="text-zinc-400">
                    {sessions.find((s) => s.id === f.sessionId)?.name ?? f.sessionId}
                  </span>
                )}
                <span className="text-zinc-400">{f.status}</span>
              </div>
            ))}
        {!showFiles &&
          sessions
            .filter((s) => s.name.toLowerCase().includes(query.toLowerCase()))
            .map((s) => (
              <div key={s.id} className="border-b border-zinc-800">
                <button
                  className={`w-full px-3 py-2 text-left hover:bg-zinc-800 ${selected === s.id ? 'bg-zinc-800' : ''}`}
                  onClick={() => {
                    setSelected(s.id)
                    setSummary('')
                  }}
                  onDoubleClick={() => !opening && !deleted && onOpen(`library:${s.id}`)}
                >
                  {s.name} · rev {s.revision} · {s.source}
                </button>
              </div>
            ))}
      </div>
      {!showFiles && selected && sessions.some((s) => s.id === selected) && (
        <div className="flex flex-wrap items-center gap-2">
          {!deleted && (
            <>
              <button
                className={toolbarButton}
                disabled={opening || busy}
                onClick={() => onOpen(`library:${selected}`)}
              >
                Open
              </button>
              <button className={toolbarButton} disabled={busy} onClick={replace}>
                Replace…
              </button>
              <button className={toolbarButton} disabled={busy} onClick={rename}>
                Rename
              </button>
              <button className={toolbarButton} disabled={busy} onClick={inspect}>
                Inspect
              </button>
              <button
                className={toolbarButton}
                disabled={busy}
                onClick={() => void run(() => LogService.TrashSession(selected))}
              >
                Remove
              </button>
            </>
          )}
          {deleted && (
            <button
              className={toolbarButton}
              disabled={busy}
              onClick={() => void run(() => LogService.RestoreSession(selected))}
            >
              Restore
            </button>
          )}
          <span className="text-zinc-400">History</span>
          {history.map((r) => (
            <button
              key={r.number}
              title={r.origin}
              className={toolbarButton}
              disabled={opening || deleted}
              onClick={() => onOpen(`library:${selected}:${r.number}`)}
            >
              v{r.number}
            </button>
          ))}
          {summary && <span className="text-zinc-400">{summary}</span>}
        </div>
      )}
    </section>
  )
}
