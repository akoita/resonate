import { usePlayer } from "../../lib/playerContext";

/** Whether Previous and Next lead anywhere. */
export function useSkipAvailability(): { canPrevious: boolean; canNext: boolean } {
  const { currentIndex, queue, repeatMode, shuffle } = usePlayer();
  return {
    canPrevious: currentIndex > 0 || repeatMode === "all",
    canNext: shuffle || currentIndex < queue.length - 1 || repeatMode === "all",
  };
}
