import { useState } from 'react'
import type * as M from '../../bindings/dawg_viewer/internal/maintenance/models'
import { LogService } from '../../bindings/dawg_viewer/services'
import { download } from '../state/storage'
import {
  active,
  date,
  labels,
  measured,
  metrics,
  needsReview,
  outstanding,
  number,
  usage,
  type Book,
  type Recording,
  type Schedule,
  type Usage,
} from './model'
import { keyOf, type Edit } from './changes'

export interface Context {
  book: Book
  rows: Recording[]
  now: number
  vehicle: M.Vehicle
  schedules: Schedule[]
  edit: (e: Edit) => void
  save: (b: Book, label: string) => void
  open: (r: { id: string; revision: number }, offset?: number) => void
}
export function Badge({ text }: { text: string }) {
  const color = ['Due', 'Inspect', 'Fail', 'Error', 'Overlap', 'Failed'].includes(text)
    ? 'red'
    : ['Review', 'Due soon', 'Check data', 'Awaiting inspection', 'Awaiting repair'].includes(text)
      ? 'gold'
      : ['Counted', 'On track', 'Pass', 'Installed', 'Resolved'].includes(text)
        ? 'green'
        : ''
  return <span className={'badge ' + color}>{text}</span>
}
export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="empty">{children}</div>
}

function Counters({ u }: { u: Usage }) {
  return (
    <div className="counters">
      {metrics
        .filter((k) => k !== 'days')
        .map((k) => (
          <div key={k}>
            {labels[k]}
            <strong>{measured(u, k)}</strong>
            {!['sessions', 'testing'].includes(k) && (
              <small>
                {u.duration ? Math.round((100 * (u.coverage[k] ?? 0)) / u.duration) : 0}% coverage
              </small>
            )}
          </div>
        ))}
    </div>
  )
}

export function ScheduleList({ ctx, items }: { ctx: Context; items: Schedule[] }) {
  const { book, edit, open } = ctx
  return (
    <div className="stack">
      {items.map(({ rule: r, intervals, events, status, reset, incomplete, ratio }) => {
        const part = book.parts.find((p) => p.id === r.part)!
        const template = book.templates.find((t) => t.id === r.template)
        const installed = book.fits.find((f) => f.part === r.part && active(f, ctx.now))
        return (
          <article key={r.id} className="task">
            <div className="line">
              <Badge text={status} />
              <h3>{r.name}</h3>
              <span>
                {part.name} {part.serial}
              </span>
              <small>
                {r.severity} · {reset ? 'Serviced ' + date(reset) : 'Since installation'}
              </small>
              <div className="actions">
                <button onClick={() => edit({ kind: 'Schedule', rule: r, part })}>Edit</button>
                {template && (
                  <button
                    onClick={() =>
                      edit({ kind: 'Inspection', template, vehicle: installed?.vehicle })
                    }
                  >
                    Inspect
                  </button>
                )}
                <button onClick={() => edit({ kind: 'Work', rule: r, part })}>Log work</button>
              </div>
            </div>
            {intervals.length > 0 && (
              <div className="track">
                <div
                  style={{
                    width: Math.min(100, Math.max(0, ratio * 100)) + '%',
                    background:
                      ratio >= 1 ? '#f87171' : ratio * 100 >= r.warning ? '#fbbf24' : '#a1a1aa',
                  }}
                />
              </div>
            )}
            <div className="line">
              {intervals.map((i) => (
                <span key={i.metric}>
                  {labels[i.metric]}{' '}
                  <b>
                    {i.quality === 'Unknown' ? '—' : number(i.value)} / {number(i.limit)}
                  </b>
                  {i.quality !== 'Recorded' && ' · ' + i.quality}
                  {i.quality !== 'Unknown' &&
                    ' · ' +
                      number(Math.abs(i.limit - i.value)) +
                      (i.value > i.limit ? ' over' : ' left')}
                </span>
              ))}
            </div>
            {r.channel && (
              <p>
                {r.channel} {r.below ? 'below' : 'above'} {r.threshold} for {r.duration} s{' '}
                {r.minRPM > 0 ? 'at ≥ ' + r.minRPM + ' RPM' : ''}
              </p>
            )}
            {incomplete && !r.disabled && (
              <small className="gold">
                Some usage is unverified. Check recording assignments and channel coverage.
              </small>
            )}
            {events.map(({ record, event }, i) => (
              <div className="line" key={i}>
                <button onClick={() => open(record, event.offset)}>
                  View event · {record.name} +{number(event.offset / 1000)} s
                </button>
                {date(record.start + event.offset)} · {r.channel} {number(event.value)}
              </div>
            ))}
          </article>
        )
      })}
    </div>
  )
}

export function Components({ ctx }: { ctx: Context }) {
  const { book, vehicle, edit, rows, now, schedules } = ctx
  const [query, filter] = useState('')
  const [scope, setScope] = useState('All components')
  const parts = book.parts.filter((p) => {
    const fit = book.fits.find((f) => f.part === p.id && active(f, now))
    return (
      (scope === 'All components' ||
        (scope === 'Installed here' ? fit?.vehicle === vehicle.id : !fit)) &&
      [p.name, p.serial, p.category, p.owner, p.number, fit?.position]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase())
    )
  })
  return (
    <>
      <div className="line">
        <input
          data-filter
          placeholder="Find a component"
          value={query}
          onChange={(e) => filter(e.target.value)}
        />
        <select value={scope} onChange={(e) => setScope(e.target.value)}>
          {['All components', 'Installed here', 'Off car'].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <button className="primary push" onClick={() => edit({ kind: 'Component' })}>
          Add component
        </button>
      </div>
      {!parts.length && (
        <Empty>
          {book.parts.length
            ? 'No matching components.'
            : 'Add a component, then enter its installation date to start tracking usage.'}
        </Empty>
      )}
      {parts.map((p) => {
        const fits = book.fits.filter((f) => f.part === p.id).sort((a, b) => b.start - a.start)
        const fit = fits.find((f) => active(f, now))
        const car = (f: M.Fit) => book.vehicles.find((v) => v.id === f.vehicle)?.name
        const u = usage(book, rows, now, { part: p.id })
        const work = book.entries.filter((e) => e.part === p.id && !e.void)
        const cost = work.reduce((sum, e) => sum + e.cost, p.cost)
        return (
          <details className="panel" key={p.id}>
            <summary>
              <span className="line">
                <b>{p.name}</b> {p.serial} · {p.category || 'Uncategorized'}
                <Badge text={fit ? 'Installed' : p.state} />
                {fit && (
                  <span>
                    {car(fit)} · {fit.position}
                  </span>
                )}
                <span className="push">
                  {measured(u, 'hours')} h &nbsp; {measured(u, 'km')} km
                </span>
              </span>
            </summary>
            <div className="stack">
              <div className="line">
                <button onClick={() => edit({ kind: 'Component', part: p })}>Edit</button>
                {fit ? (
                  <button onClick={() => edit({ kind: 'Removal', fit })}>Remove / swap</button>
                ) : (
                  <button onClick={() => edit({ kind: 'Installation', part: p })}>Install</button>
                )}
                <button onClick={() => edit({ kind: 'Schedule', part: p })}>Add schedule</button>
                <button onClick={() => edit({ kind: 'Adjustment', part: p })}>Adjust usage</button>
                <button onClick={() => edit({ kind: 'Work', part: p })}>Log work</button>
              </div>
              <p>
                {[p.manufacturer, p.number, p.owner, p.purchased].filter(Boolean).join(' · ')} ·
                Total cost {number(cost)} including purchase {number(p.cost)}
              </p>
              {p.notes && <p>{p.notes}</p>}
              <h3>Lifetime usage</h3>
              <Counters u={u} />
              {u.uncertain && (
                <p className="gold">Recordings awaiting review may change these totals.</p>
              )}
              {!!fits.length && <h3>Installations</h3>}
              {fits.map((f) => (
                <div className="line" key={f.id}>
                  {car(f)} · {f.position} · {date(f.start)} → {f.end ? date(f.end) : 'Present'}
                  <button onClick={() => edit({ kind: 'Installation', part: p, fit: f })}>
                    Correct dates
                  </button>
                </div>
              ))}
              <ScheduleList ctx={ctx} items={schedules.filter((s) => s.rule.part === p.id)} />
              {!!u.records.length && (
                <details>
                  <summary>Contributing recordings ({u.records.length})</summary>
                  {u.records.map((r) => (
                    <p key={r.id}>
                      <button onClick={() => ctx.open(r)}>
                        {r.name} · r{r.revision}
                      </button>{' '}
                      {date(r.start)}
                    </p>
                  ))}
                </details>
              )}
              {!!work.length && (
                <details>
                  <summary>Work and adjustments ({work.length})</summary>
                  {work.map((e) => (
                    <p key={e.id}>
                      {date(e.at)} · {e.title} · {e.kind}{' '}
                      {e.metric && number(e.amount) + ' ' + labels[e.metric]}
                    </p>
                  ))}
                </details>
              )}
            </div>
          </details>
        )
      })}
    </>
  )
}

export function UsagePanel({ ctx, recalculate }: { ctx: Context; recalculate: () => void }) {
  const { rows, book, vehicle, now, edit, open } = ctx
  const [filter, setFilter] = useState('All recordings')
  const [expanded, expand] = useState('')
  const [query, setQuery] = useState('')
  const shown = rows.filter(
    (r) =>
      (filter === 'All recordings' ||
        (filter === 'Needs review' ? needsReview(r) : r.status === filter)) &&
      r.name.toLowerCase().includes(query.toLowerCase()),
  )
  const u = usage(book, rows, now, { vehicle: vehicle.id })
  return (
    <>
      <div className="line">
        <h2>{vehicle.name} · recorded usage</h2>
        <button className="push" onClick={recalculate}>
          Recalculate
        </button>
      </div>
      <Counters u={u} />
      <p>
        Coverage is the share of recorded time with usable samples. A dash means no data. Gaps over
        two seconds don’t contribute. Laps use the Lap counter.
      </p>
      <div className="line">
        <h2>Library recordings</h2>
        <input
          data-filter
          placeholder="Search logs"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select value={filter} onChange={(e) => setFilter(e.target.value)}>
          {[
            'All recordings',
            'Needs review',
            'Counted',
            'Calculating',
            'Excluded',
            'Duplicate',
            'Sample',
          ].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      <p>
        Confirm the vehicle and first sample time for undated logs. For overlaps, correct the time
        or exclude one copy. Unassigned previews use the automatic vehicle or the first vehicle.
      </p>
      {!shown.length && (
        <Empty>
          {rows.length
            ? 'No matching recordings.'
            : 'Import recordings on the Logs tab. Only the current revision of each active session appears here.'}
        </Empty>
      )}
      {shown.map((r) => {
        const selected = expanded === keyOf(r)
        const preview =
          selected &&
          usage(
            book,
            [{ ...r, vehicle: vehicle.id, start: r.start || 1, status: 'Counted' }],
            Number.MAX_SAFE_INTEGER,
            { vehicle: vehicle.id },
          )
        const events = r.report.events?.filter((e) => e.kind === 'condition') ?? []
        return (
          <details className="panel" key={keyOf(r)} open={selected}>
            <summary
              onClick={(e) => {
                e.preventDefault()
                expand(selected ? '' : keyOf(r))
              }}
            >
              <span className="line">
                <Badge text={r.status} />
                <b>{r.name}</b> r{r.revision}
                <span>{book.vehicles.find((v) => v.id === r.vehicle)?.name ?? 'Unassigned'}</span>
                <span>{r.start ? date(r.start) : 'Time unknown'}</span>
                <span className="push">
                  {r.report.duration ? number(r.report.duration / 60000) + ' min' : ''}
                </span>
              </span>
            </summary>
            {preview && (
              <div className="stack">
                <div className="line">
                  {!r.sample && r.clock !== 'Recording in progress' && (
                    <button
                      className="primary"
                      onClick={() => edit({ kind: 'Recording', record: r })}
                    >
                      Assign / exclude
                    </button>
                  )}
                  <button onClick={() => open(r)}>Open in Viewer</button>
                  {r.clock} · {r.source}
                </div>
                <p>{r.origin}</p>
                {r.report.problem && <p role="alert">{r.report.problem}</p>}
                {r.report.note && <p>{r.report.note}</p>}
                {r.report.duration > 0 && <Counters u={preview} />}
                {events.map((e, i) => (
                  <div className="line" key={i}>
                    <button onClick={() => open(r, e.offset)}>
                      View +{number(e.offset / 1000)} s
                    </button>
                    {book.rules.find((rule) => rule.id === e.rule)?.name} · {number(e.value)}
                  </div>
                ))}
              </div>
            )}
          </details>
        )
      })}
    </>
  )
}

export function Inspections({ ctx }: { ctx: Context }) {
  const { vehicle, book, edit } = ctx
  const checks = book.checks.filter((c) => c.vehicle === vehicle.id).sort((a, b) => b.at - a.at)
  return (
    <>
      <div className="line">
        <h2>Checklists</h2>
        <button className="primary push" onClick={() => edit({ kind: 'Checklist' })}>
          New checklist
        </button>
      </div>
      {!book.templates.length && (
        <Empty>
          Make a pre-run or post-run checklist. Failed items stay on the dashboard until resolved.
        </Empty>
      )}
      {book.templates.map((t) => (
        <article className="line" key={t.id}>
          <b>{t.name}</b> {t.items?.length} checks
          <div className="actions">
            <button onClick={() => edit({ kind: 'Checklist', template: t })}>Edit</button>
            <button onClick={() => edit({ kind: 'Inspection', template: t })}>
              Inspect {vehicle.name}
            </button>
          </div>
        </article>
      ))}
      <h2>{vehicle.name} · inspections</h2>
      {checks.map((c) => (
        <article key={c.id} className="stack">
          <div className="line">
            <b>{c.name}</b> {date(c.at)} · {c.person}
            {outstanding(c) ? (
              <button className="push" onClick={() => edit({ kind: 'Resolve', check: c })}>
                Resolve findings
              </button>
            ) : (
              c.resolution && <Badge text="Resolved" />
            )}
          </div>
          {c.results?.map((r, i) => (
            <div className="line" key={i}>
              <Badge text={r.status} />
              {r.item} {r.notes}
            </div>
          ))}
          {c.resolution && <p>{c.resolution}</p>}
        </article>
      ))}
    </>
  )
}

export function History({ ctx }: { ctx: Context }) {
  const { book, save, open } = ctx
  const [changes, setChanges] = useState<M.Change[]>()
  const [error, setError] = useState('')
  const entries = [...book.entries].sort((a, b) => b.at - a.at)
  return (
    <>
      <div className="line">
        <h2>Work history · all components</h2>
        <button
          className="push"
          onClick={() =>
            LogService.MaintenanceHistory()
              .then((v) => setChanges(v ?? []))
              .catch((e) => setError(String(e)))
          }
        >
          View edit history
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {changes && (
        <article>
          <div className="line">
            <h3>Saved versions</h3>
            <button className="push" onClick={() => setChanges(undefined)}>
              Close
            </button>
          </div>
          {changes.map((c) => (
            <div className="line" key={c.version}>
              v{c.version} · {date(c.at)} · {c.label}
              <button
                onClick={() =>
                  LogService.MaintenanceVersion(c.version)
                    .then((b) =>
                      download('maintenance-v' + c.version + '.json', JSON.stringify(b, null, 2)),
                    )
                    .catch((e) => setError(String(e)))
                }
              >
                Export version
              </button>
            </div>
          ))}
        </article>
      )}
      {!entries.length && (
        <Empty>
          Log work or enter an initial balance from Components. Each change is saved in the library.
        </Empty>
      )}
      {entries.map((e) => (
        <article key={e.id} className="stack">
          <div className="line">
            <Badge text={e.void ? 'Voided' : e.kind} />
            <b>{e.title}</b> {book.parts.find((p) => p.id === e.part)?.name} · {date(e.at)}
            <button
              className="push"
              onClick={() =>
                save(
                  {
                    ...book,
                    entries: book.entries.map((x) => (x.id === e.id ? { ...x, void: !e.void } : x)),
                  },
                  (e.void ? 'Restore' : 'Void') + ' · ' + e.title,
                )
              }
            >
              {e.void ? 'Restore' : 'Void entry'}
            </button>
          </div>
          <p>
            {[
              e.person,
              e.materials,
              e.cost ? 'Cost ' + number(e.cost) : '',
              e.metric ? number(e.amount) + ' ' + labels[e.metric] : '',
              e.notes,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {!!e.rules?.length && (
            <small>
              Schedules ·{' '}
              {book.rules
                .filter((r) => e.rules?.includes(r.id))
                .map((r) => r.name)
                .join(', ')}
            </small>
          )}
          {e.session && (
            <div>
              <button onClick={() => open({ id: e.session, revision: e.revision })}>
                Open associated recording · r{e.revision}
              </button>
            </div>
          )}
        </article>
      ))}
    </>
  )
}
