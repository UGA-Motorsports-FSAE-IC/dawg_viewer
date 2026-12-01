import { useCallback, useEffect, useState } from 'react'
import { LogService } from '../../bindings/dawg_viewer/services'
import type {
  Session as LibrarySession,
  Revision,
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
  const [mergeIds, setMergeIds] = useState<string[]>([])
  const [summary, setSummary] = useState('')
  const refresh = useCallback(async () => {
    setSessions((await LogService.Sessions(deleted)) ?? [])
  }, [deleted])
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
  const importFile = () =>
    run(async () => {
      const path = await pick()
      if (path) await LogService.ImportSession(path)
    })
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
    <section className="border-b border-zinc-800 px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-sm font-medium">Session library</h2>
        <input
          aria-label="Filter sessions"
          placeholder="Filter sessions"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1"
        />
        <button className={toolbarButton} disabled={busy} onClick={importFile}>
          Import file…
        </button>
        <button className={toolbarButton} disabled={busy} onClick={() => setDeleted(!deleted)}>
          {deleted ? 'Sessions' : 'Trash'}
        </button>
        <button
          className={toolbarButton}
          disabled={busy}
          onClick={() => void refresh().catch((e: unknown) => setError(String(e)))}
        >
          Refresh
        </button>
      </div>
      {error && <p className="text-red-300">{error}</p>}
      <div className="mt-2 max-h-32 overflow-y-auto">
        {sessions
          .filter((s) => s.name.toLowerCase().includes(query.toLowerCase()))
          .map((s) => (
            <span key={s.id} className="mr-2 inline-flex items-center gap-1">
              {!deleted && (
                <input
                  aria-label={`Merge ${s.name}`}
                  type="checkbox"
                  checked={mergeIds.includes(s.id)}
                  onChange={() =>
                    setMergeIds((old) =>
                      old.includes(s.id) ? old.filter((id) => id !== s.id) : [...old, s.id],
                    )
                  }
                />
              )}
              <button
                className={`mb-1 rounded px-2 py-1 ${selected === s.id ? 'bg-zinc-700' : 'bg-zinc-900'}`}
                onClick={() => {
                  setSelected(s.id)
                  setSummary('')
                }}
                onDoubleClick={() => !opening && !deleted && onOpen(`library:${s.id}`)}
              >
                {s.name} · rev {s.revision} · {s.source}
              </button>
            </span>
          ))}
      </div>
      {!deleted && (
        <button
          className={toolbarButton}
          disabled={busy || mergeIds.length < 2}
          onClick={() =>
            void run(async () => {
              await LogService.MergeSessions(mergeIds)
              setMergeIds([])
            })
          }
        >
          Merge selected in selection order
        </button>
      )}
      {!deleted && (
        <button
          className={toolbarButton}
          disabled={busy || mergeIds.length !== 2}
          onClick={() =>
            void run(async () => {
              const comparison = await LogService.CompareSessions(mergeIds[0], mergeIds[1])
              setSummary(
                `${comparison.left.duration.toFixed(1)} s / ${comparison.right.duration.toFixed(1)} s · Shared channels: ${(comparison.sharedChannels ?? []).join(', ')}`,
              )
            })
          }
        >
          Compare selected
        </button>
      )}
      {selected && sessions.some((s) => s.id === selected) && (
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
