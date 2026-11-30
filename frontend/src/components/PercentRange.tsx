/** The two ends picked so far, and the channel they belong to. */
export interface PercentEnds {
  id: string
  min?: number
  max?: number
}

export interface PercentChannel {
  id: string
  title: string
  unit: string
  precision: number
  /** Reading where the plot was right-clicked; undefined when there is none. */
  value: number | undefined
}

export interface PercentProps {
  channels: PercentChannel[]
  ends: PercentEnds
  onEnds: (ends: PercentEnds) => void
  /** The first of the two ends was set, so the graph is wanted for the other. */
  onFirstEnd?: (message: string) => void
  onGenerate: (id: string, min: number, max: number) => void
}

interface Styles {
  section: string
  caption: string
  field: string
  action: string
  primary: string
}

export function PercentRange({
  channels,
  ends,
  onEnds,
  onFirstEnd,
  onGenerate,
  styles,
}: PercentProps & { styles: Styles }) {
  const channel = channels.find((c) => c.id === ends.id) ?? channels[0]
  if (!channel) return null
  // Ends picked for another channel don't apply to this one.
  const own: PercentEnds = ends.id === channel.id ? ends : { id: channel.id }
  const { min, max } = own
  const { value } = channel
  const show = (v: number) => `${v.toFixed(channel.precision)} ${channel.unit}`.trim()
  const setButton = (end: 'min' | 'max') => {
    const picked = own[end]
    return (
      <button
        type="button"
        className={styles.action}
        disabled={value === undefined}
        onClick={() => {
          const next = { ...own, [end]: value }
          onEnds(next)
          if (value === undefined || (next.min !== undefined && next.max !== undefined)) return
          onFirstEnd?.(
            `${end === 'min' ? 'Min' : 'Max'} set to ${show(value)}. Now right-click where ${channel.title} is at its ${end === 'min' ? 'highest' : 'lowest'}.`,
          )
        }}
      >
        Set {end}
        {picked !== undefined && `: ${show(picked)}`}
      </button>
    )
  }
  return (
    <div className={`${styles.section} mb-3`}>
      <span className={styles.caption}>0–100% range</span>
      <select
        aria-label="Range channel"
        className={`${styles.field} w-full`}
        value={channel.id}
        onChange={(e) => onEnds({ id: e.target.value })}
      >
        {channels.map((c) => (
          <option key={c.id} value={c.id}>
            {c.title}
          </option>
        ))}
      </select>
      <p className="mt-2 text-zinc-500">
        {value === undefined
          ? 'No reading here. Right-click on the graph where there is one.'
          : `Where you clicked: ${show(value)}`}
      </p>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {setButton('min')}
        {setButton('max')}
      </div>
      <button
        type="button"
        className={`${styles.primary} mt-2 w-full`}
        disabled={min === undefined || max === undefined || min === max}
        onClick={() => {
          if (min !== undefined && max !== undefined) onGenerate(channel.id, min, max)
        }}
      >
        Generate 0–100%
      </button>
    </div>
  )
}
