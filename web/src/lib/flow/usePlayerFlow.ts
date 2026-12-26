"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { LocalTrack } from "../../shared/player/track";
import { readDjIntrosEnabled } from "../djIntros";
import { resolveTrackPlayback } from "../localLibrary";
import { catalogTrackIdOf } from "../trackIdentity";
import { knownFlowFacts, loadFlowFacts } from "./flowFacts";
import { DEFAULT_FLOW_MODE, readFlowMode, writeFlowMode, type FlowMode } from "./flowMode";
import { flowGains, planFlow, UNKNOWN_FLOW_FACTS, type FlowFacts, type FlowPlan } from "./flowPlan";
import {
  canFadeAudio, createFlowAudio, flowParts, FlowPartsTail, FlowTail, FLOW_RHYTHM_OUT_SHARE, type FlowHandover,
} from "./flowTail";

/**
 * Blends the end of one track into the start of the next, for the player.
 *
 * The player keeps its single audio element. A few seconds before a blend, a
 * second element (the tail, see `flowTail.ts`) lines up silently on the same
 * audio. At the handover the tail carries the outgoing track to its end while
 * the player's element moves to the next track and fades in. Whatever goes
 * wrong, the fallback is the old behaviour: the track ends, the next starts.
 *
 * A blend only ever starts after 92% of the outgoing track, later than the
 * mark at which a play counts as heard through, and the outgoing track is
 * still heard to its last second. Blending never shortens a play.
 */

/** The tail lines up this long before the blend. */
const ARM_LEAD_SECONDS = 5;
/** A tail armed this far ahead of its blend (after a seek back) is let go. */
const ARM_SLACK_SECONDS = 4;
/** The next track's audio starts loading this long before the current one ends. */
const PRELOAD_LEAD_SECONDS = 25;
/**
 * In a handover by parts the incoming track is at full level this far into
 * the blend, just after the outgoing beat and bass have gone; the outgoing
 * voice and melody carry on over it.
 */
const PARTS_FADE_IN_SHARE = FLOW_RHYTHM_OUT_SHARE + 0.2;
/** A fade-in that never started is forgotten after this long past its length. */
const FADE_IN_GRACE_SECONDS = 20;

/** The seam between the current track and the next: what will happen there and why. */
export type FlowSeam = {
  plan: FlowPlan;
  /** The playing track. */
  from: LocalTrack | null;
  /** The track that plays next when it is known (not with shuffle, not at the end). */
  next: LocalTrack | null;
  shuffled: boolean;
  fromFacts: FlowFacts;
  toFacts: FlowFacts;
};

const NO_SEAM: FlowSeam = {
  plan: { kind: "none", reason: "last" },
  from: null,
  next: null,
  shuffled: false,
  fromFacts: UNKNOWN_FLOW_FACTS,
  toFacts: UNKNOWN_FLOW_FACTS,
};

type FadeIn = {
  /** The outgoing track; the fade starts once the player is on another one. */
  fromTrackId: string;
  seconds: number;
  startedAt: number | null;
  createdAt: number;
};

/** What makes two tracks part of one album: the release, or for device files the album and its artist. */
function albumKey(track: LocalTrack): string | null {
  if (track.releaseId) return `release:${track.releaseId}`;
  if (!track.album) return null;
  return `album:${track.albumArtist ?? track.artist ?? ""}|${track.album}`;
}

export type PlayerFlowInput = {
  audioRef: RefObject<HTMLAudioElement | null>;
  currentTrackIdRef: RefObject<string | null>;
  playbackInstanceIdRef: RefObject<string | null>;
  playbackRequestRef: RefObject<number>;
  isSeekingRef: RefObject<boolean>;
  /** Set while an artist intro is speaking. */
  introFinishRef: RefObject<unknown>;
  /** Advances the queue; the second argument marks a blend handover. */
  nextTrackRef: RefObject<(autoAdvance?: boolean, flowBlend?: boolean) => void>;
  /** True while the stem mixer keeps the full mix silent. */
  isMixSilenced: () => boolean;
  queue: LocalTrack[];
  currentIndex: number;
  shuffle: boolean;
  repeatMode: "none" | "one" | "all";
  repeatingTrack: boolean;
  repeatingQueue: boolean;
  looping: boolean;
  mixerMode: boolean;
  volume: number;
  duration: number;
};

export function usePlayerFlow(input: PlayerFlowInput) {
  const {
    audioRef, currentTrackIdRef, playbackInstanceIdRef, playbackRequestRef, isSeekingRef, introFinishRef,
    nextTrackRef, isMixSilenced, queue, currentIndex, shuffle, repeatMode, repeatingTrack, repeatingQueue,
    looping, mixerMode, volume, duration,
  } = input;

  const [flowMode, setFlowModeState] = useState<FlowMode>(DEFAULT_FLOW_MODE);
  /** Bumped when facts arrive, so the seam is worked out again with them. */
  const [factsVersion, setFactsVersion] = useState(0);
  const seamRef = useRef<FlowSeam>(NO_SEAM);
  const tailRef = useRef<FlowHandover | null>(null);
  /** The outgoing track's separated parts, lined up beside the tail for a handover by parts. */
  const partsRef = useRef<FlowPartsTail | null>(null);
  /** The parts' audio asked for ahead of time, so the server has them ready when they line up. */
  const partsWarmRef = useRef<{ instance: string | null; els: HTMLAudioElement[] } | null>(null);
  const fadeInRef = useRef<FadeIn | null>(null);
  const skippedInstanceRef = useRef<string | null>(null);
  const frameRef = useRef<number | null>(null);
  const preloadRef = useRef<{ trackId: string; el: HTMLAudioElement } | null>(null);
  const volumeRef = useRef(volume);
  const isMixSilencedRef = useRef(isMixSilenced);
  const stepRef = useRef<() => void>(() => {});

  useEffect(() => {
    volumeRef.current = volume;
    isMixSilencedRef.current = isMixSilenced;
  });

  // The saved choice is read after hydration, so the first render matches the server's.
  useEffect(() => setFlowModeState(readFlowMode()), []);
  const setFlowMode = useCallback((mode: FlowMode) => {
    writeFlowMode(mode);
    setFlowModeState(mode);
  }, []);

  /** The share of the listener's volume the player's own element plays at: below 1 only while fading in. */
  const flowGain = useCallback(() => {
    const fadeIn = fadeInRef.current;
    if (!fadeIn) return 1;
    const now = performance.now();
    if (fadeIn.startedAt === null) {
      if (now - fadeIn.createdAt <= (fadeIn.seconds + FADE_IN_GRACE_SECONDS) * 1000) return 0;
      fadeInRef.current = null;
      return 1;
    }
    const progress = (now - fadeIn.startedAt) / 1000 / fadeIn.seconds;
    if (progress >= 1) {
      fadeInRef.current = null;
      return 1;
    }
    return flowGains(progress).in;
  }, []);

  const stopFrames = useCallback(() => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
  }, []);

  const releaseWarmParts = useCallback(() => {
    for (const el of partsWarmRef.current?.els ?? []) {
      el.removeAttribute("src");
      el.load();
    }
    partsWarmRef.current = null;
  }, []);

  /** Ends any blend at once: the tail goes silent and the player is back at full level. */
  const cancelFlow = useCallback(() => {
    const active = tailRef.current !== null || fadeInRef.current !== null;
    tailRef.current?.stop();
    tailRef.current = null;
    partsRef.current?.stop();
    partsRef.current = null;
    fadeInRef.current = null;
    stopFrames();
    const audio = audioRef.current;
    if (active && audio && !isMixSilencedRef.current()) audio.volume = volumeRef.current;
  }, [audioRef, stopFrames]);

  /**
   * The player paused. Its own pause while it loads the incoming track is part
   * of the handover; any other pause ends the blend.
   */
  const flowOnPause = useCallback(() => {
    const fadeIn = fadeInRef.current;
    if (fadeIn && currentTrackIdRef.current === fadeIn.fromTrackId) return;
    cancelFlow();
  }, [cancelFlow, currentTrackIdRef]);

  const preloadNext = useCallback((next: LocalTrack | null) => {
    if (!next?.remoteUrl || preloadRef.current?.trackId === next.id) return;
    const trackId = next.id;
    void resolveTrackPlayback(next).then(({ url }) => {
      if (!url || seamRef.current.next?.id !== trackId || preloadRef.current?.trackId === trackId) return;
      const el = createFlowAudio();
      el.preload = "auto";
      el.src = url;
      preloadRef.current = { trackId, el };
    });
  }, []);

  /** Runs on every progress report of the player, of the tail, and on each frame of a blend. */
  const flowStep = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;

    // The incoming track fades in on the player's own element.
    const fadeIn = fadeInRef.current;
    if (fadeIn) {
      if (
        fadeIn.startedAt === null
        && currentTrackIdRef.current !== fadeIn.fromTrackId
        && !audio.paused
        && audio.currentTime > 0
      ) {
        fadeIn.startedAt = performance.now() - audio.currentTime * 1000;
      }
      const gain = flowGain();
      if (!isMixSilencedRef.current()) audio.volume = volumeRef.current * gain;
    }

    // The outgoing track fades out on the tail.
    if (tailRef.current?.phase === "fading" && !tailRef.current.fade(volumeRef.current)) {
      tailRef.current = null;
    }

    const blending = tailRef.current?.phase === "fading" || fadeInRef.current !== null;
    if (blending) {
      // Frames make the fade smooth while the page is visible; a hidden page
      // still fades, in the steps of the audio's own progress reports.
      if (frameRef.current === null && document.visibilityState === "visible") {
        frameRef.current = requestAnimationFrame(() => {
          frameRef.current = null;
          stepRef.current();
        });
      }
      return;
    }
    stopFrames();

    const seam = seamRef.current;
    const total = audio.duration;
    if (!Number.isFinite(total) || audio.paused) return;
    const remaining = total - audio.currentTime;
    if (remaining <= PRELOAD_LEAD_SECONDS) preloadNext(seam.next);

    const plan = seam.plan;
    // A part may have to be prepared by the server on first use, which takes
    // longer than the few seconds the tail lines up in: ask for them early.
    const warm = partsWarmRef.current;
    if (warm && warm.instance !== playbackInstanceIdRef.current) releaseWarmParts();
    if (
      !partsWarmRef.current && plan.kind === "blend" && plan.byParts
      && remaining <= PRELOAD_LEAD_SECONDS && remaining > plan.seconds
    ) {
      partsWarmRef.current = {
        instance: playbackInstanceIdRef.current,
        els: (flowParts(seam.from?.stems) ?? []).map((part) => {
          const el = createFlowAudio();
          el.preload = "auto";
          el.src = part.src;
          return el;
        }),
      };
    }
    const dropTail = () => {
      tailRef.current?.stop();
      tailRef.current = null;
      partsRef.current?.stop();
      partsRef.current = null;
    };
    if (plan.kind !== "blend" || isSeekingRef.current || introFinishRef.current) {
      dropTail();
      return;
    }
    if (remaining > plan.seconds + ARM_LEAD_SECONDS + ARM_SLACK_SECONDS) {
      dropTail();
      return;
    }
    const instance = playbackInstanceIdRef.current;
    if (instance && skippedInstanceRef.current === instance) return;

    const tail = tailRef.current;
    if (!tail) {
      if (remaining <= plan.seconds + ARM_LEAD_SECONDS && remaining > plan.seconds / 2) {
        tailRef.current = new FlowTail(createFlowAudio(), audio, () => stepRef.current());
        // The full-mix tail above stays the fallback: one late or refused
        // part and the handover is the plain blend.
        const parts = plan.byParts ? flowParts(seam.from?.stems) : null;
        if (parts) partsRef.current = new FlowPartsTail(parts, audio, createFlowAudio, () => stepRef.current());
      }
      return;
    }
    tail.follow(audio);
    partsRef.current?.follow(audio);
    if (remaining > plan.seconds) return;

    const fromTrackId = currentTrackIdRef.current;
    if (fromTrackId && tail.ready(audio)) {
      let handover: FlowHandover = tail;
      const parts = partsRef.current;
      if (parts?.ready(audio) && parts.unmute()) handover = parts;
      else if (!tail.unmute()) {
        dropTail();
        skippedInstanceRef.current = instance;
        return;
      }
      const byParts = handover === parts;
      const blendSeconds = Math.max(1, Math.min(plan.seconds, remaining));
      fadeInRef.current = {
        fromTrackId,
        seconds: byParts ? Math.max(1, blendSeconds * PARTS_FADE_IN_SHARE) : blendSeconds,
        startedAt: null,
        createdAt: performance.now(),
      };
      const request = playbackRequestRef.current;
      nextTrackRef.current(true, true);
      if (playbackRequestRef.current === request) {
        // Nothing followed (the queue ended): let the track finish by itself.
        dropTail();
        fadeInRef.current = null;
        skippedInstanceRef.current = instance;
        return;
      }
      // Only one of the two carries the track from here.
      if (byParts) tail.stop();
      else parts?.stop();
      partsRef.current = null;
      tailRef.current = handover;
      handover.takeOver(volumeRef.current);
      // The player's element is about to load the next track; until then the
      // tail alone is heard.
      if (!isMixSilencedRef.current()) audio.volume = 0;
      stepRef.current();
    } else if (remaining < plan.seconds / 2) {
      // The tail could not line up in time: no blend for this play.
      dropTail();
      skippedInstanceRef.current = instance;
    }
  }, [
    audioRef, currentTrackIdRef, flowGain, introFinishRef, isSeekingRef, nextTrackRef, playbackInstanceIdRef,
    playbackRequestRef, preloadNext, releaseWarmParts, stopFrames,
  ]);

  useEffect(() => {
    stepRef.current = flowStep;
  }, [flowStep]);

  // A blend carries on when the page comes back into view.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") stepRef.current();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  // The stem mixer plays the track's parts itself: no blend alongside it.
  useEffect(() => {
    if (mixerMode) cancelFlow();
  }, [mixerMode, cancelFlow]);

  useEffect(() => () => {
    tailRef.current?.stop();
    tailRef.current = null;
    partsRef.current?.stop();
    partsRef.current = null;
    fadeInRef.current = null;
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    preloadRef.current?.el.removeAttribute("src");
    preloadRef.current = null;
    for (const el of partsWarmRef.current?.els ?? []) el.removeAttribute("src");
    partsWarmRef.current = null;
  }, []);

  // What happens at the seam after the current track, and why.
  const flowSeam = useMemo<FlowSeam>(() => {
    const from = currentIndex >= 0 ? queue[currentIndex] : null;
    if (!from) return NO_SEAM;
    const wraps = repeatMode === "all" || repeatingQueue;
    let next: LocalTrack | null = null;
    let shuffled = false;
    if (queue.length > 1) {
      if (shuffle) shuffled = true;
      else if (currentIndex < queue.length - 1) next = queue[currentIndex + 1];
      else if (wraps) next = queue[0];
    }
    const introsOn = readDjIntrosEnabled();
    const fromFacts = knownFlowFacts(catalogTrackIdOf(from)) ?? UNKNOWN_FLOW_FACTS;
    const toFacts = (next && knownFlowFacts(catalogTrackIdOf(next))) || UNKNOWN_FLOW_FACTS;
    const plan = planFlow({
      mode: flowMode,
      canFade: canFadeAudio(),
      from: {
        id: from.id,
        durationSeconds: from.duration ?? (duration > 0 ? duration : null),
        releaseId: albumKey(from),
        facts: fromFacts,
        hasParts: flowParts(from.stems) !== null,
      },
      to: shuffled
        ? "shuffled"
        : next
          ? {
              id: next.id,
              durationSeconds: next.duration,
              releaseId: albumKey(next),
              hasArtistIntro: introsOn && !!next.djIntro,
              facts: toFacts,
            }
          : null,
      repeating: repeatMode === "one" || repeatingTrack,
      looping,
      stemsPlaying: mixerMode,
      queueHasArtistIntro: introsOn && queue.some((track) => !!track.djIntro),
    });
    return { plan, from, next, shuffled, fromFacts, toFacts };
    // `factsVersion` stands for the facts cache, which is read above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    queue, currentIndex, shuffle, repeatMode, repeatingTrack, repeatingQueue, looping, mixerMode, flowMode,
    duration, factsVersion,
  ]);

  const fromCatalogId = currentIndex >= 0 && queue[currentIndex] ? catalogTrackIdOf(queue[currentIndex]) : null;
  const nextCatalogId = flowSeam.next ? catalogTrackIdOf(flowSeam.next) : null;
  const nextId = flowSeam.next?.id ?? null;
  useEffect(() => {
    seamRef.current = flowSeam;
  }, [flowSeam]);

  useEffect(() => {
    // Audio loaded ahead for a track that is no longer next is let go.
    if (preloadRef.current && preloadRef.current.trackId !== nextId) {
      preloadRef.current.el.removeAttribute("src");
      preloadRef.current.el.load();
      preloadRef.current = null;
    }
    const unknown = [fromCatalogId, nextCatalogId].filter((id) => id && !knownFlowFacts(id));
    if (unknown.length === 0) return;
    let live = true;
    void loadFlowFacts(unknown).then((facts) => {
      if (live && facts.size > 0) setFactsVersion((version) => version + 1);
    });
    return () => {
      live = false;
    };
  }, [fromCatalogId, nextCatalogId, nextId]);

  return { flowMode, setFlowMode, flowSeam, flowGain, flowStep, cancelFlow, flowOnPause };
}
