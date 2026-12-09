export interface PlayerVolumeState {
  volume: number;
  muted: boolean;
  previousNonZeroVolume: number;
}

export function setPlayerVolume(
  state: PlayerVolumeState,
  value: number,
): PlayerVolumeState {
  const volume = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  return {
    volume,
    muted: volume === 0,
    previousNonZeroVolume: volume > 0 ? volume : state.previousNonZeroVolume,
  };
}

export function togglePlayerMute(state: PlayerVolumeState): PlayerVolumeState {
  return state.muted || state.volume === 0
    ? setPlayerVolume(state, state.previousNonZeroVolume || 0.8)
    : setPlayerVolume(state, 0);
}

/**
 * Volume of the full mix while the stem mixer plays the stems instead.
 *
 * Not 0: Chrome on Android pauses a player whose volume is exactly 0 once the
 * page is hidden (screen off or app in the background), and the stems follow
 * the full mix, so the whole mixer would stop. 0.0001 is about -80 dB, which
 * nobody hears under the stems.
 */
export const MIXER_MASTER_SILENT_VOLUME = 0.0001;
