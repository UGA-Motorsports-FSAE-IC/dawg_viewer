import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useInfo } from '../live/connection'
import { date, labels, local, metrics, type Book } from './model'
import { change, keyOf, states, type Edit } from './changes'
import type * as M from '../../bindings/dawg_viewer/internal/maintenance/models'

function Field({
  name,
  label,
  value,
  type = 'text',
  required = false,
  min,
  placeholder,
}: {
  name: string
  label: string
  value?: string | number
  type?: string
  required?: boolean
  min?: number
  placeholder?: string
}) {
  return (
    <label>
      {label}
      <input
        name={name}
        type={type}
        defaultValue={value}
        min={min}
        step={type === 'datetime-local' ? 0.001 : 'any'}
        required={required}
        placeholder={placeholder}
      />
    </label>
  )
}
function Numeric({
  name,
  label,
  value,
  min,
  required = true,
}: {
  name: string
  label: string
  value?: number
  min?: number
  required?: boolean
}) {
  return <Field {...{ name, label, value, min, required }} type="number" />
}
function Select({
  name,
  label,
  value,
  options,
  required,
}: {
  name: string
  label: string
  value?: string
  options: (string | [string, string])[]
  required?: boolean
}) {
  return (
    <label>
      {label}
      <select name={name} defaultValue={value} required={required}>
        {options.map((item, i) => {
          const [k, v] = typeof item === 'string' ? [item, item] : item
          return (
            <option key={i} value={k}>
              {v}
            </option>
          )
        })}
      </select>
    </label>
  )
}
const options = (items: { id: string; name: string }[]): [string, string][] =>
  items.map((x) => [x.id, x.name])
function Notes({
  name = 'notes',
  label = 'Notes',
  value,
  required = false,
}: {
  name?: string
  label?: string
  value?: string
  required?: boolean
}) {
  return (
    <label className="wide">
      {label}
      <textarea name={name} rows={3} defaultValue={value} required={required} />
    </label>
  )
}

function VehicleFields({ v }: { v?: M.Vehicle }) {
  const info = useInfo()
  return (
    <>
      <Field name="name" label="Vehicle name" value={v?.name} required placeholder="e.g. G26" />
      <Select
        name="profile"
        label="Raw log calibration"
        value={v?.profile ?? info?.active}
        options={[['', 'No calibration'], ...options(info?.profiles ?? [])]}
      />
      <label className="tick wide">
        <input type="checkbox" name="auto" defaultChecked={v?.auto} />
        Automatically assign dated recordings to this vehicle
      </label>
      <p className="wide">
        Only one vehicle can use automatic assignment. This also assigns past logs with an absolute
        clock or a UTC live backup name. Review all other logs in Usage.
      </p>
      <h3 className="wide">Channels and thresholds</h3>
      <p className="wide">
        Match the exact channel names and calibrated units in your logs. Check these starting values
        against the car. A speed unit in the recording takes priority.
      </p>
      <Field name="rpm" label="Engine speed" value={v?.rpm ?? 'RPM'} required />
      <Numeric name="running" label="Running RPM" value={v?.running ?? 500} min={1} />
      <Numeric name="high" label="High RPM" value={v?.high ?? 9000} min={1} />
      <Field name="gear" label="Gear" value={v?.gear ?? 'Gear'} />
      <Field name="speed" label="Vehicle speed" value={v?.speed ?? 'VSS'} />
      <Select name="unit" label="Speed unit" value={v?.unit} options={['km/h', 'mph', 'm/s']} />
      <Field name="throttle" label="Throttle" value={v?.throttle ?? 'TPS1'} />
      <Numeric name="full" label="Full throttle at" value={v?.full ?? 95} />
      <Field name="brake" label="Brake pressure" value={v?.brake ?? 'FBPS'} />
      <Numeric name="pressure" label="Brake applied at" value={v?.pressure ?? 5} />
      <Field name="coolant" label="Coolant temperature" value={v?.coolant ?? 'CLT1'} />
      <div className="grid2">
        <Numeric name="cold" label="Cold up to" value={v?.cold ?? 40} />
        <Numeric name="hot" label="Hot from" value={v?.hot ?? 80} />
      </div>
    </>
  )
}

function ScheduleFields({ r, book }: { r?: M.Rule; book: Book }) {
  return (
    <>
      <Field
        name="name"
        label="Task"
        value={r?.name}
        placeholder="e.g. Change engine oil"
        required
      />
      <Numeric name="warning" label="Warn at % of interval" value={r?.warning ?? 80} min={1} />
      <Select
        name="severity"
        label="Priority"
        options={['Routine', 'Important', 'Critical']}
        value={r?.severity}
      />
      <Select
        name="template"
        label="Inspection checklist"
        value={r?.template}
        options={[['', 'None'], ...options(book.templates)]}
      />
      <h3 className="wide">Service intervals</h3>
      <p className="wide">
        Set the applicable limits. The first one reached makes the task due. Blank fields are
        ignored.
      </p>
      <div className="grid3 wide">
        {metrics.map((k) => (
          <Numeric
            key={k}
            name={k}
            label={labels[k]}
            value={r?.limits?.[k]}
            min={0}
            required={false}
          />
        ))}
      </div>
      <details className="wide" open={!!r?.channel}>
        <summary>Inspect after a telemetry event</summary>
        <div className="grid3">
          <Field name="channel" label="Channel" value={r?.channel} placeholder="e.g. OilPres" />
          <Select
            name="operator"
            label="Trigger"
            options={['Above', 'Below']}
            value={r?.below ? 'Below' : 'Above'}
          />
          <Numeric name="threshold" label="Threshold" value={r?.threshold ?? 0} />
          <Numeric name="duration" label="Hold for s" min={0} value={r?.duration ?? 1} />
          <Numeric name="cooldown" label="Cooldown s" min={0} value={r?.cooldown ?? 30} />
          <Numeric name="minRPM" label="Minimum RPM" min={0} value={r?.minRPM ?? 0} />
        </div>
      </details>
      <label className="tick wide">
        <input type="checkbox" name="disabled" defaultChecked={r?.disabled} />
        Pause this schedule
      </label>
    </>
  )
}

interface Props {
  edit: Edit
  book: Book
  records: M.Record[]
  vehicle: string
  saving: boolean
  error: string
  close: () => void
  save: (b: Book, label: string, vehicle: string) => void
}
export function Editor({ edit, book, records, vehicle, saving, error, close, save }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  const [install, setInstall] = useState(false)
  const [excluded, setExcluded] = useState(edit.kind === 'Recording' && edit.record.excluded)
  const [work, setWork] = useState('Service')
  const [now] = useState(Date.now)
  const time = (name = 'at', label = 'Date and time', value = now, required = true) => (
    <Field
      type="datetime-local"
      name={name}
      label={label}
      value={local(value)}
      required={required}
    />
  )
  const pickVehicle = (value: string) => (
    <Select name="vehicle" label="Vehicle" options={options(book.vehicles)} value={value} />
  )
  const person = <Field name="person" label="Performed by" />
  const position = (value = '') => (
    <Field name="position" label="Mounting position" value={value} placeholder="e.g. Front left" />
  )
  let fields: ReactNode
  let title: string = edit.kind
  switch (edit.kind) {
    case 'Vehicle':
      title = edit.vehicle ? 'Vehicle settings' : 'Add vehicle'
      fields = <VehicleFields v={edit.vehicle} />
      break
    case 'Component': {
      const p = edit.part
      title = p ? 'Edit component' : 'Add component'
      fields = (
        <>
          <Field
            name="name"
            label="Component name"
            value={p?.name}
            required
            placeholder="e.g. Left front hub"
          />
          <Field name="category" label="System" value={p?.category} placeholder="e.g. Suspension" />
          <Field name="serial" label="Serial / asset tag" value={p?.serial} />
          <Field name="number" label="Part number" value={p?.number} />
          <Field name="manufacturer" label="Manufacturer" value={p?.manufacturer} />
          <Field name="owner" label="Responsible person" value={p?.owner} />
          <Field name="purchased" type="date" label="Purchase date" value={p?.purchased} />
          <Numeric name="cost" label="Purchase cost" value={p?.cost} min={0} required={false} />
          <Select name="state" label="State when off car" options={states} value={p?.state} />
          <Notes value={p?.notes} />
          {!p && (
            <>
              <label className="wide tick">
                <input
                  name="install"
                  type="checkbox"
                  checked={install}
                  onChange={(e) => setInstall(e.target.checked)}
                />
                Install on {book.vehicles.find((v) => v.id === vehicle)?.name}
              </label>
              {install && (
                <>
                  {time('start', 'Installed at')}
                  {position()}
                </>
              )}
            </>
          )}
        </>
      )
      break
    }
    case 'Installation':
      title = (edit.fit ? 'Correct installation · ' : 'Install · ') + edit.part.name
      fields = (
        <>
          {pickVehicle(edit.fit?.vehicle ?? vehicle)}
          {position(edit.fit?.position)}
          {time('start', 'Installed at', edit.fit?.start)}
          {time('end', 'Removed at · optional', edit.fit?.end ?? 0, false)}
          <p className="wide">
            Usage follows the component across vehicles. Enter the actual installation time to
            include earlier logs.
          </p>
        </>
      )
      break
    case 'Removal':
      title = 'Remove or swap component'
      fields = (
        <>
          {time('end', 'Removed at')}
          <Select name="state" label="New state" options={states} />
          <Select
            name="replacement"
            label="Install in its place"
            options={[
              ['', 'Leave empty'],
              ...options(book.parts.filter((p) => p.id !== edit.fit.part && p.state === 'Spare')),
            ]}
          />
        </>
      )
      break
    case 'Schedule':
      title = 'Schedule · ' + edit.part.name
      fields = <ScheduleFields r={edit.rule} book={book} />
      break
    case 'Adjustment':
    case 'Work': {
      title = (edit.kind === 'Work' ? 'Log work · ' : 'Adjust usage · ') + edit.part.name
      const rules = book.rules.filter((r) => r.part === edit.part.id)
      fields = (
        <>
          <Field name="title" label="Description" value={edit.rule?.name} required />
          {time()}
          {person}
          {edit.kind === 'Adjustment' ? (
            <>
              <Select
                name="metric"
                label="Counter"
                options={metrics.filter((k) => k !== 'days').map((k) => [k, labels[k]])}
              />
              <Numeric name="amount" label="Change (+ or −)" />
              <Notes label="Reason for correction or initial balance" required />
            </>
          ) : (
            <>
              <label>
                Work type
                <select name="kind" value={work} onChange={(e) => setWork(e.target.value)}>
                  {['Service', 'Rebuild', 'Repair', 'Inspection', 'Failure', 'Note'].map((w) => (
                    <option key={w}>{w}</option>
                  ))}
                </select>
              </label>
              <Numeric name="cost" label="Cost" min={0} required={false} />
              <Field name="materials" label="Parts and materials" />
              {['Service', 'Rebuild'].includes(work) && !!rules.length && (
                <fieldset className="wide">
                  <legend>Reset completed schedules</legend>
                  {rules.map((r) => (
                    <label key={r.id} className="tick">
                      <input
                        type="checkbox"
                        name="rules"
                        value={r.id}
                        defaultChecked={r.id === edit.rule?.id}
                      />
                      {r.name}
                    </label>
                  ))}
                </fieldset>
              )}
              <Notes />
            </>
          )}
          <Select
            name="session"
            label="Related recording"
            options={[
              ['', 'None'],
              ...records.map((r): [string, string] => [keyOf(r), r.name + ' r' + r.revision]),
            ]}
          />
        </>
      )
      break
    }
    case 'Recording': {
      const r = edit.record
      title = r.name + ' · r' + r.revision
      fields = (
        <>
          <p className="wide">
            {r.clock} · {date(r.start)}. Confirm when the first sample was recorded in local time.
            This choice applies to this revision only.
          </p>
          {pickVehicle(r.vehicle || vehicle)}
          {time('start', 'First sample', r.start, !excluded)}
          <label className="tick wide">
            <input
              name="exclude"
              type="checkbox"
              checked={excluded}
              onChange={(e) => setExcluded(e.target.checked)}
            />
            Exclude from all usage totals
          </label>
        </>
      )
      break
    }
    case 'Checklist':
      fields = (
        <>
          <Field
            name="name"
            label="Checklist name"
            value={edit.template?.name}
            placeholder="e.g. Pre-run checks"
            required
          />
          <Notes
            name="items"
            label="One check per line"
            value={edit.template?.items?.join('\n')}
            required
          />
        </>
      )
      break
    case 'Inspection':
      title = edit.template.name
      fields = (
        <>
          {time()}
          {person}
          {pickVehicle(edit.vehicle ?? vehicle)}
          {edit.template.items?.map((item, i) => (
            <div className="grid2 wide" key={i}>
              <Select
                name={'result' + i}
                label={item}
                options={[['', 'Choose result'], 'Pass', 'Fail', 'N/A']}
                required
              />
              <Field name={'notes' + i} label="Findings" />
            </div>
          ))}
        </>
      )
      break
    case 'Resolve':
      title = 'Resolve · ' + edit.check.name
      fields = <Notes name="resolution" label="What was corrected and by whom?" required />
      break
  }
  return (
    <dialog
      ref={dialog}
      role="dialog"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        if (!saving) close()
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const result = change(book, edit, vehicle, new FormData(e.currentTarget))
          save(result.book, result.label, result.vehicle)
        }}
      >
        <header>
          <h2>{title}</h2>
          <button type="button" disabled={saving} onClick={close} aria-label="Close">
            ×
          </button>
        </header>
        <div className="grid2 fields">{fields}</div>
        <footer>
          {error && <p role="alert">{error}</p>}
          <button type="button" disabled={saving} onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </footer>
      </form>
    </dialog>
  )
}
