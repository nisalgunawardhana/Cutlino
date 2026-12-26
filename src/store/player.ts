// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import type { PlayerRef } from '@remotion/player'
/** Holds the live Remotion Player handle so the store/shortcuts can drive playback imperatively. */
export const playerHandle: { current: PlayerRef | null } = { current: null }
