/** A line on the bar; a labelled one starts a segment (a lap) that runs to the next marker. */
export interface BarMarker {
  x: number
  label?: string
}

/** Labelled segments between consecutive markers, the last one running to the end. */
export function barSegments(markers: BarMarker[], end: number) {
  const xs = [...markers].sort((a, b) => a.x - b.x)
  return xs.flatMap((m, i) => {
    const to = xs.slice(i + 1).find((n) => n.x > m.x)?.x ?? end
    return m.label && to > m.x ? [{ label: m.label, from: m.x, to }] : []
  })
}

/** Places the marker lines and lap segments for the current bounds; hides those outside. */
export function placeMarks(track: HTMLElement, [lo, hi]: readonly [number, number]) {
  const span = hi - lo
  const pct = (x: number) => `${((x - lo) / span) * 100}%`
  for (const el of track.querySelectorAll<HTMLElement>('[data-mark]')) {
    const x = Number(el.dataset.mark)
    const show = x >= lo && x <= hi
    el.classList.toggle('hidden', !show)
    if (show) el.style.left = pct(x)
  }
  for (const el of track.querySelectorAll<HTMLElement>('[data-from]')) {
    const from = Math.max(lo, Number(el.dataset.from))
    const to = Math.min(hi, Number(el.dataset.to))
    const show = to > from
    el.classList.toggle('hidden', !show)
    if (show) {
      el.style.left = pct(from)
      el.style.width = `${((to - from) / span) * 100}%`
    }
  }
}
