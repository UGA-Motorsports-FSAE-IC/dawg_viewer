import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { LogService } from '../../bindings/dawg_viewer/services'
import type * as M from '../../bindings/dawg_viewer/internal/maintenance/models'
import type { Session } from '../data/session'
import { download } from '../state/storage'
import { Editor } from './Editor'
import type { Edit } from './changes'
import {
  active,
  classify,
  csv,
  date,
  labels,
  measured,
  metrics,
  needsReview,
  normalize,
  outstanding,
  schedule,
  usage,
  type Book,
} from './model'
import {
  Components,
  Empty,
  History,
  Inspections,
  ScheduleList,
  UsagePanel,
  type Context,
} from './Panels'
import type { Meter } from './LiveMeter'
import './maintenance.css'

const tabs = ['Dashboard', 'Components', 'Schedule', 'Usage', 'Inspections', 'History'] as const
type Tab = (typeof tabs)[number]
interface Props {
  opening: boolean
  onOpen: (path: string, event?: Session['maintenance']) => void
  meter: Meter | null
  setMeter: (m: Meter | null) => void
}

function exportUsage({ book, rows, now }: Context) {
  const header = [
    'Component',
    'Serial',
    'System',
    ...metrics.map((k) => labels[k]),
    'Unverified recordings',
    'Total cost',
  ]
  const lines = book.parts.map((p) => {
    const u = usage(book, rows, now, { part: p.id })
    return [
      p.name,
      p.serial,
      p.category,
      ...metrics.map((k) => measured(u, k)),
      u.uncertain ? 'Yes' : 'No',
      book.entries.reduce((n, e) => n + (e.part === p.id && !e.void ? e.cost : 0), p.cost),
    ]
  })
  download('component-usage.csv', csv([header, ...lines]))
}

function Dashboard({
  ctx,
  go,
  meter,
  setMeter,
}: {
  ctx: Context
  go: (t: Tab) => void
  meter: Meter | null
  setMeter: Props['setMeter']
}) {
  const { vehicle, now, book, schedules, rows, edit } = ctx
  const fits = book.fits.filter((f) => f.vehicle === vehicle.id && active(f, now))
  const installed = schedules.filter((s) => fits.some((f) => f.part === s.rule.part))
  const due = installed.filter((s) => s.status === 'Due' || s.status === 'Inspect')
  const soon = installed.filter((s) => s.status === 'Due soon')
  const checks = book.checks.filter((c) => c.vehicle === vehicle.id && outstanding(c))
  const totals = usage(book, rows, now, { vehicle: vehicle.id })
  const review = rows.filter(needsReview)
  const next = installed
    .filter((s) => !s.rule.disabled && !s.incomplete)
    .flatMap((s) =>
      s.intervals
        .filter((i) => i.metric === 'hours' && i.quality === 'Recorded')
        .map((i) => ({ name: s.rule.name, remaining: i.limit - i.value })),
    )
    .sort((a, b) => a.remaining - b.remaining)[0]
  return (
    <>
      <div className="summary-grid">
        <button onClick={() => go('Schedule')}>
          Due or inspect<strong className={due.length ? 'red' : ''}>{due.length}</strong>
        </button>
        <button onClick={() => go('Schedule')}>
          Due soon<strong className={soon.length ? 'gold' : ''}>{soon.length}</strong>
        </button>
        <button onClick={() => go('Inspections')}>
          Open inspections<strong className={checks.length ? 'red' : ''}>{checks.length}</strong>
        </button>
        <button onClick={() => go('Components')}>
          Installed<strong>{fits.length}</strong>
        </button>
      </div>
      {!!review.length && (
        <article className="line">
          <b className="gold">
            {review.length} {review.length === 1 ? 'recording needs' : 'recordings need'} review
          </b>
          <span>Held out of totals until resolved.</span>
          <button className="push" onClick={() => go('Usage')}>
            Review usage
          </button>
        </article>
      )}
      <div className="line">
        <h2>{vehicle.name} · installed components</h2>
        <button className="primary push" onClick={() => edit({ kind: 'Component' })}>
          Add component
        </button>
      </div>
      {!fits.length ? (
        <Empty>
          Install a component with its original date, then add a service interval or a telemetry
          condition under Components.
        </Empty>
      ) : !installed.length ? (
        <Empty>No scheduled work yet. Add a schedule to a component to see it here.</Empty>
      ) : (
        <ScheduleList ctx={ctx} items={installed} />
      )}
      {checks.map((c) => (
        <article key={c.id} className="line">
          <b className="red">{c.name}</b>
          {c.results
            ?.filter((r) => r.status === 'Fail')
            .map((r) => r.item)
            .join(', ')}{' '}
          · {date(c.at)}
          <button className="push" onClick={() => go('Inspections')}>
            View findings
          </button>
        </article>
      ))}
      <div className="line">
        <h2>Recorded usage</h2>
        <button className="push" onClick={() => go('Usage')}>
          View coverage
        </button>
      </div>
      <div className="counters">
        {['hours', 'km', 'sessions', 'testing', 'heat'].map((k) => (
          <div key={k}>
            {labels[k]}
            <strong>{measured(totals, k)}</strong>
          </div>
        ))}
      </div>
      <article className="line">
        <div>
          <h3>Live engine time</h3>
          <p>
            Estimate runtime from now on the Live tab. Only finalized recordings update saved
            totals.
          </p>
        </div>
        <button className="push" onClick={() => setMeter(meter ? null : { vehicle, next })}>
          {meter ? 'Stop estimate · ' + meter.vehicle.name : 'Start live estimate'}
        </button>
      </article>
    </>
  )
}

function useMaintenance() {
  const [snapshot, setSnapshot] = useState<M.Snapshot>()
  const [selected, select] = useState('')
  const [now, setNow] = useState(Date.now)
  const [editor, setEditor] = useState<Edit>()
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const busy = useRef(false)
  const request = useRef(0)
  const refresh = useCallback(async () => {
    const n = ++request.current
    try {
      const next = await LogService.Maintenance()
      if (n === request.current) {
        setSnapshot(next)
        setNow(Date.now())
        setError('')
      }
    } catch (e) {
      if (n === request.current) setError(String(e))
    }
  }, [])
  useEffect(() => {
    const timer = window.setTimeout(refresh, 0)
    return () => window.clearTimeout(timer)
  }, [refresh])
  const pending = snapshot?.records?.filter((r) => r.pending).length ?? 0
  useEffect(() => {
    if (editor || saving || !snapshot) return
    const timer = window.setTimeout(refresh, pending ? 1500 : 15000)
    return () => clearTimeout(timer)
  }, [refresh, editor, saving, pending, snapshot])
  const data = useMemo(() => {
    if (!snapshot) return
    const book = normalize(snapshot.book),
      rows = classify(snapshot.records ?? [], now)
    return { book, rows, schedules: schedule(book, rows, now) }
  }, [snapshot, now])
  const mutate = async (fn: () => Promise<void>, vehicle?: string) => {
    if (busy.current) return
    busy.current = true
    setSaving(true)
    request.current++
    try {
      await fn()
      if (vehicle) select(vehicle)
      setEditor(undefined)
      await refresh()
    } catch (e) {
      setError(String(e))
    } finally {
      busy.current = false
      setSaving(false)
    }
  }
  const save = (b: Book, label: string, vehicle?: string) =>
    void mutate(() => LogService.SaveMaintenance(b, label), vehicle)
  const edit = (e: Edit) => {
    request.current++
    setError('')
    setEditor(e)
  }
  return {
    snapshot,
    error,
    selected,
    select,
    saving,
    pending,
    refresh,
    data,
    editor,
    setEditor,
    setError,
    mutate,
    save,
    edit,
    now,
  }
}

export default function MaintenanceView({ opening, onOpen, meter, setMeter }: Props) {
  const [tab, go] = useState<Tab>('Dashboard')
  const {
    snapshot,
    error,
    selected,
    select,
    saving,
    pending,
    refresh,
    data,
    editor,
    setEditor,
    setError,
    mutate,
    save,
    edit,
    now,
  } = useMaintenance()
  const vehicle = data?.book.vehicles.find((v) => v.id === selected) ?? data?.book.vehicles[0]
  const ctx: Context | undefined =
    data && vehicle
      ? {
          ...data,
          vehicle,
          now,
          save,
          edit,
          open: (r, offset) => {
            const row = data.rows.find((x) => x.id === r.id && x.revision === r.revision)
            const markers =
              row?.report.events
                ?.filter((e) => e.kind === 'condition')
                .map((e) => e.offset / 1000) ?? []
            onOpen('library:' + r.id + ':' + r.revision, {
              markers,
              focus: offset === undefined ? undefined : offset / 1000,
            })
          },
        }
      : undefined
  return (
    <main className="maintenance">
      <div className="workbench">
        <header>
          <h1>Maintenance</h1>
          {ctx && (
            <>
              <select
                aria-label="Current vehicle"
                value={ctx.vehicle.id}
                onChange={(e) => select(e.target.value)}
              >
                {ctx.book.vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
              <button onClick={() => edit({ kind: 'Vehicle', vehicle: ctx.vehicle })}>
                Vehicle settings
              </button>
              <button onClick={() => edit({ kind: 'Vehicle' })}>Add vehicle</button>
              <div className="actions">
                <small aria-live="polite">
                  {opening
                    ? 'Opening log…'
                    : saving
                      ? 'Saving…'
                      : pending
                        ? 'Calculating ' + pending + ' logs'
                        : 'Saved · v' + ctx.book.version}
                </small>
                <button disabled={saving} onClick={() => void refresh()}>
                  Refresh
                </button>
                <button onClick={() => exportUsage(ctx)}>CSV</button>
                <button
                  onClick={() => download('maintenance.json', JSON.stringify(snapshot, null, 2))}
                >
                  Export JSON
                </button>
              </div>
            </>
          )}
        </header>
        {error && !editor && (
          <div className="line" role="alert">
            {error}
            <button onClick={() => void refresh()}>Retry</button>
          </div>
        )}
        {!data && !error && <p>Opening library…</p>}
        {data && !ctx && (
          <section className="intro">
            <small>VEHICLE SETUP</small>
            <h2>Start tracking a vehicle</h2>
            <p>
              Choose how to read your recordings, install components, then set service intervals.
              The tracker keeps your records in the local session library.
            </p>
            <button className="primary" onClick={() => edit({ kind: 'Vehicle' })}>
              Add vehicle
            </button>
          </section>
        )}
        {ctx && (
          <>
            <nav>
              {tabs.map((t) => (
                <button key={t} aria-pressed={t === tab} onClick={() => go(t)}>
                  {t}
                </button>
              ))}
            </nav>
            <section key={ctx.vehicle.id} className="stack">
              {tab === 'Dashboard' && (
                <Dashboard ctx={ctx} go={go} meter={meter} setMeter={setMeter} />
              )}
              {tab === 'Components' && <Components ctx={ctx} />}
              {tab === 'Usage' && (
                <UsagePanel
                  ctx={ctx}
                  recalculate={() => void mutate(() => LogService.RecalculateMaintenance())}
                />
              )}
              {tab === 'History' && <History ctx={ctx} />}
              {tab === 'Inspections' && <Inspections ctx={ctx} />}
              {tab === 'Schedule' && (
                <>
                  <h2>Service schedule · all components</h2>
                  <div className="line">
                    <select
                      aria-label="Add schedule for component"
                      value=""
                      onChange={(e) => {
                        const part = ctx.book.parts.find((p) => p.id === e.target.value)
                        if (part) edit({ kind: 'Schedule', part })
                      }}
                    >
                      <option value="">Add schedule for…</option>
                      {ctx.book.parts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} {p.serial}
                        </option>
                      ))}
                    </select>
                    <button onClick={() => go('Components')}>Manage components</button>
                  </div>
                  {!ctx.schedules.length && (
                    <Empty>
                      Choose a component to set up its first service interval or inspection
                      condition.
                    </Empty>
                  )}
                  <ScheduleList ctx={ctx} items={ctx.schedules} />
                </>
              )}
            </section>
          </>
        )}
        {data && editor && (
          <Editor
            edit={editor}
            book={data.book}
            records={data.rows}
            vehicle={vehicle?.id ?? ''}
            saving={saving}
            error={error}
            close={() => {
              setError('')
              setEditor(undefined)
            }}
            save={save}
          />
        )}
      </div>
    </main>
  )
}
