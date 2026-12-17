import type * as M from '../../bindings/dawg_viewer/internal/maintenance/models'

export type Book = { [K in keyof M.Book]: NonNullable<M.Book[K]> }
export function normalize(b: M.Book): Book {
  return {
    version: b.version,
    vehicles: b.vehicles ?? [],
    parts: b.parts ?? [],
    fits: b.fits ?? [],
    entries: b.entries ?? [],
    rules: b.rules ?? [],
    choices: b.choices ?? [],
    templates: b.templates ?? [],
    checks: b.checks ?? [],
  }
}

export const labels: Record<string, string> = {
  hours: 'Engine h',
  km: 'Distance km',
  moving: 'Moving h',
  idle: 'Idle h',
  high: 'High RPM h',
  full: 'Full throttle h',
  revs: 'Revolutions',
  starts: 'Starts',
  heat: 'Heat cycles',
  shifts: 'Shifts',
  brakes: 'Brake applications',
  sessions: 'Sessions',
  testing: 'Test days',
  laps: 'Laps',
  days: 'Calendar days',
}
export const metrics = Object.keys(labels)
export function number(n: number) {
  return n.toLocaleString(undefined, { maximumFractionDigits: 3 })
}
export function date(t: number) {
  return t ? new Date(t).toLocaleString() : 'Unknown'
}
export function local(t: number) {
  const d = new Date(t)
  return t ? new Date(t - d.getTimezoneOffset() * 60000).toISOString().slice(0, 23) : ''
}
export function outstanding(c: M.Check) {
  return !c.resolution && c.results?.some((r) => r.status === 'Fail')
}
export function active(f: M.Fit, t: number) {
  return f.start <= t && (!f.end || t < f.end)
}

export type Recording = M.Record & { status: string; heat: number[] }
const timeMetrics = ['days', 'testing', 'sessions']
const day = 86400000

// Prefer an explicit decision, then the native file over a conversion. Two
// distinct recordings on the same car may cover the same run. Hold both for
// review until the operator excludes one or corrects a clock.
export function classify(records: M.Record[], now: number): Recording[] {
  const rank = (r: M.Record) =>
    (r.clock === 'Confirmed' ? 0 : 4) + (r.origin.toLowerCase().endsWith('.bin') ? 0 : 1)
  const rows: Recording[] = records.map((r) => ({
    ...r,
    status: r.sample
      ? 'Sample'
      : r.excluded
        ? 'Excluded'
        : r.pending
          ? 'Calculating'
          : r.report.problem
            ? 'Error'
            : !r.vehicle || !r.start || r.start + r.report.duration > now
              ? 'Review'
              : 'Counted',
    heat: [],
  }))
  const assets = new Set<string>(),
    originals = new Map<string, string>()
  const sorted = rows.filter((r) => r.status === 'Counted').sort((a, b) => rank(a) - rank(b))
  for (const r of sorted) {
    const file = r.origin.toLowerCase().replace(/\\/g, '/')
    const stem = file.replace(/(_normalized)?\.(bin|csv)$/, '')
    const key = r.vehicle + '|' + r.start + '|' + stem
    const other = originals.get(key)
    if (assets.has(r.asset) || (stem && other && other !== file)) {
      r.status = 'Duplicate'
      continue
    }
    originals.set(key, file)
    assets.add(r.asset)
  }
  const latest = new Map<string, Recording>()
  const chronological = sorted
    .filter((r) => r.status === 'Counted')
    .sort((a, b) => a.start - b.start)
  for (const r of chronological) {
    const prev = latest.get(r.vehicle)
    if (prev && prev.start + prev.report.duration > r.start) {
      prev.status = r.status = 'Overlap'
      if (prev.start + prev.report.duration > r.start + r.report.duration) continue
    }
    latest.set(r.vehicle, r)
  }
  const cold = new Set<string>()
  for (const r of chronological) {
    if (r.status !== 'Counted') {
      cold.delete(r.vehicle)
      continue
    }
    for (const e of r.report.events ?? []) {
      if (e.kind === 'cold') cold.add(r.vehicle)
      if (e.kind === 'hot' && cold.delete(r.vehicle)) r.heat.push(e.offset)
    }
  }
  return rows.sort((a, b) => b.start - a.start)
}

export const needsReview = (r: Recording) => ['Review', 'Error', 'Overlap'].includes(r.status)

export interface Usage {
  values: Record<string, number>
  coverage: Record<string, number>
  duration: number
  records: Recording[]
  events: { record: Recording; event: M.Event }[]
  uncertain: boolean
}
export function quality(u: Usage, k: string) {
  if (timeMetrics.includes(k)) return 'Recorded'
  const seen = u.coverage[k] ?? 0
  if (!seen) return u.values[k] === undefined ? 'Unknown' : u.duration ? 'Partial' : 'Manual'
  return seen < u.duration * 0.98 ? 'Partial' : 'Recorded'
}
export function measured(u: Usage, k: string) {
  const q = quality(u, k)
  return q === 'Unknown' ? '—' : number(u.values[k] ?? 0) + (q === 'Recorded' ? '' : ' · ' + q)
}

// Every segment is bounded by all fit and reset timestamps for its vehicle.
// A segment exactly on a boundary belongs to the new installation.
export function usage(
  book: Book,
  rows: Recording[],
  now: number,
  scope: { part?: string; vehicle?: string },
  since = 0,
): Usage {
  const fits = book.fits.filter((f) => f.part === scope.part)
  const included = (r: Recording, t: number) =>
    t >= since &&
    t <= now &&
    (scope.part
      ? fits.some((f) => f.vehicle === r.vehicle && active(f, t))
      : r.vehicle === scope.vehicle)
  const values: Record<string, number> = {},
    coverage: Record<string, number> = {}
  const days = new Set<string>()
  const u: Usage = { values, coverage, duration: 0, records: [], events: [], uncertain: false }
  for (const r of rows) {
    if (r.status !== 'Counted') {
      if (
        (needsReview(r) || r.pending) &&
        (!r.vehicle ||
          (scope.part ? fits.some((f) => f.vehicle === r.vehicle) : scope.vehicle === r.vehicle))
      )
        u.uncertain = true
      continue
    }
    let used = false
    const segments = r.report.segments ?? []
    for (const [i, s] of segments.entries()) {
      const t = r.start + s.offset
      if (!included(r, t)) continue
      const end = r.start + (segments[i + 1]?.offset ?? r.report.duration)
      u.duration += end - t
      used = true
      for (const [k, n] of Object.entries(s.values ?? {})) values[k] = (values[k] ?? 0) + (n ?? 0)
      for (const [k, n] of Object.entries(s.coverage ?? {}))
        coverage[k] = (coverage[k] ?? 0) + (n ?? 0)
      const d = new Date(t)
      while (d.getTime() < end) {
        days.add(d.toDateString())
        d.setHours(24, 0, 0, 0)
      }
    }
    if (used) u.records.push(r)
    for (const offset of r.heat)
      if (included(r, r.start + offset)) values.heat = (values.heat ?? 0) + 1
    for (const e of r.report.events ?? [])
      if (e.kind === 'condition' && included(r, r.start + e.offset))
        u.events.push({ record: r, event: e })
  }
  values.sessions = u.records.length
  values.testing = days.size
  const first = scope.part
    ? Math.min(...fits.map((f) => f.start))
    : Math.min(...u.records.map((r) => r.start))
  values.days = Math.max(0, (now - (since || first)) / day)
  for (const e of book.entries) {
    if (
      e.kind === 'Adjustment' &&
      !e.void &&
      e.part === scope.part &&
      e.at >= since &&
      e.at <= now
    ) {
      values[e.metric] = (values[e.metric] ?? 0) + e.amount
    }
  }
  return u
}

export function evaluate(book: Book, rows: Recording[], rule: M.Rule, now: number) {
  const reset = Math.max(
    0,
    ...book.entries
      .filter((e) => !e.void && e.at <= now && e.part === rule.part && e.rules?.includes(rule.id))
      .map((e) => e.at),
  )
  const u = usage(book, rows, now, { part: rule.part }, reset)
  const intervals = Object.entries(rule.limits ?? {})
    .map(([metric, n]) => {
      const value = u.values[metric] ?? 0,
        limit = n ?? 1
      return { metric, value, limit, ratio: value / limit, quality: quality(u, metric) }
    })
    .sort((a, b) => b.ratio - a.ratio)
  const events = u.events.filter((x) => x.event.rule === rule.id)
  const ratio = intervals[0]?.ratio ?? 0
  const incomplete =
    u.uncertain ||
    intervals.some((i) => ['Partial', 'Unknown'].includes(i.quality)) ||
    (!!rule.channel && quality(u, rule.id) !== 'Recorded')
  const started =
    reset > 0 ||
    book.fits.some((f) => f.part === rule.part && f.start <= now) ||
    book.entries.some((e) => e.part === rule.part && e.kind === 'Adjustment' && !e.void)
  const status = rule.disabled
    ? 'Paused'
    : events.length
      ? 'Inspect'
      : ratio >= 1
        ? 'Due'
        : ratio >= rule.warning / 100
          ? 'Due soon'
          : !started
            ? 'Not started'
            : incomplete
              ? 'Check data'
              : 'On track'
  return { rule, intervals, events, reset, status, incomplete, ratio }
}
export type Schedule = ReturnType<typeof evaluate>
export function schedule(book: Book, rows: Recording[], now: number) {
  const order = ['Inspect', 'Due', 'Due soon', 'Check data', 'On track', 'Not started', 'Paused']
  return book.rules
    .map((r) => evaluate(book, rows, r, now))
    .sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || b.ratio - a.ratio)
}

export function csv(rows: (string | number)[][]) {
  return rows
    .map((row) =>
      row
        .map((v) => {
          const s = typeof v === 'string' && /^\s*[=+@-]/.test(v) ? "'" + v : String(v)
          return '"' + s.replace(/"/g, '""') + '"'
        })
        .join(','),
    )
    .join('\r\n')
}
