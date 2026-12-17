import { describe, expect, it } from 'vitest'
import { active, classify, evaluate, usage, csv, normalize, quality, local } from './model'
import { change } from './changes'
import type * as M from '../../bindings/dawg_viewer/internal/maintenance/models'

const start = Date.UTC(2026, 1, 1)
const hour = 3600000
const now = start + hour * 5
const fit = { id: 'f', part: 'p', vehicle: 'car', position: 'FL', start, end: 0 }
const book = normalize({
  version: 0,
  vehicles: null,
  parts: null,
  entries: null,
  fits: [fit],
  rules: null,
  templates: null,
  choices: null,
  checks: null,
})
const rule: M.Rule = {
  id: 'r',
  part: 'p',
  name: 'Inspect',
  limits: { hours: 2 },
  warning: 80,
  channel: '',
  below: false,
  threshold: 0,
  duration: 0,
  cooldown: 0,
  minRPM: 0,
  template: '',
  disabled: false,
  severity: 'Routine',
}
function record(id: string, at = start, vehicle = 'car'): M.Record {
  return {
    id,
    asset: id,
    name: id,
    vehicle,
    start: at,
    clock: 'Confirmed',
    source: 'local',
    revision: 1,
    origin: id + '.csv',
    excluded: false,
    pending: false,
    sample: false,
    report: {
      duration: hour,
      epoch: 0,
      note: '',
      problem: '',
      segments: [{ offset: 0, values: { hours: 1 }, coverage: { hours: hour } }],
      events: [],
    },
  }
}
describe('maintenance ledger', () => {
  it('holds conflicting recordings, unconfirmed times and future clocks out of totals', () => {
    const rows = classify(
      [
        record('a'),
        record('b', start + 10),
        record('c', 0),
        record('d', now),
        { ...record('e'), excluded: true },
      ],
      now,
    )
    expect(rows.filter((r) => r.status === 'Overlap')).toHaveLength(2)
    expect(rows.filter((r) => r.status === 'Review')).toHaveLength(2)
    expect(evaluate(book, rows, rule, now).status).toBe('Check data')
    expect(usage(book, rows, now, { part: 'p' }).values.sessions).toBe(0)
  })
  it('deduplicates asset copies and conversions and prefers native data', () => {
    const rows = classify(
      [
        record('a'),
        { ...record('b'), origin: 'a.bin' },
        { ...record('c'), asset: 'b' },
        { ...record('d'), origin: 'a_Normalized.csv' },
      ],
      now,
    )
    expect(rows.find((r) => r.status === 'Counted')?.id).toBe('b')
    expect(rows.filter((r) => r.status === 'Duplicate')).toHaveLength(3)
  })
  it('carries lifetime between vehicles, counts distinct days and only resets selected tasks', () => {
    const t = start + hour
    const a = record('a'),
      b = record('b', t, 'second')
    const rows = classify([a, b], now)
    const moved = {
      ...book,
      fits: [
        { ...fit, end: t },
        { ...fit, id: 'f2', start: t, vehicle: 'second' },
      ],
    }
    const f = new FormData()
    f.set('kind', 'Service')
    f.set('rules', 'r')
    f.set('at', local(t))
    f.set('title', 'Service')
    const serviced = change(
      moved,
      { kind: 'Work', part: { id: 'p', name: 'Part' } as M.Part },
      'second',
      f,
    ).book
    const u = usage(serviced, rows, now, { part: 'p' })
    expect(u.values).toMatchObject({ hours: 2, sessions: 2, testing: 1 })
    expect(evaluate(serviced, rows, rule, now).ratio).toBe(0.5)
    expect(evaluate(serviced, rows, { ...rule, id: 'other' }, now).status).toBe('Due')
    serviced.entries[0].void = true
    expect(evaluate(serviced, rows, rule, now).status).toBe('Due')
  })
  it('uses exact segment cutoffs and never reports unknown usage as healthy', () => {
    const a = record('a')
    a.report.segments = [
      { offset: 0, values: { hours: 0.5 }, coverage: { hours: hour / 2 } },
      { offset: hour / 2, values: { hours: 0.5 }, coverage: { hours: hour / 2 } },
    ]
    const b = { ...book, fits: [{ ...fit, start: start + hour / 2 }] }
    const rows = classify([a], now)
    const u = usage(b, rows, now, { part: 'p' })
    expect(u.values.hours).toBe(0.5)
    expect(quality(u, 'km')).toBe('Unknown')
    expect(evaluate(b, rows, { ...rule, limits: { hours: 1, km: 5 } }, now).status).toBe(
      'Check data',
    )
    expect(evaluate(b, rows, { ...rule, limits: { hours: 0.6, km: 5 } }, now).status).toBe(
      'Due soon',
    )
    expect(active({ ...fit, end: start + hour }, start + hour)).toBe(false)
  })
  it('counts one cold-to-hot cycle across files, attributes condition events to the right part', () => {
    const a = record('a'),
      b = record('b', start + hour)
    a.report.events = [{ kind: 'cold', offset: 0, rule: '', value: 25 }]
    b.report.events = [
      { kind: 'hot', offset: 10, rule: '', value: 90 },
      { kind: 'hot', offset: 20, rule: '', value: 90 },
      { kind: 'condition', offset: 20, rule: 'r', value: 99 },
    ]
    const rows = classify([b, a], now)
    expect(usage(book, rows, now, { vehicle: 'car' }).values.heat).toBe(1)
    expect(evaluate(book, rows, { ...rule, channel: 'CLT1' }, now).status).toBe('Inspect')
    expect(
      evaluate({ ...book, fits: [{ ...fit, end: start + hour }] }, rows, rule, now).events,
    ).toHaveLength(0)
  })
  it('swaps components atomically and protects exported text cells', () => {
    const f = new FormData()
    f.set('end', local(start + hour))
    f.set('replacement', 'spare')
    const next = change(book, { kind: 'Removal', fit }, 'car', f).book
    expect(next.fits[0].end).toBe(next.fits[1].start)
    expect(next.fits[1].part).toBe('spare')
    expect(book.fits[0].end).toBe(0)
    expect(csv([['=1', 'a"b']])).toBe('"\'=1","a""b"')
  })
})
