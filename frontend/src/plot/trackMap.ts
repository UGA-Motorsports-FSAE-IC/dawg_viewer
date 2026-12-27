import { validFix, type Beacon } from '../analysis/track'
import { FONT, MUTED, mountCanvas, rampColor, SLOT_COLORS } from './canvas'
import { drawAttribution, drawTiles, type TileSource } from './tiles'
import { wheelStep } from './wheelStep'

/** What a click on a track map sets: the start/finish line, a sector split, or nothing. */
export type TrackPick = 'beacon' | 'sector' | null

export const pickHint = (pick: TrackPick) =>
  pick === 'sector'
    ? 'Click the track to add a sector split, or click a split to remove it'
    : 'Click the start/finish line on the track'

const RAD = Math.PI / 180
const EARTH_R = 6371008.8
const BUCKETS = 24
const PAD = 28
const LIVE_TRAIL = '#f2545b'

export interface TrackData {
  lat: ArrayLike<number>
  lon: ArrayLike<number>
  n: number
}

export interface Highlight {
  start: number
  end: number
  slot: number
}

export interface TrackMapOptions {
  track(): TrackData
  highlights(): Highlight[]
  color?(): { data: ArrayLike<number>; lo: number; hi: number } | null
  cursor(): { i: number; slot: number }[]
  beacon(): Beacon | null
  /** Called with the fix nearest the click and the map's metres per pixel there. */
  onPick?(lat: number, lon: number, metresPerPixel: number): void
  pickActive?(): boolean
  /** Text shown while picking; defaults to asking for the start/finish line. */
  pickHint?(): string
  /** Sector split points, drawn as ticks across the track labelled with the sector they start. */
  sectors?(): readonly Beacon[]
  /** 'live': the track as a wide band, the trail in red, and a large car dot. */
  look?: 'viewer' | 'live'
  background?(): TileSource | null
  showTrace?(): boolean
  follow?: boolean
}

export function mountTrackMap(host: HTMLElement, opts: TrackMapOptions) {
  let lat0 = NaN
  let lon0 = NaN
  let kx = 1
  const ky = RAD * EARTH_R
  let cx = 0
  let cy = 0
  let scale = 0
  let userMoved = false
  let size = { w: 0, h: 0 }
  let highlightCount = 0
  let redrawBase = () => {}
  let whole: { path: Path2D; from: unknown[] } | null = null

  const project = (la: number, lo: number): [number, number] => [(lo - lon0) * kx, (la - lat0) * ky]
  const toPx = (x: number, y: number): [number, number] => [
    size.w / 2 + (x - cx) * scale,
    size.h / 2 - (y - cy) * scale,
  ]
  const toLatLon = (px: number, py: number): [number, number] => {
    const x = (px - size.w / 2) / scale + cx
    const y = -(py - size.h / 2) / scale + cy
    return [y / ky + lat0, x / kx + lon0]
  }

  const fit = (t: TrackData) => {
    let minLa = Infinity
    let maxLa = -Infinity
    let minLo = Infinity
    let maxLo = -Infinity
    const step = Math.max(1, Math.floor(t.n / 20000))
    for (let i = 0; i < t.n; i += step) {
      const la = t.lat[i]
      const lo = t.lon[i]
      if (!validFix(la, lo)) continue
      if (la < minLa) minLa = la
      if (la > maxLa) maxLa = la
      if (lo < minLo) minLo = lo
      if (lo > maxLo) maxLo = lo
    }
    if (!Number.isFinite(minLa)) return false
    if (!Number.isFinite(lat0)) {
      lat0 = (minLa + maxLa) / 2
      lon0 = (minLo + maxLo) / 2
      kx = Math.cos(lat0 * RAD) * RAD * EARTH_R
    }
    const [x0, y0] = project(minLa, minLo)
    const [x1, y1] = project(maxLa, maxLo)
    cx = (x0 + x1) / 2
    cy = (y0 + y1) / 2
    const w = Math.max(x1 - x0, 20)
    const h = Math.max(y1 - y0, 20)
    scale = Math.min((size.w - 2 * PAD) / w, (size.h - 2 * PAD) / h)
    return true
  }

  const c = mountCanvas(host, (ctx, w, h) => {
    size = { w, h }
    const t = opts.track()
    if (t.n === 0) return
    if (!Number.isFinite(lat0) || scale <= 0 || (opts.follow && !userMoved)) {
      if (!fit(t)) return
    }

    const trace = (start: number, end: number, seg: (i: number) => Path2D) => {
      let lx = NaN
      let ly = NaN
      for (let i = start; i <= end; i++) {
        const la = t.lat[i]
        const lo = t.lon[i]
        if (!validFix(la, lo)) continue
        const [px, py] = toPx(...project(la, lo))
        if (Number.isFinite(lx)) {
          if (Math.abs(px - lx) + Math.abs(py - ly) < 1.2) continue
          const p = seg(i)
          p.moveTo(lx, ly)
          p.lineTo(px, py)
        }
        lx = px
        ly = py
      }
    }

    // The fix nearest a point, searched coarsely then refined, and the
    // direction across the track there in pixels.
    const across = (p: Beacon): { x: number; y: number; nx: number; ny: number } | null => {
      const coarse = Math.max(1, Math.floor(t.n / 4000))
      let best = -1
      let bestD = Infinity
      const near = (from: number, to: number, step: number) => {
        for (let i = Math.max(0, from); i <= to && i < t.n; i += step) {
          if (!validFix(t.lat[i], t.lon[i])) continue
          const d = (t.lat[i] - p.lat) ** 2 + ((t.lon[i] - p.lon) * Math.cos(p.lat * RAD)) ** 2
          if (d < bestD) {
            bestD = d
            best = i
          }
        }
      }
      near(0, t.n - 1, coarse)
      if (best < 0) return null
      near(best - coarse, best + coarse, 1)
      const [x, y] = toPx(...project(p.lat, p.lon))
      let a = best
      let b = best
      for (let k = 1; k < 40; k++) {
        if (a > 0) a--
        if (b < t.n - 1) b++
        const [ax, ay] = toPx(...project(t.lat[a], t.lon[a]))
        const [bx, by] = toPx(...project(t.lat[b], t.lon[b]))
        const len = Math.hypot(bx - ax, by - ay)
        if (len >= 12 || (a === 0 && b === t.n - 1)) {
          if (len === 0) return { x, y, nx: 0, ny: -1 }
          return { x, y, nx: -(by - ay) / len, ny: (bx - ax) / len }
        }
      }
      return { x, y, nx: 0, ny: -1 }
    }
    // A bar across the track with a label beside it, kept inside the map.
    const crossBar = (p: Beacon, label: string, color: string, half: number, width: number) => {
      const a = across(p)
      if (!a) return
      ctx.beginPath()
      ctx.moveTo(a.x - a.nx * half, a.y - a.ny * half)
      ctx.lineTo(a.x + a.nx * half, a.y + a.ny * half)
      ctx.lineCap = 'butt'
      ctx.strokeStyle = '#09090b'
      ctx.lineWidth = width + 3
      ctx.stroke()
      ctx.strokeStyle = color
      ctx.lineWidth = width
      ctx.stroke()
      ctx.lineCap = 'round'
      ctx.font = FONT
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'center'
      const tw = ctx.measureText(label).width
      const lx = Math.min(w - 4 - tw / 2, Math.max(4 + tw / 2, a.x + a.nx * (half + 12)))
      const ly = Math.min(h - 8, Math.max(8, a.y + a.ny * (half + 12)))
      ctx.lineWidth = 3
      ctx.strokeStyle = '#09090b'
      ctx.strokeText(label, lx, ly)
      ctx.fillStyle = color
      ctx.fillText(label, lx, ly)
      ctx.textAlign = 'left'
    }
    const live = opts.look === 'live'

    const bg = opts.background?.() ?? null
    if (bg) {
      drawTiles(
        ctx,
        {
          w,
          h,
          metersPerPixel: 1 / scale,
          toLatLon,
          toPx: (la, lo) => toPx(...project(la, lo)),
        },
        bg,
        () => redrawBase(),
      )
      ctx.fillStyle = 'rgba(9, 9, 11, 0.3)'
      ctx.fillRect(0, 0, w, h)
    }

    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    if (opts.showTrace?.() ?? true) {
      // The whole trace only changes with the data or the map's own view, not
      // when the plots zoom, so keep its path until one of those does.
      const from = [t.lat, t.lon, t.n, lat0, lon0, cx, cy, scale, w, h]
      if (!whole || whole.from.some((v, i) => v !== from[i])) {
        const path = new Path2D()
        trace(0, t.n - 1, () => path)
        whole = { path, from }
      }
      const all = whole.path
      if (live) {
        // The track itself: a wide band the trail and car sit on.
        ctx.strokeStyle = bg ? 'rgba(24, 28, 26, 0.75)' : '#252b27'
        ctx.lineWidth = 16
        ctx.stroke(all)
      } else {
        if (bg) {
          ctx.strokeStyle = 'rgba(9, 9, 11, 0.55)'
          ctx.lineWidth = 4
          ctx.stroke(all)
        }
        ctx.strokeStyle = bg ? '#d4d4d8' : MUTED
        ctx.lineWidth = 2
        ctx.stroke(all)
      }
    }

    const color = opts.color?.() ?? null
    const hl = opts.highlights()
    highlightCount = hl.length
    for (const seg of hl) {
      if (color) {
        const buckets = Array.from({ length: BUCKETS }, () => new Path2D())
        const span = color.hi - color.lo || 1
        trace(seg.start, Math.min(seg.end, t.n - 1), (i) => {
          const b = Math.floor(((color.data[i] - color.lo) / span) * BUCKETS)
          return buckets[Number.isFinite(b) ? Math.min(BUCKETS - 1, Math.max(0, b)) : 0]
        })
        ctx.lineWidth = 3
        buckets.forEach((p, b) => {
          ctx.strokeStyle = rampColor((b + 0.5) / BUCKETS)
          ctx.stroke(p)
        })
      } else {
        const p = new Path2D()
        trace(seg.start, Math.min(seg.end, t.n - 1), () => p)
        ctx.lineWidth = live ? 4 : 3
        ctx.strokeStyle = live ? LIVE_TRAIL : SLOT_COLORS[seg.slot % SLOT_COLORS.length]
        ctx.stroke(p)
      }
    }

    opts.sectors?.().forEach((p, k) => crossBar(p, `S${k + 2}`, '#a1a1aa', live ? 13 : 10, 2))
    const b = opts.beacon()
    if (b) crossBar(b, 'S/F', '#fafafa', live ? 14 : 11, 3)
    if (bg) drawAttribution(ctx, w, h, bg.attribution)
  })
  redrawBase = () => c.redraw()

  const top = mountCanvas(host, (ctx) => {
    const t = opts.track()
    if (t.n === 0 || scale <= 0) return
    for (const { i, slot } of opts.cursor()) {
      if (i < 0 || i >= t.n || !validFix(t.lat[i], t.lon[i])) continue
      const [px, py] = toPx(...project(t.lat[i], t.lon[i]))
      const live = opts.look === 'live'
      ctx.beginPath()
      ctx.arc(px, py, live ? 8 : 5, 0, 2 * Math.PI)
      ctx.fillStyle = highlightCount > 1 ? SLOT_COLORS[slot % SLOT_COLORS.length] : '#fafafa'
      ctx.fill()
      ctx.lineWidth = live ? 3 : 2
      ctx.strokeStyle = '#09090b'
      ctx.stroke()
    }

    if (opts.pickActive?.()) {
      ctx.font = FONT
      ctx.fillStyle = '#facc15'
      ctx.textBaseline = 'top'
      ctx.fillText(opts.pickHint?.() ?? 'Click the start/finish line on the track', 8, 8)
    }
  })

  const redraw = () => {
    c.redraw()
    top.redraw()
  }

  const cv = top.canvas
  cv.style.touchAction = 'none'
  let drag: { x: number; y: number; cx: number; cy: number; moved: boolean } | null = null
  const onWheel = (e: WheelEvent) => {
    e.preventDefault()
    const step = wheelStep(e)
    if (scale <= 0 || !step) return
    userMoved = true
    if (step.kind === 'pan') {
      cx += (step.fraction * size.w) / scale
      redraw()
      return
    }
    const r = cv.getBoundingClientRect()
    const mx = e.clientX - r.left
    const my = e.clientY - r.top
    const before = { x: (mx - size.w / 2) / scale + cx, y: -(my - size.h / 2) / scale + cy }
    scale /= step.factor
    cx = before.x - (mx - size.w / 2) / scale
    cy = before.y + (my - size.h / 2) / scale
    redraw()
  }
  const onDown = (e: PointerEvent) => {
    drag = { x: e.clientX, y: e.clientY, cx, cy, moved: false }
    cv.setPointerCapture(e.pointerId)
  }
  const onMove = (e: PointerEvent) => {
    if (!drag || scale <= 0) return
    const dx = e.clientX - drag.x
    const dy = e.clientY - drag.y
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true
    if (!drag.moved) return
    cx = drag.cx - dx / scale
    cy = drag.cy + dy / scale
    userMoved = true
    redraw()
  }
  const onUp = (e: PointerEvent) => {
    const d = drag
    drag = null
    if (!d || d.moved || !opts.onPick || !opts.pickActive?.() || scale <= 0) return
    const r = cv.getBoundingClientRect()
    const mx = e.clientX - r.left
    const my = e.clientY - r.top
    const t = opts.track()
    let best = -1
    let bestD = 30 * 30
    const step = Math.max(1, Math.floor(t.n / 50000))
    for (let i = 0; i < t.n; i += step) {
      if (!validFix(t.lat[i], t.lon[i])) continue
      const [px, py] = toPx(...project(t.lat[i], t.lon[i]))
      const d = (px - mx) ** 2 + (py - my) ** 2
      if (d < bestD) {
        bestD = d
        best = i
      }
    }
    if (best >= 0) opts.onPick(t.lat[best], t.lon[best], 1 / scale)
    else opts.onPick(...toLatLon(mx, my), 1 / scale)
  }
  const onDouble = () => {
    userMoved = false
    scale = 0
    redraw()
  }
  cv.addEventListener('wheel', onWheel, { passive: false })
  cv.addEventListener('pointerdown', onDown)
  cv.addEventListener('pointermove', onMove)
  cv.addEventListener('pointerup', onUp)
  cv.addEventListener('dblclick', onDouble)

  return {
    redraw,
    redrawCursor: top.redraw,
    destroy() {
      cv.removeEventListener('wheel', onWheel)
      cv.removeEventListener('pointerdown', onDown)
      cv.removeEventListener('pointermove', onMove)
      cv.removeEventListener('pointerup', onUp)
      cv.removeEventListener('dblclick', onDouble)
      top.destroy()
      c.destroy()
    },
  }
}
