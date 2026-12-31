import { usePlayer } from "../../lib/playerContext";

/**
 * Whether Previous and Next do anything. Previous always does while a song is
 * loaded: it starts that song again, then goes to the song before it.
 */
export function useSkipAvailability(): { canPrevious: boolean; canNext: boolean } {
  const { currentIndex, currentTrack, queue, repeatMode, shuffle } = usePlayer();
  return {
    canPrevious: Boolean(currentTrack),
    canNext: shuffle || currentIndex < queue.length - 1 || repeatMode === "all",
  };
}
