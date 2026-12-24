import type { PlayerRef } from '@remotion/player'
/** Holds the live Remotion Player handle so the store/shortcuts can drive playback imperatively. */
export const playerHandle: { current: PlayerRef | null } = { current: null }
