import { useSyncExternalStore } from 'react'
import { rawInverter, type RawFn } from '../data/rawView'
import { info } from '../live/connection'
import { persisted } from './storage'

const valid = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === 'string')

/** Names of the channels shown as their raw reading instead of the calibrated value. */
export const rawChannels = persisted<string[]>('rawChannels.v1', [], valid)
export const useRawChannels = () => useSyncExternalStore(rawChannels.subscribe, rawChannels.get)

export function toggleRaw(name: string) {
  const now = rawChannels.get()
  rawChannels.set(now.includes(name) ? now.filter((n) => n !== name) : [...now, name])
}

/** Whether a channel's calibration can be shown raw (it exists and can be reversed). */
export function canShowRaw(name: string): boolean {
  return rawInverter(info.get()?.calibrations?.[name]) !== null
}

/** The raw function for a channel switched to raw, or null when it shows its calibrated value. */
export function rawFnFor(name: string): RawFn | null {
  if (!rawChannels.get().includes(name)) return null
  return rawInverter(info.get()?.calibrations?.[name])
}

/** Calls fn when which channels are raw, or their calibrations, may have changed. */
export function onRawChange(fn: () => void): () => void {
  const a = rawChannels.subscribe(fn)
  const b = info.subscribe(fn)
  return () => {
    a()
    b()
  }
}
