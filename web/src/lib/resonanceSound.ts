/**
 * The music under Resonance's story cards. One quiet controller that fades
 * between the listener's own top tracks and, on the "taken apart" card,
 * layers a track's stems back in one by one. It plays nothing until the
 * listener turns sound on, and its previews never count as plays: they do not
 * go through the main player, so no play signal is sent.
 */

const FADE_IN_MS = 1400;
const FADE_OUT_MS = 700;
/** Where a preview starts, as a share of the track: past most intros. */
const START_AT = 0.3;
/** Tracks shorter than this start at the top. */
const SHORT_TRACK_SECONDS = 60;
/** Gap between two stems joining the mix. */
export const STEM_ENTRY_GAP_MS = 2200;
const STEM_READY_TIMEOUT_MS = 5000;
const LEVEL = 0.8;

type Fade = { frame: number | null };

function fade(audio: HTMLAudioElement, to: number, ms: number, state: Fade, done?: () => void) {
  if (state.frame !== null) cancelAnimationFrame(state.frame);
  const from = audio.volume;
  const start = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / ms);
    audio.volume = Math.max(0, Math.min(1, from + (to - from) * t));
    if (t < 1) {
      state.frame = requestAnimationFrame(step);
    } else {
      state.frame = null;
      done?.();
    }
  };
  state.frame = requestAnimationFrame(step);
}

function startOffset(audio: HTMLAudioElement): number {
  const duration = audio.duration;
  return Number.isFinite(duration) && duration > SHORT_TRACK_SECONDS ? duration * START_AT : 0;
}

function whenReady(audio: HTMLAudioElement): Promise<void> {
  if (audio.readyState >= 1) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => {
      audio.removeEventListener("loadedmetadata", finish);
      audio.removeEventListener("error", finish);
      resolve();
    };
    audio.addEventListener("loadedmetadata", finish);
    audio.addEventListener("error", finish);
    setTimeout(finish, STEM_READY_TIMEOUT_MS);
  });
}

interface Voice {
  audio: HTMLAudioElement;
  fade: Fade;
  url: string;
}

export interface ResonanceSoundEvents {
  /** Playback was refused (autoplay policy) or failed; the UI offers to retry. */
  onBlocked?: () => void;
  /** A stem joined the mix on the stems card (its index in the list given). */
  onStemEnter?: (index: number) => void;
}

export class ResonanceSound {
  private track: Voice | null = null;
  private stems: Voice[] = [];
  private stemTimers: ReturnType<typeof setTimeout>[] = [];
  private paused = false;
  /** The stems are loaded and lined up; `stemsEntered` of them are audible. */
  private stemsReady = false;
  private stemsEntered = 0;
  private generation = 0;

  constructor(private readonly events: ResonanceSoundEvents = {}) {}

  private makeVoice(url: string): Voice {
    const audio = new Audio();
    audio.preload = "auto";
    audio.loop = true;
    audio.volume = 0;
    audio.src = url;
    return { audio, fade: { frame: null }, url };
  }

  private retire(voice: Voice) {
    fade(voice.audio, 0, FADE_OUT_MS, voice.fade, () => {
      voice.audio.pause();
      voice.audio.removeAttribute("src");
      voice.audio.load();
    });
  }

  private clearStems() {
    this.stemsReady = false;
    this.stemsEntered = 0;
    this.stemTimers.forEach(clearTimeout);
    this.stemTimers = [];
    this.stems.forEach((voice) => this.retire(voice));
    this.stems = [];
  }

  /** Only the browser's autoplay refusal is "blocked"; a missing file just stays quiet. */
  private refused(error: unknown) {
    if ((error as DOMException)?.name === "NotAllowedError") this.events.onBlocked?.();
  }

  private async start(voice: Voice) {
    try {
      await voice.audio.play();
      return true;
    } catch (error) {
      this.refused(error);
      return false;
    }
  }

  /** Fades to this track (from 30% in), or keeps it going if it is already playing. */
  async playTrack(url: string) {
    if (this.track?.url === url && this.stems.length === 0) return;
    const generation = ++this.generation;
    this.clearStems();
    if (this.track) this.retire(this.track);
    const voice = this.makeVoice(url);
    this.track = voice;
    await whenReady(voice.audio);
    if (generation !== this.generation) return;
    const offset = startOffset(voice.audio);
    if (offset > 0) voice.audio.currentTime = offset;
    if (this.paused) return;
    if (await this.start(voice)) fade(voice.audio, LEVEL, FADE_IN_MS, voice.fade);
  }

  /** Plays the stems together, silent, then brings them in one at a time. */
  async playStems(urls: string[]) {
    const generation = ++this.generation;
    this.clearStems();
    if (this.track) {
      this.retire(this.track);
      this.track = null;
    }
    const voices = urls.map((url) => this.makeVoice(url));
    this.stems = voices;
    this.stemsEntered = 0;
    await Promise.all(voices.map((voice) => whenReady(voice.audio)));
    if (generation !== this.generation) return;
    const offset = voices.reduce((least, voice) => Math.min(least, startOffset(voice.audio)), Infinity);
    voices.forEach((voice) => {
      if (Number.isFinite(offset) && offset > 0) voice.audio.currentTime = offset;
    });
    this.stemsReady = true;
    // Paused while loading: resume() starts them.
    if (this.paused) return;
    await this.startStems(generation);
  }

  /** Starts every stem together, then fades in the ones not yet in, one by one. */
  private async startStems(generation: number) {
    const voices = this.stems;
    const started = await Promise.all(
      voices.map((voice) =>
        voice.audio.play().then(
          () => true,
          (error) => {
            this.refused(error);
            return false;
          },
        ),
      ),
    );
    if (generation !== this.generation || !started.some(Boolean)) return;
    this.stemTimers.forEach(clearTimeout);
    this.stemTimers = [];
    voices.forEach((voice, index) => {
      if (index < this.stemsEntered) return;
      this.stemTimers.push(
        setTimeout(() => {
          if (generation !== this.generation || this.paused) return;
          fade(voice.audio, LEVEL, FADE_IN_MS, voice.fade);
          this.stemsEntered = Math.max(this.stemsEntered, index + 1);
          this.events.onStemEnter?.(index);
        }, (index - this.stemsEntered) * STEM_ENTRY_GAP_MS),
      );
    });
  }

  /**
   * Plays one stem on its own (`index`), or every stem again (`null`). Soloing
   * ends the one-by-one build-up: every stem counts as in from then on.
   */
  soloStem(index: number | null) {
    if (!this.stemsReady || this.stems.length === 0) return;
    this.stemTimers.forEach(clearTimeout);
    this.stemTimers = [];
    this.stemsEntered = this.stems.length;
    this.stems.forEach((voice, i) => {
      fade(voice.audio, index === null || index === i ? LEVEL : 0, FADE_OUT_MS, voice.fade);
    });
  }

  pause() {
    if (this.paused) return;
    this.paused = true;
    this.stemTimers.forEach(clearTimeout);
    this.stemTimers = [];
    this.track?.audio.pause();
    this.stems.forEach((voice) => voice.audio.pause());
  }

  /** Picks up where pause() stopped; does nothing unless paused. */
  resume() {
    if (!this.paused) return;
    this.paused = false;
    const track = this.track;
    if (track && track.audio.readyState >= 1) {
      void this.start(track).then((ok) => {
        if (ok && track.audio.volume < LEVEL) fade(track.audio, LEVEL, FADE_IN_MS, track.fade);
      });
    }
    if (this.stems.length > 0 && this.stemsReady) void this.startStems(this.generation);
  }

  /** Fades everything out and lets go of the audio. */
  stop() {
    this.generation += 1;
    this.clearStems();
    if (this.track) this.retire(this.track);
    this.track = null;
  }
}
