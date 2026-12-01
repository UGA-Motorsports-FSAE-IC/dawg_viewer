import { useCallback, useEffect, useMemo, useState } from 'react'
import { LogService } from '../../bindings/dawg_viewer/services'
import type { Session as LibrarySession } from '../../bindings/dawg_viewer/internal/sessionlibrary/models'
import type { Session } from '../data/session'
import type { Lap } from '../analysis/track'
import { beaconCrossings, findGps } from '../analysis/track'
import { sessionDistance, sessionLaps } from '../viewer/analysis'
import { useSplits, useTrack } from '../state/analysis'
import { openLog } from '../viewer/openLog'
import { load, save } from '../state/storage'
import { toolbarButton } from '../ui'

export interface Trace {
  path: string
  lap: number
  color: string
}
const COLORS = ['#f87171', '#60a5fa', '#34d399', '#fbbf24', '#c084fc']
export interface ComparisonState {
  traces: { trace: Trace; session: Session; start: number; end: number; axis: Float64Array }[]
  alignment: 'time' | 'distance'
  normalize: boolean
}
const valid = (value: unknown): value is Trace[] =>
  Array.isArray(value) &&
  value.every(
    (t) => typeof t.path === 'string' && Number.isInteger(t.lap) && typeof t.color === 'string',
  )

export function ComparisonPanel({
  base,
  laps,
  onClose,
  onChange,
}: {
  base: Session
  laps: Lap[]
  onClose: () => void
  onChange: (state: ComparisonState) => void
}) {
  const key = `comparison.${base.path}`
  const [traces, setTraces] = useState<Trace[]>(() =>
    load(key, [{ path: base.path, lap: 0, color: COLORS[0] }], valid),
  )
  const [library, setLibrary] = useState<LibrarySession[]>([])
  const [loaded, setLoaded] = useState<Record<string, Session>>({ [base.path]: base })
  const [alignment, setAlignment] = useState<'time' | 'distance'>(() =>
    load(`${key}.axis`, 'time', (v): v is 'time' | 'distance' => v === 'time' || v === 'distance'),
  )
  const [error, setError] = useState('')
  const track = useTrack()
  const splits = useSplits()
  const lapsFor = useCallback(
    (session: Session) => {
      if (session.path === base.path) return laps
      const gps = findGps(session.channels)
      const distance = sessionDistance(session, gps, track).distance
      const mode = session.fixedLaps ? 'manual' : (track.lapMode ?? 'loop')
      const crossings =
        gps && track.beacon && (mode === 'loop' || mode === 'gates')
          ? beaconCrossings(session.time, gps, track.beacon, track.radius, track.minLap)
          : []
      const finishes =
        gps && track.finish && mode === 'gates'
          ? beaconCrossings(session.time, gps, track.finish, track.radius, 1)
          : []
      return sessionLaps(
        session,
        distance,
        crossings,
        finishes,
        session.fixedLaps ?? splits[session.path],
        mode,
        undefined,
        track.runLength,
      )
    },
    [base.path, laps, splits, track],
  )
  useEffect(() => {
    void LogService.Sessions(false).then(
      (items) => setLibrary(items ?? []),
      (e: unknown) => setError(String(e)),
    )
  }, [])
  useEffect(() => {
    save(key, traces)
  }, [key, traces])
  useEffect(() => {
    save(`${key}.axis`, alignment)
  }, [key, alignment])
  const prepared = useMemo(
    () =>
      traces.flatMap((trace) => {
        if (trace.path === base.path && trace.lap === 0) return []
        const session = loaded[trace.path]
        if (!session) return []
        const lap = trace.lap
          ? lapsFor(session).find((l) => l.kind === 'lap' && l.number === trace.lap)
          : undefined
        const start = lap?.start ?? 0
        const end = lap?.end ?? session.time.length - 1
        const axis =
          alignment === 'distance'
            ? sessionDistance(session, findGps(session.channels), track).distance
            : session.time
        return axis && end > start && (alignment === 'time' || lap)
          ? [{ trace, session, start, end, axis }]
          : []
      }),
    [traces, loaded, lapsFor, alignment, track, base.path],
  )
  useEffect(
    () => onChange({ traces: prepared, alignment, normalize: track.normalize }),
    [prepared, alignment, track.normalize, onChange],
  )
  useEffect(() => {
    let active = true
    for (const trace of traces) {
      if (trace.path === base.path || loaded[trace.path]) continue
      void openLog(trace.path).then(
        (session) => {
          if (active) setLoaded((old) => ({ ...old, [trace.path]: session }))
        },
        (e: unknown) => {
          if (active) setError(String(e))
        },
      )
    }
    return () => {
      active = false
    }
  }, [base.path, loaded, traces])
  const add = (path: string) =>
    setTraces((old) => [...old, { path, lap: 0, color: COLORS[old.length % COLORS.length] }])
  return (
    <section className="border-b border-zinc-800 bg-zinc-950 p-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="mr-auto text-sm">Compare recordings</strong>
        <select
          aria-label="Add session"
          value=""
          onChange={(e) => {
            if (e.target.value) add(e.target.value)
          }}
          className="bg-zinc-900"
        >
          <option value="">Add session…</option>
          {library.map((item) => (
            <option key={item.id} value={`library:${item.id}:${item.revision}`}>
              {item.name} · v{item.revision}
            </option>
          ))}
        </select>
        <select
          aria-label="Align traces by"
          value={alignment}
          onChange={(e) => setAlignment(e.target.value as 'time' | 'distance')}
          className="bg-zinc-900"
        >
          <option value="time">Elapsed time</option>
          <option value="distance">Lap distance</option>
        </select>
        <button className={toolbarButton} onClick={onClose}>
          Close
        </button>
      </div>
      {error && <p className="text-red-300">{error}</p>}
      {alignment === 'distance' && (
        <p className="mt-2 text-zinc-400">Select a lap with GPS distance for each trace.</p>
      )}
      <div className="my-2 flex flex-wrap gap-2">
        {traces.map((trace, i) => {
          const session = loaded[trace.path]
          const choices = session ? lapsFor(session) : []
          return (
            <span
              key={i}
              className="rounded border border-zinc-700 px-2 py-1"
              style={{ borderColor: trace.color }}
            >
              {session?.name ?? trace.path}
              <select
                aria-label={`Lap for trace ${i + 1}`}
                value={trace.lap}
                className="ml-2 bg-zinc-900"
                onChange={(e) =>
                  setTraces((old) =>
                    old.map((t, j) => (j === i ? { ...t, lap: Number(e.target.value) } : t)),
                  )
                }
              >
                <option value={0}>Whole recording</option>
                {choices
                  .filter((l) => l.kind === 'lap')
                  .map((lap) => (
                    <option key={lap.key} value={lap.number}>
                      Lap {lap.number}
                    </option>
                  ))}
              </select>
              <button
                aria-label={`Remove trace ${i + 1}`}
                className="ml-2"
                onClick={() => setTraces((old) => old.filter((_, j) => j !== i))}
              >
                ×
              </button>
            </span>
          )
        })}
      </div>
    </section>
  )
}
