import { useSyncExternalStore } from 'react'
import { persisted } from './storage'

/** Whether the Viewer's laps and stats panel is open; remembered between logs. */
export const sidePanelOpen = persisted<boolean>(
  'viewer.side.v1',
  true,
  (v): v is boolean => typeof v === 'boolean',
)
export const useSidePanelOpen = () =>
  useSyncExternalStore(sidePanelOpen.subscribe, sidePanelOpen.get)
