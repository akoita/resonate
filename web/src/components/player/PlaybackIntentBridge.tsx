"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import {
  confirmPlaybackCommand,
  getPlaybackIntentStatus,
  getReleaseArtworkUrl,
  getReleaseTrackStreamUrl,
  getStemPreviewUrl,
  getTrack,
  registerPlaybackDevice,
  type PlaybackIntentCommand,
  type Track,
} from "../../lib/api";
import type { LocalTrack } from "../../lib/localLibrary";
import { getArtistName, getReleaseCreditProfileId, getTrackArtistName } from "../../shared/catalog/catalogDisplay";
import { useAuth } from "../auth/AuthProvider";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { useToast } from "../ui/Toast";
import { usePlayer } from "../../lib/playerContext";
import { registerVisibleInterval } from "../../lib/visibleInterval";
import { markAssistantPlay } from "../../lib/assistantPlayAttribution";
import type { Translator } from "../../i18n/translator";

const DEVICE_STORAGE_KEY = "resonate.playback.deviceId";
// The heartbeat keeps running in a hidden tab: the backend drops a device that
// has not been seen for 45 s, and an agent must still find a backgrounded player.
const DEVICE_HEARTBEAT_MS = 20_000;
const COMMAND_POLL_MS = 5_000;
// A hidden tab that is not playing has no live audio to remote-control, so it
// polls for commands less often and catches up when it becomes visible (#2436).
const COMMAND_POLL_HIDDEN_IDLE_MS = 30_000;

type PlaybackIntentStatusResponse =
  | PlaybackIntentCommand
  | {
      ownerUserId: string;
      commands: PlaybackIntentCommand[];
    };

export function getOrCreatePlaybackDeviceId() {
  if (typeof window === "undefined") {
    return "web-player-ssr";
  }
  const existing = window.localStorage.getItem(DEVICE_STORAGE_KEY);
  if (existing) {
    return existing;
  }
  const id =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? `web-player-${crypto.randomUUID()}`
      : `web-player-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  window.localStorage.setItem(DEVICE_STORAGE_KEY, id);
  return id;
}

/**
 * How this player appears when an assistant lists the listener's open players:
 * the browser and the kind of device, never anything more identifying.
 */
export function playbackDeviceLabel(userAgent: string) {
  const ua = userAgent || "";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Chrome\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : "Browser";
  const device = /iPhone/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua)
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /Windows/.test(ua)
          ? "Windows"
          : /Mac OS X|Macintosh/.test(ua)
            ? "Mac"
            : /Linux/.test(ua)
              ? "Linux"
              : "";
  if (/Electron\//.test(ua)) return device ? `Resonate desktop on ${device}` : "Resonate desktop";
  return device ? `${browser} on ${device}` : browser;
}

/**
 * What the listener is asked to confirm: who is asking, and what will play.
 * Only names the listener approved (the assistant) and public catalog titles.
 */
export function describePendingPlay(
  command: Pick<PlaybackIntentCommand, "initiator" | "requesterName" | "trackIds">,
  tracks: Array<Pick<LocalTrack, "title" | "artist">>, t: Translator<"AssistantPlayback">,
) {
  const who =
    command.requesterName?.trim() ||
    (command.initiator === "external_agent" ? t("assistant") : t("dj"));
  const first = tracks[0];
  const count = Math.max(tracks.length, command.trackIds.length);
  let what = count > 1 ? t("manyTracks", { count }) : t("aTrack");
  if (first?.title) {
    const named = first.artist ? t("namedBy", { title: first.title, artist: first.artist }) : t("named", { title: first.title });
    what = count > 1 ? t("andMore", { named, count: count - 1 }) : named;
  }
  return {
    title: count > 1 ? t("playMany", { count }) : t("playOne"),
    message: t("message", { who, what }),
  };
}

export function selectPendingPlaybackCommand(
  response: PlaybackIntentStatusResponse,
  processedCommandIds: Set<string>,
) {
  const commands = "commands" in response ? response.commands : [response];
  return commands.find((command) => {
    if (!command || processedCommandIds.has(command.commandId) || command.confirmedAt) {
      return false;
    }
    if (command.action === "play") {
      return command.status === "pending_confirmation" || command.outcome === "confirmation_required";
    }
    if (command.action === "queue") {
      return command.status === "queued" && command.outcome === "queued";
    }
    return ["pause", "resume", "skip", "stop"].includes(command.action) && command.status === "queued";
  }) ?? null;
}

export function mapCatalogTrackToLocalTrack(track: Track): LocalTrack {
  const release = track.release;
  const releaseId = release?.id || track.releaseId;
  const catalogTrackId = track.id;
  return {
    id: catalogTrackId,
    title: track.title,
    // The credited artist ("Booba"), never the uploading account ("Bouba") (#1492).
    artist: release ? getTrackArtistName(track, release) : track.artist || null,
    albumArtist: release ? getArtistName(release) : null,
    album: release?.title || null,
    year: release?.releaseDate ? Number.parseInt(release.releaseDate.slice(0, 4), 10) || null : null,
    genre: release?.genre || null,
    duration: null,
    createdAt: track.createdAt || new Date().toISOString(),
    source: "remote",
    aiDisclosure: track.aiDisclosure,
    catalogTrackId,
    // Only a single credited identity; never the uploading account's profile.
    artistId: release ? getReleaseCreditProfileId(release) : null,
    releaseId,
    remoteUrl: releaseId ? getReleaseTrackStreamUrl(releaseId, catalogTrackId) : undefined,
    remoteArtworkUrl: releaseId
      ? release?.artworkUrl || (release?.artworkMimeType
        ? getReleaseArtworkUrl(releaseId, { artworkRevision: release.artworkRevision })
        : undefined)
      : undefined,
    stems: track.stems?.map((stem) => {
      const mixerStem = isMixerStemType(stem.type);
      return {
        id: stem.id,
        uri: mixerStem ? getStemPreviewUrl(stem.id) : stem.uri,
        type: stem.type,
        durationSeconds: stem.durationSeconds,
        isEncrypted: mixerStem ? false : stem.isEncrypted,
        encryptionMetadata: mixerStem ? null : stem.encryptionMetadata,
      };
    }),
    available: true,
  };
}

/**
 * The loop an assistant asked for with its play request: a repeat mode, and
 * optionally part of the single track. The part waits for the track's length
 * to be known (a few tries over about five seconds), then gives up quietly.
 */
export function applyCommandLoop(
  command: Pick<PlaybackIntentCommand, "repeat" | "loopStartMs" | "loopEndMs" | "trackIds">,
  player: { setRepeatMode: (mode: "none" | "one" | "all") => void; setSegmentLoop: (start: number, end: number) => boolean },
  retry: (fn: () => void, ms: number) => void = (fn, ms) => { window.setTimeout(fn, ms); },
) {
  if (command.repeat === "none" || command.repeat === "one" || command.repeat === "all") {
    player.setRepeatMode(command.repeat);
  }
  const { loopStartMs: start, loopEndMs: end } = command;
  if (typeof start !== "number" || typeof end !== "number" || end <= start || command.trackIds.length !== 1) return;
  let tries = 0;
  const attempt = () => {
    if (player.setSegmentLoop(start / 1000, end / 1000) || ++tries >= 10) return;
    retry(attempt, 500);
  };
  attempt();
}

export default function PlaybackIntentBridge() {
  const t = useTranslations("AssistantPlayback");
  const { status, token } = useAuth();
  const { addToast } = useToast();
  const {
    playQueue,
    addToQueue,
    stop,
    nextTrack,
    togglePlay,
    isPlaying,
    currentTrack,
    setRepeatMode,
    setSegmentLoop,
  } = usePlayer();
  // Only a catalog track is reported to the player list: never a local file.
  const currentCatalogTrackId = currentTrack?.catalogTrackId || undefined;
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [pendingCommand, setPendingCommand] = useState<PlaybackIntentCommand | null>(null);
  const [pendingTracks, setPendingTracks] = useState<LocalTrack[] | null>(null);
  const processedCommandIdsRef = useRef<Set<string>>(new Set());
  const commandInFlightRef = useRef(false);

  useEffect(() => {
    setDeviceId(getOrCreatePlaybackDeviceId());
  }, []);

  useEffect(() => {
    if (status !== "authenticated" || !token || !deviceId) {
      return;
    }

    let cancelled = false;
    const heartbeat = async () => {
      try {
        await registerPlaybackDevice(token, {
          deviceId,
          label: playbackDeviceLabel(typeof navigator === "undefined" ? "" : navigator.userAgent),
          active: true,
          state: isPlaying ? "playing" : currentCatalogTrackId ? "paused" : "idle",
          currentTrackId: currentCatalogTrackId,
          supports: [
            "playback.intent",
            "playback.resolve",
            "playback.queue",
            "playback.play",
            "playback.control",
            "playback.status",
          ],
        });
      } catch (error) {
        if (!cancelled) {
          console.warn("Failed to register playback device:", error);
        }
      }
    };

    void heartbeat();
    const interval = window.setInterval(() => {
      void heartbeat();
    }, DEVICE_HEARTBEAT_MS);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [currentCatalogTrackId, deviceId, isPlaying, status, token]);

  const loadCommandTracks = useCallback(async (command: PlaybackIntentCommand) => {
    if (!token || command.trackIds.length === 0) {
      return [];
    }
    const tracks = await Promise.all(
      command.trackIds.map(async (trackId) => mapCatalogTrackToLocalTrack(await getTrack(trackId, token))),
    );
    return tracks.filter(Boolean);
  }, [token]);

  const confirmCommand = useCallback(async (
    command: PlaybackIntentCommand,
    outcome: "queued" | "playing" | "blocked_by_policy" | "unavailable",
    options?: { currentTrackId?: string; reason?: string },
  ) => {
    if (!token) return;
    await confirmPlaybackCommand(token, command.commandId, {
      deviceId: command.deviceId || deviceId || undefined,
      outcome,
      currentTrackId: options?.currentTrackId,
      reason: options?.reason,
    });
    processedCommandIdsRef.current.add(command.commandId);
  }, [deviceId, token]);

  const applyQueueCommand = useCallback(async (command: PlaybackIntentCommand) => {
    const tracks = await loadCommandTracks(command);
    if (tracks.length === 0) {
      await confirmCommand(command, "unavailable", { reason: "track_not_found" });
      return;
    }
    tracks.forEach((track) => addToQueue(track));
    await confirmCommand(command, "queued", { currentTrackId: tracks[0]?.catalogTrackId || tracks[0]?.id });
    addToast({
      type: "success",
      title: t("queueUpdated"),
      message: tracks.length === 1 ? t("queuedOne", { title: tracks[0].title }) : t("queuedMany", { count: tracks.length }),
    });
  }, [addToQueue, addToast, confirmCommand, loadCommandTracks, t]);

  const applyControlCommand = useCallback(async (command: PlaybackIntentCommand) => {
    if (command.action === "pause" && isPlaying) {
      togglePlay();
    } else if (command.action === "resume" && !isPlaying) {
      togglePlay();
    } else if (command.action === "skip") {
      nextTrack();
    } else if (command.action === "stop") {
      stop();
    }
    await confirmCommand(command, "queued");
  }, [confirmCommand, isPlaying, nextTrack, stop, togglePlay]);

  useEffect(() => {
    if (status !== "authenticated" || !token || !deviceId) {
      return;
    }

    let cancelled = false;
    const poll = async () => {
      if (commandInFlightRef.current || pendingCommand) {
        return;
      }
      let waitingForConfirmation = false;
      try {
        const response = await getPlaybackIntentStatus(token);
        if (cancelled) return;
        const command = selectPendingPlaybackCommand(response as PlaybackIntentStatusResponse, processedCommandIdsRef.current);
        if (!command) return;

        if (command.deviceId && command.deviceId !== deviceId) {
          processedCommandIdsRef.current.add(command.commandId);
          return;
        }

        commandInFlightRef.current = true;
        if (command.action === "play") {
          waitingForConfirmation = true;
          // Load the tracks first so the prompt can name them.
          const tracks = await loadCommandTracks(command).catch(() => null);
          if (cancelled) return;
          setPendingTracks(tracks);
          setPendingCommand(command);
          return;
        }
        if (command.action === "queue") {
          await applyQueueCommand(command);
        } else {
          await applyControlCommand(command);
        }
      } catch (error) {
        if (!cancelled) {
          console.warn("Failed to poll playback commands:", error);
        }
      } finally {
        if (!waitingForConfirmation) {
          commandInFlightRef.current = false;
        }
      }
    };

    void poll();
    const stopPolling = registerVisibleInterval(() => void poll(), COMMAND_POLL_MS, {
      hiddenIntervalMs: isPlaying ? COMMAND_POLL_MS : COMMAND_POLL_HIDDEN_IDLE_MS,
    });

    return () => {
      cancelled = true;
      stopPolling();
    };
  }, [applyControlCommand, applyQueueCommand, deviceId, isPlaying, loadCommandTracks, pendingCommand, status, token]);

  const pendingPrompt = useMemo(
    () => (pendingCommand ? describePendingPlay(pendingCommand, pendingTracks ?? [], t) : null),
    [pendingCommand, pendingTracks, t],
  );

  const acceptPendingCommand = useCallback(async () => {
    const command = pendingCommand;
    if (!command) return;
    try {
      const tracks = pendingTracks ?? (await loadCommandTracks(command));
      if (tracks.length === 0) {
        await confirmCommand(command, "unavailable", { reason: "track_not_found" });
        addToast({ type: "warning", title: t("unavailable"), message: t("trackGone") });
        return;
      }
      // Their playback events carry the agent markers (#2812).
      if (command.initiator === "external_agent") {
        markAssistantPlay(command.commandId, tracks.map((track) => track.catalogTrackId || track.id));
      }
      await playQueue(tracks, 0);
      applyCommandLoop(command, { setRepeatMode, setSegmentLoop });
      await confirmCommand(command, "playing", { currentTrackId: tracks[0].catalogTrackId || tracks[0].id });
      addToast({ type: "success", title: t("started"), message: t("playing", { title: tracks[0].title }) });
    } catch (error) {
      await confirmCommand(command, "unavailable", { reason: "client_playback_failed" });
      addToast({
        type: "error",
        title: t("startFailed"),
        message: error instanceof Error ? error.message : t("startFailedBody"),
      });
    } finally {
      setPendingCommand(null);
      setPendingTracks(null);
      commandInFlightRef.current = false;
    }
  }, [addToast, confirmCommand, loadCommandTracks, pendingCommand, pendingTracks, playQueue, setRepeatMode, setSegmentLoop, t]);

  const declinePendingCommand = useCallback(async () => {
    const command = pendingCommand;
    if (!command) return;
    try {
      await confirmCommand(command, "blocked_by_policy", { reason: "listener_declined" });
      addToast({ type: "info", title: t("declined"), message: t("blocked") });
    } catch (error) {
      console.warn("Failed to confirm declined playback command:", error);
      processedCommandIdsRef.current.add(command.commandId);
    } finally {
      setPendingCommand(null);
      setPendingTracks(null);
      commandInFlightRef.current = false;
    }
  }, [addToast, confirmCommand, pendingCommand, t]);

  return (
    <ConfirmDialog
      isOpen={!!pendingCommand}
      title={pendingPrompt?.title ?? t("playOne")}
      message={pendingPrompt?.message ?? ""}
      confirmLabel={t("play")}
      cancelLabel={t("decline")}
      variant="default"
      onConfirm={acceptPendingCommand}
      onCancel={declinePendingCommand}
    />
  );
}

function isMixerStemType(type?: string | null) {
  const normalized = type?.trim().toLowerCase();
  return !!normalized && normalized !== "original" && normalized !== "master";
}
