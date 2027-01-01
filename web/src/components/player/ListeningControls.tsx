"use client";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { usePlayer } from "../../lib/playerContext";
import { usePlayerPositionStore } from "../../lib/playerPosition";
import { stepRepeatCount } from "../../lib/listeningSession";
import { FeatureTip } from "../ui/FeatureTip";

/** Console copy shows clock time; the fields stay in seconds so a passage can be set to a tenth. */
function clock(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "";
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
/** Rack readouts never go blank; an empty or out-of-range field parks at --:--. */
function readout(value: string, knownDuration: boolean, duration: number) {
  const parsed = Number(value);
  if (value === "" || !Number.isFinite(parsed) || parsed < 0) return "--:--";
  if (knownDuration && parsed > duration) return "--:--";
  return clock(parsed);
}

/**
 * Loop and Repeat. In a console or the dock it is a module that unfolds in
 * place; on the player bar (`variant="bar"`) it is a compact button whose
 * panel opens just above the bar and closes on Escape or a click elsewhere.
 */
export function ListeningControls({ variant = "panel" }: { variant?: "panel" | "bar" } = {}) {
  const t = useTranslations("Repeats");
  const { currentTrack, duration, segmentLoop, setSegmentLoop, clearSegmentLoop,
    finiteRepeat, setFiniteRepeat, clearFiniteRepeat } = usePlayer();
  const position = usePlayerPositionStore();
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [target, setTarget] = useState<"track" | "queue">("track");
  const [count, setCount] = useState("1");
  const [segmentError, setSegmentError] = useState("");
  const [repeatError, setRepeatError] = useState("");
  const ids = useId();
  const summaryRef = useRef<HTMLElement | null>(null);
  const [expanded, setExpanded] = useState(false);
  const detailsRef = useRef<HTMLDetailsElement | null>(null);
  const onBar = variant === "bar";
  useEffect(() => {
    if (!onBar) return;
    // Listens for the whole life of the bar button and acts only while the
    // panel is open, so a quick close-and-reopen never leaves it unguarded.
    const isOpen = () => detailsRef.current?.open === true;
    const close = () => {
      if (detailsRef.current) detailsRef.current.open = false;
    };
    const onPointerDown = (event: PointerEvent) => {
      if (isOpen() && !detailsRef.current?.contains(event.target as Node)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !isOpen()) return;
      close();
      summaryRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [onBar]);
  const knownDuration = Number.isFinite(duration) && duration > 0;
  if (!currentTrack) return null;
  const active = Boolean(segmentLoop || finiteRepeat);
  return <details ref={detailsRef} className={`listening-controls${onBar ? " listening-controls--bar" : ""}`} onToggle={e => setExpanded(e.currentTarget.open)}>
    <FeatureTip tipId="loop-passage" anchorRef={summaryRef} eligible={!expanded && !segmentLoop && !finiteRepeat} />
    {onBar ? (
      <summary className={`lc-bar-button${active ? " is-active" : ""}`} ref={summaryRef} title={t("title")}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 12a6 6 0 0 1 6-6h6" /><path d="m13 3 3 3-3 3" /><path d="M20 12a6 6 0 0 1-6 6H8" /><path d="m11 21-3-3 3-3" />
          <path d="M10 12h4" />
        </svg>
        <span className="visually-hidden">{t("barSummary", { looping: segmentLoop ? "yes" : "no", remaining: finiteRepeat?.remaining ?? 0 })}</span>
        {active ? <span className="lc-bar-led" aria-hidden="true" /> : null}
      </summary>
    ) : null}
    {/* Reads as another console module: mono kicker, status LEDs, hairline rules — not a boxed form. */}
    {onBar ? null : <summary className="lc-kicker-row" ref={summaryRef}>
      <span className="studio-label">{t("heading")}</span>
      <span className="lc-leds">
        {segmentLoop && <span className="lc-led-chip"><span className="lc-led" aria-hidden="true" />{t("abOn")}</span>}
        {finiteRepeat && <span className="lc-led-chip"><span className="lc-led" aria-hidden="true" />{t("left", { count: finiteRepeat.remaining })}</span>}
      </span>
      <span className="lc-caret" aria-hidden="true" />
    </summary>}
    <div className="lc-body">
      {onBar ? <p className="studio-label lc-bar-title">{t("heading")}</p> : null}
      <fieldset className="lc-group">
        <legend className="studio-label">{t("passage")}</legend>
        <div className="lc-rack">
          <label className="lc-designator" htmlFor={`${ids}-a`}>A<span className="visually-hidden">{" "}{t("seconds")}</span></label>
          <span className="lc-well">
            <input id={`${ids}-a`} type="number" min="0" max={knownDuration ? duration : undefined} step="0.1" value={start} onChange={e => setStart(e.target.value)} />
            <span className="lc-unit" aria-hidden="true">s</span>
          </span>
          <button type="button" className="lc-chip" disabled={!knownDuration} onClick={() => setStart(position.get().currentTime.toFixed(1))}>{t("setA")}</button>
          <span className="lc-readout" aria-hidden="true">{readout(start, knownDuration, duration)}</span>
        </div>
        <div className="lc-rack">
          <label className="lc-designator" htmlFor={`${ids}-b`}>B<span className="visually-hidden">{" "}{t("seconds")}</span></label>
          <span className="lc-well">
            <input id={`${ids}-b`} type="number" min="0" max={knownDuration ? duration : undefined} step="0.1" value={end} onChange={e => setEnd(e.target.value)} />
            <span className="lc-unit" aria-hidden="true">s</span>
          </span>
          <button type="button" className="lc-chip" disabled={!knownDuration} onClick={() => setEnd(position.get().currentTime.toFixed(1))}>{t("setB")}</button>
          <span className="lc-readout" aria-hidden="true">{readout(end, knownDuration, duration)}</span>
        </div>
        <div className="lc-row">
          <button type="button" className={`lc-chip ${segmentLoop ? "lc-chip--armed" : "lc-chip--arm"}`} disabled={!knownDuration} onClick={() => {
            setSegmentError(start !== "" && end !== "" && setSegmentLoop(Number(start), Number(end)) ? "" : t("chooseA"));
          }}>{segmentLoop ? t("updatePassage") : t("loopPassage")}</button>
          <button type="button" className="lc-chip" disabled={!segmentLoop} onClick={() => { clearSegmentLoop(); setSegmentError(""); }}>{t("clearPassage")}</button>
        </div>
        {!knownDuration && <p className="lc-note">{t("unknownDuration")}</p>}
        {segmentLoop && <p className="lc-note" role="status">{t("looping", { from: clock(segmentLoop.start), to: clock(segmentLoop.end), length: (segmentLoop.end - segmentLoop.start).toFixed(1) })}</p>}
        {segmentError && <p className="lc-error" role="alert">{segmentError}</p>}
      </fieldset>
      <fieldset className="lc-group">
        <legend className="studio-label">{t("count")}</legend>
        <div className="lc-rack">
          <label className="lc-designator lc-designator--wide" htmlFor={`${ids}-target`}>{t("target")}</label>
          <span className="lc-well lc-well--select">
            <select id={`${ids}-target`} value={target} onChange={e => setTarget(e.target.value as "track" | "queue")}>
              <option value="track">{t("currentTrack")}</option>
              <option value="queue">{t("entireQueue")}</option>
            </select>
            <span className="lc-chevron" aria-hidden="true" />
          </span>
        </div>
        <div className="lc-rack">
          <label className="lc-designator lc-designator--wide" htmlFor={`${ids}-count`}>{t("additional")}</label>
          <span className="lc-well lc-well--stepper">
            <input id={`${ids}-count`} type="number" min="1" step="1" value={count} onChange={e => setCount(e.target.value)} />
            <span className="lc-unit" aria-hidden="true">×</span>
            {/* Native spinners are hidden for the console look, so the field gets its own − / + keys. */}
            <span className="lc-stepper">
              <button type="button" className="lc-step" aria-label={t("decrease")} aria-controls={`${ids}-count`} disabled={!(Number(count) > 1)} onClick={() => setCount(c => stepRepeatCount(c, -1))}>−</button>
              <button type="button" className="lc-step" aria-label={t("increase")} aria-controls={`${ids}-count`} onClick={() => setCount(c => stepRepeatCount(c, 1))}>+</button>
            </span>
          </span>
        </div>
        <div className="lc-row">
          <button type="button" className={`lc-chip ${finiteRepeat ? "lc-chip--armed" : "lc-chip--arm"}`} onClick={() => setRepeatError(setFiniteRepeat(target, Number(count)) ? "" : t("enterPositive"))}>{finiteRepeat ? t("update") : t("set")}</button>
          <button type="button" className="lc-chip" disabled={!finiteRepeat} onClick={() => { clearFiniteRepeat(); setRepeatError(""); }}>{t("cancel")}</button>
        </div>
        {finiteRepeat && <p className="lc-note" role="status">{t("status", { target: finiteRepeat.target, configured: finiteRepeat.configured, remaining: finiteRepeat.remaining, looping: segmentLoop ? "yes" : "no" })}</p>}
        {repeatError && <p className="lc-error" role="alert">{repeatError}</p>}
      </fieldset>
    </div>
  </details>;
}
