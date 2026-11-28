import type { MathDef } from './math'

// Nine digits hold any 32-bit reading exactly and drop float64 noise.
const tidy = (v: number) => Number(v.toPrecision(9))

const ref = (name: string) => (name.includes(']') ? `"${name}"` : `[${name}]`)

const start = (name: string) => `100 * (${ref(name)} - `

/**
 * Math expression that reads 0 where the channel is at `min` and 100 where it
 * is at `max` (which may be the smaller number). Values past either end go
 * past 0 and 100. Null when the ends can't make a range.
 */
export function percentExpr(name: string, min: number, max: number): string | null {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null
  const [a, b] = [tidy(min), tidy(max)]
  return a === b ? null : `${start(name)}${a}) / (${b} - ${a})`
}

export type PercentResult = { error: string } | { name: string; defs: MathDef[]; replaced: boolean }

/** Adds "<channel> %" to the math channels, or updates the one made before. */
export function upsertPercent(
  defs: MathDef[],
  source: { name: string },
  min: number,
  max: number,
  taken: (name: string) => boolean,
  newId: () => string,
): PercentResult {
  const expr = percentExpr(source.name, min, max)
  if (!expr) return { error: 'Min and max need to be two different values' }
  const name = `${source.name} %`
  const existing = defs.find((d) => d.name === name)
  if (existing ? !existing.expr.startsWith(start(source.name)) : taken(name)) {
    return { error: `There is already a channel called ${name}. Rename or delete it first.` }
  }
  const def = { id: existing?.id ?? newId(), name, expr, unit: '%', precision: 1 }
  return {
    name,
    replaced: existing !== undefined,
    defs: existing ? defs.map((d) => (d === existing ? def : d)) : [...defs, def],
  }
}
