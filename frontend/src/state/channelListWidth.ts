import { useSyncExternalStore } from 'react'
import { persisted } from './storage'

export const LIST_WIDTH = { min: 200, default: 240, max: 640 } as const

export const clampListWidth = (w: number) =>
  Math.round(Math.min(LIST_WIDTH.max, Math.max(LIST_WIDTH.min, w)))

const valid = (v: unknown): v is number =>
  typeof v === 'number' && v >= LIST_WIDTH.min && v <= LIST_WIDTH.max

/** Width of the channel list in px, shared by Live and the Viewer. */
export const channelListWidth = persisted<number>('channelList.width.v1', LIST_WIDTH.default, valid)
export const useChannelListWidth = () =>
  useSyncExternalStore(channelListWidth.subscribe, channelListWidth.get)
