import type * as M from '../../bindings/dawg_viewer/internal/maintenance/models'
import { metrics, type Book } from './model'

export type Edit =
  | { kind: 'Vehicle'; vehicle?: M.Vehicle }
  | { kind: 'Component'; part?: M.Part }
  | { kind: 'Installation'; part: M.Part; fit?: M.Fit }
  | { kind: 'Removal'; fit: M.Fit }
  | { kind: 'Schedule'; part: M.Part; rule?: M.Rule }
  | { kind: 'Work' | 'Adjustment'; part: M.Part; rule?: M.Rule }
  | { kind: 'Recording'; record: M.Record }
  | { kind: 'Checklist'; template?: M.Template }
  | { kind: 'Inspection'; template: M.Template; vehicle?: string }
  | { kind: 'Resolve'; check: M.Check }

export const states = ['Spare', 'Awaiting inspection', 'Awaiting repair', 'Failed', 'Retired']
export const keyOf = (r: { id: string; revision: number }) => r.id + ':' + r.revision

function upsert<T extends { id: string }>(items: T[], item: T) {
  if (!items.some((x) => x.id === item.id)) return [...items, item]
  return items.map((x) => (x.id === item.id ? item : x))
}

// Build one complete edit, including both sides of a swap. SQL validates and
// commits the edit against the version that was open when the form was shown.
export function change(book: Book, edit: Edit, vehicle: string, data: FormData) {
  const next = { ...book }
  const str = (k: string) => String(data.get(k) ?? '').trim()
  const num = (k: string) => Number(str(k))
  const at = (k: string) => (str(k) ? new Date(str(k)).getTime() : 0)
  const id = crypto.randomUUID()
  let label: string = edit.kind
  switch (edit.kind) {
    case 'Vehicle': {
      vehicle = edit.vehicle?.id ?? id
      const auto = data.has('auto')
      const others = book.vehicles.map((v) => (auto ? { ...v, auto: false } : v))
      next.vehicles = upsert(others, {
        id: vehicle,
        name: str('name'),
        profile: str('profile'),
        auto,
        rpm: str('rpm'),
        running: num('running'),
        high: num('high'),
        speed: str('speed'),
        unit: str('unit'),
        coolant: str('coolant'),
        cold: num('cold'),
        hot: num('hot'),
        throttle: str('throttle'),
        full: num('full'),
        gear: str('gear'),
        brake: str('brake'),
        pressure: num('pressure'),
      })
      label += ' · ' + str('name')
      break
    }
    case 'Component': {
      const part = edit.part?.id ?? id
      next.parts = upsert(book.parts, {
        id: part,
        name: str('name'),
        category: str('category'),
        serial: str('serial'),
        owner: str('owner'),
        manufacturer: str('manufacturer'),
        number: str('number'),
        purchased: str('purchased'),
        cost: num('cost'),
        notes: str('notes'),
        state: str('state'),
      })
      if (data.has('install'))
        next.fits = [
          ...book.fits,
          {
            id: crypto.randomUUID(),
            part,
            vehicle,
            start: at('start'),
            end: 0,
            position: str('position'),
          },
        ]
      label += ' · ' + str('name')
      break
    }
    case 'Installation':
      next.fits = upsert(book.fits, {
        id: edit.fit?.id ?? id,
        part: edit.part.id,
        vehicle: str('vehicle'),
        position: str('position'),
        start: at('start'),
        end: at('end'),
      })
      label += ' · ' + edit.part.name
      break
    case 'Removal': {
      const f = edit.fit
      next.fits = upsert(book.fits, { ...f, end: at('end') })
      next.parts = book.parts.map((p) => (p.id === f.part ? { ...p, state: str('state') } : p))
      if (str('replacement'))
        next.fits.push({ ...f, id, part: str('replacement'), start: at('end'), end: 0 })
      label =
        (str('replacement') ? 'Swap' : 'Removal') +
        ' · ' +
        book.parts.find((p) => p.id === f.part)?.name
      break
    }
    case 'Schedule': {
      const limits = Object.fromEntries(metrics.filter((k) => str(k)).map((k) => [k, num(k)]))
      next.rules = upsert(book.rules, {
        id: edit.rule?.id ?? id,
        part: edit.part.id,
        name: str('name'),
        limits,
        warning: num('warning'),
        disabled: data.has('disabled'),
        channel: str('channel'),
        below: str('operator') === 'Below',
        threshold: num('threshold'),
        duration: num('duration'),
        cooldown: num('cooldown'),
        minRPM: num('minRPM'),
        severity: str('severity'),
        template: str('template'),
      })
      label += ' · ' + str('name')
      break
    }
    case 'Work':
    case 'Adjustment': {
      const [session, rev] = str('session').split(':')
      const kind = edit.kind === 'Adjustment' ? edit.kind : str('kind')
      next.entries = [
        ...book.entries,
        {
          id,
          part: edit.part.id,
          vehicle:
            book.fits.find(
              (f) => f.part === edit.part.id && f.start <= at('at') && (!f.end || f.end > at('at')),
            )?.vehicle ?? '',
          kind,
          title: str('title'),
          at: at('at'),
          rules: ['Service', 'Rebuild'].includes(kind) ? data.getAll('rules').map(String) : [],
          person: str('person'),
          cost: num('cost'),
          materials: str('materials'),
          notes: str('notes'),
          metric: str('metric'),
          amount: num('amount'),
          session,
          revision: Number(rev ?? 0),
          void: false,
        },
      ]
      label = kind + ' · ' + edit.part.name + ' · ' + str('title')
      break
    }
    case 'Recording': {
      const r = edit.record
      const choice = {
        session: r.id,
        revision: r.revision,
        vehicle: str('vehicle'),
        start: at('start'),
        exclude: data.has('exclude'),
      }
      next.choices = [
        ...book.choices.filter((c) => c.session !== r.id || c.revision !== r.revision),
        choice,
      ]
      label = (choice.exclude ? 'Exclude' : 'Assign') + ' · ' + r.name + ' r' + r.revision
      break
    }
    case 'Checklist':
      next.templates = upsert(book.templates, {
        id: edit.template?.id ?? id,
        name: str('name'),
        items: str('items')
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
      })
      label += ' · ' + str('name')
      break
    case 'Inspection':
      vehicle = str('vehicle') || vehicle
      next.checks = [
        ...book.checks,
        {
          id,
          vehicle,
          at: at('at'),
          person: str('person'),
          name: edit.template.name,
          resolution: '',
          results: (edit.template.items ?? []).map((item, i) => ({
            item,
            status: str('result' + i),
            notes: str('notes' + i),
          })),
        },
      ]
      label += ' · ' + edit.template.name
      break
    case 'Resolve':
      next.checks = upsert(book.checks, { ...edit.check, resolution: str('resolution') })
      label += ' · ' + edit.check.name
      break
  }
  return { book: next, vehicle, label }
}
