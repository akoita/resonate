/**
 * The inventory of every path on which audio that can contain AI-generated
 * sound is stored or leaves Resonate (#2602).
 *
 * Generated audio must be marked in a machine-readable way. This list is the
 * single place that says, for each path, whether generated audio can be in
 * it and how it is marked. `remix-generated-audio-marking.spec.ts` fails when
 * a source file in the remix or generation modules (or the streaming
 * rendition service) stores audio, or a remix route sends audio, without
 * being listed here, and when the table in
 * `docs/features/remix_studio.md` misses an entry. A new path cannot ship
 * unlisted.
 *
 * "Remix mark" is the inaudible audiowmark token of #2573. It is embedded
 * only where a watermark key is configured; without a key nothing is marked
 * and nothing is refused.
 */
export type GeneratedAudioMarking =
  /** The remix mark; with a key, the output fails instead of shipping unmarked. */
  | "remix_mark_required"
  /** The provider marks its own output and declares it (`synthIdPresent`). */
  | "provider_mark"
  /** File tags only; the audio never leaves except inside a marked render. */
  | "file_tags"
  /** A byte copy or re-encode of a draft, refused when that draft is unmarked. */
  | "inherits_draft_mark"
  /** Playback, never a download, of audio covered by another row: the studio owner, or the source artist approving it (#2682). */
  | "studio_playback"
  /** A listener re-encode: the audio mark survives it and the AI tags are written again. */
  | "rendition_retags";

export type GeneratedAudioOutputPath = {
  id: string;
  /** What the path is, in plain words. */
  what: string;
  /** Source file under `backend/src/modules` that stores or sends it. */
  source: string;
  /** Storage writes (`upload` calls) this path makes in `source`. */
  uploads: number;
  /** Audio responses the remix controller sends for this path. */
  routes: string[];
  marking: GeneratedAudioMarking;
  /** How it is marked, in one sentence. */
  how: string;
};

export const GENERATED_AUDIO_OUTPUT_PATHS: readonly GeneratedAudioOutputPath[] = [
  {
    id: "stem-mix-draft",
    what: "Mix stems draft (can hold AI parts)",
    source: "remix/remix-stem-mix.renderer.ts",
    uploads: 1,
    routes: [],
    marking: "remix_mark_required",
    how: "Remix mark on the master. A render with an AI part fails if the mark cannot be embedded; a render with no generated audio ships unmarked on failure.",
  },
  {
    id: "stem-mix-stems",
    what: "Stems rendered with a draft (can hold AI part stems)",
    source: "remix/remix-stem-mix.renderer.ts",
    uploads: 1,
    routes: [],
    marking: "remix_mark_required",
    how: "The draft's token in every stem file. A stem that is an AI part fails the render if it cannot be marked.",
  },
  {
    id: "layered-draft",
    what: "Stems plus a generated layer",
    source: "remix/remix-layered-renderer.ts",
    uploads: 1,
    routes: [],
    marking: "remix_mark_required",
    how: "Remix mark on the master; the render fails if the mark cannot be embedded.",
  },
  {
    id: "audio-conditioned-draft",
    what: "Draft returned whole by the audio-conditioned model",
    source: "remix/audio-conditioned-remix-generation.provider.ts",
    uploads: 1,
    routes: [],
    marking: "remix_mark_required",
    how: "Marked before it is stored (`markGeneratedAudio`); the draft fails if the mark cannot be embedded.",
  },
  {
    id: "provider-draft",
    what: "Draft or layer returned whole by the Lyria provider",
    source: "remix/lyria-remix-generation.provider.ts",
    uploads: 1,
    routes: [],
    marking: "provider_mark",
    how: "The provider embeds its own mark and the draft records `synthIdPresent`. Used as a layer, the finished mix is the layered draft above.",
  },
  {
    id: "ai-part-take",
    what: "AI part take (one instrument, 4 or 8 bars)",
    source: "remix/remix-project.service.ts",
    uploads: 1,
    routes: ["GET /remix/projects/:id/parts/takes/:takeId/audio"],
    marking: "file_tags",
    how: "The FLAC carries `AI_GENERATED` and the IPTC digital source type tags. The owner auditions it in the studio; it leaves only inside a render, which carries the remix mark.",
  },
  {
    id: "lyria4-pilot-accompaniment",
    what: "Private Lyria 4 pilot accompaniment take (owner-only)",
    source: "remix/lyria4-accompaniment-job.service.ts",
    uploads: 1,
    routes: ["GET /remix/projects/:id/lyria4/jobs/:jobId/audio"],
    marking: "provider_mark",
    how: "Private owner-only pilot take recording provider mark (`synthIdPresent`), AI file-tag metadata, and source lineage; invalid or late outputs are quarantined and never leave the studio.",
  },
  {
    id: "published-remix",
    what: "Published remix audio",
    source: "remix/remix-project.service.ts",
    uploads: 1,
    routes: [],
    marking: "inherits_draft_mark",
    how: "A byte copy of the draft. Publishing an AI draft that is not marked is refused (`draft_unmarked`).",
  },
  {
    id: "draft-export",
    what: "Export audio, DJ extended export and stems export",
    source: "remix/remix-project.service.ts",
    uploads: 0,
    routes: ["POST /remix/projects/:id/export", "POST /remix/projects/:id/export (stems)"],
    marking: "inherits_draft_mark",
    how: "The draft's own bytes, a re-encode of them, or its marked stems. Exporting an AI draft that is not marked is refused (`draft_unmarked`). The DJ sidecar and the stems manifest carry the AI disclosure.",
  },
  {
    id: "draft-playback",
    what: "Draft playback in the studio",
    source: "remix/remix-project.service.ts",
    uploads: 0,
    routes: ["GET /remix/projects/:id/draft-audio"],
    marking: "studio_playback",
    how: "Owner-only stream of a draft covered by the rows above; no download.",
  },
  {
    id: "approval-preview",
    what: "Remix version the source artist is asked to approve",
    source: "remix/remix-approval.service.ts",
    uploads: 0,
    routes: ["GET /remix/approvals/:id/audio"],
    marking: "studio_playback",
    how: "Stream to the source artist of the exact draft version they are asked to approve (#2682): the same bytes as draft playback, no download.",
  },
  {
    id: "standalone-generation",
    what: "Track generated outside the remix studio",
    source: "generation/generation.service.ts",
    uploads: 2,
    routes: [],
    marking: "provider_mark",
    how: "The provider embeds its own mark; a WAV also carries the AI tags in its INFO comment, and the track records `synthIdPresent` and its AI disclosure. The second storage write is the provider's continuation signature for later edits: it is not audio, is kept beside the track, and its location is stripped from what clients receive.",
  },
  {
    id: "stream-rendition",
    what: "Streaming rendition listeners hear (published remixes and generated tracks included)",
    source: "catalog/stream_rendition.service.ts",
    uploads: 1,
    routes: [],
    marking: "rendition_retags",
    how: "A 192 kbit/s MP3 of the archive. The remix mark and provider marks are in the audio and survive the encode; the archive's tags are dropped and, for a track disclosed as AI, `AI_GENERATED` and the IPTC digital source type are written again (`.ai.mp3` renditions).",
  },
];
