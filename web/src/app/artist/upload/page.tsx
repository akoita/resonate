"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import type { Address } from "viem";
import ArtistGate from "../../../components/auth/ArtistGate";
import AuthGate from "../../../components/auth/AuthGate";
import { useAuth } from "../../../components/auth/AuthProvider";
import { useZeroDev } from "../../../components/auth/ZeroDevProviderClient";
import EmailPromptCard from "../../../components/email/EmailPromptCard";
import { ArtistAutocomplete } from "../../../components/ui/ArtistAutocomplete";
import { Button } from "../../../components/ui/Button";
import { FileDropZone } from "../../../components/ui/FileDropZone";
import { Input } from "../../../components/ui/Input";
import { useToast } from "../../../components/ui/Toast";
import { AI_LEVELS } from "../../../components/upload/AiDeclaration";
import { CoverPicker } from "../../../components/upload/CoverPicker";
import { RightsEvidenceFields } from "../../../components/upload/RightsEvidenceFields";
import StakeDepositCard from "../../../components/upload/StakeDepositCard";
import { StakeFundingPanel } from "../../../components/upload/StakeFundingPanel";
import { DraftStatus, UploadDrafts } from "../../../components/upload/UploadDrafts";
import { UploadFold } from "../../../components/upload/UploadFold";
import UploadLimitsNotice, { describeUploadAllowance } from "../../../components/upload/UploadLimitsNotice";
import { UploadDone, UploadProgress, type UploadStage } from "../../../components/upload/UploadProgress";
import { UploadTrackCard } from "../../../components/upload/UploadTrackCard";
import styles from "../../../components/upload/upload.module.css";
import { FeeMoneyHelp } from "../../../components/wallet/FeeMoneyHelp";
import { useAttestAndStake } from "../../../hooks/useContracts";
import { useProductSurfaces } from "../../../hooks/useProductSurfaces";
import { usePublishDeposit } from "../../../hooks/usePublishDeposit";
import { useUploadDraft } from "../../../hooks/useUploadDraft";
import {
  getArtistMe,
  getMyUploadLimits,
  submitReleaseRightsUpgradeRequest,
  uploadOfficialStems,
  uploadStems,
  getRelease,
  waitForReleaseAvailability,
  type AiDisclosureLevel,
  type ArtistProfile,
  type ArtistSearchResult,
  type UploadAllowance,
} from "../../../lib/api";
import { suggestedCredit } from "../../../lib/artistCredit";
import { CATALOG_GENRE_OPTIONS, MOOD_TAG_OPTIONS } from "../../../lib/catalogVocabulary";
import { hasCompositionErrors, validateCompositionDraft } from "../../../lib/composition";
import { ensureFeeMoney } from "../../../lib/feeMoney";
import { FeeMoneyMissingError, type FeeMoneyGap } from "../../../lib/feeMoneyError";
import { signedInWithEmail } from "../../../lib/hostedKernelAccount";
import { extractMetadata } from "../../../lib/metadataExtractor";
import { chosenPartTypes, sendPartsWithRelease, waitUntilReleaseTakesParts, type OfficialParts, type TrackPartsOutcome } from "../../../lib/officialStems";
import { recordProductAnalytics, type ProductAnalyticsPayload } from "../../../lib/productAnalytics";
import { CoverError, prepareReleaseCover, type CoverProblem } from "../../../lib/releaseCover";
import {
  MAX_FILE_SIZE_MB,
  MAX_TOTAL_SIZE_MB,
  audioFileProblem,
  buildReleaseUpload,
  emptyReleaseDraft,
  formatFileSize,
  hashTrackFiles,
  suggestTrackTitle,
  publishProblem,
  readableUploadError,
  releaseMetadataUri,
  suggestedReleaseType,
  totalUploadBytes,
  uploadGaps,
  type ReleaseDraft,
  type UploadGap,
  type UploadTrack,
} from "../../../lib/releaseUpload";
import { ConfirmationClosedError, passkeyPromptClosed } from "../../../lib/signedInAccount";
import { deleteUploadDraft, holdDraftForPublishing, markDraftPublished, openUploadDraft, rememberDraftPublished } from "../../../lib/uploadDrafts";
import {
  EMPTY_UPLOAD_RIGHTS_EVIDENCE,
  hasUploadRightsEvidence,
  uploadRightsEvidenceProblem,
  uploadRightsEvidenceRequest,
} from "../../../lib/uploadRightsEvidence";

const subscribeNothing = () => () => {};
/** How long a finished upload waits for an on-chain record that is nearly written. */
const RECORD_GRACE_MS = 8_000;
const RELEASE_TYPES = ["single", "ep", "album", "mixtape", "compilation", "remix", "live"] as const;

/** The field that answers a gap. */
function gapFieldId(gap: UploadGap): string {
  switch (gap.field) {
    case "releaseTitle": return "release-title";
    case "primaryArtist": return "release-artist";
    case "trackTitle": return `track-title-${gap.trackId}`;
    case "aiDisclosure": return `ai-${gap.trackId}`;
    case "aiFacets": return `ai-facet-${gap.trackId}`;
    case "tracks": return "upload-drop";
  }
}

/** Opens every fold around a field, then brings it into view with the keyboard on it. */
function showField(id: string) {
  const field = document.getElementById(id);
  if (!field) return;
  for (let fold = field.closest("details"); fold; fold = fold.parentElement?.closest("details") ?? null) fold.open = true;
  field.scrollIntoView({ block: "center", behavior: "instant" });
  const target = field.matches("input, select, textarea, button, summary")
    ? field
    : field.querySelector<HTMLElement>("summary, input, select, textarea, button");
  target?.focus({ preventScroll: true });
}

export default function ArtistUploadPage() {
  const t = useTranslations("Upload");
  return (
    <AuthGate title={t("signIn")}>
      <ArtistGate>
        <UploadStudio />
      </ArtistGate>
    </AuthGate>
  );
}

function UploadStudio() {
  const t = useTranslations("Upload");
  const format = useFormatter();
  const router = useRouter();
  const { token, address, userId, smartAccountAddress, openAccount } = useAuth();
  const { publicClient, chainId } = useZeroDev();
  const byEmail = useSyncExternalStore(subscribeNothing, () => signedInWithEmail(), () => false);
  const { addToast } = useToast();
  const { surfaces } = useProductSurfaces();
  const { attestAndStake } = useAttestAndStake();
  const selling = surfaces.stemPurchases || surfaces.paidCollects;

  const [profile, setProfile] = useState<ArtistProfile | null>(null);
  const [allowance, setAllowance] = useState<UploadAllowance | null>(null);
  const [draft, setDraft] = useState<ReleaseDraft>(() => emptyReleaseDraft());
  const [typeChosen, setTypeChosen] = useState(false);
  const [dateChosen, setDateChosen] = useState(false);
  const [tracks, setTracks] = useState<UploadTrack[]>([]);
  const [selectedPrimaryArtist, setSelectedPrimaryArtist] = useState<ArtistSearchResult | null>(null);
  const [evidence, setEvidence] = useState(EMPTY_UPLOAD_RIGHTS_EVIDENCE);
  const [fileProblems, setFileProblems] = useState<string[]>([]);
  const [coverProblem, setCoverProblem] = useState<CoverProblem | null>(null);
  const [checked, setChecked] = useState(false);
  const [stage, setStage] = useState<UploadStage | null>(null);
  /** The on-chain record being written in the background, if one is. */
  const recording = useRef<Promise<void> | null>(null);
  const [failure, setFailure] = useState<{ text: string; funding?: string; feeMoney?: FeeMoneyGap } | null>(null);
  const [done, setDone] = useState<{ releaseId: string; title: string; parts: TrackPartsOutcome[] } | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const failureRef = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);

  // Kept in this browser as it is filled in, until it is published.
  const unfinished = useMemo(
    () => tracks.length === 0
      ? null
      : { release: draft, typeChosen, dateChosen, primaryArtist: selectedPrimaryArtist, evidence, tracks },
    [draft, typeChosen, dateChosen, selectedPrimaryArtist, evidence, tracks],
  );
  const saved = useUploadDraft(userId, unfinished);
  const deposit = usePublishDeposit(tracks.length, saved.id);
  /** Moving between the form and the list: the page takes no change until it is done. */
  const [switching, setSwitching] = useState(false);
  const [coverPending, setCoverPending] = useState(false);
  const coverTurn = useRef(0);

  // #1492: the artist saved in the file comes first. The account's own name
  // fills in only when the file names nobody, and never for a manager or label.
  const nameSuggestion = useRef("");
  /** Where each track's suggested title came from: its file name, then the title saved in the file. */
  const titleSources = useRef(new Map<string, string>());
  const artistForTitles = useRef(draft.primaryArtist);

  // A title that is still the suggestion follows the release's artist: "Artist - Song"
  // becomes "Song" once the artist is known. A title the uploader typed is left alone,
  // and so is every title of a draft that was reopened.
  useEffect(() => {
    const before = artistForTitles.current;
    const artist = draft.primaryArtist;
    artistForTitles.current = artist;
    if (before === artist) return;
    const sources = titleSources.current;
    setTracks((prev) => {
      let changed = false;
      const next = prev.map((track) => {
        const source = sources.get(track.id);
        if (source === undefined || track.metadata.title !== suggestTrackTitle(source, before)) return track;
        const title = suggestTrackTitle(source, artist);
        if (title === track.metadata.title) return track;
        changed = true;
        return { ...track, metadata: { ...track.metadata, title } };
      });
      return changed ? next : prev;
    });
  }, [draft.primaryArtist]);
  const tagsRead = useRef(false);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    getArtistMe(token)
      .then((mine) => {
        if (cancelled) return;
        setProfile(mine);
        nameSuggestion.current = suggestedCredit(mine);
        // A file read before the profile arrived is still waiting for a name.
        if (tagsRead.current) setDraft((prev) => ({ ...prev, primaryArtist: prev.primaryArtist || nameSuggestion.current }));
      })
      .catch(() => {
        if (!cancelled) setProfile(null);
      });
    // Upload limits for accounts that are not yet verified (#2659). The server
    // enforces them; Publish is held when the upload would go over one.
    getMyUploadLimits(token)
      .then((mine) => {
        if (!cancelled) setAllowance(mine ?? null);
      })
      .catch(() => {
        if (!cancelled) setAllowance(null);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const stopListening = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      URL.revokeObjectURL(audioRef.current.src);
      audioRef.current = null;
    }
    setPlayingId(null);
  };

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      audioRef.current?.pause();
      if (audioRef.current) URL.revokeObjectURL(audioRef.current.src);
    };
  }, []);

  useEffect(() => {
    if (failure) failureRef.current?.focus();
  }, [failure]);

  const cover = draft.artworkBlob ?? tracks[0]?.artworkBlob;
  const coverUrl = useMemo(() => (cover ? URL.createObjectURL(cover) : null), [cover]);
  useEffect(() => () => {
    if (coverUrl) URL.revokeObjectURL(coverUrl);
  }, [coverUrl]);

  const releaseType = typeChosen ? draft.releaseType : suggestedReleaseType(tracks.length);
  const release = { ...draft, releaseType };
  const gaps = checked ? uploadGaps(release, tracks) : [];
  const evidenceProblem = selling ? uploadRightsEvidenceProblem(evidence) : null;
  const described = describeUploadAllowance(allowance, tracks.length);
  const reading = tracks.some((track) => track.status === "reading");
  const totalBytes = totalUploadBytes(tracks, draft);
  const totalTooBig = totalBytes > MAX_TOTAL_SIZE_MB * 1024 * 1024;
  const missing = (field: UploadGap["field"]) => gaps.some((gap) => gap.field === field);

  const patchTrack = (id: string, patch: Partial<UploadTrack["metadata"]>) =>
    setTracks((prev) => prev.map((track) => (track.id === id ? { ...track, metadata: { ...track.metadata, ...patch } } : track)));

  const setTrackParts = (id: string, parts: OfficialParts) =>
    setTracks((prev) => prev.map((track) => (track.id === id ? { ...track, parts } : track)));

  /** A single keeps one title: its track follows until it is given another. */
  const renameRelease = (releaseTitle: string) => {
    const [single] = tracks;
    if (tracks.length === 1 && single.metadata.title === draft.releaseTitle) patchTrack(single.id, { title: releaseTitle });
    setDraft((prev) => ({ ...prev, releaseTitle }));
  };

  const chooseCover = async (file: File) => {
    setCoverProblem(null);
    setCoverPending(true);
    const turn = ++coverTurn.current;
    try {
      const artworkBlob = await prepareReleaseCover(file);
      // Another cover was chosen since, or another release is on the page.
      if (turn === coverTurn.current) setDraft((prev) => ({ ...prev, artworkBlob }));
    } catch (error) {
      if (turn === coverTurn.current) setCoverProblem(error instanceof CoverError ? error.problem : "coverUnreadable");
    } finally {
      if (turn === coverTurn.current) setCoverPending(false);
    }
  };

  /** Files that are not music: a picture dropped along with the songs is the cover. */
  const handleRejected = (files: File[]) => {
    const picture = files.find((file) => file.type.startsWith("image/"));
    if (picture) void chooseCover(picture);
    const others = files.filter((file) => !file.type.startsWith("image/") || (tracks.length === 0 && files.length === 1));
    setFileProblems(
      others.length > 0
        ? [t("rejected", { count: others.length, names: format.list(others.map((file) => file.name)) })]
        : [],
    );
  };

  const readTags = async (track: UploadTrack, only: boolean) => {
    const meta = await extractMetadata(track.file);
    // A cover the server would refuse is redrawn; one that cannot be opened is left out.
    const artworkBlob = meta.artworkBlob ? await prepareReleaseCover(meta.artworkBlob).catch(() => undefined) : undefined;
    const credited = meta.artist || meta.albumArtist || "";
    tagsRead.current = true;
    const titleSource = meta.title || track.name;
    const titleArtist = draft.primaryArtist || credited || nameSuggestion.current;
    titleSources.current.set(track.id, titleSource);
    if (meta.year) setDateChosen(true);
    setTracks((prev) => prev.map((entry) =>
      entry.id !== track.id
        ? entry
        : {
            ...entry,
            status: "ready",
            artworkBlob,
            metadata: {
              ...entry.metadata,
              title: entry.metadata.title === track.metadata.title ? suggestTrackTitle(titleSource, titleArtist) : entry.metadata.title,
              artist: entry.metadata.artist || (!draft.primaryArtist ? credited : ""),
              isrc: entry.metadata.isrc || meta.isrc || "",
            },
          },
    ));
    setDraft((prev) => ({
      ...prev,
      // The album, or the song's own title when it is the only one.
      releaseTitle: prev.releaseTitle || meta.album || (only && meta.title ? suggestTrackTitle(meta.title, titleArtist) : "") || "",
      primaryArtist: prev.primaryArtist || credited || nameSuggestion.current,
      genre: prev.genre || meta.genre || "",
      // No copyright field on a release: a ℗ line beats an empty label.
      label: prev.label || meta.label || meta.copyright || "",
      releaseDate: meta.year ? `${meta.year}-01-01` : prev.releaseDate,
      artworkBlob: prev.artworkBlob || artworkBlob,
    }));
  };

  const addFiles = (files: File[]) => {
    void recordProductAnalytics(token, "artist.upload_started", {
      source: "artist_upload",
      subjectType: "artist",
      subjectId: profile?.id,
      payload: {
        fileCount: files.length,
        totalBytes: files.reduce((sum, file) => sum + file.size, 0),
        acceptedTypes: [...new Set(files.map((file) => file.type || "unknown"))].slice(0, 8),
      },
    });
    const tooBig = files.filter((file) => audioFileProblem(file) === "tooBig");
    setFileProblems(tooBig.map((file) =>
      t("tooBig", { name: file.name, size: formatFileSize(file.size, t("byte")), max: MAX_FILE_SIZE_MB })));
    const added = files.filter((file) => !tooBig.includes(file)).map((file): UploadTrack => ({
      id: crypto.randomUUID(),
      name: file.name,
      status: "reading",
      file,
      metadata: {
        title: suggestTrackTitle(file.name, draft.primaryArtist),
        artist: "",
        isrc: "",
        explicit: false,
        featuredArtists: "",
        aiDisclosure: { level: "undeclared", facets: [] },
      },
    }));
    if (added.length === 0) return;
    for (const track of added) titleSources.current.set(track.id, track.name);
    setTracks((prev) => [...prev, ...added]);
    const only = tracks.length === 0 && added.length === 1;
    for (const track of added) startReading(track, only);
  };

  const startReading = (track: UploadTrack, only: boolean) => {
    readTags(track, only).catch(() =>
      setTracks((prev) => prev.map((entry) => (entry.id === track.id ? { ...entry, status: "ready" } : entry))));
  };

  const toggleListening = (track: UploadTrack) => {
    const wasPlaying = playingId === track.id;
    stopListening();
    if (wasPlaying) return;
    const audio = new Audio(URL.createObjectURL(track.file));
    audioRef.current = audio;
    audio.onended = stopListening;
    setPlayingId(track.id);
    audio.play().catch(stopListening);
  };

  const removeTrack = (id: string) => {
    // Without a track there is no release: the next file starts from its own title and cover.
    if (tracks.length === 1) {
      // If the browser refuses, it is still in the list, to delete from there.
      deleteUploadDraft(saved.id).catch(() => undefined);
      return startAgain();
    }
    if (playingId === id) stopListening();
    setTracks((prev) => prev.filter((track) => track.id !== id));
  };

  const answerAll = (level: Exclude<AiDisclosureLevel, "undeclared">) =>
    setTracks((prev) => prev.map((track) => ({
      ...track,
      metadata: {
        ...track.metadata,
        aiDisclosure: {
          level,
          facets: level === "partly" && track.metadata.aiDisclosure.level === "partly" ? track.metadata.aiDisclosure.facets : [],
        },
      },
    })));

  const copyComposition = (from: UploadTrack) => {
    const source = from.metadata.composition;
    if (!source) return;
    setTracks((prev) => prev.map((track) => track.id === from.id ? track : {
      ...track,
      metadata: {
        ...track.metadata,
        composition: { ...source, writers: source.writers.map((writer) => ({ ...writer })), iswc: "", reuseAuthorized: false },
      },
    }));
    addToast({ type: "success", title: t("compositionCopied") });
  };

  const startAgain = () => {
    stopListening();
    setTracks([]);
    setDraft(emptyReleaseDraft());
    tagsRead.current = false;
    setTypeChosen(false);
    setDateChosen(false);
    coverTurn.current += 1;
    setCoverPending(false);
    setSelectedPrimaryArtist(null);
    setEvidence(EMPTY_UPLOAD_RIGHTS_EVIDENCE);
    setFileProblems([]);
    setCoverProblem(null);
    setChecked(false);
    setFailure(null);
    setDone(null);
    saved.switchTo();
  };

  const saveAndClose = async () => {
    setSwitching(true);
    const kept = await saved.saveNow();
    if (kept) startAgain();
    setSwitching(false);
  };

  /** Opens an unfinished release where it was left. False when its files are gone. */
  const openDraft = async (id: string): Promise<boolean> => {
    setSwitching(true);
    const content = userId ? await openUploadDraft(id, userId).catch(() => null) : null;
    setSwitching(false);
    if (!content) return false;
    startAgain();
    saved.switchTo(id);
    // A draft saved by an older version may lack newer fields.
    const fresh = emptyReleaseDraft();
    setDraft({ ...fresh, ...content.release, ...(content.dateChosen ? {} : { releaseDate: fresh.releaseDate }) });
    setTypeChosen(content.typeChosen);
    setDateChosen(content.dateChosen);
    setSelectedPrimaryArtist(content.primaryArtist);
    setEvidence({ ...EMPTY_UPLOAD_RIGHTS_EVIDENCE, ...content.evidence });
    setTracks(content.tracks);
    // The artist left before these files had been read.
    for (const track of content.tracks) if (track.status === "reading") startReading(track, content.tracks.length === 1);
    window.scrollTo({ top: 0 });
    return true;
  };

  const sendEvidence = async (releaseId: string) => {
    if (!token) return;
    try {
      await waitForReleaseAvailability(releaseId, { token, timeoutMs: 6000 });
      await submitReleaseRightsUpgradeRequest(
        releaseId,
        uploadRightsEvidenceRequest(evidence, release.primaryArtist, release.releaseTitle),
        token,
      );
      addToast(EVIDENCE_TOASTS.sent);
    } catch (error) {
      const notNeeded = error instanceof Error && error.message.includes("already has marketplace access");
      addToast(notNeeded ? EVIDENCE_TOASTS.notNeeded : EVIDENCE_TOASTS.later);
    }
  };

  const publish = async () => {
    setChecked(true);
    setFailure(null);
    const [gap] = uploadGaps(release, tracks);
    if (gap) {
      // Once the messages are on the page.
      requestAnimationFrame(() => showField(gapFieldId(gap)));
      return;
    }
    const badComposition = tracks.find(({ metadata }) =>
      metadata.composition && hasCompositionErrors(validateCompositionDraft(metadata.composition)));
    if (badComposition) {
      setFailure({ text: t("compositionProblem", { name: badComposition.metadata.title || badComposition.name }) });
      requestAnimationFrame(() => showField(`track-composition-${badComposition.id}`));
      return;
    }
    if (evidenceProblem) {
      requestAnimationFrame(() => showField("upload-evidence"));
      return;
    }
    if (!deposit.ready) {
      showField("upload-deposit");
      return;
    }

    stopListening();
    const hasEvidence = selling && hasUploadRightsEvidence(evidence);
    const { stakeRequired, trustTier, stableStakeRequirement } = deposit;
    const leaving = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", leaving);
    setStage(stakeRequired ? { step: "confirm" } : { step: "send", sent: 0 });
    let letGo: (() => void) | undefined;
    // Set when the files could not be sent: a record still on its way stops.
    const sending = { failed: false };

    try {
      const held = await holdDraftForPublishing(saved.id);
      if (typeof held === "string") throw new Error(t(`drafts.${held}`));
      letGo = held;
      if (!token || !address) throw new Error("Not authenticated");

      const step = (payload: ProductAnalyticsPayload, subject?: { subjectType: "release"; subjectId: string }) =>
        void recordProductAnalytics(token, "artist.upload_step_completed", {
          source: "artist_upload",
          subjectType: "artist",
          subjectId: profile?.id,
          ...subject,
          payload,
        });
      step({
        step: "metadata",
        releaseType: release.releaseType || "single",
        trackCount: tracks.length,
        moodCount: release.moods.length,
        hasArtwork: Boolean(cover),
        hasRightsEvidence: hasEvidence,
        stakeRequired,
      });
      step({
        step: "stems",
        trackCount: tracks.length,
        readyTrackCount: tracks.filter((track) => track.status === "ready").length,
        totalBytes: tracks.reduce((sum, track) => sum + track.file.size, 0),
      });

      /**
       * The on-chain record that this upload is this account's, with the deposit
       * when the trust tier asks for one. `quiet` never puts anything on the page.
       */
      const recordRelease = async (quiet: boolean) => {
        const stopped = () => quiet && sending.failed;
        // The record costs a small network fee. An account with nothing gets its
        // free test money now, before it is asked to confirm anything.
        await ensureFeeMoney({
          client: publicClient,
          chainId,
          address: (smartAccountAddress ?? address) as Address,
          token,
          sponsoredAction: "anchor_release",
          onGetting: quiet ? undefined : () => setStage({ step: "confirm", gettingFeeMoney: true }),
        });
        if (!quiet) setStage({ step: "confirm" });
        const contentHash = await hashTrackFiles(tracks.map((track) => track.file));
        // Nothing is asked of the person, or written, for files that were not sent.
        if (stopped()) return;
        const accountOverride = (await openAccount({ quiet }))?.account;
        if (!accountOverride) {
          if (quiet) return;
          throw new Error(t("failed.signIn"));
        }
        if (stopped()) return;
        await attestAndStake({
          contentHash,
          // The real fingerprint is computed by the server.
          fingerprintHash: contentHash,
          metadataURI: releaseMetadataUri(release.releaseTitle),
          includeStake: stakeRequired,
          stakeAmountWei: stakeRequired && trustTier
            ? BigInt(trustTier.stakeAmountWei) * BigInt(deposit.stakeTrackCount)
            : 0n,
          stakeAsset: stakeRequired && stableStakeRequirement
            ? {
                tokenAddress: stableStakeRequirement.asset.tokenAddress as Address,
                amountUnits: stableStakeRequirement.amountUnits,
                symbol: stableStakeRequirement.asset.symbol,
                decimals: stableStakeRequirement.asset.decimals,
              }
            : undefined,
          accountOverride,
        });
      };

      let record: Promise<void> | undefined;
      if (stakeRequired) {
        // A deposit is a condition of publishing: it is placed, with the record,
        // before any file is sent.
        await recordRelease(false);
      } else {
        // With no deposit the record never holds the release back: it is written
        // while the files are on their way, and whatever happens to it the
        // release is published. The release page can add it later.
        const earlier = recording.current;
        const started = (async () => {
          // One at a time: publishing again never starts a second beside the first.
          await earlier;
          if (!sending.failed) await recordRelease(true);
        })().catch((error) => {
          console.warn("The release was published without its on-chain record", error);
        });
        record = started;
        recording.current = started;
        void started.finally(() => {
          if (recording.current === started) recording.current = null;
        });
      }

      // Send the files.
      setStage({ step: "send", sent: 0 });
      const artist = await getArtistMe(token);
      if (!artist) throw new Error("Artist profile not found");
      const result = await uploadStems(
        token,
        buildReleaseUpload(artist.id, release, tracks, selectedPrimaryArtist),
        (sent) => setStage(sent < 1 ? { step: "send", sent } : { step: "receive" }),
      );
      // The release is in: nothing below can undo that, and no tab sends it twice.
      rememberDraftPublished(saved.id);

      // The artist's own parts go right after their songs, which they are
      // checked against. A part that is refused never holds the release back.
      const withParts = tracks.flatMap((track, index) => (chosenPartTypes(track.parts).length > 0 ? [{ track, index }] : []));
      let partsOutcome: TrackPartsOutcome[] = [];
      if (withParts.length > 0) {
        const titleOf = (track: UploadTrack) => track.metadata.title.trim() || track.name;
        const showTrack = (at: number) =>
          setStage({ step: "parts", track: at, total: withParts.length, title: titleOf(withParts[at].track) });
        showTrack(0);
        const inOrder = await waitUntilReleaseTakesParts({ read: () => getRelease(result.releaseId, token) });
        partsOutcome = await sendPartsWithRelease({
          tracks: withParts.map(({ track, index }) => ({
            trackId: inOrder[index],
            trackTitle: titleOf(track),
            parts: track.parts ?? {},
          })),
          send: (trackId, parts) => uploadOfficialStems(token, result.releaseId, trackId, parts),
          onTrack: showTrack,
        });
      }

      // A record that is nearly written gets a moment to finish before the
      // page says it can be left; it is never waited for longer.
      if (record) await Promise.race([record, new Promise((resolve) => setTimeout(resolve, RECORD_GRACE_MS))]);
      step(
        { step: "publish", trackCount: tracks.length, hasRightsEvidence: hasEvidence, stakeRequired },
        { subjectType: "release", subjectId: result.releaseId },
      );
      if (hasEvidence) void sendEvidence(result.releaseId);
      markDraftPublished(saved.id).catch(() => undefined);

      if (mounted.current) {
        setDone({ releaseId: result.releaseId, title: release.releaseTitle.trim(), parts: partsOutcome });
      } else {
        // The artist went to another page while the files were on their way.
        addToast({
          type: "success",
          title: t("doneTitle", { title: release.releaseTitle.trim() }),
          message: partsOutcome.some((outcome) => outcome.added.length === 0) ? t("parts.refusedNotice") : t("nextNotice"),
          duration: 10000,
          onClick: () => router.push(`/release/${result.releaseId}?pending=1`),
        });
      }
    } catch (error) {
      sending.failed = true;
      const message = error instanceof Error ? error.message : "";
      const problem = publishProblem(message);
      const feeMoney = error instanceof FeeMoneyMissingError ? error.gap : undefined;
      const text = feeMoney ? t("failed.feeMoney")
        : error instanceof ConfirmationClosedError ? t("failed.notConfirmed")
        : passkeyPromptClosed(error) ? t("passkeyCancelled")
        : problem === "other" ? readableUploadError(message) || t("failed.other") : t(`failed.${problem}`);
      if (mounted.current) setFailure({ text, funding: problem === "funding" ? message : undefined, feeMoney });
      else addToast({ type: "error", title: t("failedTitle"), message: text, duration: 10000 });
    } finally {
      window.removeEventListener("beforeunload", leaving);
      letGo?.();
      setStage(null);
    }
  };

  if (done) {
    return (
      <div className={styles.page}>
        <UploadDone title={done.title} releaseId={done.releaseId} cover={coverUrl} parts={done.parts} onAnother={startAgain} />
        <EmailPromptCard context="artist_upload" />
      </div>
    );
  }
  if (stage) {
    return (
      <div className={styles.page}>
        <UploadProgress title={release.releaseTitle.trim()} stage={stage} totalBytes={totalBytes} deposit={deposit.stakeRequired} parts={tracks.some((track) => chosenPartTypes(track.parts).length > 0)} byEmail={byEmail} />
      </div>
    );
  }

  const problems = fileProblems.length > 0 ? (
    <ul className={styles.problems} role="alert">
      {fileProblems.map((problem) => <li key={problem}>{problem}</li>)}
    </ul>
  ) : null;
  const dropZone = (compact: boolean) => (
    <div id="upload-drop">
      <FileDropZone
        onFilesSelect={addFiles}
        onFileSelect={(file) => addFiles([file])}
        onRejected={handleRejected}
        multiple
        ariaLabel={compact ? t("addTracks") : t("dropLabel")}
        className={compact ? styles.dropCompact : styles.drop}
        title={compact
          ? t("addTracks")
          : t.rich("drop", { link: (chunks) => <span className="file-drop-zone-link">{chunks}</span> })}
        hint={t("formats", { max: MAX_FILE_SIZE_MB })}
      />
    </div>
  );

  if (tracks.length === 0) {
    return (
      <div className={styles.page}>
        <section className={styles.start} inert={switching}>
          <header className={styles.header}>
            <h1 className={styles.title}>{t("title")}</h1>
            <p className={styles.lede}>{t("lede")}</p>
          </header>
          {userId ? <UploadDrafts owner={userId} onOpen={openDraft} onDelete={deleteUploadDraft} /> : null}
          {dropZone(false)}
          {problems}
          {described?.close ? <UploadLimitsNotice allowance={allowance} trackCount={1} /> : null}
        </section>
        <EmailPromptCard context="artist_upload" />
      </div>
    );
  }

  const ownName = profile?.displayName?.trim() ?? "";
  const credited = draft.primaryArtist.trim();
  const creditDiffers = Boolean(ownName && credited && credited.toLowerCase() !== ownName.toLowerCase());
  const releaseDate = draft.releaseDate ? new Date(`${draft.releaseDate}T00:00:00`) : null;
  const moreState = [
    t(`types.${releaseType as (typeof RELEASE_TYPES)[number]}`),
    draft.moods.length > 0 ? draft.moods.join(", ") : t("noMoods"),
    draft.label.trim(),
    releaseDate && !Number.isNaN(releaseDate.getTime()) ? format.dateTime(releaseDate, { dateStyle: "medium" }) : null,
  ].filter(Boolean).join(" · ");
  const depositCard = (
    <StakeDepositCard
      key={deposit.amountKey}
      trustTier={deposit.trustTier}
      loading={deposit.trustLoading || deposit.lookupPending}
      stakeAssetLabel={deposit.stakeAssetLabel}
      maxListingPriceLabel={deposit.maxListingPriceLabel}
      stakeTrackCount={deposit.stakeTrackCount}
      confirmationMissing={checked && !deposit.ready}
      onStakeAcknowledged={deposit.acknowledge}
    />
  );

  return (
    <div className={styles.page}>
      <section className={styles.review} inert={switching}>
        <header className={styles.header}>
          <h1 className={styles.title}>{t("reviewTitle")}</h1>
          <p className={styles.lede}>{t("reviewLede")}</p>
          <DraftStatus state={saved.state} disabled={reading || coverPending} onClose={() => void saveAndClose()} />
        </header>

        <section className={styles.release}>
          <CoverPicker cover={cover} problem={coverProblem} onChoose={(file) => void chooseCover(file)} />
          <div className={styles.fields}>
            <div className={styles.field}>
              <label htmlFor="release-title">{t("releaseTitle")}</label>
              <Input
                id="release-title"
                name="releaseTitle"
                placeholder={t("releaseTitlePlaceholder")}
                value={draft.releaseTitle}
                onChange={(event) => renameRelease(event.target.value)}
                aria-invalid={missing("releaseTitle") || undefined}
                aria-describedby={missing("releaseTitle") ? "release-title-error" : undefined}
              />
              {missing("releaseTitle") ? <p id="release-title-error" className={styles.error}>{t("releaseTitleMissing")}</p> : null}
            </div>
            <div className={styles.field}>
              <label htmlFor="release-artist">{t("primaryArtist")}</label>
              <ArtistAutocomplete
                token={token}
                id="release-artist"
                name="primaryArtist"
                linksProfile
                hideAdvice={!creditDiffers}
                placeholder={t("primaryArtistPlaceholder")}
                value={draft.primaryArtist}
                errorId={missing("primaryArtist") ? "release-artist-error" : undefined}
                onChange={(value, artist) => {
                  setSelectedPrimaryArtist(artist ?? null);
                  setDraft((prev) => ({ ...prev, primaryArtist: value }));
                }}
              />
              {missing("primaryArtist") ? <p id="release-artist-error" className={styles.error}>{t("primaryArtistMissing")}</p> : null}
              {!credited && ownName && profile?.uploadsFor !== "managed" ? (
                <button
                  type="button"
                  className={styles.suggestion}
                  onClick={() => setDraft((prev) => ({ ...prev, primaryArtist: ownName }))}
                >
                  {t("useName", { name: ownName })}
                </button>
              ) : null}
              {creditDiffers ? (
                <p className={styles.hint}>
                  {t("creditedTo", { artist: credited, manager: ownName })}
                  {selling ? ` ${t("creditedToSelling")}` : null}
                </p>
              ) : null}
            </div>
            <div className={styles.field}>
              <label htmlFor="release-genre">{t("genre")}</label>
              <Input
                id="release-genre"
                name="genre"
                list="genre-list"
                placeholder={t("genrePlaceholder")}
                value={draft.genre}
                onChange={(event) => setDraft((prev) => ({ ...prev, genre: event.target.value }))}
              />
              <datalist id="genre-list">
                {CATALOG_GENRE_OPTIONS.map((genre) => <option key={genre} value={genre} />)}
              </datalist>
            </div>
          </div>
        </section>

        {tracks.length > 1 ? (
          <div className={styles.same} role="group" aria-labelledby="ai-same">
            <span id="ai-same">{t("aiSame")}</span>
            {AI_LEVELS.map((level) => (
              <button
                key={level}
                type="button"
                aria-pressed={tracks.every((track) => track.metadata.aiDisclosure.level === level)}
                onClick={() => answerAll(level)}
              >
                {t(`ai.${level}`)}
              </button>
            ))}
          </div>
        ) : null}

        <ul className={styles.tracks}>
          {tracks.map((track, index) => (
            <UploadTrackCard
              key={track.id}
              track={track}
              position={index + 1}
              total={tracks.length}
              token={token}
              primaryArtist={credited}
              playing={playingId === track.id}
              gaps={gaps.filter((gap) => "trackId" in gap && gap.trackId === track.id)}
              onTogglePlay={() => toggleListening(track)}
              onRemove={() => removeTrack(track.id)}
              onChange={(patch) => patchTrack(track.id, patch)}
              onPartsChange={(parts) => setTrackParts(track.id, parts)}
              onCopyComposition={() => copyComposition(track)}
            />
          ))}
        </ul>
        {dropZone(true)}
        {problems}

        <UploadFold title={t("more")} state={moreState}>
          <div className={styles.columns}>
            <div className={styles.field}>
              <label htmlFor="release-type">{t("type")}</label>
              <select
                id="release-type"
                name="releaseType"
                className="ui-input"
                value={releaseType}
                onChange={(event) => {
                  setTypeChosen(true);
                  setDraft((prev) => ({ ...prev, releaseType: event.target.value }));
                }}
              >
                {RELEASE_TYPES.map((type) => <option key={type} value={type}>{t(`types.${type}`)}</option>)}
              </select>
            </div>
            <div className={styles.field}>
              <label htmlFor="release-date">{t("date")}</label>
              <Input
                id="release-date"
                type="date"
                name="releaseDate"
                value={draft.releaseDate}
                onChange={(event) => {
                  setDateChosen(true);
                  setDraft((prev) => ({ ...prev, releaseDate: event.target.value }));
                }}
              />
            </div>
          </div>
          <div className={styles.field}>
            <label htmlFor="release-label">{t("label")}</label>
            <Input
              id="release-label"
              name="label"
              placeholder={t("labelPlaceholder")}
              value={draft.label}
              onChange={(event) => setDraft((prev) => ({ ...prev, label: event.target.value }))}
            />
          </div>
          <fieldset className={styles.moods}>
            <legend>{t("moods")}</legend>
            <p className={styles.hint}>{t("moodsHelp")}</p>
            <div>
              {MOOD_TAG_OPTIONS.map((mood) => (
                <button
                  key={mood}
                  type="button"
                  aria-pressed={draft.moods.includes(mood)}
                  onClick={() => setDraft((prev) => ({
                    ...prev,
                    moods: prev.moods.includes(mood) ? prev.moods.filter((entry) => entry !== mood) : [...prev.moods, mood],
                  }))}
                >
                  {mood}
                </button>
              ))}
            </div>
          </fieldset>
        </UploadFold>

        {selling ? (
          <UploadFold
            title={t("selling")}
            state={t("sellingState", {
              remix: draft.remixPrice || "–",
              evidence: t(hasUploadRightsEvidence(evidence) ? "evidenceSome" : "evidenceNone"),
            })}
          >
            <div className={styles.columns}>
              <div className={styles.field}>
                <label htmlFor="release-remix-price">{t("remixPrice")}</label>
                <Input
                  id="release-remix-price"
                  name="remixPrice"
                  inputMode="decimal"
                  value={draft.remixPrice}
                  onChange={(event) => setDraft((prev) => ({ ...prev, remixPrice: event.target.value }))}
                />
              </div>
              <p className={styles.field}>{t("businessByRequest")}</p>
            </div>
            <RightsEvidenceFields
              value={evidence}
              primaryArtist={credited}
              error={checked ? evidenceProblem : null}
              onChange={setEvidence}
            />
            {deposit.stakeRequired ? null : depositCard}
          </UploadFold>
        ) : null}

        {deposit.stakeRequired ? <div id="upload-deposit">{depositCard}</div> : null}
        {described?.blocking || described?.close ? <UploadLimitsNotice allowance={allowance} trackCount={tracks.length} /> : null}

        <footer className={styles.publish}>
          {failure ? (
            <div ref={failureRef} className={styles.failure} role="alert" tabIndex={-1}>
              <strong>{t("failedTitle")}</strong>
              <p>{failure.text}</p>
              <p>{t("failedKept")}</p>
            </div>
          ) : null}
          {failure?.feeMoney ? <FeeMoneyHelp gap={failure.feeMoney} /> : null}
          {failure?.funding ? <StakeFundingPanel notice={failure.funding} chainId={deposit.chainId} /> : null}
          {totalTooBig ? (
            <p className={styles.error} role="alert">
              {t("totalTooBig", { size: formatFileSize(totalBytes, t("byte")), max: MAX_TOTAL_SIZE_MB })}
            </p>
          ) : null}
          {gaps.length > 0 ? <p className={styles.error} role="status">{t("gaps", { count: gaps.length })}</p> : null}
          <Button
            className={styles.submit}
            onClick={() => void publish()}
            disabled={reading || totalTooBig || deposit.trustLoading || Boolean(described?.blocking)}
          >
            {t("publish")}
          </Button>
          <p className={styles.hint}>
            {t(!deposit.ready ? "depositFirst"
              : deposit.stakeRequired ? (byEmail ? "publishNoteEmail" : "publishNote")
              : byEmail ? "publishNoteAtOnceEmail" : "publishNoteAtOnce")}
          </p>
        </footer>
      </section>
    </div>
  );
}

const EVIDENCE_TOASTS = {
  sent: {
    type: "success",
    title: "Rights evidence submitted",
    message: "Your structured evidence was attached to a marketplace-rights review request.",
  },
  notNeeded: {
    type: "info",
    title: "Rights evidence not needed",
    message: "The release already has marketplace access, so no rights-upgrade request was needed.",
    duration: 8000,
  },
  later: {
    type: "warning",
    title: "Rights evidence saved for later",
    message: "The release was uploaded. Submit the same evidence from the release page once rights routing is available.",
    duration: 8000,
  },
} as const;
