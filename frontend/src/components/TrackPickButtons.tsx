import { clearSectors, useTrack } from '../state/analysis'
import type { TrackPick } from '../plot/trackMap'
import { toolbarButton, toolbarButtonActive } from '../ui'

/** The start/finish and sector buttons shared by the Live and Viewer track maps. */
export function TrackPickButtons({
  picking,
  onPick,
}: {
  picking: TrackPick
  onPick: (pick: TrackPick) => void
}) {
  const { beacon, sectors = [] } = useTrack()
  return (
    <>
      <button
        type="button"
        className={picking === 'beacon' ? toolbarButtonActive : toolbarButton}
        title="Click the track where the start/finish line is; laps are timed from there"
        onClick={() => onPick(picking === 'beacon' ? null : 'beacon')}
      >
        {picking === 'beacon'
          ? 'Click the track…'
          : beacon
            ? 'Move start/finish'
            : 'Set start/finish'}
      </button>
      <button
        type="button"
        aria-pressed={picking === 'sector'}
        className={picking === 'sector' ? toolbarButtonActive : toolbarButton}
        title="Click the track to add sector splits; click a split to remove it"
        onClick={() => onPick(picking === 'sector' ? null : 'sector')}
      >
        {picking === 'sector'
          ? 'Done'
          : sectors.length
            ? `Sectors (${sectors.length + 1})`
            : 'Add sectors'}
      </button>
      {picking === 'sector' && sectors.length > 0 && (
        <button type="button" className={toolbarButton} onClick={clearSectors}>
          Clear sectors
        </button>
      )}
    </>
  )
}
