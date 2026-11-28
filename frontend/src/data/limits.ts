// Warn/crit limits from the channel config, and the geometry of the range bar
// drawn under each channel in the channel list. Pure: no DOM, no stores.

export interface Limits {
  warnMin?: number | null
  warnMax?: number | null
  critMin?: number | null
  critMax?: number | null
}

export type Level = 'ok' | 'warn' | 'crit'

const has = (v: number | null | undefined): v is number => v != null && Number.isFinite(v)

export function levelOf(v: number | undefined, l: Limits | undefined): Level {
  if (v === undefined || !Number.isFinite(v) || !l) return 'ok'
  if ((has(l.critMin) && v < l.critMin) || (has(l.critMax) && v > l.critMax)) return 'crit'
  if ((has(l.warnMin) && v < l.warnMin) || (has(l.warnMax) && v > l.warnMax)) return 'warn'
  return 'ok'
}

export const hasLimits = (l: Limits | undefined) =>
  !!l && (has(l.warnMin) || has(l.warnMax) || has(l.critMin) || has(l.critMax))

const RANK: Record<Level, number> = { crit: 0, warn: 1, ok: 2 }

/** Sort key: critical first, then warning, then everything else. */
export const urgency = (level: Level) => RANK[level]

/** Fraction of the scale added on each side so a limit never sits on the bar's edge. */
const PAD = 0.08

/**
 * The bar's scale: every configured limit plus what is on screen, padded a
 * little. Null when there is nothing to draw (no limits and nothing seen).
 */
export function barScale(
  l: Limits | undefined,
  seen: readonly [number, number] | null,
): [number, number] | null {
  const vals: number[] = []
  if (l) for (const v of [l.critMin, l.warnMin, l.warnMax, l.critMax]) if (has(v)) vals.push(v)
  if (seen && Number.isFinite(seen[0]) && Number.isFinite(seen[1])) vals.push(seen[0], seen[1])
  if (vals.length === 0) return null
  let lo = Math.min(...vals)
  let hi = Math.max(...vals)
  if (hi === lo) {
    const half = Math.abs(lo) * 0.1 || 1
    lo -= half
    hi += half
  }
  const pad = (hi - lo) * PAD
  return [lo - pad, hi + pad]
}

export interface Zone {
  from: number
  to: number
  level: Level
}

/** The scale split at each limit, each piece labelled with the level a value there has. */
export function barZones(l: Limits | undefined, [lo, hi]: readonly [number, number]): Zone[] {
  const cuts = [lo, hi]
  if (l)
    for (const v of [l.critMin, l.warnMin, l.warnMax, l.critMax])
      if (has(v) && v > lo && v < hi) cuts.push(v)
  cuts.sort((a, b) => a - b)
  const zones: Zone[] = []
  for (let i = 0; i + 1 < cuts.length; i++) {
    const from = cuts[i]
    const to = cuts[i + 1]
    if (to <= from) continue
    const level = levelOf((from + to) / 2, l)
    const last = zones[zones.length - 1]
    if (last && last.level === level) last.to = to
    else zones.push({ from, to, level })
  }
  return zones
}

/** Where v sits on the scale, 0…1, clamped. */
export function barFraction(v: number, [lo, hi]: readonly [number, number]): number {
  if (!(hi > lo)) return 0
  return Math.min(1, Math.max(0, (v - lo) / (hi - lo)))
}

/** Each configured limit inside [lo, hi], with the level a value past it has. */
export function limitLines(
  l: Limits | undefined,
  [lo, hi]: readonly [number, number],
): { value: number; level: Exclude<Level, 'ok'> }[] {
  if (!l) return []
  const out: { value: number; level: Exclude<Level, 'ok'> }[] = []
  for (const [v, level] of [
    [l.warnMin, 'warn'],
    [l.warnMax, 'warn'],
    [l.critMin, 'crit'],
    [l.critMax, 'crit'],
  ] as const)
    if (has(v) && v >= lo && v <= hi) out.push({ value: v, level })
  return out
}

export const LIMIT_KEYS = ['critMin', 'warnMin', 'warnMax', 'critMax'] as const
export type LimitKey = (typeof LIMIT_KEYS)[number]

/** Why a set of limits doesn't make sense, or '' when it does. Each critical limit must be outside its warning one, and each low limit below the high ones. */
export function limitsProblem(l: Limits): string {
  const ordered = LIMIT_KEYS.map((k) => [k, l[k]] as const).filter(
    (x): x is readonly [LimitKey, number] => has(x[1]),
  )
  for (let i = 1; i < ordered.length; i++) {
    const [ka, a] = ordered[i - 1]
    const [kb, b] = ordered[i]
    if (a < b) continue
    if (ka === 'critMin' && kb === 'warnMin')
      return 'The critical low limit must be below the warning low limit.'
    if (ka === 'warnMax' && kb === 'critMax')
      return 'The critical high limit must be above the warning high limit.'
    return 'The low limits must be below the high limits.'
  }
  return ''
}

/** Reads the four limit boxes: empty is no limit (null, which removes it from the profile). */
export function parseLimits(text: Record<LimitKey, string>): {
  values: Required<{ [K in LimitKey]: number | null }>
  problem: string
} {
  const values = { critMin: null, warnMin: null, warnMax: null, critMax: null } as Required<{
    [K in LimitKey]: number | null
  }>
  for (const k of LIMIT_KEYS) {
    const t = text[k].trim().replace(',', '.')
    if (!t) continue
    const v = Number(t)
    if (!Number.isFinite(v)) return { values, problem: `"${text[k].trim()}" is not a number.` }
    values[k] = v
  }
  return { values, problem: limitsProblem(values) }
}
