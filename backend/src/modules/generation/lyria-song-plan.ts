/**
 * Lyria 4 structured song-plan parsing and private metadata sanitization (#2990).
 */

export interface LyriaSongPlanSection {
  id: string;
  label: string;
  startSeconds: number | null;
  endSeconds: number | null;
  timestampLabel: string | null;
  summary: string;
}

export interface LyriaSongPlan {
  rawText: string;
  sections: LyriaSongPlanSection[];
  lyrics: string[];
}

function parseTimestampToSeconds(raw: string): number | null {
  const trimmed = raw.trim();
  const match = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const mins = Number.parseInt(match[1], 10);
  const secs = Number.parseInt(match[2], 10);
  if (!Number.isFinite(mins) || !Number.isFinite(secs) || secs >= 60) {
    return null;
  }
  return mins * 60 + secs;
}

function formatSecondsTimestamp(seconds: number): string {
  const clamped = Math.max(0, Math.round(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function slugifySectionId(label: string, index: number): string {
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${slug || "section"}-${index + 1}`;
}

function buildFallbackSections(durationSeconds: number): LyriaSongPlanSection[] {
  const safeDuration = Math.max(30, durationSeconds);
  const introEnd = Math.max(8, Math.round(safeDuration * 0.2));
  const outroStart = Math.max(introEnd + 8, Math.round(safeDuration * 0.8));

  return [
    {
      id: "intro-1",
      label: "Intro",
      startSeconds: 0,
      endSeconds: introEnd,
      timestampLabel: `0:00-${formatSecondsTimestamp(introEnd)}`,
      summary: "Opening groove and mood establishment.",
    },
    {
      id: "main-section-2",
      label: "Main Section",
      startSeconds: introEnd,
      endSeconds: outroStart,
      timestampLabel: `${formatSecondsTimestamp(introEnd)}-${formatSecondsTimestamp(outroStart)}`,
      summary: "Primary arrangement and harmonic development.",
    },
    {
      id: "outro-3",
      label: "Outro",
      startSeconds: outroStart,
      endSeconds: safeDuration,
      timestampLabel: `${formatSecondsTimestamp(outroStart)}-${formatSecondsTimestamp(safeDuration)}`,
      summary: "Closing turnaround and resolution.",
    },
  ];
}

const SECTION_HEADER_TIME_FIRST =
  /^(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})\s*(?:\[([^\]]+)\]|([A-Za-z][A-Za-z0-9\s/&-]{1,40}))(?:\s*[:\-–—]\s*(.*))?$/;
const SECTION_HEADER_BRACKET_FIRST =
  /^\[([^\]]+)\](?:\s*\((\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})\))?(?:\s*[:\-–—]\s*(.*))?$/;
const SECTION_HEADER_LABEL_WITH_TIME =
  /^([A-Za-z][A-Za-z0-9\s/&-]{1,40})\s*\((\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})\)(?:\s*[:\-–—]\s*(.*))?$/;

type ParsedSectionHeader = {
  label: string;
  startSeconds: number | null;
  endSeconds: number | null;
  timestampLabel: string | null;
  inlineSummary: string;
};

function matchSectionHeader(line: string): ParsedSectionHeader | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  let m = SECTION_HEADER_TIME_FIRST.exec(trimmed);
  if (m) {
    const startSeconds = parseTimestampToSeconds(m[1]);
    const endSeconds = parseTimestampToSeconds(m[2]);
    return {
      label: (m[3] || m[4] || "Section").trim(),
      startSeconds,
      endSeconds,
      timestampLabel: `${m[1]}-${m[2]}`,
      inlineSummary: (m[5] || "").trim(),
    };
  }

  m = SECTION_HEADER_BRACKET_FIRST.exec(trimmed);
  if (m) {
    const startSeconds = m[2] ? parseTimestampToSeconds(m[2]) : null;
    const endSeconds = m[3] ? parseTimestampToSeconds(m[3]) : null;
    return {
      label: m[1].trim(),
      startSeconds,
      endSeconds,
      timestampLabel: m[2] && m[3] ? `${m[2]}-${m[3]}` : null,
      inlineSummary: (m[4] || "").trim(),
    };
  }

  m = SECTION_HEADER_LABEL_WITH_TIME.exec(trimmed);
  if (m) {
    const startSeconds = parseTimestampToSeconds(m[2]);
    const endSeconds = parseTimestampToSeconds(m[3]);
    return {
      label: m[1].trim(),
      startSeconds,
      endSeconds,
      timestampLabel: `${m[2]}-${m[3]}`,
      inlineSummary: (m[4] || "").trim(),
    };
  }

  return null;
}

export function parseLyriaSongPlan(
  textParts: readonly string[],
  durationSeconds = 30,
): LyriaSongPlan {
  const cleanedParts = textParts
    .map((part) => (typeof part === "string" ? part.trim() : ""))
    .filter(Boolean);
  const rawText = cleanedParts.join("\n\n");

  if (!rawText) {
    return {
      rawText: "",
      sections: buildFallbackSections(durationSeconds),
      lyrics: [],
    };
  }

  const lines = rawText.split(/\r?\n/);
  const sections: LyriaSongPlanSection[] = [];
  let activeSection:
    | {
        header: ParsedSectionHeader;
        bodyLines: string[];
      }
    | null = null;

  const flushActive = () => {
    if (!activeSection) return;
    const summaryParts = [
      activeSection.header.inlineSummary,
      ...activeSection.bodyLines,
    ].filter(Boolean);
    const summary = summaryParts.join(" ").trim().slice(0, 220);
    sections.push({
      id: slugifySectionId(activeSection.header.label, sections.length),
      label: activeSection.header.label,
      startSeconds: activeSection.header.startSeconds,
      endSeconds: activeSection.header.endSeconds,
      timestampLabel: activeSection.header.timestampLabel,
      summary,
    });
    activeSection = null;
  };

  for (const line of lines) {
    const header = matchSectionHeader(line);
    if (header) {
      flushActive();
      activeSection = { header, bodyLines: [] };
    } else if (activeSection && line.trim()) {
      activeSection.bodyLines.push(line.trim());
    }
  }
  flushActive();

  return {
    rawText,
    sections:
      sections.length > 0 ? sections : buildFallbackSections(durationSeconds),
    lyrics: cleanedParts,
  };
}

/**
 * Strips opaque upstream continuation tokens from client-facing generation
 * metadata so continuation handles stay strictly server-side (#2990).
 */
export function sanitizeGenerationMetadataForClient<
  T extends Record<string, unknown>,
>(
  meta: T,
): Omit<
  T,
  "continuationSignature" | "continuationSignatureUri" | "providerInteractionId"
> {
  const {
    continuationSignature: _sig,
    continuationSignatureUri: _sigUri,
    providerInteractionId: _interaction,
    ...safe
  } = meta;
  return safe;
}

/**
 * `M:SS-M:SS` span of the section an edit targets, looked up in the parent
 * version's plan. Sections named on the client are matched by id or label.
 * Returns undefined when the plan has no timing for it, so the edit prompt
 * falls back to the section name alone.
 */
export function resolveTargetSectionTimeSpan(
  plan: LyriaSongPlan | undefined,
  targetSection: string | undefined,
): string | undefined {
  const wanted = targetSection?.trim().toLowerCase();
  if (!wanted || !plan?.sections?.length) return undefined;
  // The Create page already sends "Label (M:SS-M:SS)"; don't repeat the span.
  if (/\d:\d{2}/.test(wanted)) return undefined;
  const section = plan.sections.find(
    (candidate) =>
      candidate.id.toLowerCase() === wanted ||
      candidate.label.trim().toLowerCase() === wanted,
  );
  if (
    !section ||
    section.startSeconds === null ||
    section.endSeconds === null ||
    section.endSeconds <= section.startSeconds
  ) {
    return undefined;
  }
  return `${formatSecondsTimestamp(section.startSeconds)}-${formatSecondsTimestamp(section.endSeconds)}`;
}
