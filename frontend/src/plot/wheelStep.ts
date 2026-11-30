const ZOOM_STEP = 0.8
const PAN_STEP = 0.1
/** Scroll distance worth one full step: one mouse wheel notch. Raise it to zoom and pan less. */
const NOTCH_PX = 100
const LINES_PER_NOTCH = 3
// A pinch arrives as ctrl+wheel with deltaY = -100 ln(scale). This gain makes
// the view scale by the same amount the fingers spread.
const PINCH_GAIN = -NOTCH_PX / (100 * Math.log(ZOOM_STEP))

function notches(e: WheelEvent, delta: number): number {
  const unit =
    e.deltaMode === WheelEvent.DOM_DELTA_LINE
      ? NOTCH_PX / LINES_PER_NOTCH
      : e.deltaMode === WheelEvent.DOM_DELTA_PAGE
        ? NOTCH_PX
        : 1
  return Math.max(-1, Math.min(1, (delta * unit) / NOTCH_PX))
}

export type WheelStep = { kind: 'zoom'; factor: number } | { kind: 'pan'; fraction: number }

/**
 * What one wheel event does to the view: a multiplier for its span, or a share
 * of its span to move by. Steps follow the scroll distance, because a touchpad
 * sends many small events where a mouse wheel sends one per notch. One event
 * is at most one notch.
 */
export function wheelStep(e: WheelEvent): WheelStep | null {
  if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
    const fraction = notches(e, e.deltaX || e.deltaY) * PAN_STEP
    return fraction ? { kind: 'pan', fraction } : null
  }
  if (!e.deltaY) return null
  const n = notches(e, e.deltaY * (e.ctrlKey ? PINCH_GAIN : 1))
  return { kind: 'zoom', factor: ZOOM_STEP ** -n }
}

/** The share of its span a view moves by where scrolling either way only pans. */
export function wheelPan(e: WheelEvent): number {
  return notches(e, Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * PAN_STEP
}
