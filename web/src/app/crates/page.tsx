"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import AuthGate from "../../components/auth/AuthGate";
import { useAuth } from "../../components/auth/AuthProvider";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { MarketplaceBrowse } from "../../components/marketplace/MarketplaceBrowse";
import { createCrateRequest, deleteCrate, listCrates } from "../../lib/api";
import {
  clampCount,
  CRATE_DEFAULT_COUNT,
  CRATE_MAX_COUNT,
  CRATE_MIN_COUNT,
  CRATE_REQUEST_MAX_TEXT_LENGTH,
  crateErrorMessage,
  crateErrorStatus,
  storeCrateCreationNotes,
  type CrateListEntry,
  type CreateCrateRequestBody,
} from "../../lib/crates";
import "../../styles/crates.css";
import { activeLocale } from "../../i18n/format";

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(activeLocale());
}

const CRATE_PROMPT_EXAMPLES = [
  "Six dark techno rollers at 128-132 BPM with drum stems",
  "Ten warm disco and nu-disco tracks around 118 BPM",
  "Four afro house tracks in 8A with vocal stems, under $15 each",
] as const;

function CratesHome() {
  const { token } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const referenceTrackId = searchParams.get("referenceTrackId");

  const [text, setText] = useState("");
  // Empty means "not set": the backend then uses the number in the sentence
  // ("4 tracks"), or its default. Sending a value always overrides the text.
  const [count, setCount] = useState("");
  // A reference track builds on arrival, so the page starts in the building state.
  const [building, setBuilding] = useState(referenceTrackId !== null);
  const [error, setError] = useState<string | null>(null);
  const [crates, setCrates] = useState<CrateListEntry[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<CrateListEntry | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const autoSubmitted = useRef<string | null>(null);
  const collectionHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const build = useCallback(
    async (body: CreateCrateRequestBody, { replace = false }: { replace?: boolean } = {}) => {
      if (!token) return;
      try {
        const response = await createCrateRequest(token, body);
        storeCrateCreationNotes(response.crate.id, response);
        const href = `/crates/${encodeURIComponent(response.crate.id)}`;
        // A reference-track link builds on arrival, so it must not stay in the
        // history: Back would otherwise build another crate each time.
        if (replace) router.replace(href);
        else router.push(href);
      } catch (err) {
        setError(crateErrorMessage(err, "We could not build that crate. Please try again."));
        setBuilding(false);
      }
    },
    [router, token],
  );

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    listCrates(token)
      .then((result) => {
        if (!cancelled) setCrates(result?.crates ?? []);
      })
      .catch(() => {
        if (!cancelled) setListError("We could not load your crates.");
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  // "More like this track": build straight away, once per track id.
  useEffect(() => {
    if (!token || !referenceTrackId) return;
    if (autoSubmitted.current === referenceTrackId) return;
    autoSubmitted.current = referenceTrackId;
    createCrateRequest(token, { referenceTrackId, count: CRATE_DEFAULT_COUNT })
      .then((response) => {
        storeCrateCreationNotes(response.crate.id, response);
        router.replace(`/crates/${encodeURIComponent(response.crate.id)}`);
      })
      .catch((err) => {
        setError(crateErrorMessage(err, "We could not build that crate. Please try again."));
        setBuilding(false);
      });
  }, [referenceTrackId, router, token]);

  const confirmDelete = async () => {
    const target = pendingDelete;
    if (!target || !token) return;
    try {
      await deleteCrate(token, target.id);
    } catch (err) {
      // A crate that is already gone is what the DJ wanted.
      if (crateErrorStatus(err) !== 404) {
        setDeleteError(crateErrorMessage(err, "We could not delete that crate. Please try again."));
        setPendingDelete(null);
        return;
      }
    }
    setCrates((current) => current?.filter((crate) => crate.id !== target.id) ?? current);
    setPendingDelete(null);
    // The deleted card held focus: bring it back to the list heading.
    collectionHeadingRef.current?.focus();
  };

  const pendingDeleteTitle = pendingDelete ? pendingDelete.title?.trim() || "Untitled crate" : "";

  const trimmed = text.trim();

  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!trimmed || building) return;
    setBuilding(true);
    setError(null);
    const lines = count.trim() === "" ? Number.NaN : Number(count);
    void build(Number.isFinite(lines) ? { text: trimmed, count: clampCount(lines) } : { text: trimmed });
  };

  return (
    <div className="crates-tab-content">
      {referenceTrackId ? (
        <header>
          <h2>More like this track</h2>
          <p className="crates-lede">
            Building a crate of tracks that sit close to the one you chose.
          </p>
        </header>
      ) : (
        <p className="crates-lede">
          Say what your set needs. You get a crate you can reorder, lock, swap and save.
        </p>
      )}

      <div className="crates-build-grid">
        {referenceTrackId ? (
          <div className="crates-panel crates-composer" aria-live="polite">
            {building ? <p>Building your crate…</p> : null}
            {error ? (
              <>
                <p className="crates-error" role="alert">
                  {error}
                </p>
                <div className="crates-row">
                  <button
                    type="button"
                    className="crates-btn crates-btn--primary"
                    onClick={() => {
                      setBuilding(true);
                      setError(null);
                      void build({ referenceTrackId, count: CRATE_DEFAULT_COUNT }, { replace: true });
                    }}
                  >
                    Try again
                  </button>
                  <Link className="crates-btn" href="/crates">
                    Describe a crate instead
                  </Link>
                </div>
              </>
            ) : null}
          </div>
        ) : (
          <form className="crates-panel crates-composer" onSubmit={onSubmit}>
            <div className="crates-field">
              <label htmlFor="crate-request-text">What does your set need?</label>
              <textarea
                id="crate-request-text"
                ref={textareaRef}
                className="crates-textarea"
                value={text}
                maxLength={CRATE_REQUEST_MAX_TEXT_LENGTH}
                onChange={(event) => setText(event.target.value)}
                placeholder="Eight melodic house tracks around 122-126 BPM in 8A or 9A, with vocals stems, under $20 each"
                aria-describedby="crate-request-hint"
              />
              <p id="crate-request-hint" className="crates-hint">
                Tempo, key, energy, genre, mood, stems, license and budget all work. Up to{" "}
                {CRATE_REQUEST_MAX_TEXT_LENGTH} characters; anything we cannot read is shown back to
                you. Leave Lines empty to use the number in your sentence.
              </p>
              <div className="crates-examples">
                <span className="crates-examples-label" id="crate-examples-label">
                  Try
                </span>
                <ul aria-labelledby="crate-examples-label">
                  {CRATE_PROMPT_EXAMPLES.map((example) => (
                    <li key={example}>
                      <button
                        type="button"
                        className="crates-example"
                        disabled={building}
                        onClick={() => {
                          setText(example);
                          textareaRef.current?.focus();
                        }}
                      >
                        {example}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="crates-row crates-row--fields">
              <div className="crates-field">
                <label htmlFor="crate-request-count">Lines</label>
                <input
                  id="crate-request-count"
                  className="crates-number"
                  type="number"
                  inputMode="numeric"
                  min={CRATE_MIN_COUNT}
                  max={CRATE_MAX_COUNT}
                  placeholder={String(CRATE_DEFAULT_COUNT)}
                  aria-describedby="crate-request-hint"
                  value={count}
                  onChange={(event) => setCount(event.target.value)}
                />
              </div>
              <button
                type="submit"
                className="crates-btn crates-btn--primary crates-btn--glow"
                disabled={!trimmed || building}
              >
                {building ? "Building…" : "Build crate"}
              </button>
            </div>
            {error ? (
              <p className="crates-error" role="alert">
                {error}
              </p>
            ) : null}
          </form>
        )}

        <section aria-labelledby="your-crates-heading" className="crates-panel crates-collection">
          <div className="crates-section-head">
            <h2 id="your-crates-heading" ref={collectionHeadingRef} tabIndex={-1}>
              Your crates
            </h2>
            {crates && crates.length > 0 ? <span className="crates-count">{crates.length}</span> : null}
          </div>
          {deleteError ? (
            <p className="crates-error" role="alert">
              {deleteError}
            </p>
          ) : null}
          {listError ? (
            <p className="crates-error" role="alert">
              {listError}
            </p>
          ) : crates === null ? (
            <p className="crates-hint">Loading your crates…</p>
          ) : crates.length === 0 ? (
            <div className="crates-empty">
              <span className="crates-card-art crates-card-art--0" aria-hidden="true" />
              <p className="crates-hint">No crates yet. Describe a set to build your first one.</p>
            </div>
          ) : (
            <ul className="crates-cards">
              {crates.map((crate, index) => {
                const saved = crate.status === "saved";
                const title = crate.title?.trim() || "Untitled crate";
                return (
                  <li key={crate.id} className="crates-card-item">
                    <Link className="crates-card" href={`/crates/${encodeURIComponent(crate.id)}`}>
                      <span className={`crates-card-art crates-card-art--${index % 3}`} aria-hidden="true" />
                      <span className="crates-card-body">
                        <span className="crates-card-title">{title}</span>
                        <span className="crates-card-meta">
                          {crate.itemCount} {crate.itemCount === 1 ? "line" : "lines"} ·{" "}
                          {formatDate(crate.updatedAt)}
                        </span>
                      </span>
                      <span className={`crates-status crates-status--${saved ? "saved" : "draft"}`}>
                        {saved ? "Saved" : "Draft"}
                      </span>
                    </Link>
                    <button
                      type="button"
                      className="crates-card-delete"
                      aria-label={`Delete ${title}`}
                      title="Delete crate"
                      onClick={() => {
                        setDeleteError(null);
                        setPendingDelete(crate);
                      }}
                    >
                      <svg
                        aria-hidden="true"
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <polyline points="3 6 5 6 21 6" />
                        <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m5 0V4a2 2 0 0 1 2-2h0a2 2 0 0 1 2 2v2" />
                        <line x1="10" y1="11" x2="10" y2="17" />
                        <line x1="14" y1="11" x2="14" y2="17" />
                      </svg>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <ConfirmDialog
        isOpen={pendingDelete !== null}
        variant="danger"
        title="Delete this crate?"
        message={`\u201C${pendingDeleteTitle}\u201D and its lines will be deleted. Stems you already bought stay yours.`}
        confirmLabel="Delete crate"
        cancelLabel="Keep it"
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}

type CratesTab = "build" | "stems";

const TABS: ReadonlyArray<{ id: CratesTab; label: string }> = [
  { id: "build", label: "Build a crate" },
  { id: "stems", label: "Browse stems" },
];

function CratesAndStems() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tabRefs = useRef<Record<CratesTab, HTMLButtonElement | null>>({ build: null, stems: null });
  // A reference track builds on arrival, so it always means the build tab.
  const tab: CratesTab =
    searchParams.get("referenceTrackId") === null && searchParams.get("tab") === "stems"
      ? "stems"
      : "build";

  const selectTab = useCallback(
    (next: CratesTab) => {
      const params = new URLSearchParams(searchParams.toString());
      if (next === "stems") {
        params.set("tab", "stems");
        // Leaving the build tab abandons the reference-track arrival.
        params.delete("referenceTrackId");
      } else {
        params.delete("tab");
      }
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname);
    },
    [pathname, router, searchParams],
  );

  const onTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % TABS.length;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + TABS.length) % TABS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = TABS.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const next = TABS[nextIndex].id;
    selectTab(next);
    tabRefs.current[next]?.focus();
  };

  return (
    // Both tabs share one width so switching never resizes the hero and tabs.
    <div className="crates-page crates-page--wide">
      <header className="crates-hero">
        <p className="crates-eyebrow">Crate Digger</p>
        <h1>Crates &amp; Stems</h1>
        <p className="crates-lede">
          Build a crate from a sentence, or browse stems to license on their own.
        </p>
      </header>

      <div className="crates-tabs" role="tablist" aria-label="Crates and stems">
        {TABS.map((item, index) => (
          <button
            key={item.id}
            ref={(node) => {
              tabRefs.current[item.id] = node;
            }}
            type="button"
            role="tab"
            id={`crates-tab-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls={`crates-panel-${item.id}`}
            tabIndex={tab === item.id ? 0 : -1}
            className="crates-tab"
            onClick={() => selectTab(item.id)}
            onKeyDown={(event) => onTabKeyDown(event, index)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div
        role="tabpanel"
        id={`crates-panel-${tab}`}
        aria-labelledby={`crates-tab-${tab}`}
        className="crates-tabpanel"
      >
        {tab === "stems" ? (
          <MarketplaceBrowse headingLevel={2} />
        ) : (
          <AuthGate title="Sign in to build a crate.">
            <CratesHome />
          </AuthGate>
        )}
      </div>
    </div>
  );
}

export default function CratesPage() {
  return (
    <Suspense fallback={<div className="crates-page crates-page--wide">Loading…</div>}>
      <CratesAndStems />
    </Suspense>
  );
}
