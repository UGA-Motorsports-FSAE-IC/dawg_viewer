import { afterEach, describe, expect, it } from 'vitest'
import { clearSectors, toggleSector, track, validTrack, DEFAULT_TRACK } from './analysis'

const A = { lat: 40, lon: -75 }
const B = { lat: 40.001, lon: -75 }

describe('sector splits', () => {
  afterEach(() => track.set(DEFAULT_TRACK))

  it('adds a split and keeps it with the track', () => {
    toggleSector(A, 10)
    expect(track.get().sectors).toEqual([A])
  })

  it('removes the split next to the click', () => {
    toggleSector(A, 10)
    toggleSector(B, 10)
    toggleSector({ lat: 40.00003, lon: -75 }, 10)
    expect(track.get().sectors).toEqual([B])
  })

  it('puts new splits in track order', () => {
    toggleSector(B, 10)
    toggleSector(A, 10, (s) => [...s].sort((x, y) => x.lat - y.lat))
    expect(track.get().sectors).toEqual([A, B])
  })

  it('clears them', () => {
    toggleSector(A, 10)
    clearSectors()
    expect(track.get().sectors).toEqual([])
  })

  it('accepts stored settings with and without splits, and refuses bad ones', () => {
    expect(validTrack(DEFAULT_TRACK)).toBe(true)
    expect(validTrack({ ...DEFAULT_TRACK, sectors: [A] })).toBe(true)
    expect(validTrack({ ...DEFAULT_TRACK, sectors: [{ lat: 'x' }] })).toBe(false)
  })
})
